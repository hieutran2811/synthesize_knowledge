"""Small cohort-based latency calculator, not a production probe.

The caller must supply a complete, explicitly scoped commit cohort and
correct commit/visibility timestamps. Missing events are never dropped.
Percentiles use nearest rank. Samples are synthetic in the unit tests.
Run tests: python docs/data_pipeline/labs/latency_report.py
Analyze JSONL: python .../latency_report.py --input cohort.jsonl --as-of-ms 15000
Each row: {"event_id":"...","commit_ms":0,"visible_ms":8000 or null}
"""

import argparse
import json
from math import ceil
from pathlib import Path
import sys
import unittest


def timestamp(value: object, field: str) -> int:
    if type(value) is not int or value < 0:
        raise ValueError(f"{field} must be a nonnegative integer in milliseconds")
    return value


def nearest_rank(values: list[int], percentile: int) -> int:
    if not values or not 0 < percentile <= 100:
        raise ValueError("Nonempty observations and percentile in (0,100] required")
    return sorted(values)[ceil(percentile * len(values) / 100) - 1]


def report(rows: list[dict], as_of_ms: int, deadline_ms: int = 10000) -> dict:
    timestamp(as_of_ms, "as_of_ms")
    if type(deadline_ms) is not int or deadline_ms <= 0:
        raise ValueError("deadline_ms must be a positive integer")
    if not rows:
        raise ValueError("An explicit nonempty commit cohort is required")
    ids = set()
    latencies = []
    pending = overdue_pending = visible_late = on_time = 0
    for row in rows:
        event_id = row.get("event_id")
        if not isinstance(event_id, str) or not event_id or event_id in ids:
            raise ValueError("Every cohort event needs a unique nonempty event_id")
        ids.add(event_id)
        commit = timestamp(row.get("commit_ms"), "commit_ms")
        if commit > as_of_ms:
            raise ValueError("Cohort contains a future commit")
        visible = row.get("visible_ms")
        if visible is None:
            pending += 1
            overdue_pending += as_of_ms - commit > deadline_ms
            continue
        visible = timestamp(visible, "visible_ms")
        if visible < commit or visible > as_of_ms:
            raise ValueError("Invalid visibility time or clock/observation contract")
        latency = visible - commit
        latencies.append(latency)
        visible_late += latency > deadline_ms
        on_time += latency <= deadline_ms
    complete = pending == 0
    percentiles = {f"p{p}_ms": nearest_rank(latencies, p) if complete else None
                   for p in (50, 95, 99)}
    status = "INCOMPLETE"
    if complete:
        status = "PASS" if percentiles["p95_ms"] <= deadline_ms else "FAIL"
    return {
        "cohort_count": len(rows), "visible_count": len(latencies),
        "pending_count": pending, "overdue_pending_count": overdue_pending,
        "visible_over_deadline_count": visible_late, "on_time_count": on_time,
        "on_time_fraction_of_cohort": on_time / len(rows),
        "known_over_deadline_fraction": (visible_late + overdue_pending) / len(rows),
        "deadline_ms": deadline_ms, "quantile_method": "nearest_rank",
        **percentiles, "status": status,
    }


class LatencyTests(unittest.TestCase):
    def test_p95_does_not_mean_all_events_meet_deadline(self) -> None:
        rows = [{"event_id": str(i), "commit_ms": 0,
                 "visible_ms": 8000 if i < 19 else 12000} for i in range(20)]
        result = report(rows, 15000)
        self.assertEqual(result["p95_ms"], 8000)
        self.assertEqual(result["p99_ms"], 12000)
        self.assertEqual(result["visible_over_deadline_count"], 1)
        self.assertEqual(result["status"], "PASS")

    def test_pending_events_are_not_removed_from_cohort(self) -> None:
        rows = [{"event_id": str(i), "commit_ms": 0,
                 "visible_ms": 8000 if i < 19 else None} for i in range(20)]
        result = report(rows, 15000)
        self.assertEqual(result["cohort_count"], 20)
        self.assertEqual(result["overdue_pending_count"], 1)
        self.assertIsNone(result["p95_ms"])
        self.assertEqual(result["status"], "INCOMPLETE")

    def test_p95_failure(self) -> None:
        result = report([{"event_id": "X", "commit_ms": 1000, "visible_ms": 12000}], 15000)
        self.assertEqual(result["p95_ms"], 11000)
        self.assertEqual(result["status"], "FAIL")

    def test_exactly_ten_seconds_is_on_time(self) -> None:
        result = report([{"event_id": "X", "commit_ms": 1000, "visible_ms": 11000}], 15000)
        self.assertEqual(result["on_time_count"], 1)
        self.assertEqual(result["status"], "PASS")

    def test_small_sample_uses_declared_rank_method(self) -> None:
        self.assertEqual(nearest_rank([1, 2, 3, 4, 5], 95), 5)

    def test_clock_inversion_is_rejected(self) -> None:
        with self.assertRaises(ValueError):
            report([{"event_id": "X", "commit_ms": 2000, "visible_ms": 1000}], 15000)

    def test_duplicate_event_identity_is_rejected(self) -> None:
        item = {"event_id": "X", "commit_ms": 0, "visible_ms": 1000}
        with self.assertRaises(ValueError):
            report([item, item], 15000)

    def test_empty_and_future_cohorts_are_rejected(self) -> None:
        with self.assertRaises(ValueError):
            report([], 15000)
        with self.assertRaises(ValueError):
            report([{"event_id": "X", "commit_ms": 16000, "visible_ms": None}], 15000)

    def test_unobserved_future_visibility_is_rejected(self) -> None:
        with self.assertRaises(ValueError):
            report([{"event_id": "X", "commit_ms": 0, "visible_ms": 20000}], 15000)


if __name__ == "__main__":
    if "--input" not in sys.argv:
        unittest.main(verbosity=2)
    else:
        parser = argparse.ArgumentParser(description=__doc__)
        parser.add_argument("--input", type=Path, required=True)
        parser.add_argument("--as-of-ms", type=int, required=True)
        args = parser.parse_args()
        records = [json.loads(line) for line in args.input.read_text(encoding="utf-8").splitlines()
                   if line.strip()]
        print(json.dumps(report(records, args.as_of_ms), indent=2))
