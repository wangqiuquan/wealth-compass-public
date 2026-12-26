"""Daily Tonghuashun Fuyao A-share mood pulse & dragon-tiger collector.

Outputs compact JSON to ``public/data/ths-pulse.json``.
Exits 0 gracefully if ``HITHINK_FINANCE_API_KEY`` is unset or daily quota is hit,
preserving any prior snapshot on disk.
"""

from __future__ import annotations

import json
import os
import re
import sys
from datetime import datetime, timedelta, timezone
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
BEIJING_TZ = timezone(timedelta(hours=8))
_HTTP_URL_RE = re.compile(r"^https?://", re.IGNORECASE)
_BOARD_LEVEL_DAYS: dict[str, int] = {
    "one": 1,
    "two": 2,
    "three": 3,
    "four": 4,
    "five_plus": 5,
}


def _to_pct(value: Any, *, always_decimal: bool = False) -> float | None:
    """Normalize a ratio/percentage value to percentage points (0-100 scale)."""
    num = to_float_or_none(value)
    if num is None:
        return None
    if always_decimal or abs(num) <= 1.0:
        return round(num * 100.0, 4)
    return round(num, 4)


def _sanitize_http_url(raw: Any, *, upgrade_thsi_http: bool = False) -> str:
    url = str(raw or "").strip()
    if not url:
        return ""
    if upgrade_thsi_http and url.lower().startswith("http://u.thsi.cn/"):
        url = "https://" + url[len("http://"):]
    return url if _HTTP_URL_RE.match(url) else ""


def _derive_max_continue_days_from_boards(page_boards: list[Any]) -> int | None:
    levels: list[int] = []
    for row in page_boards:
        if not isinstance(row, dict):
            continue
        lvl = str(row.get("board_level") or "").strip().lower()
        days = _BOARD_LEVEL_DAYS.get(lvl)
        if days is None:
            continue
        cnt = to_int_or_none(row.get("stock_count"))
        if cnt is None or cnt > 0:
            levels.append(days)
    return max(levels) if levels else None


def _is_non_trading_session(now_utc: datetime | None = None) -> bool:
    """Return True during Beijing weekends or before 09:30 / after midnight rollover."""
    dt = (now_utc or datetime.now(timezone.utc)).astimezone(BEIJING_TZ)
    if dt.weekday() >= 5:
        return True
    minutes = dt.hour * 60 + dt.minute
    # Before A-share open (09:30 CST) is typically when Fuyao intraday pools return empty.
    return minutes < (9 * 60 + 30)


