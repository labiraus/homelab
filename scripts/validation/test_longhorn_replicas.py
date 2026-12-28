import unittest

from longhorn_replicas import DRIVER, problems


def inventory():
    claim = {"namespace": "data", "name": "db"}
    pv = {"metadata": {"name": "pv"}, "status": {"phase": "Bound"},
          "spec": {"csi": {"driver": DRIVER, "volumeHandle": "disk"}, "claimRef": claim,
                   "accessModes": ["ReadWriteOnce"]}}
    attachment = {"metadata": {}, "status": {"attached": True},
                  "spec": {"attacher": DRIVER, "nodeName": "one", "source": {"persistentVolumeName": "pv"}}}
    nodes = [{"metadata": {"name": host}, "status": {"conditions": [{"type": "Ready", "status": "True"}]}}
             for host in ("one", "two")]
    volume = {"metadata": {"name": "disk"}, "spec": {"numberOfReplicas": 2, "nodeID": "one"},
              "status": {"currentNodeID": "one", "state": "attached", "robustness": "healthy"}}
    engine = {"metadata": {"name": "e"}, "spec": {"nodeID": "one", "volumeName": "disk", "active": True},
              "status": {"currentState": "running", "replicaModeMap": {"r1": "RW", "r2": "RW"}}}
    replicas = [{"metadata": {"name": name}, "status": {"currentState": "running"},
                 "spec": {"active": True, "engineName": "e", "nodeID": host, "volumeName": "disk",
                          "healthyAt": "2026-12-28T10:00:00Z", "failedAt": ""}}
                for name, host in (("r1", "one"), ("r2", "two"))]
    return [[pv], [attachment], nodes, [volume], [engine], replicas]


class LonghornChecks(unittest.TestCase):
    def test_complete(self):
        self.assertEqual(list(problems(*inventory(), [])), [])

    def test_reports_rebuilding_even_if_healthy(self):
        data = inventory()
        engine = data[4][0]["status"]
        engine["replicaModeMap"]["r2"] = "WO"
        engine["rebuildStatus"] = {"replica": {"state": "in_progress", "progress": 37}}
        self.assertEqual(list(problems(*data, [])), ["data/db healthy, RW on 1/2 distinct ready nodes, rebuilding 37%"])

    def test_refuses_stale_placement_or_degraded_replication(self):
        for index, section, field, value in [
            (0, "status", "phase", "Released"), (1, "spec", "nodeName", "two"),
            (1, "metadata", "deletionTimestamp", "now"), (1, "status", "attached", False),
            (2, "status", "conditions", []), (3, "status", "robustness", "degraded"),
            (3, "spec", "numberOfReplicas", 1), (3, "spec", "numberOfReplicas", 3),
            (3, "spec", "migrationNodeID", "two"), (4, "spec", "active", False),
            (4, "spec", "nodeID", "two"), (5, "spec", "engineName", "old"),
            (5, "spec", "nodeID", "two"), (5, "spec", "failedAt", "now"),
            (5, "status", "currentState", "stopped"),
        ]:
            with self.subTest(index=index, field=field, value=value):
                data = inventory()
                data[index][0][section][field] = value
                self.assertTrue(list(problems(*data, [])))

    def test_incomplete_inventory(self):
        for index in range(6):
            data = inventory()
            data[index].clear()
            self.assertTrue(list(problems(*data, [])))
        self.assertTrue(list(problems(*inventory(), ["other/db"])))
        self.assertTrue(list(problems(*inventory(), ["data/db"])))

    def test_detached_requires_exact_claim_and_healthy_history(self):
        data = inventory()
        volume, engine = data[3][0], data[4][0]
        volume["status"].update(state="detached", currentNodeID="", robustness="unknown")
        volume["spec"]["nodeID"] = engine["spec"]["nodeID"] = ""
        engine["status"] = {"currentState": "stopped"}
        for replica in data[5]:
            replica["status"]["currentState"] = "stopped"
        self.assertTrue(list(problems(*data, ["data/db"])))
        data[1].clear()
        self.assertTrue(list(problems(*data, [])))
        self.assertEqual(list(problems(*data, ["data/db"])), [])
        data[5][1]["spec"]["healthyAt"] = ""
        self.assertTrue(list(problems(*data, ["data/db"])))
