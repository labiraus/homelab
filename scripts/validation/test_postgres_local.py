"""Exercise the Make targets with fake clients and an isolated home."""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]


class LocalPostgresTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        base = Path(directory.name)
        self.repo = base / "repo"
        (self.repo / "scripts").mkdir(parents=True)
        (self.repo / ".devcontainer").mkdir()
        self.env_file = self.repo / ".devcontainer/.env"
        self.env_file.write_text("exit 99\n")
        shutil.copy(ROOT / "Makefile", self.repo)
        shutil.copy(ROOT / "scripts/postgres-local.sh", self.repo / "scripts")
        home = base / "home"
        home.mkdir()
        self.cache = home / ".local/state/homelab/postgres.env"
        self.env = dict(HOME=str(home), PATH=f"{base}:/usr/bin:/bin", TMPDIR=str(base),
                        FIXTURE="fake ' & | $(touch unexpected) \\ $parameter")
        self.client(base / "kubectl", r"""
case "$*" in
  "-n data get secret app-db-bootstrap -o "*)
    printf fixture-user | base64
    if [[ ${FAIL:-} != secret ]]; then printf '%s' "$FIXTURE" | base64; fi ;;
  "-n data port-forward --address 127.0.0.1 svc/app-db-rw 15432:5432")
    if [[ ${FAIL:-} == forward ]]; then exit 1; fi
    echo $$ > forward.pid
    echo 'Forwarding from 127.0.0.1:15432 -> 5432'
    exec sleep 30 ;;
  *) exit 2 ;;
esac
""")
        self.client(base / "psql", r"""
touch connected
[[ "$*" == "-h 127.0.0.1 -p 15432 -U fixture-user -d app" && "$PGPASSWORD" == "$FIXTURE" ]]
[[ ${FAIL:-} != psql ]]
""")

    def client(self, path, code):
        path.write_text("#!/bin/bash\nset -euo pipefail\n" + code)
        path.chmod(0o700)

    def invoke(self, target, failure="", **env):
        result = subprocess.run(["make", target], cwd=self.repo, text=True, timeout=6, capture_output=True,
                                env={**self.env, "FAIL": failure, **env})
        self.assertEqual(result.returncode == 0, not failure, result.stderr)
        self.assertNotIn("fake", result.stdout + result.stderr)
        self.assertEqual(self.env_file.read_text(), "exit 99\n")
        self.assertFalse((self.repo / "unexpected").exists())

    def test_refresh_quotes_values_and_preserves_previous_cache_on_error(self):
        self.invoke("postgres-refresh")
        self.assertEqual(self.cache.stat().st_mode & 0o777, 0o600)
        subprocess.run(["bash", "-ec", 'source "$1"; [[ "$DB_PASS" == "$FIXTURE" && "$DB_USER" == fixture-user ]]',
                        "fixture", str(self.cache)], check=True, cwd=self.repo, env=self.env)
        old = self.cache.read_bytes()
        self.invoke("refresh-postgres-env", "secret")
        self.assertEqual(self.cache.read_bytes(), old)
        self.invoke("refresh-postgres-env", "unsafe", HOME=str(self.repo))
        self.assertFalse((self.repo / ".local").exists())

    def test_session_cleans_up_on_success_and_failure_without_persisting_credentials(self):
        self.invoke("postgres", "forward")
        self.assertFalse((self.repo / "connected").exists())
        for failure in ("", "psql"):
            self.invoke("postgres", failure)
            self.assertTrue((self.repo / "connected").is_file())
            self.assertFalse(self.cache.exists())
            with self.assertRaises(ProcessLookupError):
                os.kill(int((self.repo / "forward.pid").read_text()), 0)


if __name__ == "__main__":
    unittest.main()
