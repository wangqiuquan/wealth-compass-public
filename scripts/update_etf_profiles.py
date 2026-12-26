"""Daily Tonghuashun Fuyao penetrating holdings & holders collector for 30 mainstream ETFs.

Outputs ``public/data/etf-profiles.json``.
Exits 0 gracefully if ``HITHINK_FINANCE_API_KEY`` is unset.
On partial failures or ``daily_limited``, retains prior entries for unfetched ETFs.
"""

from __future__ import annotations

import json
import os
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
OUT_PATH = REPO_ROOT / "public" / "data" / "etf-profiles.json"
BEIJING_TZ = timezone(timedelta(hours=8))
COMMODITY_ETFS_NO_STOCK_HOLDINGS: set[str] = {"518880.SH"}
WEEKLY_REFRESH_DAYS = 7

CURATED_ETFS: list[str] = [
    "510300.SH", "510050.SH", "510500.SH", "512100.SH", "512050.SH",
    "159915.SZ", "588000.SH", "510880.SH", "512890.SH", "159263.SZ",
    "159259.SZ", "518880.SH", "513100.SH", "513500.SH", "513180.SH",
    "513330.SH", "512480.SH", "159995.SZ", "159819.SZ", "512690.SH",
    "512170.SH", "516160.SH", "512800.SH", "512880.SH", "512660.SH",
    "515220.SH", "512400.SH", "511090.SH", "511010.SH", "159949.SZ",
]


def _to_pct_from_decimal(value: Any) -> float | None:
    num = to_float_or_none(value)
    if num is None:
        return None
    return round(num * 100.0, 4)


def _ms_to_date(value: Any) -> str | None:
    ms = to_float_or_none(value)
    if ms is None or ms <= 0:
        return None
    if ms > 1e11:
        ms = ms / 1000.0
    try:
        return datetime.fromtimestamp(ms, tz=BEIJING_TZ).strftime("%Y-%m-%d")
    except (OSError, OverflowError, ValueError):
        return None


