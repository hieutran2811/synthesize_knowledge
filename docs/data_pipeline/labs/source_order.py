"""Reference ordering codec, not a production Debezium/Flink/JDBC adapter.

Profiles: function=(commit80, change80, serial64),
direct=(commit80, command32, change80, serial64). History and profile are
external scope, never silently ordered. Snapshot and missing metadata fail.
Run: python docs/data_pipeline/labs/source_order.py
"""

from dataclasses import dataclass
import random
import re
import unittest


LSN_PATTERN = re.compile(r"[0-9a-fA-F]{8}:[0-9a-fA-F]{8}:[0-9a-fA-F]{4}")


def parse_lsn(value: str) -> int:
    if not isinstance(value, str) or LSN_PATTERN.fullmatch(value) is None:
        raise ValueError("Expected fixed-width 8:8:4 hexadecimal LSN")
    return int(value.replace(":", ""), 16)


def format_lsn(value: int) -> str:
    bounded_int(value, 80, "LSN")
    text = f"{value:020X}"
    return f"{text[:8]}:{text[8:16]}:{text[16:]}"


def bounded_int(value: int, bits: int, field: str) -> None:
    if type(value) is not int or not 0 <= value < (1 << bits):
        raise ValueError(f"{field} must be a nonnegative integer in {bits} bits")


def decimal_metadata(value: object, bits: int, field: str) -> int:
    if isinstance(value, str) and re.fullmatch(r"[0-9]+", value):
        value = int(value)
    bounded_int(value, bits, field)
    return value


@dataclass(frozen=True)
class SourcePosition:
    history_id: str
    query_mode: str
    commit_lsn: int
    change_lsn: int
    serial: int
    command_id: int | None = None

    def __post_init__(self) -> None:
        if not isinstance(self.history_id, str) or not self.history_id.strip():
            raise ValueError("An explicit source history is required")
        if self.query_mode not in ("function", "direct"):
            raise ValueError("An explicit function/direct profile is required")
        bounded_int(self.commit_lsn, 80, "commit_lsn")
        bounded_int(self.change_lsn, 80, "change_lsn")
        bounded_int(self.serial, 63, "event_serial_no")
        if self.query_mode == "direct":
            bounded_int(self.command_id, 31, "command_id")
        elif self.command_id is not None:
            raise ValueError("Function profile must not silently discard command_id")

    @property
    def order_tuple(self) -> tuple[int, ...]:
        if self.query_mode == "direct":
            return (self.commit_lsn, self.command_id, self.change_lsn, self.serial)
        return (self.commit_lsn, self.change_lsn, self.serial)

    @property
    def packed(self) -> int:
        prefix = self.commit_lsn
        if self.query_mode == "direct":
            prefix = (prefix << 32) | self.command_id
        return (prefix << 144) | (self.change_lsn << 64) | self.serial

    def compare(self, other: "SourcePosition") -> int:
        if (self.history_id, self.query_mode) != (other.history_id, other.query_mode):
            raise ValueError("Cannot compare different source histories/profiles")
        return (self.order_tuple > other.order_tuple) - (self.order_tuple < other.order_tuple)

    @classmethod
    def unpack(cls, value: int, history_id: str, query_mode: str) -> "SourcePosition":
        if query_mode not in ("function", "direct"):
            raise ValueError("Unknown ordering profile")
        bounded_int(value, 224 if query_mode == "function" else 256, "packed")
        serial = value & ((1 << 64) - 1)
        change = (value >> 64) & ((1 << 80) - 1)
        prefix = value >> 144
        command = None
        if query_mode == "direct":
            command = prefix & ((1 << 32) - 1)
            prefix >>= 32
        return cls(history_id, query_mode, prefix, change, serial, command)


def from_stream_event(payload: dict, *, history_id: str, query_mode: str) -> SourcePosition:
    """Accept ONLY the documented teaching envelope, after converter decoding.

    A real direct-mode adapter must obtain the correct command_id metadata;
    this function deliberately fails if that field is absent. It does not
    infer histories, unwrap arbitrary SMT output, or normalize snapshots.
    """
    if not isinstance(payload, dict) or payload.get("op") not in ("c", "u", "d"):
        raise ValueError("Only streaming c/u/d teaching envelopes are supported")
    source = payload.get("source")
    if not isinstance(source, dict):
        raise ValueError("Missing source metadata")
    flag = source.get("snapshot")
    if not (flag is False or (isinstance(flag, str) and flag == "false")):
        raise ValueError("Snapshot or unknown snapshot status needs its own protocol")
    command = source.get("command_id")
    if query_mode == "direct":
        command = decimal_metadata(command, 31, "command_id")
    elif command is not None:
        raise ValueError("Unexpected command_id in function profile")
    return SourcePosition(
        history_id, query_mode,
        parse_lsn(source.get("commit_lsn")), parse_lsn(source.get("change_lsn")),
        decimal_metadata(source.get("event_serial_no"), 63, "event_serial_no"), command,
    )


def sample_payload() -> dict:
    return {
        "op": "u",
        "source": {
            "snapshot": False,
            "commit_lsn": "00000027:00000AC0:0007",
            "change_lsn": "00000027:00000AC0:0002",
            "event_serial_no": "2",
        },
    }


