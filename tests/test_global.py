"""Unit tests for global markets & CNN Fear & Greed collector."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

SCRIPTS_DIR = Path(__file__).resolve().parents[1] / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from update_global import parse_cnn_fear_greed, parse_yahoo_chart, write_global_snapshot_atomic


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
        "stocks": [{"code": str(i)} for i in range(45)],
    }
    write_global_snapshot_atomic(good, target)
    with pytest.raises(RuntimeError, match="degraded"):
        write_global_snapshot_atomic({"meta": {"latest_date": "2026-12-22"}, "global_assets": [], "indices": [], "stocks": []}, target)
    with pytest.raises(RuntimeError, match="regress"):
        write_global_snapshot_atomic({**good, "meta": {"latest_date": "2026-12-15"}}, target)
    assert json.loads(target.read_text(encoding="utf-8"))["meta"]["latest_date"] == "2026-12-21"