def _norm_profile(
    thscode: str,
    holdings_raw: Any,
    holders_raw: Any,
    *,
    prev: dict[str, Any] | None = None,
    prev_is_pct: bool = False,
) -> dict[str, Any]:
    prev_rec = prev if isinstance(prev, dict) else {}
    now_iso = datetime.now(timezone.utc).isoformat(timespec="seconds")

    if holdings_raw is not None:
        h = holdings_raw if isinstance(holdings_raw, dict) else {}
        rows = h.get("item") or h.get("items") or []
        top_holdings: list[dict[str, Any]] = []
        holdings_report_date: str | None = None
        for row in rows[:12]:
            if not isinstance(row, dict):
                continue
            if holdings_report_date is None:
                holdings_report_date = _ms_to_date(row.get("end_date_ms"))
            hths = str(row.get("thscode") or "").strip()
            ticker = str(row.get("ticker") or (hths.split(".")[0] if "." in hths else hths)).strip()
            top_holdings.append(
                {
                    "thscode": hths,
                    "ticker": ticker,
                    "stock_name": str(row.get("stock_name") or ticker),
                    "hold_ratio": to_float_or_none(row.get("hold_ratio")),
                    "asset_type": str(row.get("asset_type") or "").strip(),
                    "position_capital": to_float_or_none(row.get("position_capital")),
                    "position_count": to_float_or_none(row.get("position_count")),
                    "market_value_rate_pct": _to_pct_from_decimal(row.get("security_market_value_rate_pct")),
                    "period_increase_rate_pct": to_float_or_none(row.get("period_increase_rate_pct")),
                    "rank": to_int_or_none(row.get("investment_rank")),
                }
            )
        total_stock_ratio_pct = to_float_or_none(h.get("total_stock_ratio_pct"))
        total_bond_ratio_pct = to_float_or_none(h.get("total_bond_ratio_pct"))
        total_fund_ratio_pct = to_float_or_none(h.get("total_fund_ratio_pct"))
        stock_ratio_pct = to_float_or_none(h.get("stock_ratio_pct"))
        turnover_rate_pct = to_float_or_none(h.get("turnover_rate_pct"))
        main_industry = str(h.get("main_industry") or "").strip()
        concentration_ratio = _to_pct_from_decimal(h.get("concentration_ratio"))
    else:
        holdings_report_date = None
        prev_holdings = prev_rec.get("top_holdings") if isinstance(prev_rec.get("top_holdings"), list) else []
        top_holdings = []
        for row in prev_holdings:
            if not isinstance(row, dict):
                continue
            mv = to_float_or_none(row.get("market_value_rate_pct"))
            if mv is not None and not prev_is_pct:
                mv = round(mv * 100.0, 4)
            top_holdings.append({**row, "market_value_rate_pct": mv})
        total_stock_ratio_pct = to_float_or_none(prev_rec.get("total_stock_ratio_pct"))
        total_bond_ratio_pct = to_float_or_none(prev_rec.get("total_bond_ratio_pct"))
        total_fund_ratio_pct = to_float_or_none(prev_rec.get("total_fund_ratio_pct"))
        stock_ratio_pct = to_float_or_none(prev_rec.get("stock_ratio_pct"))
        turnover_rate_pct = to_float_or_none(prev_rec.get("turnover_rate_pct"))
        main_industry = str(prev_rec.get("main_industry") or "").strip()
        prev_conc = to_float_or_none(prev_rec.get("concentration_ratio"))
        concentration_ratio = (
            round(prev_conc * 100.0, 4) if (prev_conc is not None and not prev_is_pct) else prev_conc
        )

    if holders_raw is not None:
        holders_info: dict[str, Any] | None = None
        hd = holders_raw if isinstance(holders_raw, dict) else {}
        hd_rows = hd.get("item") or hd.get("items") or []
        if hd_rows and isinstance(hd_rows[0], dict):
            first = hd_rows[0]
            holders_info = {
                "report_date": _ms_to_date(first.get("report_date_ms")),
                "ins_position": to_float_or_none(first.get("ins_position")),
                "psnl_rate": to_float_or_none(first.get("psnl_rate")),
                "mgmt_staff_hold_rate": to_float_or_none(first.get("mgmt_staff_hold_rate")),
                "holder_amount": to_int_or_none(first.get("holder_amount")),
                "avg_holder_share": to_float_or_none(first.get("avg_holder_share")),
                "merge_scope": str(first.get("merge_scope") or "").strip(),
            }
    else:
        holders_info = prev_rec.get("holders") if isinstance(prev_rec.get("holders"), dict) else None

    merged_report_date = (
        holdings_report_date
        or (prev_rec.get("report_date") if holdings_raw is None and top_holdings else None)
        or (holders_info.get("report_date") if holders_info else None)
        or prev_rec.get("report_date")
    )

    return {
        "thscode": thscode,
        "code": thscode.split(".")[0],
        "report_date": merged_report_date,
        "total_stock_ratio_pct": total_stock_ratio_pct,
        "total_bond_ratio_pct": total_bond_ratio_pct,
        "total_fund_ratio_pct": total_fund_ratio_pct,
        "stock_ratio_pct": stock_ratio_pct,
        "turnover_rate_pct": turnover_rate_pct,
        "main_industry": main_industry,
        "concentration_ratio": concentration_ratio,
        "top_holdings": top_holdings,
        "holders": holders_info,
        "fetched_at": now_iso,
    }


def _load_prior_snapshot() -> tuple[dict[str, Any], dict[str, dict[str, Any]]]:
    if not OUT_PATH.exists():
        return {}, {}
    try:
        raw = json.loads(OUT_PATH.read_text(encoding="utf-8"))
        if not isinstance(raw, dict):
            return {}, {}
        meta = raw.get("meta") if isinstance(raw.get("meta"), dict) else {}
        items = raw.get("items")
        if isinstance(items, dict):
            return meta, {str(k): v for k, v in items.items() if isinstance(v, dict)}
        return meta, {}
    except (OSError, ValueError):
        return {}, {}