class SourceOrderTests(unittest.TestCase):
    def test_lsn_round_trip_at_boundaries(self) -> None:
        for value in (0, 1, (1 << 64), (1 << 80) - 1):
            self.assertEqual(parse_lsn(format_lsn(value)), value)

    def test_lsn_case_is_normalized(self) -> None:
        self.assertEqual(parse_lsn("000000ab:000000cd:00ef"),
                         parse_lsn("000000AB:000000CD:00EF"))

    def test_lsn_cannot_be_reduced_to_uint64(self) -> None:
        value = parse_lsn("00010000:00000000:0001")
        self.assertGreater(value, (1 << 64) - 1)

    def test_invalid_lsn_is_rejected(self) -> None:
        for value in (None, "1:2:3", " 00000001:00000000:0001", "ZZZZZZZZ:00000000:0000"):
            with self.subTest(value=value), self.assertRaises(ValueError):
                parse_lsn(value)

    def test_function_profile_round_trip(self) -> None:
        position = from_stream_event(sample_payload(), history_id="H", query_mode="function")
        self.assertEqual(SourcePosition.unpack(position.packed, "H", "function"), position)

    def test_direct_profile_round_trip(self) -> None:
        payload = sample_payload()
        payload["source"]["command_id"] = "17"
        position = from_stream_event(payload, history_id="H", query_mode="direct")
        self.assertEqual(SourcePosition.unpack(position.packed, "H", "direct"), position)

    def test_pack_preserves_lexicographic_order_in_both_profiles(self) -> None:
        rng = random.Random(71)
        for mode in ("function", "direct"):
            positions = [SourcePosition("H", mode, rng.getrandbits(80), rng.getrandbits(80),
                                        rng.getrandbits(63),
                                        rng.getrandbits(31) if mode == "direct" else None)
                         for _ in range(200)]
            self.assertEqual(sorted(positions, key=lambda x: x.order_tuple),
                             sorted(positions, key=lambda x: x.packed))

    def test_direct_command_precedes_change_lsn(self) -> None:
        first = SourcePosition("H", "direct", 9, 1000, 1, 1)
        second = SourcePosition("H", "direct", 9, 1, 1, 2)
        self.assertEqual(first.compare(second), -1)
        self.assertLess(first.packed, second.packed)

    def test_serial_breaks_equal_position_tie(self) -> None:
        first = SourcePosition("H", "function", 9, 8, 1)
        second = SourcePosition("H", "function", 9, 8, 2)
        self.assertEqual(first.compare(second), -1)

    def test_different_histories_are_not_ordered(self) -> None:
        with self.assertRaisesRegex(ValueError, "histories/profiles"):
            SourcePosition("H1", "function", 1, 1, 1).compare(
                SourcePosition("H2", "function", 2, 2, 1))

    def test_different_modes_are_not_ordered(self) -> None:
        with self.assertRaisesRegex(ValueError, "histories/profiles"):
            SourcePosition("H", "function", 1, 1, 1).compare(
                SourcePosition("H", "direct", 1, 1, 1, 1))

    def test_snapshot_is_not_silently_assigned_zero(self) -> None:
        for flag in (True, "true", "last", "incremental", None):
            payload = sample_payload()
            payload["source"]["snapshot"] = flag
            with self.subTest(flag=flag), self.assertRaises(ValueError):
                from_stream_event(payload, history_id="H", query_mode="function")

    def test_snapshot_read_operation_is_rejected(self) -> None:
        payload = sample_payload()
        payload["op"] = "r"
        with self.assertRaises(ValueError):
            from_stream_event(payload, history_id="H", query_mode="function")

    def test_missing_direct_command_fails_closed(self) -> None:
        with self.assertRaises(ValueError):
            from_stream_event(sample_payload(), history_id="H", query_mode="direct")

    def test_missing_serial_fails_closed(self) -> None:
        payload = sample_payload()
        del payload["source"]["event_serial_no"]
        with self.assertRaises(ValueError):
            from_stream_event(payload, history_id="H", query_mode="function")

    def test_overflow_negative_boolean_and_float_are_rejected(self) -> None:
        for serial in (-1, 1 << 63, True, 1.0, "-1", "1.0"):
            payload = sample_payload()
            payload["source"]["event_serial_no"] = serial
            with self.subTest(serial=serial), self.assertRaises(ValueError):
                from_stream_event(payload, history_id="H", query_mode="function")

    def test_full_profiles_fit_their_allocated_width(self) -> None:
        function = SourcePosition("H", "function", (1 << 80)-1, (1 << 80)-1, (1 << 63)-1)
        direct = SourcePosition("H", "direct", (1 << 80)-1, (1 << 80)-1, (1 << 63)-1, (1 << 31)-1)
        self.assertEqual(function.packed.bit_length(), 224)
        self.assertEqual(direct.packed.bit_length(), 256)

    def test_replay_keeps_the_same_position(self) -> None:
        first = from_stream_event(sample_payload(), history_id="H", query_mode="function")
        replay = from_stream_event(sample_payload(), history_id="H", query_mode="function")
        self.assertEqual(first, replay)
        self.assertEqual(first.packed, replay.packed)

    def test_unknown_operation_mode_and_tombstone_are_rejected(self) -> None:
        for payload in (None, {"op": "t"}, {"op": "truncate"}):
            with self.subTest(payload=payload), self.assertRaises(ValueError):
                from_stream_event(payload, history_id="H", query_mode="function")
        with self.assertRaises(ValueError):
            from_stream_event(sample_payload(), history_id="H", query_mode="unknown")

    def test_overwide_packed_value_is_rejected(self) -> None:
        with self.assertRaises(ValueError):
            SourcePosition.unpack(1 << 224, "H", "function")


if __name__ == "__main__":
    unittest.main(verbosity=2)
