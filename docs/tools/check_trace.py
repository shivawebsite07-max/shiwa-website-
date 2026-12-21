#!/usr/bin/env python3
"""Check that docs/requirements-trace.md lists every PRD requirement ID and every test.

Rules:
- Every requirement ID (GL-01 ... AD-23) that appears in a requirement table row of
  docs/prd/*.md has exactly one row in the "## Requirements" section of the trace.
- The trace has no requirement row for an ID the PRD copies don't define.
- The "## Tests" section has exactly one row for each of T01-T42.
- Every row has a status from the allowed list.

Usage: python3 docs/tools/check_trace.py [--prd docs/prd] [--trace docs/requirements-trace.md]
Exit code 0 = all good, 1 = problems found (printed one per line).
Standard library only (see docs/adr/0001 for why the early tools are Python).
"""
from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

PREFIXES = "GL|HM|PL|SR|PD|CT|CO|OP|AC|TR|RX|RV|WL|OF|CP|AD"
# A requirement *definition* is a table row that starts with the ID, e.g. "| GL-01 | Sticky header ... |".
DEFINITION_ROW = re.compile(rf"^\|\s*((?:{PREFIXES})-\d{{2}})\s*\|")
TEST_ROW = re.compile(r"^\|\s*(T\d{2})\s*\|")
TEST_IDS = [f"T{n:02d}" for n in range(1, 43)]
ALLOWED_STATUS = ("todo", "content ready", "in progress", "done + tested", "deferred")
STATUS_COLUMN = 5  # 0-based: ID, description, priority, PRD phase, build phase, status, ...


def prd_requirement_ids(prd_dir: Path) -> set[str]:
    ids: set[str] = set()
    for md in sorted(prd_dir.glob("*.md")):
        if md.name.lower() == "readme.md":
            continue
        for line in md.read_text(encoding="utf-8").splitlines():
            m = DEFINITION_ROW.match(line)
            if m:
                ids.add(m.group(1))
    return ids


def section_lines(text: str, heading_prefix: str) -> list[str]:
    """Lines under the first '## <heading_prefix>...' heading, up to the next '## ' heading."""
    out: list[str] = []
    inside = False
    for line in text.splitlines():
        if line.startswith("## "):
            if inside:
                break
            inside = line[3:].startswith(heading_prefix)
            continue
        if inside:
            out.append(line)
    return out


def split_cells(line: str) -> list[str]:
    return [c.strip() for c in re.split(r"(?<!\\)\|", line)[1:-1]]


def check(prd_dir: Path, trace_file: Path) -> list[str]:
    problems: list[str] = []
    prd_ids = prd_requirement_ids(prd_dir)
    if not prd_ids:
        problems.append(f"no requirement IDs found in {prd_dir}")
    text = trace_file.read_text(encoding="utf-8")

    req_lines = section_lines(text, "Requirements")
    test_lines = section_lines(text, "Tests")
    if not req_lines:
        problems.append("trace has no '## Requirements' section")
    if not test_lines:
        problems.append("trace has no '## Tests' section")

    def collect(lines: list[str], pattern: re.Pattern[str]) -> dict[str, list[list[str]]]:
        rows: dict[str, list[list[str]]] = {}
        for line in lines:
            m = pattern.match(line)
            if m:
                rows.setdefault(m.group(1), []).append(split_cells(line))
        return rows

    req_rows = collect(req_lines, DEFINITION_ROW)
    test_rows = collect(test_lines, TEST_ROW)

    for rid in sorted(prd_ids - req_rows.keys()):
        problems.append(f"{rid}: in the PRD but missing from the trace")
    for rid in sorted(req_rows.keys() - prd_ids):
        problems.append(f"{rid}: in the trace but not defined in the PRD copies")
    for tid in TEST_IDS:
        if tid not in test_rows:
            problems.append(f"{tid}: missing from the trace")
    for tid in sorted(test_rows.keys() - set(TEST_IDS)):
        problems.append(f"{tid}: not a PRD test (only T01-T42 exist)")

    for rid, rows in {**req_rows, **test_rows}.items():
        if len(rows) > 1:
            problems.append(f"{rid}: listed {len(rows)} times (must be once)")
        for cells in rows:
            if len(cells) <= STATUS_COLUMN:
                problems.append(f"{rid}: row has {len(cells)} columns, expected 8")
                continue
            status = cells[STATUS_COLUMN]
            # Exact value, optionally followed by a note in brackets: "content ready (Phase 0)".
            base = status.split(" (", 1)[0].strip()
            if base not in ALLOWED_STATUS:
                problems.append(f"{rid}: unknown status '{status}'")
    return problems


def main(argv: list[str] | None = None) -> int:
    root = Path(__file__).resolve().parents[2]
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--prd", type=Path, default=root / "docs" / "prd")
    parser.add_argument("--trace", type=Path, default=root / "docs" / "requirements-trace.md")
    args = parser.parse_args(argv)
    problems = check(args.prd, args.trace)
    for p in problems:
        print(p)
    if problems:
        print(f"FAILED: {len(problems)} problem(s)")
        return 1
    print(f"OK: {len(prd_requirement_ids(args.prd))} requirement IDs and {len(TEST_IDS)} tests traced")
    return 0


if __name__ == "__main__":
    sys.exit(main())