def _is_weekly_cache_fresh(meta: dict[str, Any], cached_count: int, now_utc: datetime | None = None) -> bool:
    if os.environ.get("FORCE_ETF_REFRESH") == "1":
        return False
    if cached_count < len(CURATED_ETFS):
        return False
    gen_raw = str(meta.get("generated_at") or "").strip()
    if not gen_raw:
        return False
    try:
        gen_dt = datetime.fromisoformat(gen_raw.replace("Z", "+00:00"))
        if gen_dt.tzinfo is None:
            gen_dt = gen_dt.replace(tzinfo=timezone.utc)
        now = now_utc or datetime.now(timezone.utc)
        return (now - gen_dt) < timedelta(days=WEEKLY_REFRESH_DAYS)
    except ValueError:
        return False


def _load_prior_items() -> dict[str, dict[str, Any]]:
    _, items = _load_prior_snapshot()
    return items


def _atomic_write_json(path: Path, data: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    os.replace(tmp, path)


def main() -> int:
    prior_meta, merged = _load_prior_snapshot()
    if _is_weekly_cache_fresh(prior_meta, len(merged)):
        print(
            f"ETF profiles cache fresh (<{WEEKLY_REFRESH_DAYS}d, cached={len(merged)}/{len(CURATED_ETFS)}); "
            "skipping refresh (set FORCE_ETF_REFRESH=1 to override)."
        )
        return 0

    try:
        client = FuyaoClient()
    except FuyaoMissingKeyError:
        print("HITHINK_FINANCE_API_KEY not set; skipping ETF profiles update (retaining prior snapshot).")
        return 0

    prev_is_pct = str(prior_meta.get("pct_unit") or "") == "pct"
    updated_count = 0
    degraded = False
    errors: list[str] = []
    notes: list[str] = []

    with client:
        for thscode in CURATED_ETFS:
            code = thscode.split(".")[0]
            prev = merged.get(code)
            holdings_raw: Any = None
            holders_raw: Any = None
            try:
                holdings_raw = client.fund_portfolio_holdings(thscode)
            except FuyaoDailyLimitError as exc:
                degraded = True
                errors.append(f"{thscode} holdings: {exc}")
                print(f"::warning::Fuyao daily_limited hit at {thscode}; preserving remaining prior profiles.")
                break
            except FuyaoApiError as exc:
                if exc.code == 3002 and thscode in COMMODITY_ETFS_NO_STOCK_HOLDINGS:
                    notes.append(f"{thscode} holdings: expected unavailable (code=3002 commodity ETF)")
                elif exc.code == 3002:
                    notes.append(f"{thscode} holdings: unavailable (code=3002)")
                else:
                    degraded = True
                    errors.append(f"{thscode} holdings: {exc}")

            if not client.daily_limited:
                try:
                    holders_raw = client.fund_holders_detail(thscode)
                except FuyaoDailyLimitError as exc:
                    degraded = True
                    errors.append(f"{thscode} holders: {exc}")
                    print(f"::warning::Fuyao daily_limited hit at {thscode} holders; preserving remaining prior profiles.")
                    # Field-level merge: preserve prior holders if holdings succeeded
                    if holdings_raw is not None:
                        merged[code] = _norm_profile(thscode, holdings_raw, None, prev=prev, prev_is_pct=prev_is_pct)
                        updated_count += 1
                    break
                except FuyaoApiError as exc:
                    degraded = True
                    errors.append(f"{thscode} holders: {exc}")

            if holdings_raw is not None or holders_raw is not None:
                merged[code] = _norm_profile(thscode, holdings_raw, holders_raw, prev=prev, prev_is_pct=prev_is_pct)
                updated_count += 1

        request_count = client.request_count

    if updated_count == 0 and not merged:
        print("::warning::No ETF profiles fetched; nothing written.")
        return 0

    snapshot = {
        "meta": {
            "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "source": "Hithink Fuyao Financial-API",
            "pct_unit": "pct",
            "target_count": len(CURATED_ETFS),
            "cached_count": len(merged),
            "updated_this_run": updated_count,
            "request_count": request_count,
            "degraded": degraded,
            "notes": notes[:10],
            "errors": errors[:8],
        },
        "items": merged,
    }
    _atomic_write_json(OUT_PATH, snapshot)
    display_path = OUT_PATH.relative_to(REPO_ROOT) if OUT_PATH.is_relative_to(REPO_ROOT) else OUT_PATH
    print(
        f"Saved {display_path} "
        f"(updated={updated_count}, total={len(merged)}, reqs={request_count}, degraded={degraded})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
