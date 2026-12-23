#!/usr/bin/env python3
"""Runs the deterministic cost workloads.

check            compare with the committed results, exit 1 on any difference
update           rewrite the committed results after an intended change
evidence DIR     write one Performance Evidence document per result row
"""

import difflib
import hashlib
import json
import platform
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RESULTS = ROOT / ".performance" / "results.json"
WORKLOAD_SOURCE = ROOT / "src" / "workloads.rs"
INDUCED = [
    "constraint_solves",
    "contact_projections",
    "possible_pairs",
    "broad_phase_pairs",
    "narrow_phase_tests",
    "self_collision_projections",
]


def run(*command: str) -> str:
    return subprocess.run(command, cwd=ROOT, check=True, text=True, stdout=subprocess.PIPE).stdout


def sha256(content: bytes) -> str:
    return f"sha256:{hashlib.sha256(content).hexdigest()}"


def counter(name: str, value: int, unit: str, kind: str) -> dict:
    return {"name": name, "value": value, "unit": unit, "measurement_type": kind}


def write_evidence(results: list, directory: Path) -> None:
    directory.mkdir(parents=True, exist_ok=True)
    toolchain = run("rustc", "--version").strip()
    source = {
        "repository": "https://github.com/moritzbrantner/cloth-lab",
        "revision": run("git", "rev-parse", "HEAD").strip(),
        "dirty": bool(run("git", "status", "--porcelain").strip()),
    }
    environment = {
        "fingerprint": sha256(f"{platform.system()} {platform.machine()} {toolchain}".encode()),
        "collector": {"name": "cloth-lab-performance", "version": "1.0.0"},
    }
    for workload in results:
        for row in workload["results"]:
            scenario = f"{workload['id']}/{row['size']}"
            source_hash = sha256(scenario.encode() + WORKLOAD_SOURCE.read_bytes())
            identity = {"id": scenario, "hash": source_hash}
            if workload["seed"] is not None:
                identity["seed"] = workload["seed"]
            induced = [
                counter(f"cloth.{name}", row[name], "count", "counter")
                for name in INDUCED
                if row[name]
            ]
            document = {
                "schema_version": "1.0.0",
                "scenario": {"id": f"cloth-lab/{scenario}", "workload": identity},
                "source": source,
                "environment": environment,
                "measurements": {
                    "useful_work": [
                        counter("cloth.point_steps", row["point_steps"], "count", "counter")
                    ],
                    "induced_work": induced,
                    "outcomes": [
                        counter("cloth.stretch_error", row["stretch_error_um"], "micrometre", "gauge")
                    ],
                },
            }
            path = directory / f"{scenario.replace('/', '-')}.json"
            path.write_text(json.dumps(document, indent=2) + "\n")


def main() -> int:
    arguments = sys.argv[1:]
    if arguments not in (["check"], ["update"]) and not (len(arguments) == 2 and arguments[0] == "evidence"):
        print(__doc__, file=sys.stderr)
        return 2
    output = run("cargo", "run", "--quiet", "--release", "--locked", "--example", "performance")
    if arguments[0] == "update":
        RESULTS.write_text(output)
    elif arguments[0] == "evidence":
        write_evidence(json.loads(output), Path(arguments[1]))
    elif output != RESULTS.read_text():
        sys.stdout.writelines(
            difflib.unified_diff(
                RESULTS.read_text().splitlines(True), output.splitlines(True), "committed", "this change"
            )
        )
        print("Cost changed. If intended, run `scripts/performance.py update` and explain it in the pull request.")
        return 1
    return 0


sys.exit(main())
