"""All public build archives must pass credential and dependency gates before upload."""
import os
import re
import unittest
from pathlib import Path


class PublicArtifactGateTests(unittest.TestCase):
    def test_artifacts_are_uploaded_only_after_security_gates(self):
        workflow = Path(os.environ.get(
            "SITE_WORKFLOW", str(Path(__file__).resolve().parents[1] / ".github/workflows/site.yml")
        )).read_text(encoding="utf-8")
        steps = re.split(r"^      - ", workflow, flags=re.MULTILINE)[1:]
        credentials = [i for i, step in enumerate(steps)
                       if re.search(r"python scripts/security_scan\.py(?:\s|$)", step)]
        dependencies = [i for i, step in enumerate(steps)
                        if "python -m pip_audit" in step]
        uploads = [(i, step) for i, step in enumerate(steps)
                   if step.startswith("uses: actions/upload-artifact@")]
        self.assertEqual(len(credentials), 1)
        self.assertEqual(len(dependencies), 1)
        self.assertGreaterEqual(len(uploads), 2)
        for i, step in uploads:
            self.assertGreater(i, max(credentials + dependencies), step)
            self.assertNotRegex(step, r"(?m)^\s+if:", "Uploads must use default success() gating")
        for i in credentials + dependencies:
            self.assertNotRegex(steps[i], r"(?m)^\s+continue-on-error:", "Security gates must fail the job")


if __name__ == "__main__":
    unittest.main()
