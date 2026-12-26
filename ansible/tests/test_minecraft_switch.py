#!/usr/bin/env python3
"""Exercise a rendered switch against temporary paths and a fake systemctl."""
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

from jinja2 import Environment, FileSystemLoader, StrictUndefined

ROLE = Path(__file__).resolve().parents[1] / "roles/minecraft_vm"


class SwitchTest(unittest.TestCase):
    def test_refuses_missing_or_empty_world_before_touching_links(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            data, backup = root / "data", root / "backup"
            data.mkdir()
            backup.mkdir()
            systemctl = root / "systemctl"
            systemctl.write_text('#!/bin/sh\necho "$*" > service-call\n')
            systemctl.chmod(0o755)
            for suffix in ["env", "runtime.env"]:
                (root / ("old." + suffix)).touch()
            links = ["active_env_link", "active_runtime_link", "legacy_data_dir", "legacy_backup_dir"]
            for link in links:
                (root / link).symlink_to("original")
            (root / "active").write_text("original\n")
            env = Environment(loader=FileSystemLoader(ROLE / "templates"), undefined=StrictUndefined)
            switch = env.get_template("minecraft-switch.j2").render(
                minecraft_vm_servers={"old": {"data_dir": data, "backup_dir": backup}},
                minecraft_vm_servers_config_dir=root,
                minecraft_vm_active_server_file=root / "active",
                minecraft_vm_service_name="fixture",
                minecraft_vm_world_check_path=ROLE / "files/minecraft-check-world",
                **{"minecraft_vm_" + name: root / name for name in links},
            )

            def run_switch():
                return subprocess.run(
                    ["bash", "-c", switch, "fixture", "old"], cwd=root, capture_output=True,
                    env={"PATH": f"{root}:/usr/bin:/bin"}, text=True,
                )

            def refused():
                result = run_switch()
                self.assertNotEqual(result.returncode, 0)
                self.assertIn("offload manifest", result.stderr)
                self.assertFalse((root / "service-call").exists())
                self.assertEqual((root / "active").read_text(), "original\n")
                for name in links:
                    self.assertEqual(os.readlink(root / name), "original")

            refused()
            (data / "custom").mkdir()
            (data / "server.properties").write_text("level-name=custom\n")
            (data / "custom/level.dat").touch()
            refused()
            (data / "custom/level.dat").write_bytes(b"fixture")
            result = run_switch()
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual((root / "active").read_text(), "old\n")
            self.assertEqual((root / "legacy_data_dir").resolve(), data)
            self.assertEqual((root / "service-call").read_text(), "restart fixture\n")


if __name__ == "__main__":
    unittest.main()
