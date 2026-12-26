#!/usr/bin/env python3
"""Run the worker discovery tasks on localhost with stubbed commands."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

import yaml

ROLE = Path(__file__).resolve().parents[1] / "roles/kubernetes_manual_node"


class WorkerJoinTest(unittest.TestCase):
    def test_discovery(self):
        tasks = yaml.safe_load((ROLE / "tasks/main.yml").read_text())
        start = next(i for i, task in enumerate(tasks)
                     if task["name"].startswith("Fetch a fresh kubeadm"))
        fetch, extract, wait, join = tasks[start:start + 4]
        self.assertIn("ansible.builtin.set_fact", extract)
        self.assertEqual(join["name"], "Join the node to the cluster")
        self.assertEqual(len(wait["block"]), 1)
        read = wait["block"][0]
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            # Never call the real ssh, kubectl or kubeadm.
            fetch["ansible.builtin.command"] = f"{root}/fake-ssh"
            (root / "fake-ssh").write_text(
                f"#!/bin/sh\necho '{root}/fake-join join fixture --token abc123.0123456789abcdef'\n"
            )
            (root / "fake-join").write_text("#!/bin/sh\necho joined >> joined\n")
            (root / "fake-read").write_text("""#!/bin/sh
set -eu
for last do :; done
test "$last" = 'jsonpath={.data.jws-kubeconfig-abc123}'
echo checked >> attempts
if [ "$CASE" = delayed ] && [ "$(wc -l < attempts)" -gt 1 ]; then echo fixture; fi
""")
            for command in root.glob("fake-*"):
                command.chmod(0o700)
            read["ansible.builtin.command"]["argv"][0] = str(root / "fake-read")
            read.update(delay=0, retries=2)
            for case, success, reads, joins in (
                ("delayed", True, 2, 1), ("unsigned", False, 3, 0), ("existing", True, 0, 0)
            ):
                with self.subTest(case=case):
                    play = {
                        "hosts": "localhost", "connection": "local", "gather_facts": False,
                        "vars": {"kubernetes_manual_node_kubelet_conf": {"stat": {"exists": case == "existing"}}},
                        "tasks": [fetch, extract, wait, join],
                    }
                    (root / "test.yml").write_text(yaml.safe_dump([play]))
                    for name in ("attempts", "joined"):
                        (root / name).write_text("")
                    run = subprocess.run(
                        [str(Path(sys.executable).with_name("ansible-playbook")),
                         "-i", "localhost,", "test.yml"], cwd=root,
                        env=dict(os.environ, CASE=case, KUBECONFIG=os.devnull),
                        timeout=45, capture_output=True, text=True,
                    )
                    self.assertEqual(run.returncode == 0, success, run.stdout + run.stderr)
                    self.assertEqual((root / "attempts").read_text().count("checked"), reads)
                    self.assertEqual((root / "joined").read_text().count("joined"), joins)


if __name__ == "__main__":
    unittest.main()
