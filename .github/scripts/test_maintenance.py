"""Run locally with python3 -B -m unittest discover -s .github/scripts."""

import io
import json
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path

from maintenance import pi, summarize


class SummaryTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.env = dict(SCAN_RESULT="success", AUDIT="[0,0,0,0,0]", PI_RESULT="success",
                        PI_DECISION="current", PI_VERSION="1.11.0", PI_PUBLISHED="")
        for name in ("server", "compiler-standard"):
            self.report(name, [])

    def report(self, name, severities):
        path = self.root / f"trivy-coltex-{name}" / "report.json"
        path.parent.mkdir(exist_ok=True)
        findings = [{"Severity": severity} for severity in severities]
        path.write_text(json.dumps({"Results": [{"Target": name, "Vulnerabilities": findings}]}))
        return path

    def render(self, incomplete=False):
        with redirect_stdout(io.StringIO()) as output:
            self.assertEqual(summarize(self.env, self.root), incomplete)
        return output.getvalue()

    def test_clean(self):
        output = self.render()
        self.assertEqual(output.count("| Clear |"), 3)
        self.assertIn("Up to date", output)

    def test_findings_are_advisory_and_separate(self):
        self.env["AUDIT"] = "[0,1,2,0,0]"
        self.report("server", ["HIGH", "CRITICAL", "HIGH"])
        output = self.render()
        self.assertIn("Dependency audit | Findings | 1 high, 2 moderate", output)
        self.assertIn("Server | Findings | 1 critical, 2 high", output)
        self.assertIn("Standard compiler | Clear", output)

    def test_partial_scan_preserves_other_results(self):
        self.env.update(SCAN_RESULT="failure", AUDIT="", PI_DECISION="candidate", PI_PUBLISHED="1.11.0")
        self.report("compiler-standard", []).unlink()
        output = self.render(incomplete=True)
        self.assertEqual(output.count("| Incomplete |"), 2)
        self.assertIn("Server | Clear", output)
        self.assertIn("Published", output)

    def test_invalid_reports(self):
        self.env["AUDIT"] = "[0,0,null,0,0]"
        self.report("server", []).write_text("{}")
        self.report("compiler-standard", []).write_text("bad json")
        self.assertEqual(self.render(incomplete=True).count("| Incomplete |"), 3)

    def test_pi_outcomes(self):
        for result, decision, status in [
            ("success", "unpaired", "Waiting"), ("success", "waiting", "Waiting"),
            ("skipped", "", "Skipped"), ("failure", "candidate", "Failure"),
            ("cancelled", "", "Cancelled"), ("success", "candidate", "Incomplete"),
        ]:
            with self.subTest(result=result, decision=decision):
                self.env.update(PI_RESULT=result, PI_DECISION=decision)
                self.assertEqual(pi(self.env)[0], status)


if __name__ == "__main__":
    unittest.main()
