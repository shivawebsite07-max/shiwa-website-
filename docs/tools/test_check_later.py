"""Tests for check_later.py. Run: python3 -m unittest discover -s docs/tools"""
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import check_later  # noqa: E402

LISTED = "# Left for later\n\n## 3 · By task\n\n### Task 6.4\n- Give the coupon back (`apps/backend/src/a.ts`).\n\n### Task 6.5\n- Status.\n"


class CheckLaterTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.write(check_later.BOOK, "### Task 6.4 · Holds\n### Task 6.5 · Confirm\n### Task 2B.1 · Server\n")
        self.write(check_later.LATER, LISTED)
        self.write("apps/backend/src/a.ts", "// TODO(Task 6.4): call this\n")

    def tearDown(self):
        self.tmp.cleanup()

    def write(self, name, text):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")

    def problems(self):
        return "\n".join(check_later.check(self.root))

    def test_listed_note_is_fine(self):
        self.assertEqual(self.problems(), "")

    def test_note_missing_from_the_list(self):
        self.write("apps/backend/src/b.ts", "x\n/* TODO(Task 6.5): more */\n")
        self.assertIn("apps/backend/src/b.ts:2: not listed", self.problems())

    def test_note_listed_under_another_task(self):
        self.write("apps/backend/src/a.ts", "// TODO(Task 6.5): call this\n")
        self.assertIn("not listed in docs/later.md under Task 6.5", self.problems())

    def test_two_notes_on_one_line_are_both_checked(self):
        self.write("apps/backend/src/a.ts", "// TODO(Task 6.4): one. TODO(Task 6.5): two\n")
        self.assertIn("under Task 6.5", self.problems())

    def test_only_a_phase_is_refused(self):
        for note in ("TODO(Phase 6): x", "TODO(Phases 7, 8): x", "(TODO Phase 6)"):
            self.write("apps/backend/src/a.ts", f"// {note}\n")
            self.assertIn("name the task", self.problems())

    def test_unknown_task_in_code_and_list(self):
        self.write("apps/backend/src/a.ts", "// TODO(Task 6.9): x\n")
        self.write(check_later.LATER, LISTED + "\n### Task 99.1\n- x\n")
        self.assertIn("Task 6.9 is not in the Prompt Book", self.problems())
        self.assertIn("'Task 99.1' is not a task", self.problems())

    def test_dead_path(self):
        self.write(check_later.LATER, LISTED + "- See `docs/gone.md`.\n")
        self.assertIn("docs/gone.md doesn't exist", self.problems())

    def test_starter_notes_and_packages_are_ignored(self):
        self.write("apps/storefront/src/c.ts", "// TODO: starter note\n")
        self.write("apps/backend/node_modules/x/d.ts", "// TODO(Task 6.5): not ours\n")
        self.assertEqual(self.problems(), "")

    def test_the_real_repository(self):
        self.assertEqual(check_later.check(Path(__file__).resolve().parents[2]), [])


if __name__ == "__main__":
    unittest.main()
