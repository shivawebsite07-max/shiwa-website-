#!/usr/bin/env python3
"""Check docs/later.md, the list of what was postponed to later tasks.

Rules:
- Every "TODO(Task N.M" in our code names a task of the Prompt Book, and its file is named in docs/later.md
  under that task. "TODO(Phase N" isn't accepted: a new chat only looks up its own task.
- Every task heading in docs/later.md exists in the Prompt Book.
- Every repository path in docs/later.md exists, so nobody follows a dead link.

A plain "TODO:" without a task (the starter's own notes) is ignored.

Usage: python3 docs/tools/check_later.py
Exit code 0 = all good, 1 = problems found (printed one per line). Standard library only.
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

BOOK = "docs/prompt-book/Shiva-Jewel-Build-Phases-and-Claude-Prompts.md"
LATER = "docs/later.md"
CODE_DIRS = ("apps", "packages", "scripts", "infra")
CODE_FILES = {".ts", ".tsx", ".js", ".mjs", ".cjs", ".sh", ".yml", ".yaml", ".css"}
SKIP_DIRS = {"node_modules", ".medusa", ".next", "dist", "coverage", ".turbo"}

TASK = r"(?:\d+|2A|2B)\.\d+"
TODO = re.compile(r"TODO\s*\(?\s*(?:(?P<phase>Phases?\b[^):]*)|Task (?P<task>" + TASK + r"))")
BOOK_TASK = re.compile(rf"^### Task ({TASK})\b", re.M)
HEADING = re.compile(r"^### (.+)$")
REPO_PATH = re.compile(r"`((?:apps|packages|scripts|infra|docs|content)/[^`\s*<>]+)`")


def code_todos(root: Path) -> list[tuple[str, int, str | None]]:
    """(file, line, task) of every TODO that names a task; task is None when it only names a phase."""
    found = []
    for top in CODE_DIRS:
        for path in sorted((root / top).rglob("*")):
            if path.suffix not in CODE_FILES or SKIP_DIRS & set(path.relative_to(root).parts) or not path.is_file():
                continue
            for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
                for m in TODO.finditer(line):
                    found.append((path.relative_to(root).as_posix(), number, m.group("task")))
    return found


def sections(text: str) -> dict[str, str]:
    """Text under each '### ' heading of the list."""
    out: dict[str, str] = {}
    current = None
    for line in text.splitlines():
        m = HEADING.match(line)
        if m:
            current = m.group(1).strip()
            out[current] = ""
        elif line.startswith("## "):
            current = None
        elif current is not None:
            out[current] += line + "\n"
    return out


def check(root: Path) -> list[str]:
    problems = []
    text = (root / LATER).read_text(encoding="utf-8")
    tasks = set(BOOK_TASK.findall((root / BOOK).read_text(encoding="utf-8")))
    parts = sections(text)

    for heading in parts:
        m = re.fullmatch(rf"Task ({TASK})", heading)
        if heading.startswith("Task") and (not m or m.group(1) not in tasks):
            problems.append(f"{LATER}: '{heading}' is not a task of the Prompt Book")
    for path in sorted(set(REPO_PATH.findall(text))):
        if not (root / path).exists():
            problems.append(f"{LATER}: {path} doesn't exist")
    for file, line, task in code_todos(root):
        if task is None:
            problems.append(f"{file}:{line}: name the task, for example TODO(Task 6.5), not only the phase")
        elif task not in tasks:
            problems.append(f"{file}:{line}: Task {task} is not in the Prompt Book")
        elif f"`{file}`" not in parts.get(f"Task {task}", ""):
            problems.append(f"{file}:{line}: not listed in {LATER} under Task {task}")
    return problems


def main() -> int:
    root = Path(__file__).resolve().parents[2]
    problems = check(root)
    for p in problems:
        print(p)
    if problems:
        print(f"FAILED: {len(problems)} problem(s)")
        return 1
    print(f"OK: {len(code_todos(root))} postponed notes in the code are listed in {LATER}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
