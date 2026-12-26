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

    def test_rejects_absolute_and_scheme_relative_paths(self) -> None:
        calls = {"n": 0}

        def handler(_: httpx.Request) -> httpx.Response:
            calls["n"] += 1
            return httpx.Response(200, json={"code": 0, "data": {}})

        client = FuyaoClient(
            api_key="test-secret-guard",
            min_interval_sec=0.0,
            client=_mock_client(handler),
            sleep_fn=lambda _: None,
        )
        for bad_path in (
            "https://evil.example/steal",
            "http://evil.example/steal",
            "//evil.example/steal",
            "api/a-share/special-data/limit-up-statistics",
            "/api/\\evil.example",
        ):
            with self.assertRaises(FuyaoApiError):
                client.get_json(bad_path)
        self.assertEqual(calls["n"], 0)


class TestThsPulseHardening(unittest.TestCase):
    def test_preserves_prior_sections_normalizes_pct_and_sanitizes_urls(self) -> None:
        import json
        import tempfile
        from pathlib import Path
        import update_ths_pulse as pulse

        with tempfile.TemporaryDirectory() as td:
            out_path = Path(td) / "ths-pulse.json"
            prior = {
                "meta": {"trade_date": "2026-12-25", "pct_unit": "pct"},
                "stats": {
                    "trade_date": "2026-12-25",
                    "seal_rate": 61.54,
                    "limit_up_stock_count": 24,
                    "limit_down_stock_count": 90,
                    "max_continue_days": 4,
                },
                "limit_up_pool": [
                    {"thscode": "000001.SZ", "ticker": "000001", "name": "平安", "change_pct": 10.0, "continue_day_cnt": 4}
                ],
                "dragon_tiger": {
                    "trade_date": "2026-12-25",
                    "board_type": "org",
                    "items": [{"thscode": "000158.SZ", "name": "常山北明", "change_pct": -9.98, "net_rate": 1.6}],
                },
                "hot_stocks": [
                    {
                        "thscode": "000001.SZ",
                        "ticker": "000001",
                        "name": "平安",
                        "rank": 1,
                        "anomaly_tag": "业绩",
                        "anomaly_text": "业绩超预期",
                        "keywords": ["业绩"],
                    }
                ],
                "topics": [],
            }
            out_path.write_text(json.dumps(prior, ensure_ascii=False), encoding="utf-8")

            class FakeClient:
                daily_limited = False
                request_count = 7

                def __enter__(self):
                    return self

                def __exit__(self, *_):
                    return None

                def limit_up_statistics(self):
                    return {
                        "trade_date": "2026-12-25",
                        "seal_rate": 0.6154,
                        "limit_up_stock_count": 24,
                        "page_boards": [{"board_level": "five_plus", "stock_count": 1}],
                    }

                def limit_up_pool(self, **_):
                    return {"pagination": {"total": 0}, "item": []}

                def limit_down_pool(self, **_):
                    return {"pagination": {"total": 0}, "item": []}

                def dragon_tiger_list(self, board_type="org"):
                    return {
                        "trade_date": "2026-12-25",
                        "board_type": board_type,
                        "stock_items": [{"thscode": "301999.SZ", "name": "新股", "change": 1.5, "net_rate": 0.25}],
                    }

                def hot_stock_list(self, **_):
                    return {"item": [{"thscode": "000001.SZ", "name": "平安", "rank": 1}]}

                def anomaly_analysis_list(self):
                    return {"item": []}

                def topic_hot_list(self, **_):
                    return {
                        "items": [
                            {
                                "id": "1",
                                "title": "Topic",
                                "url": "javascript:alert(1)",
                                "cover": "http://u.thsi.cn/imgsrc/news/abc.jpg",
                            }
                        ]
                    }

            with mock.patch.object(pulse, "OUT_PATH", out_path), mock.patch.object(pulse, "FuyaoClient", FakeClient):
                rc = pulse.main()
            self.assertEqual(rc, 0)
            saved = json.loads(out_path.read_text(encoding="utf-8"))
            self.assertEqual(saved["meta"]["pct_unit"], "pct")
            self.assertAlmostEqual(saved["stats"]["seal_rate"], 61.54, places=2)
            self.assertEqual(saved["stats"]["limit_down_stock_count"], 90)
            self.assertEqual(len(saved["limit_up_pool"]), 1)
            self.assertIn("limit_up_pool", saved["meta"]["stale_sections"])
            self.assertIn("limit_down_stock_count", saved["meta"]["stale_sections"])
            self.assertIn("hot_stocks_anomaly", saved["meta"]["stale_sections"])
            self.assertEqual(saved["hot_stocks"][0]["anomaly_text"], "业绩超预期")
            # IPO 150% decimal converted properly without <=1.2 heuristic bug
            self.assertAlmostEqual(saved["dragon_tiger"]["items"][0]["change_pct"], 150.0, places=2)
            self.assertAlmostEqual(saved["dragon_tiger"]["items"][0]["net_rate"], 25.0, places=2)
            self.assertEqual(saved["topics"][0]["url"], "")
            self.assertEqual(saved["topics"][0]["cover"], "https://u.thsi.cn/imgsrc/news/abc.jpg")

    def test_derives_max_continue_days_from_page_boards(self) -> None:
        import update_ths_pulse as pulse

        self.assertEqual(
            pulse._derive_max_continue_days_from_boards(
                [
                    {"board_level": "one", "stock_count": 17},
                    {"board_level": "three", "stock_count": 2},
                    {"board_level": "four", "stock_count": 0},
                ]
            ),
            3,
        )
        self.assertEqual(
            pulse._derive_max_continue_days_from_boards(
                [{"board_level": "five_plus", "stock_count": 1}]
            ),
            5,
        )
        self.assertIsNone(pulse._derive_max_continue_days_from_boards([]))


