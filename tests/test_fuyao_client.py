"""Unit tests for scripts/fuyao_client.py using mocked httpx transports."""

from __future__ import annotations

import os
import sys
import unittest
from unittest import mock

import httpx

SCRIPTS_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "scripts"))
if SCRIPTS_DIR not in sys.path:
    sys.path.insert(0, SCRIPTS_DIR)

from fuyao_client import (  # noqa: E402
    FuyaoApiError,
    FuyaoClient,
    FuyaoDailyLimitError,
    FuyaoMissingKeyError,
    to_float_or_none,
)


def _mock_client(handler) -> httpx.Client:
    return httpx.Client(transport=httpx.MockTransport(handler))


class TestFuyaoClient(unittest.TestCase):
    def test_missing_key_raises(self) -> None:
        with mock.patch.dict(os.environ, {"HITHINK_FINANCE_API_KEY": ""}, clear=False):
            with self.assertRaises(FuyaoMissingKeyError):
                FuyaoClient()

    def test_success_envelope_preserves_none_and_sends_header(self) -> None:
        seen_headers: dict[str, str] = {}

        def handler(req: httpx.Request) -> httpx.Response:
            seen_headers["x-api-key"] = req.headers.get("X-api-key", "")
            return httpx.Response(
                200,
                json={
                    "code": 0,
                    "message": "ok",
                    "request_id": "req-1",
                    "data": {"seal_rate": None, "limit_up_stock_count": 42},
                },
            )

        client = FuyaoClient(
            api_key="test-fake-key-abc",
            min_interval_sec=0.0,
            client=_mock_client(handler),
            sleep_fn=lambda _: None,
        )
        data = client.limit_up_statistics()
        self.assertEqual(seen_headers["x-api-key"], "test-fake-key-abc")
        self.assertIsNone(data["seal_rate"])
        self.assertEqual(data["limit_up_stock_count"], 42)
        self.assertNotIn("test-fake-key-abc", repr(client))
        self.assertEqual(client.request_count, 1)

    def test_rate_limited_retries_and_succeeds(self) -> None:
        calls = {"n": 0}
        sleeps: list[float] = []

        def handler(_: httpx.Request) -> httpx.Response:
            calls["n"] += 1
            if calls["n"] == 1:
                return httpx.Response(
                    429,
                    json={"code": 4001, "message": "rate_limited: too fast"},
                )
            return httpx.Response(200, json={"code": 0, "message": "ok", "data": {"items": [1]}})

        client = FuyaoClient(
            api_key="test-fake-key-xyz",
            min_interval_sec=0.0,
            max_retries=2,
            client=_mock_client(handler),
            sleep_fn=sleeps.append,
        )
        data = client.hot_stock_list()
        self.assertEqual(data, {"items": [1]})
        self.assertEqual(calls["n"], 2)
        self.assertEqual(len(sleeps), 1)
        self.assertFalse(client.daily_limited)

    def test_daily_limited_trips_circuit_breaker_immediately(self) -> None:
        calls = {"n": 0}

        def handler(_: httpx.Request) -> httpx.Response:
            calls["n"] += 1
            return httpx.Response(
                429,
                json={"code": 4001, "message": "daily_limited: quota exhausted"},
            )

        client = FuyaoClient(
            api_key="test-fake-key-999",
            min_interval_sec=0.0,
            max_retries=3,
            client=_mock_client(handler),
            sleep_fn=lambda _: None,
        )
        with self.assertRaises(FuyaoDailyLimitError):
            client.limit_up_statistics()
        self.assertTrue(client.daily_limited)
        self.assertEqual(calls["n"], 1)

        # Second call fails fast without hitting transport
        with self.assertRaises(FuyaoDailyLimitError):
            client.hot_stock_list()
        self.assertEqual(calls["n"], 1)

    def test_nonzero_business_code_raises_sanitized_api_error(self) -> None:
        def handler(_: httpx.Request) -> httpx.Response:
            return httpx.Response(
                200,
                json={"code": 5002, "message": "bad key secret-token-123"},
            )

        client = FuyaoClient(
            api_key="secret-token-123",
            min_interval_sec=0.0,
            client=_mock_client(handler),
            sleep_fn=lambda _: None,
        )
        with self.assertRaises(FuyaoApiError) as ctx:
            client.fund_portfolio_holdings("510300.SH")
        self.assertNotIn("secret-token-123", str(ctx.exception))
        self.assertIn("[REDACTED]", str(ctx.exception))

    def test_pacing_calls_sleep(self) -> None:
        sleeps: list[float] = []
        now = {"t": 100.0}

        def clock() -> float:
            return now["t"]

        def handler(_: httpx.Request) -> httpx.Response:
            return httpx.Response(200, json={"code": 0, "data": {}})

        client = FuyaoClient(
            api_key="test-pace",
            min_interval_sec=0.25,
            client=_mock_client(handler),
            sleep_fn=sleeps.append,
            clock_fn=clock,
        )
        client.limit_up_statistics()
        now["t"] = 100.10
        client.hot_stock_list()
        self.assertEqual(len(sleeps), 1)
        self.assertAlmostEqual(sleeps[0], 0.15, places=3)

    def test_numeric_helpers_preserve_none(self) -> None:
        self.assertIsNone(to_float_or_none(None))
        self.assertIsNone(to_float_or_none("--"))
        self.assertIsNone(to_float_or_none(""))
        self.assertAlmostEqual(to_float_or_none("12.5%"), 12.5)
        self.assertAlmostEqual(to_float_or_none("1,234.5"), 1234.5)


if __name__ == "__main__":
    unittest.main()
