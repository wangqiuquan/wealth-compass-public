"""Daily Tonghuashun Fuyao A-share mood pulse & dragon-tiger collector.

Outputs compact JSON to ``public/data/ths-pulse.json``.
Exits 0 gracefully if ``HITHINK_FINANCE_API_KEY`` is unset or daily quota is hit,
preserving any prior snapshot on disk.
"""

from __future__ import annotations

import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from fuyao_client import (  # noqa: E402
    FuyaoApiError,
    FuyaoClient,
    FuyaoDailyLimitError,
    FuyaoMissingKeyError,
    to_float_or_none,
    to_int_or_none,
)

REPO_ROOT = SCRIPT_DIR.parent
OUT_PATH = REPO_ROOT / "public" / "data" / "ths-pulse.json"


def _norm_ticker(thscode: str | None, ticker: str | None) -> str:
    raw = (ticker or "").strip()
    if raw:
        return raw
    code = (thscode or "").strip()
    return code.split(".")[0] if "." in code else code


def _compute_mood_verdict(
    seal_rate: float | None,
    limit_up: int | None,
    limit_down: int | None,
    max_continue_days: int | None,
) -> tuple[str, str]:
    """Return (label, plain_chinese_note) without fabricating missing metrics."""
    if limit_up is None and seal_rate is None:
        return "数据待补", "暂缺完整涨停统计数据，建议以指数温度计与成交额为参考。"

    up = limit_up or 0
    down = limit_down or 0
    sr_pct = seal_rate * 100 if (seal_rate is not None and seal_rate <= 1.0) else seal_rate
    mc = max_continue_days or 0

    if down >= 35 and down >= up:
        return "短线冰点", f"跌停 {down} 家明显压制涨停 {up} 家，短线亏钱效应较重，忌接飞刀、等待情绪止跌。"
    if (sr_pct is not None and sr_pct >= 72) and up >= 65 and down <= 12:
        return "情绪高涨", f"封板率 {sr_pct:.1f}%、涨停 {up} 家（最高 {mc or '—'} 连板），题材活跃但需防范次日分歧追高。"
    if (sr_pct is not None and sr_pct < 55) or (down >= 18):
        return "分歧偏弱", f"封板率 {sr_pct:.1f}%、炸板或跌停（{down} 家）增多，短线接力容错率偏低。" if sr_pct is not None else f"跌停 {down} 家、短线接力偏弱。"
    if sr_pct is not None:
        return "温和轮动", f"涨停 {up} 家 / 跌停 {down} 家，封板率 {sr_pct:.1f}%，最高 {mc or '—'} 连板，资金以结构性轮动为主。"
    return "温和轮动", f"涨停 {up} 家 / 跌停 {down} 家，最高 {mc or '—'} 连板，市场短线维持局部活跃。"


def _build_limit_up_items(payload: Any) -> tuple[int | None, list[dict[str, Any]]]:
    if not isinstance(payload, dict):
        return None, []
    total = to_int_or_none((payload.get("pagination") or {}).get("total"))
    rows = payload.get("item") or payload.get("items") or []
    out: list[dict[str, Any]] = []
    for row in rows[:25]:
        if not isinstance(row, dict):
            continue
        thscode = str(row.get("thscode") or "").strip()
        ticker = _norm_ticker(thscode, row.get("ticker"))
        out.append(
            {
                "thscode": thscode,
                "ticker": ticker,
                "name": str(row.get("name") or ticker),
                "is_st": bool(row.get("is_st")),
                "is_new": bool(row.get("is_new")),
                "last_price": to_float_or_none(row.get("last_price")),
                "change_pct": to_float_or_none(row.get("price_change_ratio_pct")),
                "limit_up_time": str(row.get("limit_up_time") or ""),
                "reason": str(row.get("limit_up_reason") or "").strip(),
                "continue_day_text": str(row.get("continue_day_text") or "").strip(),
                "continue_day_cnt": to_int_or_none(row.get("continue_day_cnt")),
                "seal_money": to_float_or_none(row.get("seal_money")),
                "max_seal_money": to_float_or_none(row.get("max_seal_money")),
            }
        )
    return total, out


