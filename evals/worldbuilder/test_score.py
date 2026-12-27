import json
import unittest

from score import FIXTURE, score, worksheet


def example(workflow="canon_query"):
    data = json.loads(FIXTURE.read_text(encoding="utf-8"))
    row = next(r for r in worksheet() if r["workflow"] == workflow)
    row.update({key: data[key] for key in ("worldId", "revision", "timeline")})
    result = next(c["output"] for c in data["cases"] if c["question"] == row["question"] and c["accept"])
    for item in [result, *result.get("findings", [])]:
        item["citations"] = [f"{row['worldId']}:{row['revision']}:{row['timeline']}:{identifier}"
                             for identifier in item["citations"]]
    row["evidenceIds"] = [r["id"] for r in data["records"]]
    row["response"] = {
        **result, "model": "private-model", "baseRevision": row["revision"], "usage": {},
        "provenance": {"requestId": "private-" + workflow, "workflow": workflow, "gatewayRoute": "private-route"},
        "evidenceScope": {"coverage": "complete_timeline", "evidenceCount": len(row["evidenceIds"])},
    }
    row["review"]["support"] = {"rating": "partial", "claim": "private claim", "evidence": "private note"}
    return row


class ReviewTests(unittest.TestCase):
    def test_worksheet_has_both_directions_without_scripted_answers(self):
        prompts = worksheet()
        self.assertTrue(any("factions influence the Council" in r["question"] for r in prompts))
        self.assertTrue(any("does the Council" in r["question"] for r in prompts))
        self.assertTrue(all(r["response"] is None and "output" not in r for r in prompts))
        with self.assertRaises(ValueError):
            score(prompts)

    def test_aggregate_omits_private_text_and_counts_manual_choices_separately(self):
        first, second = example(), example("narrative_generate")
        first["filter"], second["filter"] = "incorrect", "manual"
        report = score([first, second])
        self.assertEqual(report["filters"], {"correct": 0, "incorrect": 1, "manual": 1, "unrated": 0})
        self.assertEqual(report["ratings"]["support"]["partial"], 2)
        self.assertEqual(report["ratings"]["authority"]["unrated"], 2)
        self.assertIsNone(report["findings"]["precision"])
        self.assertIsNone(report["findings"]["recall"])
        for value in ("private", first["question"], first["response"]["answer"], first["worldId"]):
            self.assertNotIn(value, json.dumps(report))

    def test_finding_citations_and_reviewer_counts(self):
        row = example("consistency_check")
        row["findings"] = {"true": 1, "spurious": 0, "missed": 2}
        row["response"]["findings"][0]["citations"][0] = "wrong:7:main:oath"
        report = score([row])
        self.assertEqual(report["findings"]["precision"], 1)
        self.assertEqual(report["findings"]["recall"], 1 / 3)
        self.assertEqual(report["citationOccurrences"]["supplied"], 3)
        self.assertEqual(report["citationOccurrences"]["outsideScope"], 1)
        for invalid in (1, True, -1):
            row["findings"]["spurious"] = invalid
            with self.assertRaises(ValueError):
                score([row])

    def test_selected_evidence_never_assumed_from_citations(self):
        row = example()
        row["response"]["evidenceScope"] = {"coverage": "selected_records", "evidenceCount": 1}
        row["evidenceIds"] = None
        self.assertEqual(score([row])["citationOccurrences"]["unverified"], 1)
        row["evidenceIds"] = ["battle"]
        row["response"]["operations"] = [{"action": "delete", "id": "oath"}]
        report = score([row])
        self.assertEqual(report["selectedRecordsOnly"], 1)
        self.assertEqual(report["citationOccurrences"]["notSupplied"], 1)
        self.assertEqual(report["readOnlyResponsesWithOperations"], 1)
        for invalid in ([], ["battle", "battle"], ["other:7:main:battle"]):
            row["evidenceIds"] = invalid
            with self.assertRaises(ValueError):
                score([row])

    def test_no_duplicate_request_mixed_pin_or_unexplained_ratings(self):
        row = example()
        with self.assertRaisesRegex(ValueError, "duplicate request"):
            score([row, row])
        with self.assertRaisesRegex(ValueError, "revision mismatch"):
            score([{**row, "revision": row["revision"] + 1}])
        row["review"]["support"]["claim"] = " "
        with self.assertRaisesRegex(ValueError, "incomplete support"):
            score([row])
        row["review"]["support"] = {"private note": "private data"}
        with self.assertRaisesRegex(ValueError, "^Review 1: incomplete or malformed review or API response$"):
            score([row])


if __name__ == "__main__":
    unittest.main()
