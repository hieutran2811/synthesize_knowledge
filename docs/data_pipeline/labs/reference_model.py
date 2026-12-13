"""Offline teaching model for a NORMALIZED latest-state contract.

No Kafka, Flink, SQL Server, JDBC or ClickHouse integration is exercised.
Versions are supplied toy ordinals, NOT a SQL Server LSN conversion.
Retained delete markers and deterministic, conflict-free source ordering are
preconditions. Equal-version conflicts and mixed source histories fail closed.
Run: python docs/data_pipeline/labs/reference_model.py
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from decimal import Decimal
import random
import unittest


@dataclass(frozen=True)
class Event:
    row_key: str
    version: int
    tenant: str
    amount: Decimal
    deleted: bool = False
    source_id: str = "sqlserver-2022"
    database: str = "Sales"
    schema: str = "dbo"
    table: str = "Orders"
    history: str = "history-A"

    def __post_init__(self) -> None:
        if self.version < 1:
            raise ValueError("Version must be a positive normalized ordinal")
        if not isinstance(self.amount, Decimal) or not self.amount.is_finite():
            raise ValueError("Amount must be an exact, finite Decimal")

    @property
    def entity(self) -> tuple[str, ...]:
        return (self.source_id, self.database, self.schema, self.table, self.row_key)


def event(key: str, version: int, tenant: str = "", amount: str = "0.00",
          deleted: bool = False) -> Event:
    return Event(key, version, tenant, Decimal(amount), deleted)


class LatestState:
    """Contract oracle with retained tombstone state, not an engine emulator."""

    def __init__(self) -> None:
        self.rows: dict[tuple[str, ...], Event] = {}
        self.histories: dict[tuple[str, str], str] = {}
        # Keep historical payload evidence in this small offline oracle as well.
        # A production implementation needs an explicit retention/audit policy.
        self.seen: dict[tuple[tuple[str, ...], int], Event] = {}

    def apply(self, item: Event) -> None:
        scope = (item.source_id, item.database)
        previous_history = self.histories.get(scope)
        if previous_history is not None and previous_history != item.history:
            raise ValueError("Mixed source histories require an explicit rebuild/cutover")
        identity = (item.entity, item.version)
        seen = self.seen.get(identity)
        if seen is not None and item != seen:
            raise ValueError("Equal source version has conflicting payload")
        previous = self.rows.get(item.entity)
        self.histories[scope] = item.history
        self.seen[identity] = item
        if previous is None or item.version > previous.version:
            self.rows[item.entity] = item

    def visible(self) -> dict[tuple[str, ...], Event]:
        return {key: item for key, item in self.rows.items() if not item.deleted}

    def totals(self) -> dict[str, Decimal]:
        totals: dict[str, Decimal] = {}
        for item in self.visible().values():
            totals[item.tenant] = totals.get(item.tenant, Decimal("0.00")) + item.amount
        return totals


def reduce_events(items: list[Event]) -> LatestState:
    result = LatestState()
    for item in items:
        result.apply(item)
    return result


def fixture() -> list[Event]:
    return [
        event("7", 1, "A", "100.00"),
        event("7", 2, "A", "120.00"),
        event("8", 1, "A", "80.00"),
        event("7", 3, "B", "150.00"),
        event("8", 2, deleted=True),
        event("7", 4, deleted=True),
        event("7", 5, "B", "90.00"),
    ]


class ContractTests(unittest.TestCase):
    def test_each_business_transition_has_expected_group_totals(self) -> None:
        expected = [
            {"A": Decimal("100")}, {"A": Decimal("120")},
            {"A": Decimal("200")}, {"A": Decimal("80"), "B": Decimal("150")},
            {"B": Decimal("150")}, {}, {"B": Decimal("90")},
        ]
        model = LatestState()
        for item, totals in zip(fixture(), expected):
            model.apply(item)
            self.assertEqual(model.totals(), totals)

    def test_replay_does_not_add_business_contributions(self) -> None:
        items = fixture()
        model = reduce_events(items + items + items)
        self.assertEqual(model.totals(), {"B": Decimal("90")})
        self.assertEqual(len(model.visible()), 1)

    def test_reordering_and_duplicates_converge_under_contract(self) -> None:
        expected = reduce_events(fixture()).rows
        for seed in range(25):
            items = fixture() * 3
            random.Random(seed).shuffle(items)
            with self.subTest(seed=seed):
                self.assertEqual(reduce_events(items).rows, expected)

    def test_stale_update_cannot_resurrect_retained_delete(self) -> None:
        model = reduce_events([event("7", 4, deleted=True), event("7", 2, "A", "120")])
        self.assertEqual(model.visible(), {})
        self.assertTrue(model.rows[event("7", 4, deleted=True).entity].deleted)

    def test_newer_recreate_can_follow_delete(self) -> None:
        model = reduce_events([event("7", 4, deleted=True), event("7", 5, "B", "90")])
        self.assertEqual(model.totals(), {"B": Decimal("90")})

    def test_equal_version_conflict_is_reported(self) -> None:
        model = reduce_events([event("7", 2, "A", "120")])
        with self.assertRaisesRegex(ValueError, "conflicting payload"):
            model.apply(event("7", 2, "A", "999"))

    def test_entity_namespace_separates_tables_and_databases(self) -> None:
        base = event("7", 1, "A", "10")
        model = reduce_events([base, replace(base, table="Refunds"),
                               replace(base, database="OtherSales")])
        self.assertEqual(len(model.visible()), 3)
        self.assertEqual(model.totals(), {"A": Decimal("30")})

    def test_historical_equal_version_conflict_is_reported(self) -> None:
        model = reduce_events([event("7", 1, "A", "100"), event("7", 2, "A", "120")])
        with self.assertRaisesRegex(ValueError, "conflicting payload"):
            model.apply(event("7", 1, "A", "999"))

    def test_mixed_history_fails_instead_of_guessing_order(self) -> None:
        base = event("7", 10, "A", "120")
        model = reduce_events([base])
        with self.assertRaisesRegex(ValueError, "Mixed source histories"):
            model.apply(replace(base, history="restored-history", version=1))

    def test_decimal_amounts_remain_exact(self) -> None:
        model = reduce_events([event("1", 1, "A", "1.10"), event("2", 1, "A", "2.20")])
        self.assertEqual(model.totals()["A"], Decimal("3.30"))

    def test_external_append_survives_checkpoint_rollback(self) -> None:
        items = fixture()[:3]
        checkpoint_index = 1  # Only the first input was covered by checkpoint C.
        external_rows = list(items)  # Sink side effects happened before job failure.
        external_rows.extend(items[checkpoint_index:])  # Replay after restore C.
        self.assertEqual(len(external_rows), 5)
        self.assertEqual(reduce_events(external_rows).totals(), {"A": Decimal("200")})
        self.assertEqual(sum(x.amount for x in external_rows), Decimal("500"))

    def test_processing_time_version_is_a_counterexample(self) -> None:
        newest = event("7", 20, "A", "120")
        old_replay_with_new_arrival_version = event("7", 21, "A", "100")
        broken = reduce_events([newest, old_replay_with_new_arrival_version])
        self.assertEqual(broken.totals(), {"A": Decimal("100")})
        self.assertNotEqual(broken.totals(), {"A": Decimal("120")})

    def test_filtering_delete_before_latest_is_a_counterexample(self) -> None:
        items = [event("7", 1, "A", "100"), event("7", 2, deleted=True)]
        correct = reduce_events(items)
        broken = reduce_events([item for item in items if not item.deleted])
        self.assertEqual(correct.visible(), {})
        self.assertEqual(broken.totals(), {"A": Decimal("100")})

    def test_summing_payloads_is_not_latest_state_aggregation(self) -> None:
        items = fixture()[:3]
        self.assertEqual(sum(item.amount for item in items), Decimal("300"))
        self.assertEqual(reduce_events(items).totals(), {"A": Decimal("200")})

    def test_deleting_fence_before_old_replay_resurrects_data(self) -> None:
        model = reduce_events([event("7", 4, deleted=True)])
        model.rows.clear()  # Deliberately unsafe cleanup in this counterexample.
        model.apply(event("7", 2, "A", "120"))
        self.assertEqual(model.totals(), {"A": Decimal("120")})


if __name__ == "__main__":
    unittest.main(verbosity=2)