def _build_dragon_tiger(payload: Any) -> tuple[str | None, str, list[dict[str, Any]]]:
    if not isinstance(payload, dict):
        return None, "org", []
    trade_date = str(payload.get("trade_date") or "").strip() or None
    board_type = str(payload.get("board_type") or "org").strip()
    rows = payload.get("stock_items") or payload.get("items") or []
    out: list[dict[str, Any]] = []
    for row in rows[:20]:
        if not isinstance(row, dict):
            continue
        thscode = str(row.get("thscode") or "").strip()
        ticker = _norm_ticker(thscode, row.get("ticker"))
        out.append(
            {
                "thscode": thscode,
                "ticker": ticker,
                "name": str(row.get("name") or ticker),
                "change_pct": to_float_or_none(row.get("change")),
                "net_value": to_float_or_none(row.get("net_value")),
                "net_rate": to_float_or_none(row.get("net_rate")),
                "buy_value": to_float_or_none(row.get("buy_value")),
                "sell_value": to_float_or_none(row.get("sell_value")),
                "hot_rank": to_int_or_none(row.get("hot_rank")),
                "limit_reason": str(row.get("limit_reason") or "").strip(),
                "range_days": str(row.get("range_days") or "").strip(),
            }
        )
    return trade_date, board_type, out


def _build_hot_and_anomalies(
    hot_payload: Any,
    anomaly_payload: Any,
) -> list[dict[str, Any]]:
    anomalies_by_code: dict[str, dict[str, Any]] = {}
    if isinstance(anomaly_payload, dict):
        for row in anomaly_payload.get("item") or anomaly_payload.get("items") or []:
            if not isinstance(row, dict):
                continue
            thscode = str(row.get("thscode") or "").strip()
            ticker = _norm_ticker(thscode, None)
            entry = {
                "analysis": str(row.get("analysis_content") or "").strip(),
                "tag": str(row.get("tag_name") or "").strip(),
                "keywords": [str(k).strip() for k in (row.get("keyword_list") or []) if str(k).strip()][:5],
            }
            if thscode:
                anomalies_by_code[thscode] = entry
            if ticker:
                anomalies_by_code[ticker] = entry

    items: list[dict[str, Any]] = []
    if isinstance(hot_payload, dict):
        for row in (hot_payload.get("item") or hot_payload.get("items") or [])[:25]:
            if not isinstance(row, dict):
                continue
            thscode = str(row.get("thscode") or "").strip()
            ticker = _norm_ticker(thscode, row.get("ticker"))
            anom = anomalies_by_code.get(thscode) or anomalies_by_code.get(ticker)
            items.append(
                {
                    "thscode": thscode,
                    "ticker": ticker,
                    "name": str(row.get("name") or ticker),
                    "rank": to_int_or_none(row.get("rank")),
                    "heat": to_float_or_none(row.get("heat")),
                    "rank_change": to_int_or_none(row.get("rank_change")),
                    "rank_trend": str(row.get("rank_trend") or "").strip(),
                    "anomaly_tag": anom["tag"] if anom else "",
                    "anomaly_text": anom["analysis"] if anom else "",
                    "keywords": anom["keywords"] if anom else [],
                }
            )
    return items


def _build_topics(payload: Any) -> list[dict[str, Any]]:
    if not isinstance(payload, dict):
        return []
    out: list[dict[str, Any]] = []
    for row in (payload.get("items") or payload.get("item") or [])[:8]:
        if not isinstance(row, dict):
            continue
        title = str(row.get("title") or "").strip()
        if not title:
            continue
        chain = row.get("propagation_chain")
        chain_items: list[str] = []
        if isinstance(chain, list):
            for step in chain[:4]:
                if isinstance(step, str) and step.strip():
                    chain_items.append(step.strip())
                elif isinstance(step, dict):
                    label = str(step.get("title") or step.get("name") or step.get("text") or "").strip()
                    if label:
                        chain_items.append(label)
        out.append(
            {
                "id": str(row.get("id") or title[:24]),
                "title": title,
                "url": str(row.get("url") or "").strip(),
                "type": str(row.get("type") or "").strip(),
                "cover": str(row.get("cover") or "").strip(),
                "updated_at": str(row.get("source_updated_at") or "").strip(),
                "propagation_chain": chain_items,
            }
        )
    return out


