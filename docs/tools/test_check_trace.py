"""Tests for check_trace.py. Run: python3 -m unittest discover -s docs/tools"""
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import check_trace  # noqa: E402

HEADER = "| ID | Short description | Priority | PRD phase | Build phase | Status | Implementation | Tests |\n|---|---|---|---|---|---|---|---|\n"


def test_rows(skip=None, extra=""):
    rows = "".join(
        f"| T{n:02d} | scenario | Launch gate | P1 | Task 1 | todo | | |\n"
        for n in range(1, 43)
        if f"T{n:02d}" != skip
    )
    return HEADER + rows + extra


def req_row(rid, status="todo"):
    return f"| {rid} | text | Must | P1 | 13 | {status} | | |\n"


class CheckTraceTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        self.prd = self.dir / "prd"
        self.prd.mkdir()
        (self.prd / "14-x.md").write_text(
            "| ID | Requirement | Priority | Phase |\n|---|---|---|---|\n"
            "| GL-01 | Header | Must | P1 |\n| GL-02 | Bar, see GL-01 | Must | P1 |\n",
            encoding="utf-8",
        )
        (self.prd / "17-y.md").write_text(
            "| ID | Requirement | Source | Priority |\n|---|---|---|---|\n| AD-01 | Products | Medusa | Must |\n"
            "Prose that mentions CO-99 is not a definition.\n",
            encoding="utf-8",
        )
        self.trace = self.dir / "trace.md"

    def tearDown(self):
        self.tmp.cleanup()

    def write(self, reqs, tests=None, tail=""):
        self.trace.write_text(
            "# Trace\n\n## Requirements\n\n" + HEADER + reqs + "\n## Tests T01-T42\n\n"
            + (tests if tests is not None else test_rows()) + tail,
            encoding="utf-8",
        )

    def run_check(self):
        return check_trace.check(self.prd, self.trace)

    def test_complete_trace_passes(self):
        self.write(req_row("GL-01") + req_row("GL-02") + req_row("AD-01"))
        self.assertEqual(self.run_check(), [])

    def test_missing_requirement(self):
        self.write(req_row("GL-01") + req_row("AD-01"))
        self.assertIn("GL-02: in the PRD but missing from the trace", self.run_check())

    def test_unknown_requirement(self):
        self.write(req_row("GL-01") + req_row("GL-02") + req_row("AD-01") + req_row("HM-77"))
        self.assertIn("HM-77: in the trace but not defined in the PRD copies", self.run_check())

    def test_prose_mention_is_not_a_definition(self):
        self.write(req_row("GL-01") + req_row("GL-02") + req_row("AD-01"))
        self.assertNotIn("CO-99", " ".join(self.run_check()))

    def test_duplicate_requirement(self):
        self.write(req_row("GL-01") + req_row("GL-01") + req_row("GL-02") + req_row("AD-01"))
        self.assertIn("GL-01: listed 2 times (must be once)", self.run_check())

    def test_missing_test(self):
        self.write(req_row("GL-01") + req_row("GL-02") + req_row("AD-01"), tests=test_rows(skip="T17"))
        self.assertIn("T17: missing from the trace", self.run_check())

    def test_test_outside_range(self):
        extra = "| T43 | nope | Launch gate | P1 | Task 1 | todo | | |\n"
        self.write(req_row("GL-01") + req_row("GL-02") + req_row("AD-01"), tests=test_rows(extra=extra))
        self.assertIn("T43: not a PRD test (only T01-T42 exist)", self.run_check())

    def test_bad_status(self):
        self.write(req_row("GL-01", status="finished") + req_row("GL-02") + req_row("AD-01"))
        self.assertIn("GL-01: unknown status 'finished'", self.run_check())

    def test_status_prefix_is_not_enough(self):
        self.write(req_row("GL-01", status="todone") + req_row("GL-02") + req_row("AD-01"))
        self.assertIn("GL-01: unknown status 'todone'", self.run_check())

    def test_empty_status(self):
        self.write(req_row("GL-01", status="") + req_row("GL-02") + req_row("AD-01"))
        self.assertIn("GL-01: unknown status ''", self.run_check())

    def test_status_with_note_is_allowed(self):
        self.write(req_row("GL-01", status="content ready (Phase 0)") + req_row("GL-02") + req_row("AD-01"))
        self.assertEqual(self.run_check(), [])

    def test_rows_in_other_sections_are_ignored(self):
        tail = "\n## Phase 0\n\n| GL-01 | older table | x | y |\n"
        self.write(req_row("GL-01") + req_row("GL-02") + req_row("AD-01"), tail=tail)
        self.assertEqual(self.run_check(), [])

    def test_short_row(self):
        self.write("| GL-01 | text | Must |\n" + req_row("GL-02") + req_row("AD-01"))
        self.assertIn("GL-01: row has 3 columns, expected 8", self.run_check())

    def test_missing_sections(self):
        self.trace.write_text("# Trace\n", encoding="utf-8")
        problems = self.run_check()
        self.assertIn("trace has no '## Requirements' section", problems)
        self.assertIn("trace has no '## Tests' section", problems)

    def test_main_exit_codes(self):
        self.write(req_row("GL-01") + req_row("GL-02") + req_row("AD-01"))
        self.assertEqual(check_trace.main(["--prd", str(self.prd), "--trace", str(self.trace)]), 0)
        self.write(req_row("GL-01"))
        self.assertEqual(check_trace.main(["--prd", str(self.prd), "--trace", str(self.trace)]), 1)


class RealRepoTest(unittest.TestCase):
    """The real trace must stay complete as the project grows."""

    def test_repository_trace_is_complete(self):
        root = Path(__file__).resolve().parents[2]
        problems = check_trace.check(root / "docs" / "prd", root / "docs" / "requirements-trace.md")
        self.assertEqual(problems, [])

    def test_repository_has_137_requirement_ids(self):
        root = Path(__file__).resolve().parents[2]
        self.assertEqual(len(check_trace.prd_requirement_ids(root / "docs" / "prd")), 137)


if __name__ == "__main__":
    unittest.main()
