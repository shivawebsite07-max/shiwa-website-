"""Tests for validate_catalogue.py (stdlib unittest; run: python3 -m unittest discover -s catalogue/tools)."""

import csv
import io
import os
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stdout

sys.path.insert(0, os.path.dirname(__file__))
import validate_catalogue as vc

HERE = os.path.dirname(os.path.abspath(__file__))
CATALOGUE = os.path.dirname(HERE)
SCRIPT = os.path.join(HERE, "validate_catalogue.py")
TEMPLATE = os.path.join(CATALOGUE, "product-template.csv")
DUMMY = os.path.join(CATALOGUE, "sample", "products-dummy.csv")
IMAGES = os.path.join(CATALOGUE, "sample", "images")


def load(path):
    with open(path, newline="", encoding="utf-8-sig") as fh:
        return list(csv.DictReader(fh))


def check(row, image_dir=None):
    return vc.check_row(2, row, image_dir, set(), set())


class SampleFiles(unittest.TestCase):
    def run_script(self, *args):
        return subprocess.run(
            [sys.executable, SCRIPT, *args], capture_output=True, text=True, check=False
        )

    def test_dummy_sheet_has_no_errors(self):
        r = self.run_script(DUMMY, "--images", IMAGES)
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertIn("20 rows checked: 0 errors", r.stdout)

    def test_template_examples_have_no_errors(self):
        r = self.run_script(TEMPLATE, "--images", IMAGES)
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertIn("3 rows checked: 0 errors", r.stdout)

    def test_dummy_codes_are_in_dummy_range(self):
        for row in load(DUMMY):
            self.assertGreaterEqual(int(row["product_code"][-4:]), 9001)

    def test_missing_images_flag_is_an_error_not_a_crash(self):
        r = self.run_script(DUMMY, "--images")
        self.assertEqual(r.returncode, 2)
        self.assertIn("--images needs a folder", r.stdout)

    def test_short_row_is_reported_not_a_crash(self):
        rows = load(TEMPLATE)
        with tempfile.NamedTemporaryFile(
            "w", suffix=".csv", delete=False, newline=""
        ) as fh:
            w = csv.writer(fh)
            w.writerow(vc.COLUMNS)
            w.writerow([rows[0][c] for c in vc.COLUMNS][:10])
        try:
            r = self.run_script(fh.name)
            self.assertEqual(r.returncode, 1)
            self.assertIn("wrong number of cells", r.stdout)
        finally:
            os.unlink(fh.name)