def _load_prior_snapshot(path: Path | None = None) -> dict[str, Any]:
    target = path if path is not None else OUT_PATH
    if not target.exists():
        return {}
    try:
        data = json.loads(target.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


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
    sr_pct = _to_pct(seal_rate)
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
                "change_pct": _to_pct(row.get("price_change_ratio_pct")),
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
                "change_pct": _to_pct(row.get("change"), always_decimal=True),
                "net_value": to_float_or_none(row.get("net_value")),
                "net_rate": _to_pct(row.get("net_rate"), always_decimal=True),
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
                "url": _sanitize_http_url(row.get("url")),
                "type": str(row.get("type") or "").strip(),
                "cover": _sanitize_http_url(row.get("cover"), upgrade_thsi_http=True),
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

    prior = _load_prior_snapshot()
    prior_meta = prior.get("meta") if isinstance(prior.get("meta"), dict) else {}
    prior_stats = prior.get("stats") if isinstance(prior.get("stats"), dict) else {}
    prior_trade_date = str(prior_meta.get("trade_date") or prior_stats.get("trade_date") or "").strip()
    prior_pct_unit = str(prior_meta.get("pct_unit") or "")
    stale_sections: list[str] = []

    up_total, up_items = _build_limit_up_items(up_raw)
    down_total, _ = _build_limit_up_items(down_raw)
    dt_date, dt_board_type, dt_items = _build_dragon_tiger(dt_raw)
    hot_items = _build_hot_and_anomalies(hot_raw, anom_raw)
    topic_items = _build_topics(topic_raw)

    stats_dict = stats_raw if isinstance(stats_raw, dict) else {}
    trade_date = (
        str(stats_dict.get("trade_date") or "").strip()
        or dt_date
        or prior_trade_date
        or datetime.now(timezone.utc).strftime("%Y-%m-%d")
    )
    seal_rate = _to_pct(stats_dict.get("seal_rate"))
    if seal_rate is None and prior_stats.get("seal_rate") is not None and trade_date == prior_trade_date:
        seal_rate = (
            _to_pct(prior_stats.get("seal_rate"))
            if prior_pct_unit != "pct"
            else to_float_or_none(prior_stats.get("seal_rate"))
        )
    open_stock_count = to_int_or_none(stats_dict.get("open_stock_count"))
    if open_stock_count is None and trade_date == prior_trade_date:
        open_stock_count = to_int_or_none(prior_stats.get("open_stock_count"))
    limit_up_count = to_int_or_none(stats_dict.get("limit_up_stock_count"))
    if limit_up_count is None:
        limit_up_count = up_total
    if limit_up_count is None and trade_date == prior_trade_date:
        limit_up_count = to_int_or_none(prior_stats.get("limit_up_stock_count"))
    touched_count = to_int_or_none(stats_dict.get("touched_limit_up_stock_count"))
    if touched_count is None and trade_date == prior_trade_date:
        touched_count = to_int_or_none(prior_stats.get("touched_limit_up_stock_count"))
    limit_down_count = down_total

    page_boards = stats_dict.get("page_boards")
    if isinstance(page_boards, list):
        boards_clean = page_boards[:10]
    elif trade_date == prior_trade_date and isinstance(prior_stats.get("page_boards"), list):
        boards_clean = prior_stats["page_boards"][:10]
    else:
        boards_clean = []

    same_or_offhours = (
        (bool(prior_trade_date) and trade_date == prior_trade_date)
        or _is_non_trading_session()
    )
    has_limit_up_activity = (limit_up_count or 0) > 0

    # Preserve prior sections on midnight/weekend empty intraday responses.
    prior_up_items = prior.get("limit_up_pool") if isinstance(prior.get("limit_up_pool"), list) else []
    if not up_items and prior_up_items and same_or_offhours and has_limit_up_activity:
        up_items = [
            {
                **row,
                "change_pct": _to_pct(row.get("change_pct")) if prior_pct_unit != "pct" else to_float_or_none(row.get("change_pct")),
            }
            for row in prior_up_items
            if isinstance(row, dict)
        ]
        stale_sections.append("limit_up_pool")

    prior_down_cnt = to_int_or_none(prior_stats.get("limit_down_stock_count"))
    if (
        (limit_down_count is None or limit_down_count == 0)
        and prior_down_cnt is not None
        and prior_down_cnt > 0
        and same_or_offhours
        and has_limit_up_activity
    ):
        limit_down_count = prior_down_cnt
        stale_sections.append("limit_down_stock_count")

    prior_dt = prior.get("dragon_tiger") if isinstance(prior.get("dragon_tiger"), dict) else {}
    prior_dt_items = prior_dt.get("items") if isinstance(prior_dt.get("items"), list) else []
    if not dt_items and prior_dt_items and same_or_offhours:
        dt_items = [
            {
                **row,
                "change_pct": (
                    _to_pct(row.get("change_pct"), always_decimal=True)
                    if prior_pct_unit != "pct"
                    else to_float_or_none(row.get("change_pct"))
                ),
                "net_rate": (
                    _to_pct(row.get("net_rate"), always_decimal=True)
                    if prior_pct_unit != "pct"
                    else to_float_or_none(row.get("net_rate"))
                ),
            }
            for row in prior_dt_items
            if isinstance(row, dict)
        ]
        dt_date = str(prior_dt.get("trade_date") or dt_date or trade_date)
        dt_board_type = str(prior_dt.get("board_type") or dt_board_type)
        stale_sections.append("dragon_tiger")

    prior_hot_items = prior.get("hot_stocks") if isinstance(prior.get("hot_stocks"), list) else []
    new_has_anomalies = any(bool(i.get("anomaly_text") or i.get("anomaly_tag")) for i in hot_items)
    prior_has_anomalies = any(
        isinstance(i, dict) and bool(i.get("anomaly_text") or i.get("anomaly_tag"))
        for i in prior_hot_items
    )
    if not hot_items and prior_hot_items and same_or_offhours and has_limit_up_activity:
        hot_items = [i for i in prior_hot_items if isinstance(i, dict)]
        stale_sections.append("hot_stocks")
    elif hot_items and not new_has_anomalies and prior_has_anomalies and same_or_offhours and has_limit_up_activity:
        prior_anom_map: dict[str, dict[str, Any]] = {}
        for row in prior_hot_items:
            if not isinstance(row, dict):
                continue
            if row.get("anomaly_text") or row.get("anomaly_tag"):
                if row.get("thscode"):
                    prior_anom_map[str(row["thscode"])] = row
                if row.get("ticker"):
                    prior_anom_map[str(row["ticker"])] = row
        merged_any = False
        for item in hot_items:
            prev_h = prior_anom_map.get(str(item.get("thscode") or "")) or prior_anom_map.get(str(item.get("ticker") or ""))
            if prev_h:
                item["anomaly_tag"] = prev_h.get("anomaly_tag") or ""
                item["anomaly_text"] = prev_h.get("anomaly_text") or ""
                item["keywords"] = prev_h.get("keywords") or []
                merged_any = True
        if merged_any:
            stale_sections.append("hot_stocks_anomaly")
        else:
            hot_items = [i for i in prior_hot_items if isinstance(i, dict)]
            stale_sections.append("hot_stocks")

    prior_topics = prior.get("topics") if isinstance(prior.get("topics"), list) else []
    if not topic_items and prior_topics and same_or_offhours:
        topic_items = [
            {
                **t,
                "url": _sanitize_http_url(t.get("url")),
                "cover": _sanitize_http_url(t.get("cover"), upgrade_thsi_http=True),
            }
            for t in prior_topics
            if isinstance(t, dict)
        ]
        stale_sections.append("topics")

    continue_days = [i["continue_day_cnt"] for i in up_items if i.get("continue_day_cnt") is not None]
    if continue_days:
        max_continue_days = max(continue_days)
    elif boards_clean:
        max_continue_days = _derive_max_continue_days_from_boards(boards_clean)
    elif same_or_offhours:
        max_continue_days = to_int_or_none(prior_stats.get("max_continue_days"))
    else:
        max_continue_days = None

    mood_label, mood_note = _compute_mood_verdict(
        seal_rate=seal_rate,
        limit_up=limit_up_count,
        limit_down=limit_down_count,
        max_continue_days=max_continue_days,
    )

    snapshot: dict[str, Any] = {
        "meta": {
            "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "trade_date": trade_date,
            "source": "Hithink Fuyao Financial-API",
            "pct_unit": "pct",
            "request_count": request_count,
            "degraded": degraded,
            "stale_sections": stale_sections,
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
    display_path = OUT_PATH.relative_to(REPO_ROOT) if OUT_PATH.is_relative_to(REPO_ROOT) else OUT_PATH
    print(
        f"Saved {display_path} "
        f"(trade_date={trade_date}, limit_up={len(up_items)}, dt={len(dt_items)}, "
        f"hot={len(hot_items)}, topics={len(topic_items)}, reqs={request_count}, degraded={degraded})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