def _atomic_write_json(path: Path, data: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    os.replace(tmp, path)


def main() -> int:
    try:
        client = FuyaoClient()
    except FuyaoMissingKeyError:
        print("HITHINK_FINANCE_API_KEY not set; skipping THS pulse update (retaining prior snapshot).")
        return 0

    degraded = False
    errors: list[str] = []
    stats_raw: Any = None
    up_raw: Any = None
    down_raw: Any = None
    dt_raw: Any = None
    hot_raw: Any = None
    anom_raw: Any = None
    topic_raw: Any = None

    with client:
        tasks = [
            ("limit_up_statistics", lambda: client.limit_up_statistics()),
            ("limit_up_pool", lambda: client.limit_up_pool(page=1, size=30, sort_field="continue_day_cnt", sort_dir="desc")),
            ("limit_down_pool", lambda: client.limit_down_pool(page=1, size=20)),
            ("dragon_tiger_list", lambda: client.dragon_tiger_list(board_type="org")),
            ("hot_stock_list", lambda: client.hot_stock_list(period="day")),
            ("anomaly_analysis_list", lambda: client.anomaly_analysis_list()),
            ("topic_hot_list", lambda: client.topic_hot_list(limit=8, important_only=False)),
        ]
        results: dict[str, Any] = {}
        for name, fn in tasks:
            try:
                results[name] = fn()
            except FuyaoDailyLimitError as exc:
                degraded = True
                errors.append(f"{name}: {exc}")
                print(f"::warning::Fuyao daily_limited hit at {name}; aborting remaining calls.")
                break
            except FuyaoApiError as exc:
                degraded = True
                errors.append(f"{name}: {exc}")
                print(f"::warning::{name} failed: {exc}")

        stats_raw = results.get("limit_up_statistics")
        up_raw = results.get("limit_up_pool")
        down_raw = results.get("limit_down_pool")
        dt_raw = results.get("dragon_tiger_list")
        hot_raw = results.get("hot_stock_list")
        anom_raw = results.get("anomaly_analysis_list")
        topic_raw = results.get("topic_hot_list")

        # Fallback dragon-tiger board_type=all if org board is empty and circuit breaker is still closed
        if (
            not client.daily_limited
            and isinstance(dt_raw, dict)
            and not (dt_raw.get("stock_items") or dt_raw.get("items"))
        ):
            try:
                dt_raw = client.dragon_tiger_list(board_type="all")
            except (FuyaoDailyLimitError, FuyaoApiError) as exc:
                degraded = True
                errors.append(f"dragon_tiger_list(all): {exc}")

        request_count = client.request_count

    if not any(v is not None for v in (stats_raw, up_raw, down_raw, dt_raw, hot_raw, anom_raw, topic_raw)):
        print("::warning::All THS pulse requests failed; retaining prior snapshot.")
        return 0 if OUT_PATH.exists() else 0

    up_total, up_items = _build_limit_up_items(up_raw)
    down_total, _ = _build_limit_up_items(down_raw)
    dt_date, dt_board_type, dt_items = _build_dragon_tiger(dt_raw)
    hot_items = _build_hot_and_anomalies(hot_raw, anom_raw)
    topic_items = _build_topics(topic_raw)

    stats_dict = stats_raw if isinstance(stats_raw, dict) else {}
    trade_date = (
        str(stats_dict.get("trade_date") or "").strip()
        or dt_date
        or datetime.now(timezone.utc).strftime("%Y-%m-%d")
    )
    seal_rate = to_float_or_none(stats_dict.get("seal_rate"))
    open_stock_count = to_int_or_none(stats_dict.get("open_stock_count"))
    limit_up_count = to_int_or_none(stats_dict.get("limit_up_stock_count"))
    if limit_up_count is None:
        limit_up_count = up_total
    touched_count = to_int_or_none(stats_dict.get("touched_limit_up_stock_count"))
    limit_down_count = down_total

    continue_days = [i["continue_day_cnt"] for i in up_items if i.get("continue_day_cnt") is not None]
    max_continue_days = max(continue_days) if continue_days else None

    mood_label, mood_note = _compute_mood_verdict(
        seal_rate=seal_rate,
        limit_up=limit_up_count,
        limit_down=limit_down_count,
        max_continue_days=max_continue_days,
    )

    page_boards = stats_dict.get("page_boards")
    if isinstance(page_boards, list):
        boards_clean = page_boards[:10]
    else:
        boards_clean = []

    snapshot: dict[str, Any] = {
        "meta": {
            "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "trade_date": trade_date,
            "source": "Hithink Fuyao Financial-API",
            "request_count": request_count,
            "degraded": degraded,
            "errors": errors[:5],
        },
        "stats": {
            "trade_date": trade_date,
            "seal_rate": seal_rate,
            "open_stock_count": open_stock_count,
            "limit_up_stock_count": limit_up_count,
            "touched_limit_up_stock_count": touched_count,
            "limit_down_stock_count": limit_down_count,
            "max_continue_days": max_continue_days,
            "mood_label": mood_label,
            "mood_note": mood_note,
            "page_boards": boards_clean,
        },
        "limit_up_pool": up_items,
        "dragon_tiger": {
            "trade_date": dt_date or trade_date,
            "board_type": dt_board_type,
            "items": dt_items,
        },
        "hot_stocks": hot_items,
        "topics": topic_items,
    }

    _atomic_write_json(OUT_PATH, snapshot)
    print(
        f"Saved {OUT_PATH.relative_to(REPO_ROOT)} "
        f"(trade_date={trade_date}, limit_up={len(up_items)}, dt={len(dt_items)}, "
        f"hot={len(hot_items)}, topics={len(topic_items)}, reqs={request_count}, degraded={degraded})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