class Rules(unittest.TestCase):
    def setUp(self):
        rows = load(TEMPLATE)
        self.necklace, self.kada, self.earring = rows[0], rows[1], rows[2]

    def assertError(self, row, fragment):
        errs, _ = check(dict(row))
        self.assertTrue(
            any(fragment in e for e in errs), f"expected '{fragment}' in {errs}"
        )

    def test_valid_rows_pass(self):
        for row in (self.necklace, self.kada, self.earring):
            errs, _ = check(row)
            self.assertEqual(errs, [], row["product_code"])

    def test_bad_code_format(self):
        self.assertError(
            {**self.necklace, "product_code": "SJ-N-1"}, "doesn't match SJ-XX-0000"
        )

    def test_code_prefix_must_match_subcategory(self):
        self.assertError(
            {**self.earring, "product_code": "SJ-NS-9015"}, "expected SJ-ER"
        )

    def test_selling_price_above_mrp(self):
        self.assertError(
            {**self.necklace, "selling_price_inr": "5000", "mrp_inr": "4999"},
            "≤ mrp_inr",
        )

    def test_price_with_rupee_sign_or_commas(self):
        self.assertError({**self.necklace, "mrp_inr": "₹4,999"}, "whole rupees")

    def test_earrings_never_returnable(self):
        self.assertError(
            {**self.earring, "returnable": "Y"}, "earrings must be returnable = N"
        )

    def test_made_to_order_never_returnable(self):
        self.assertError({**self.necklace, "made_to_order_days": "10"}, "made-to-order")

    def test_real_metal_blocked(self):
        self.assertError({**self.necklace, "real_metal": "Y"}, "real_metal = Y")

    def test_banned_real_metal_words(self):
        for phrase in [
            "Pure gold set",
            "916 hallmark",
            "925 sterling",
            "BIS marked",
            "22K finish",
        ]:
            with self.subTest(phrase=phrase):
                self.assertError({**self.necklace, "description": phrase}, "PD-07")
        for column, text in [
            ("base_metal", "925 silver"),
            ("base_metal", "Silver"),
            ("closure", "Sterling hook"),
            ("care_notes", "Hallmarked. Keep dry."),
        ]:
            with self.subTest(column=column, text=text):
                self.assertError({**self.necklace, column: text}, "PD-07")

    def test_names_of_metals_that_are_no_claim(self):
        for metal in ["German silver", "Silver plated copper", "Brass alloy"]:
            with self.subTest(metal=metal):
                errs, _ = check({**self.necklace, "base_metal": metal})
                self.assertEqual([e for e in errs if "PD-07" in e], [])

    def test_bare_gold_is_a_warning(self):
        _, warns = check({**self.necklace, "description": "Looks like gold."})
        self.assertTrue(any("without 'plated'" in w for w in warns), warns)

    def test_gold_plated_is_fine(self):
        _, warns = check(
            {**self.necklace, "description": "Gold-plated brass with kundan."}
        )
        self.assertFalse(any("PD-07" in w for w in warns), warns)

    def test_stock_must_cover_every_size(self):
        self.assertError({**self.kada, "stock_qty": "2.4:2|2.6:3"}, "size:qty")

    def test_stock_single_number_for_many_sizes(self):
        self.assertError({**self.kada, "stock_qty": "5"}, "size:qty")

    def test_stock_duplicate_size(self):
        self.assertError(
            {**self.kada, "stock_qty": "2.4:2|2.6:3|2.8:1|2.6:99"}, "size:qty"
        )

    def test_stock_negative(self):
        self.assertError({**self.necklace, "stock_qty": "-1"}, "whole number")

    def test_weight_not_finite(self):
        for bad in ["inf", "nan", "0", "-2", "12.25", "abc"]:
            with self.subTest(weight=bad):
                self.assertError({**self.necklace, "weight_g": bad}, "weight_g")

    def test_seo_lengths(self):
        self.assertError({**self.necklace, "seo_title": "x" * 61}, "seo_title")
        self.assertError(
            {**self.necklace, "seo_description": "x" * 161}, "seo_description"
        )

    def test_image_names_must_follow_code(self):
        self.assertError(
            {**self.necklace, "image_files": "photo1.jpg"}, "must be named"
        )

    def test_image_file_must_exist(self):
        errs, _ = check({**self.necklace, "image_files": "SJ-NS-9001_09.jpg"}, IMAGES)
        self.assertTrue(any("not found" in e for e in errs), errs)

    def test_video_must_be_youtube(self):
        self.assertError(
            {**self.necklace, "video_url": "https://evil.example/v"}, "YouTube"
        )

    def test_name_without_phone_or_hashtag(self):
        self.assertError({**self.necklace, "name": "Set call 9876543210"}, "phone")
        self.assertError({**self.necklace, "name": "Set #bridal"}, "hashtags")

    def test_unknown_filter_value(self):
        self.assertError({**self.necklace, "colour": "Purple"}, "colour value 'Purple'")

    def test_duplicate_code_and_handle_in_one_sheet(self):
        codes, handles = set(), set()
        vc.check_row(2, dict(self.necklace), None, codes, handles)
        errs, _ = vc.check_row(3, dict(self.necklace), None, codes, handles)
        self.assertTrue(any("used twice" in e for e in errs), errs)

    def test_header_mismatch_stops(self):
        with tempfile.NamedTemporaryFile("w", suffix=".csv", delete=False) as fh:
            fh.write("product_code,name\nSJ-NS-0001,x\n")
        try:
            sys.argv = ["x", fh.name]
            out = io.StringIO()
            with redirect_stdout(out), self.assertRaises(SystemExit) as cm:
                vc.main()
            self.assertEqual(cm.exception.code, 1)
            self.assertIn("ERROR header", out.getvalue())
        finally:
            os.unlink(fh.name)


if __name__ == "__main__":
    unittest.main()
