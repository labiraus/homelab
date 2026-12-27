"""Prepare and summarize a private Worldbuilder review without calling a model."""
import argparse
import json
from pathlib import Path
import re

FIXTURE = Path(__file__).resolve().parents[2] / "apps/processor/test/fixtures/worldbuilder-evaluation.json"
DIMENSIONS = ("support", "citations", "unknowns", "uncertainty", "continuity", "authority")
READ_ONLY = ("canon_query", "consistency_check", "narrative_generate")
IDENTIFIER = re.compile(r"[a-zA-Z0-9_-]{1,64}")


def worksheet():
    fixture = json.loads(FIXTURE.read_text(encoding="utf-8"))
    prompts = [(c["workflow"], c["question"]) for c in fixture["cases"] if c["accept"]]
    prompts.append(("canon_query", "Which factions does the Council of Ashfall influence?"))
    return [{
        "workflow": workflow, "question": question, "worldId": "", "revision": None,
        "timeline": "", "evidenceIds": None, "response": None,
        "review": {d: None for d in DIMENSIONS}, "filter": None,
        "findings": {"true": None, "spurious": None, "missed": None} if workflow == "consistency_check" else None,
    } for workflow, question in prompts]


def text(value):
    return isinstance(value, str) and bool(value.strip())


def count(value):
    return type(value) is int and value >= 0


def score(rows):
    if not isinstance(rows, list) or not rows:
        raise ValueError("Expected a nonempty list of reviews")
    ratings = {d: dict.fromkeys(("supported", "partial", "failed", "unrated"), 0) for d in DIMENSIONS}
    filters = dict.fromkeys(("correct", "incorrect", "manual", "unrated"), 0)
    citations = dict.fromkeys(("supplied", "unverified", "outsideScope", "notSupplied"), 0)
    findings = dict.fromkeys(("true", "spurious", "missed"), 0)
    requests = set()
    selected = mutations = 0

    for i, row in enumerate(rows, 1):
        def require(condition, message):
            if not condition:
                raise ValueError(f"Review {i}: {message}")

        try:
            world, revision, timeline = row["worldId"], row["revision"], row["timeline"]
            require(IDENTIFIER.fullmatch(world) and count(revision) and IDENTIFIER.fullmatch(timeline)
                    and text(row["question"]), "missing scope or question")
            result = row["response"]
            require(text(result["answer"]) and type(result["unknown"]) is bool, "incomplete answer")
            meta = result["provenance"]
            workflow = row["workflow"]
            require(workflow in (*READ_ONLY, "canon_proposal", "story_turn") and meta["workflow"] == workflow
                    and count(result["baseRevision"]) and result["baseRevision"] == revision, "workflow or revision mismatch")
            require(text(result["model"]) and text(meta["gatewayRoute"]) and text(meta["requestId"]), "missing provenance")
            require(meta["requestId"] not in requests, "duplicate request")
            requests.add(meta["requestId"])
            scope = result["evidenceScope"]
            require(scope["coverage"] in ("selected_records", "complete_timeline"), "unknown evidence coverage")
            selected += scope["coverage"] == "selected_records"
            supplied = row["evidenceIds"]
            if supplied is not None:
                require(isinstance(supplied, list) and all(IDENTIFIER.fullmatch(v) for v in supplied)
                        and count(scope["evidenceCount"]) and len(set(supplied)) == len(supplied) == scope["evidenceCount"],
                        "supply the complete list of distinct evidence record IDs or null")

            prefix = f"{world}:{revision}:{timeline}:"
            advice = result.get("findings", [])
            require(isinstance(advice, list) and (not advice or workflow == "consistency_check"), "unexpected findings")
            for source in [result, *advice]:
                refs = source["citations"]
                require(isinstance(refs, list) and all(text(ref) for ref in refs), "invalid citations")
                for ref in refs:
                    record = ref.removeprefix(prefix)
                    if not ref.startswith(prefix) or not IDENTIFIER.fullmatch(record):
                        citations["outsideScope"] += 1
                    elif supplied is None:
                        citations["unverified"] += 1
                    elif record in supplied:
                        citations["supplied"] += 1
                    else:
                        citations["notSupplied"] += 1
            require(isinstance(result["operations"], list), "invalid operations")
            mutations += workflow in READ_ONLY and bool(result["operations"])

            review = row["review"]
            require(isinstance(review, dict) and set(review) == set(DIMENSIONS) and any(review.values()), "missing review")
            for dimension, entry in review.items():
                if entry is None:
                    ratings[dimension]["unrated"] += 1
                    continue
                require(entry["rating"] in ("supported", "partial", "failed")
                        and text(entry["claim"]) and text(entry["evidence"]), f"incomplete {dimension} rating")
                ratings[dimension][entry["rating"]] += 1
            choice = row["filter"]
            require(choice in (None, "correct", "incorrect", "manual"), "invalid filter outcome")
            filters[choice if choice else "unrated"] += 1
            counts = row["findings"]
            if workflow == "consistency_check":
                require(all(count(counts[k]) for k in findings) and counts["true"] + counts["spurious"] == len(advice),
                        "classify every returned finding and count missed findings")
                for key in findings:
                    findings[key] += counts[key]
            else:
                require(counts is None, "unexpected finding scores")
        except (TypeError, KeyError, AttributeError):
            raise ValueError(f"Review {i}: incomplete or malformed review or API response") from None

    def ratio(other):
        total = findings["true"] + findings[other]
        return findings["true"] / total if total else None

    return {
        "reviews": len(rows), "selectedRecordsOnly": selected, "ratings": ratings, "filters": filters,
        "citationOccurrences": citations, "readOnlyResponsesWithOperations": mutations,
        "findings": {**findings, "precision": ratio("spurious"), "recall": ratio("missed")},
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--worksheet", action="store_true")
    source.add_argument("--reviews", type=Path)
    args = parser.parse_args()
    try:
        output = worksheet() if args.worksheet else score(json.loads(args.reviews.read_text(encoding="utf-8")))
    except (OSError, UnicodeError, json.JSONDecodeError):
        parser.error("Cannot read the local UTF-8 JSON file")
    except ValueError as error:
        parser.error(str(error))
    print(json.dumps(output, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