class TestEtfProfilesHardening(unittest.TestCase):
    def test_ms_to_date_uses_cst_plus_8(self) -> None:
        from datetime import datetime, timezone
        import update_etf_profiles as etf

        # 2026-09-29 16:00:00Z == 2026-09-30 00:00:00+08:00
        ms_sep = int(datetime(2026, 9, 29, 16, 0, tzinfo=timezone.utc).timestamp() * 1000)
        ms_jun = int(datetime(2026, 6, 29, 16, 0, tzinfo=timezone.utc).timestamp() * 1000)
        self.assertEqual(etf._ms_to_date(ms_sep), "2026-09-30")
        self.assertEqual(etf._ms_to_date(ms_jun), "2026-06-30")

    def test_field_level_merge_and_pct_normalization(self) -> None:
        import update_etf_profiles as etf

        prev = {
            "thscode": "512400.SH",
            "code": "512400",
            "report_date": "2026-09-30",
            "stock_ratio_pct": 99.36,
            "concentration_ratio": 0.232,
            "top_holdings": [{"ticker": "601899", "stock_name": "紫金矿业", "market_value_rate_pct": 0.0366}],
            "holders": {"report_date": "2026-06-30", "ins_position": 67.05, "psnl_rate": 32.95},
        }
        # Holdings failed (None), holders succeeded -> keep prior holdings, migrate decimals, update holders
        merged = etf._norm_profile(
            "512400.SH",
            None,
            {"item": [{"report_date_ms": 1782748800000, "ins_position": 70.0, "psnl_rate": 30.0}]},
            prev=prev,
            prev_is_pct=False,
        )
        self.assertEqual(len(merged["top_holdings"]), 1)
        self.assertAlmostEqual(merged["top_holdings"][0]["market_value_rate_pct"], 3.66, places=2)
        self.assertAlmostEqual(merged["concentration_ratio"], 23.2, places=2)
        self.assertEqual(merged["stock_ratio_pct"], 99.36)
        self.assertEqual(merged["holders"]["ins_position"], 70.0)

        # Holders failed (None), holdings succeeded -> update holdings, keep prior holders
        merged2 = etf._norm_profile(
            "512400.SH",
            {
                "concentration_ratio": 0.25,
                "stock_ratio_pct": 95.0,
                "item": [{"thscode": "300308.SZ", "stock_name": "中际旭创", "security_market_value_rate_pct": 0.0412}],
            },
            None,
            prev=merged,
            prev_is_pct=True,
        )
        self.assertAlmostEqual(merged2["concentration_ratio"], 25.0, places=2)
        self.assertAlmostEqual(merged2["top_holdings"][0]["market_value_rate_pct"], 4.12, places=2)
        self.assertEqual(merged2["holders"]["ins_position"], 70.0)

    def test_code_3002_not_degraded_and_weekly_skip(self) -> None:
        import json
        import tempfile
        from datetime import datetime, timezone
        from pathlib import Path
        import update_etf_profiles as etf

        with tempfile.TemporaryDirectory() as td:
            out_path = Path(td) / "etf-profiles.json"

            class FakeClient:
                daily_limited = False
                request_count = 0

                def __enter__(self):
                    return self

                def __exit__(self, *_):
                    return None

                def fund_portfolio_holdings(self, thscode: str):
                    self.request_count += 1
                    if thscode == "518880.SH":
                        raise FuyaoApiError("Fund holdings are not available yet", status_code=200, code=3002)
                    return {"concentration_ratio": 0.2, "item": []}

                def fund_holders_detail(self, thscode: str):
                    self.request_count += 1
                    return {"item": [{"ins_position": 60.0, "psnl_rate": 40.0}]}

            with mock.patch.object(etf, "OUT_PATH", out_path), \
                 mock.patch.object(etf, "CURATED_ETFS", ["510300.SH", "518880.SH"]), \
                 mock.patch.object(etf, "FuyaoClient", FakeClient), \
                 mock.patch.dict(os.environ, {"FORCE_ETF_REFRESH": "1"}, clear=False):
                rc = etf.main()
            self.assertEqual(rc, 0)
            saved = json.loads(out_path.read_text(encoding="utf-8"))
            self.assertFalse(saved["meta"]["degraded"])
            self.assertEqual(saved["meta"]["pct_unit"], "pct")
            self.assertTrue(any("3002" in n for n in saved["meta"]["notes"]))

            # Now simulate fresh cache (<7d) without FORCE_ETF_REFRESH -> skips without calling FuyaoClient
            saved["meta"]["generated_at"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
            out_path.write_text(json.dumps(saved), encoding="utf-8")

            def fail_if_called():
                raise AssertionError("FuyaoClient should not be constructed when weekly cache is fresh")

            with mock.patch.object(etf, "OUT_PATH", out_path), \
                 mock.patch.object(etf, "CURATED_ETFS", ["510300.SH", "518880.SH"]), \
                 mock.patch.object(etf, "FuyaoClient", fail_if_called), \
                 mock.patch.dict(os.environ, {"FORCE_ETF_REFRESH": ""}, clear=False):
                rc2 = etf.main()
            self.assertEqual(rc2, 0)


if __name__ == "__main__":
    unittest.main()
