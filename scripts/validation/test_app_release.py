import copy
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
