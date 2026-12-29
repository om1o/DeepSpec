import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from build import archive_parts, catalog_key, epa_parts, tesla_parts, write_catalog


class CatalogTests(unittest.TestCase):
    def test_reject_ambiguous_identifiers_and_placeholders(self):
        self.assertEqual(catalog_key("00123-A"), "00123A")
        self.assertEqual(catalog_key("124.0002.08"), "124.0002.08")
        for invalid in ["0", "000000", "N/A", "1234XX", "12345/98765",
                        "12345 56789", "12345, 56789", "55555 (Alt)", "TBD", "12345-"]:
            self.assertIsNone(catalog_key(invalid), invalid)

    def test_preserve_multiple_parts_but_collapse_repeated_certifications(self):
        def row(org, model, label, number, description=""):
            return ("family", "code", org, model, label, description, number)
        rows = [
            row("A", "V8", "Fuel Injector", "04627479AB"),
            row("A", "V8", "Fuel Injector", "04627479AB"),
            row("A", "V6", "Fuel Injector", "04627479AB"),
            row("A", "V6", "Other", "04627479AB", "Fuel pump"),
            row("B", "V8", "Fuel Injector", "04627479AB"),
            row("B", "V6", "Engine Software Calibration", "12345"),
            row("A", "V6", "Other", "54321", "Data File - ECM Eng Diagn"),
            row("A", "V8", "Warranty Registration", "123MY9"),
            row("B", "V6", "EPA Test Exempt label", "046123"),
            row("B", "V6", "EPA only FRENCH tekst", "046123"),
            row("B", "V6", "Visor Decal", "40DL001"),
            row("B", "V6", "Fuel pump", "00000"),
            row("A", "V6", "Fuel pump", "00000000AA"),
            row("A", "V6", "Fuel pump", "99999999"),
            row("A", "V6", "Fuel pump", "9999999"),
            row("A", "V6", "Fuel injector", "1234567"),
            row("", "V6", "Fuel pump", "12345"),
            row("A", "V8", "Fuel pump", 12345),
        ]
        parts = list(epa_parts(rows))
        self.assertEqual(len(parts), 3)
        self.assertEqual(parts[0]["number"], "04627479AB")
        self.assertEqual(parts[0]["ref"], "3")
        self.assertEqual(parts[0]["models"], 2)
        self.assertEqual(parts[1]["name"], "Fuel pump")
        self.assertEqual(parts[2]["company"], "B")

    def test_archive_requires_a_single_highway_filing_and_exact_cell(self):
        def family(year, company, code, category="On-highway HDDE"):
            return (year, company, code, "", "", category)

        def row(code, model="V8"):
            return [2011, code, "Engine code", model, "004981", None, None, None, None, None,
                    "Intake temp", "E-45021", "Fuel Rating", "FR92507", "EGR Valve", "09012"]

        families = [family(2011, "A", "F1"), family(2011, "A", "F1"), family(2010, "C", "F1"),
                    family(2011, "B", "F2", "Nonroad CI"), family(2011, "C", "F3"), family(2011, "D", "F3")]
        rows = [row("F2"), row("F3"), row("F4"), row("F1", None), row("F1"), row("F1", "V6"),
                row("F1", '"'), row("F1", "N/A")]
        for label in ("Fuel temp &", "RPM (crank", "Timing-", "Fuel Temp/"):
            rows.append([2011, "F1", "Code", "V12", *([None] * 6), label, "00088"])
        got = list(archive_parts("1996-2011", families, rows))
        self.assertEqual([(r["company"], r["number"], r["ref"], r["models"]) for r in got], [
            ("A", "004981", "1996-2011 E8", 2), ("A", "E-45021", "1996-2011 L8", 2),
            ("A", "09012", "1996-2011 P8", 2)])

    def test_newer_archive_uses_company_instead_of_year_and_never_fills_down(self):
        families = [("Ford", "2015", "F", "", "", "", "", "On-highway HDGE")]
        rows = [("Ford", "F", "1", "V8", None, "FR-15-66LM-ASSY"), (None, None, "1", "V8", None, "54321B"),
                ("Ford", "F", "1", "V8", None, "3WCAT"), ("Other", "F", "1", "V8", "12345B")]
        got = list(archive_parts("2012-2016", families, rows))
        self.assertEqual([(r["number"], r["ref"]) for r in got], [("FR-15-66LM-ASSY", "2012-2016 F5")])

    def test_keep_revision_and_source_but_omit_unlicensed_fields(self):
        part = dict(part_id="P-123", name={"en": "Front panel"}, fitment={"en": "Model 3"},
                    tesla_oe_numbers=["000111-S0-A", "000111-S0-B"], partslink="excluded")
        parts = list(tesla_parts([part]))
        self.assertEqual([p["number"] for p in parts], part["tesla_oe_numbers"])
        self.assertNotIn("excluded", str(parts))
        with TemporaryDirectory() as tmp:
            self.assertEqual(write_catalog(parts, Path(tmp))["numbers"], 2)
            with self.assertRaises(ValueError):
                write_catalog(parts * 2, Path(tmp))

    def test_filter_catalog_preserves_revisions_and_only_reuses_full_codes(self):
        from build import filter_parts
        supplier = dict(sku="DO-3530", category="Oil", dimensions_mm="OD 76.5 × ID 29 × H 110.5",
                        oe_numbers=["00123-456", "1#243567", "9999999"],
                        cross_references={"MANN-FILTER": ["HU 8007/1 z", "C 29 035/1-2"],
                                          "MAHLE": ["OX195", "OX195/1", "LA31"]},
                        applications_en=["Never infer fitment"], photo_url="https://example.org")
        parts = list(filter_parts([supplier]))
        self.assertEqual([(p["number"], p["company"]) for p in parts], [
            ("DO-3530", "HDASHER"), ("00123-456", "OE"), ("HU8007/1z", "MANN-FILTER"),
            ("OX195", "MAHLE"), ("OX195/1", "MAHLE")])
        self.assertEqual(parts[2]["context"], supplier["dimensions_mm"])
        self.assertEqual(parts[2]["ref"], supplier["sku"])
        self.assertNotIn("Never infer", str(parts))
        self.assertNotIn("https:", str(parts))
        self.assertEqual(catalog_key(parts[2]["number"]), "HU8007/1Z")
        self.assertIsNone(catalog_key("C29035/1-2"))
        self.assertEqual(list(epa_parts([("A", "B", "M", "Model", "Pump", "", "AB1234/2")])), [])
        with TemporaryDirectory() as tmp:
            self.assertEqual(write_catalog(parts, Path(tmp))["numbers"], 5)


if __name__ == "__main__":
    unittest.main()
