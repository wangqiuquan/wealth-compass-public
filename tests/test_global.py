"""Unit tests for global markets & CNN Fear & Greed collector."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

SCRIPTS_DIR = Path(__file__).resolve().parents[1] / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from update_global import (
    build_global_snapshot,
    parse_cnn_fear_greed,
    parse_yahoo_chart,
    write_global_snapshot_atomic,
)


def test_parse_yahoo_chart_valid_and_empty() -> None:
    payload = {
        "chart": {
            "result": [
                {
                    "meta": {
                        "regularMarketPrice": 7301.33,
                        "chartPreviousClose": 7066.17,
                        "regularMarketTime": 1797800000,
                    },
                    "indicators": {"quote": [{"close": [7000.0, 7100.0, 7200.0, 7250.0, 7301.33]}]},
                }
            ]
        }
    }
    parsed = parse_yahoo_chart(payload)
    assert parsed is not None
    assert parsed["price"] == 7301.33
    assert len(parsed["sparkline"]) == 5
    assert abs(parsed["change_1d"] - (7301.33 / 7250.0 - 1.0)) < 1e-4
    assert parse_yahoo_chart({"chart": {"result": []}}) is None


def test_parse_cnn_fear_greed() -> None:
    res = parse_cnn_fear_greed({
        "fear_and_greed": {
            "score": 38.6,
            "rating": "fear",
            "previous_close": 40.1,
            "previous_1_week": 45.0,
            "previous_1_month": 52.0,
            "timestamp": "2026-12-21T10:00:00+00:00",
        },
        "fear_and_greed_historical": {"data": [{"x": 1797800000000, "y": 38.6}]},
    })
    assert res is not None
    assert res["score"] == 38.6
    assert res["regime"] == "恐慌"
    assert res["tone"] == "cool"
    assert len(res["series"]) == 1


def test_global_fail_closed_guard(tmp_path: Path) -> None:
    target = tmp_path / "global.json"
    good = {
        "meta": {"latest_date": "2026-12-21"},
        "global_assets": [{"id": str(i)} for i in range(12)],
        "indices": [{"dj": str(i)} for i in range(20)],
        "stocks": [{"code": str(i), "exch":"HK" if i<8 else "SH"} for i in range(150)],
    }
    write_global_snapshot_atomic(good, target)
    with pytest.raises(RuntimeError, match="degraded"):
        write_global_snapshot_atomic({**good,"stocks":good["stocks"][:50]},target)
    with pytest.raises(RuntimeError, match="degraded"):
        write_global_snapshot_atomic({**good,"stocks":good["stocks"][8:]},target)
    with pytest.raises(RuntimeError, match="degraded"):
        write_global_snapshot_atomic({"meta": {"latest_date": "2026-12-22"}, "global_assets": [], "indices": [], "stocks": []}, target)
    with pytest.raises(RuntimeError, match="regress"):
        write_global_snapshot_atomic({**good, "meta": {"latest_date": "2026-12-15"}}, target)
    assert json.loads(target.read_text(encoding="utf-8"))["meta"]["latest_date"] == "2026-12-21"


def test_build_global_snapshot_exports_margin(monkeypatch: pytest.MonkeyPatch) -> None:
    import update_global

    monkeypatch.setattr(update_global, "fetch_global_assets", lambda _c: [{"id": "sp500", "date": "2026-12-21"}])
    monkeypatch.setattr(update_global, "fetch_cnn_fear_greed", lambda _c: {"score": 42.0, "regime": "恐慌", "date": "2026-12-21", "series": []})
    fake_margin = {
        "date": "2026-12-18",
        "balance_yi": 22260.4,
        "rz_balance_yi": 21974.8,
        "rq_balance_yi": 285.6,
        "chg_5d_yi": 5.1,
        "ratio_pct_raw": 2.492,
        "ratio_pct": 0.0577,
        "series": [{"d": f"2026-10-{i:02d}", "bal_yi": 22000.0 + i, "ratio": 2.45} for i in range(1, 31)],
    }
    monkeypatch.setattr(
        update_global.core,
        "build_snapshot",
        lambda: {
            "meta": {
                "latest_trade_date": "2026-12-21",
                "index_count": 24,
                "stock_count": 50,
                "stock_errors": [],
                "sources": ["danjuan_eva"],
            },
            "thermometer": {"temperature": 35.0, "regime": "偏冷", "tone": "cool", "guidance": "", "factors": []},
            "treasury": {"cn10y": 1.65},
            "erp": {"current": 0.055, "percentile": 0.8, "series": []},
            "breadth": {"total_stocks": 5580},
            "margin": fake_margin,
            "indices": [],
            "stocks": [],
        },
    )
    snap = build_global_snapshot()
    assert snap["margin"] == fake_margin
    assert snap["margin"]["ratio_pct"] == 0.0577
    assert snap["margin"]["chg_5d_yi"] == 5.1
    assert len(snap["margin"]["series"]) == 30


def test_latest_date_decoupled_from_btc_and_inherits_stale_sections(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import update_global

    # 1. Weekend BTC date must not push equity latest_date forward
    monkeypatch.setattr(
        update_global,
        "fetch_global_assets",
        lambda _c: [
            {"id": "sp500", "date": "2026-12-25"},
            {"id": "btc", "date": "2026-12-27"},
        ],
    )
    monkeypatch.setattr(
        update_global,
        "fetch_cnn_fear_greed",
        lambda _c: {"score": 40.0, "rating_en": "fear", "regime": "恐慌", "date": "2026-12-25", "series": []},
    )
    monkeypatch.setattr(
        update_global.core,
        "build_snapshot",
        lambda: {
            "meta": {
                "latest_trade_date": "2026-12-25",
                "index_count": 24,
                "stock_count": 150,
                "stock_errors": [],
                "sources": [],
            },
            "thermometer": {"temperature": 35.0},
            "treasury": {},
            "erp": {},
            "breadth": {"total_stocks": 5400},
            "margin": {},
            "indices": [],
            "stocks": [],
        },
    )
    snap = build_global_snapshot()
    assert snap["meta"]["latest_date"] == "2026-12-25"

    # 2. Inherit prior breadth/us_sentiment on degradation & compare ashare_trade_date
    target = tmp_path / "global-stale.json"
    base_assets = [{"id": str(i)} for i in range(12)]
    base_indices = [{"dj": str(i)} for i in range(20)]
    base_stocks = [{"code": str(i), "exch": "HK" if i < 8 else "SH"} for i in range(150)]
    old = {
        "meta": {"latest_date": "2026-12-26", "ashare_trade_date": "2026-12-25"},
        "global_assets": base_assets,
        "indices": base_indices,
        "stocks": base_stocks,
        "breadth": {"total_stocks": 5400, "up_count": 3000},
        "us_sentiment": {"score": 44.0, "rating_en": "fear", "regime": "恐慌"},
    }
    write_global_snapshot_atomic(old, target)

    degraded_new = {
        "meta": {"latest_date": "2026-12-25", "ashare_trade_date": "2026-12-25"},
        "global_assets": base_assets,
        "indices": base_indices,
        "stocks": base_stocks,
        "breadth": {"total_stocks": 0, "up_count": 0},
        "us_sentiment": {"score": 50.0, "rating_en": "unavailable", "regime": "暂不可用"},
    }
    write_global_snapshot_atomic(degraded_new, target)
    saved = json.loads(target.read_text(encoding="utf-8"))
    assert saved["breadth"]["total_stocks"] == 5400
    assert saved["breadth"]["stale"] is True
    assert saved["us_sentiment"]["rating_en"] == "fear"
    assert saved["us_sentiment"]["stale"] is True
    assert set(saved["meta"]["stale_sections"]) == {"breadth", "us_sentiment"}

    # ashare_trade_date regression must still fail closed
    with pytest.raises(RuntimeError, match="ashare_trade_date"):
        write_global_snapshot_atomic(
            {**degraded_new, "meta": {"latest_date": "2026-12-24", "ashare_trade_date": "2026-12-24"}},
            target,
        )


def test_hk_non_calendar_fiscal_year_roe_annualization() -> None:
    import _ashare_core as core

    # Alibaba 09988 fiscal year ends 03-31
    assert core.hk_roe_annualization_mult("09988", "2026-06-30") == pytest.approx(4.0)
    assert core.hk_roe_annualization_mult("09988", "2026-09-30") == pytest.approx(2.0)
    assert core.hk_roe_annualization_mult("09988", "2025-12-31") == pytest.approx(4.0 / 3.0)
    assert core.hk_roe_annualization_mult("09988", "2026-03-31") == pytest.approx(1.0)
    # Calendar year HK stock 00700
    assert core.hk_roe_annualization_mult("00700", "2026-09-30") == pytest.approx(4.0 / 3.0)
    assert core.hk_roe_annualization_mult("00700", "2025-12-31") == pytest.approx(1.0)
