from pathlib import Path
import shutil
import subprocess
import unittest

ROOT = Path(__file__).resolve().parents[1]


class PortfolioSnapshotPolicyTests(unittest.TestCase):
    def test_validation_and_publish_authority_are_separated(self):
        workflow = (ROOT / ".github/workflows/portfolio-snapshot.yml").read_text()
        self.assertIn("permissions: {}", workflow)
        self.assertIn("  validate:\n", workflow)
        self.assertIn("  publish:\n    needs: validate", workflow)
        self.assertIn("persist-credentials: false", workflow)
        self.assertNotIn("git switch", workflow)
        self.assertIn("force: false", workflow)

    @unittest.skipUnless(shutil.which("node"), "Node.js is required for publisher fixture tests")
    def test_publisher_dry_run_contract(self):
        result = subprocess.run(
            ["node", "--test", str(ROOT / "tests/test-portfolio-snapshot.cjs")],
            cwd=ROOT, timeout=30, capture_output=True, text=True, encoding="utf-8", errors="replace",
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
