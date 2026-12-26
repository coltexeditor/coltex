"""Weekly Maintenance summary. Only include validated counts and versions."""

import json
import os
import re
from pathlib import Path


def counts(values, levels):
    if not isinstance(values, list) or len(values) != len(levels) or any(
        type(n) is not int or n < 0 for n in values
    ):
        raise ValueError("Invalid severity counts")
    details = ", ".join(f"{n} {level}" for n, level in zip(values, levels) if n)
    return ("Findings", details) if details else ("Clear", "No findings in scope")


def image(path):
    report = json.loads(path.read_text())
    levels = ["critical", "high", "medium"]
    totals = dict.fromkeys(levels, 0)
    results = report["Results"]
    if not isinstance(results, list) or not results:
        raise ValueError("Missing Trivy results")
    for target in results:
        if not target.get("Target"):
            raise ValueError("Missing Trivy target")
        for finding in target.get("Vulnerabilities", []):
            totals[finding["Severity"].lower()] += 1
    return counts(list(totals.values()), levels)


def pi(env):
    version = env["PI_VERSION"]
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        version = ""
    result, decision = env["PI_RESULT"], env["PI_DECISION"]
    if result in ("failure", "cancelled"):
        return result.title(), f"Check discovery, tests and publication jobs for {version or 'details'}"
    if not decision:
        return "Skipped", "Check the main branch and signing key configuration"
    if decision == "unpaired":
        return "Waiting", "The two upstream packages lack a matching stable release"
    if not version:
        return "Incomplete", "No valid Pi version reported"
    if decision == "waiting":
        return "Waiting", f"{version} has not passed the 24-hour gate"
    if decision == "current":
        return "Up to date", f"Both Linux channels already have {version}"
    if decision == "candidate" and result == "success" and env["PI_PUBLISHED"] == version:
        return "Published", f"{version} passed Linux x64 and arm64 tests and was signed and published"
    return "Incomplete", "Publication could not be confirmed"


def summarize(env, reports):
    print("## Weekly Maintenance Summary\n")
    print("| Component | Status | Details |\n| --- | --- | --- |")
    checks = {
        "Dependency audit": lambda: counts(json.loads(env["AUDIT"]), ["critical", "high", "moderate", "low", "info"]),
        "Server": lambda: image(reports / "trivy-coltex-server/report.json"),
        "Standard compiler": lambda: image(reports / "trivy-coltex-compiler-standard/report.json"),
        "Pi runtime": lambda: pi(env),
    }
    incomplete = False
    for name, check in checks.items():
        try:
            status, details = check()
        except (OSError, ValueError, KeyError, TypeError, AttributeError):
            status, details = "Incomplete", "Missing or invalid report. See job logs."
        print(f"| {name} | {status} | {details} |")
        incomplete |= status == "Incomplete"
    print(f"\nScan job **{env['SCAN_RESULT']}**. Trivy covers latest Linux amd64 images "
          "and reports fixable findings of medium severity or higher.")
    return incomplete


if __name__ == "__main__":
    raise SystemExit(int(summarize(os.environ, Path("reports"))))
