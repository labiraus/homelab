#!/usr/bin/env python3
"""Exercise diff-based chart publication without a registry."""
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import build_helm_matrix as matrix


class HelmMatrixTests(unittest.TestCase):
    def test_removal_moves_and_library_consumers(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            helm = root / "helm"

            def git(*args):
                subprocess.run(["git", "-c", "user.name=Fixture", "-c", "user.email=test@example.test",
                                *args], cwd=root, check=True, capture_output=True)

            def commit():
                git("add", ".")
                git("commit", "-m", "fixture")

            git("init")
            rows = [{"chart": "data/postgres"}, {"chart": "data/search"}, {"chart": "apps/ui"}]
            for name in ("data/postgres", "data/search", "apps/ui", "libraries/common"):
                (helm / name / "templates").mkdir(parents=True)
                (helm / name / "Chart.yaml").write_text(
                    "repository: file://../../libraries/common" if name == "apps/ui" else "name: fixture")
            backup = helm / "data/postgres/templates/scheduledbackup.yaml"
            other = backup.with_name("values.yaml")
            library = helm / "libraries/common/templates/example.tpl"
            for f in (backup, other, library):
                f.write_text(f.name)
            commit()

            def selected():
                commit()
                return matrix.discover_publish_subset(rows, "push", "HEAD~1", "HEAD")

            with patch.object(matrix, "REPO_ROOT", root), patch.object(matrix, "HELM_ROOT", helm):
                backup.unlink()
                self.assertEqual(selected(), rows[:1])
                other.rename(helm / "data/search/templates/moved.yaml")
                self.assertEqual(selected(), rows[:2])
                library.unlink()
                self.assertEqual(selected(), rows[2:])
                (helm / "libraries/common/Chart.yaml").unlink()
                self.assertEqual(selected(), rows[2:])


if __name__ == "__main__":
    unittest.main()
