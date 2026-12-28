import copy
import hashlib
import json
import unittest
from unittest.mock import patch

import app_release

TAG = "0.0.0-uat.123"
CHART = "sha256:" + "1" * 64
IMAGE = "sha256:" + "2" * 64
REPO = "ghcr.io/labiraus/homelab/ui"


def resources():
    ready = {"observedGeneration": 2, "conditions": [{"type": "Ready", "status": "True", "observedGeneration": 2}]}
    history = {"name": "homelab-ui", "namespace": "homelab", "chartName": "ui", "status": "deployed",
               "ociDigest": CHART, "appVersion": TAG, "chartVersion": TAG + "+111111111111"}
    source = {"metadata": {"generation": 2}, "spec": {"url": "oci://ghcr.io/labiraus/homelab/charts/ui"},
              "status": {**ready, "artifact": {"revision": TAG + "@" + CHART}}}
    release = {"metadata": {"generation": 2}, "status": {**ready, "history": [history]},
               "spec": {"targetNamespace": "homelab",
                        "chartRef": {"kind": "OCIRepository", "namespace": "flux-system", "name": "ui"}}}
    deployment = {"metadata": {"generation": 1}, "spec": {"replicas": 2},
                  "status": {"observedGeneration": 1, "replicas": 2, "readyReplicas": 2,
                             "availableReplicas": 2, "updatedReplicas": 2}}
    endpoints = [{"conditions": {"ready": True}, "targetRef": {
        "name": name, "uid": name, "namespace": "homelab", "kind": "Pod",
    }} for name in ("pod-a", "pod-b")]
    slices = {"items": [{"endpoints": endpoints}, {"endpoints": copy.deepcopy(endpoints)}]}
    pods = [{"metadata": {"uid": item["targetRef"]["uid"]}, "status": {
        "conditions": [{"type": "Ready", "status": "True"}],
        "containerStatuses": [{"name": "ui", "ready": True, "image": REPO + ":" + TAG, "imageID": REPO + "@" + IMAGE}],
    }} for item in endpoints]
    return source, release, deployment, slices, *pods


class ReleaseTests(unittest.TestCase):
    def test_bare_image_id_requires_verified_configuration_and_node_platform(self):
        def encode(**fields):
            content = json.dumps(dict(schemaVersion=2, **fields)).encode()
            return content, "sha256:" + hashlib.sha256(content).hexdigest()

        manifest, digest = encode(mediaType=app_release.MANIFEST,
                                  config={"mediaType": app_release.CONFIG, "digest": IMAGE})
        descriptor = {"mediaType": app_release.MANIFEST, "digest": digest,
                      "platform": {"os": "linux", "architecture": "amd64"}}
        node = json.dumps({"status": {"nodeInfo": {"operatingSystem": "linux", "architecture": "amd64"}}})
        for case in ("valid", "wrong ID", "wrong platform", "ambiguous", "altered index", "altered manifest"):
            entries = [copy.deepcopy(descriptor)]
            if case == "ambiguous":
                entries.append(descriptor)
            if case == "wrong platform":
                entries[0]["platform"]["architecture"] = "arm64"
            index, root = encode(mediaType=app_release.INDEX, manifests=entries)
            data = resources()
            data[4]["spec"] = {"nodeName": "worker"}
            data[4]["status"]["containerStatuses"][0]["imageID"] = CHART if case == "wrong ID" else IMAGE
            data[5]["status"]["containerStatuses"][0]["imageID"] = REPO + "@" + root
            outputs = [index + (b" " if case == "altered index" else b""), node,
                       manifest + (b" " if case == "altered manifest" else b"")]
            with self.subTest(case=case), patch.object(app_release, "get", side_effect=data), \
                    patch.object(app_release.subprocess, "check_output", side_effect=outputs) as read:
                if case == "valid":
                    self.assertEqual(app_release.verify("ui", TAG, CHART, root), ["pod-a", "pod-b"])
                    self.assertEqual(read.call_args_list[0].args[0][-1], REPO + "@" + root)
                    self.assertIn("worker", read.call_args_list[1].args[0])
                    self.assertEqual(read.call_args_list[2].args[0][-1], REPO + "@" + digest)
                else:
                    with self.assertRaises(ValueError):
                        app_release.verify("ui", TAG, CHART, root)

    def test_dual_stack_addresses_count_pods_once(self):
        with patch.object(app_release, "get", side_effect=resources()) as get:
            self.assertEqual(app_release.verify("ui", TAG, CHART, IMAGE), ["pod-a", "pod-b"])
            self.assertEqual([c.args[:2] for c in get.call_args_list], [
                ("flux-system", "ocirepository"), ("flux-system", "helmrelease"),
                ("homelab", "deployment"), ("homelab", "endpointslices"), ("homelab", "pod"), ("homelab", "pod"),
            ])

    def test_refuses_incomplete_rollout_or_mismatched_serving_pod(self):
        for change in (
            lambda r: r[0]["metadata"].update(generation=3),
            lambda r: r[0]["status"]["artifact"].update(revision=TAG + "@" + IMAGE),
            lambda r: r[1]["spec"].update(suspend=True),
            lambda r: r[1]["status"]["conditions"][0].update(status="False"),
            lambda r: r[1]["status"]["history"][0].update(ociDigest=IMAGE),
            lambda r: r[2]["status"].update(updatedReplicas=1),
            lambda r: r[3].update(items=[]),
            lambda r: r[3]["items"][0]["endpoints"][0]["conditions"].update(terminating=True),
            lambda r: r[5]["metadata"].update(uid="replacement"),
            lambda r: r[5]["status"]["conditions"][0].update(status="False"),
            lambda r: r[5]["status"]["containerStatuses"][0].update(imageID=REPO + "@" + CHART),
        ):
            data = resources()
            change(data)
            with self.subTest(change=change), patch.object(app_release, "get", side_effect=data):
                with self.assertRaises(ValueError):
                    app_release.verify("ui", TAG, CHART, IMAGE)

    def test_refuses_unpinned_inputs_before_cluster_access(self):
        with patch.object(app_release, "get") as get:
            for args in (("ui", "latest", CHART, IMAGE), ("ui", TAG, "sha256:abc", IMAGE), ("db", TAG, CHART, IMAGE)):
                with self.assertRaises(ValueError):
                    app_release.verify(*args)
            get.assert_not_called()


if __name__ == "__main__":
    unittest.main()
