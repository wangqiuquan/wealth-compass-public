"""Global markets, dual thermometers (A-share + US CNN Fear & Greed), 24 indices & 50 curated companies.

Reuses the self-contained `_ashare_core.py` module for A-share/HK depth and adds:
- 15 global market assets via Yahoo Finance v8 (primary) + Tencent quotes (fallback)
- US CNN Fear & Greed Index (0-100) with history series & plain-Chinese verdict
"""

from __future__ import annotations

import json
import sys
from datetime import UTC, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import httpx

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import _ashare_core as core  # noqa: E402

APP_ROOT = SCRIPT_DIR.parent
OUTPUT_PATH = APP_ROOT / "public" / "data" / "global-snapshot.json"
BEIJING_TZ = timezone(timedelta(hours=8))

YAHOO_CHART_URL = "https://query1.finance.yahoo.com/v8/finance/chart/{sym}?range=5d&interval=1d"
CNN_FG_URL = "https://production.dataviz.cnn.io/index/fearandgreed/graphdata"
TENCENT_QUOTE_URL = "https://qt.gtimg.cn/q={syms}"

GLOBAL_ASSETS: list[dict[str, str]] = [
    # China & HK
    {"id": "sh_comp", "name": "上证指数", "group": "cn_hk", "yf": "000001.SS", "tc": "sh000001", "unit": "点", "plain_note": "A股大盘综合晴雨表，银行/央企权重高。"},
    {"id": "csi300", "name": "沪深300", "group": "cn_hk", "yf": "000300.SS", "tc": "sh000300", "unit": "点", "plain_note": "A股最大最核心的300家蓝筹白马集合。"},
    {"id": "chinext", "name": "创业板指", "group": "cn_hk", "yf": "399006.SZ", "tc": "sz399006", "unit": "点", "plain_note": "新能源、医药、科技成长风向标，弹性较大。"},
    {"id": "hsi", "name": "恒生指数", "group": "cn_hk", "yf": "^HSI", "tc": "hkHSI", "unit": "点", "plain_note": "港股核心大盘，受内地经济与外资利率双重影响。"},
    {"id": "hstech", "name": "恒生科技", "group": "cn_hk", "yf": "HSTECH.HK", "tc": "hkHSTECH", "unit": "点", "plain_note": "腾讯、阿里、美团、小米等中国互联网核心资产。"},
    # US
    {"id": "sp500", "name": "标普500", "group": "us", "yf": "^GSPC", "tc": "usINX", "unit": "点", "plain_note": "美股500家最强公司，全球长期定投最经典标的。"},
    {"id": "nasdaq", "name": "纳斯达克", "group": "us", "yf": "^IXIC", "tc": "usIXIC", "unit": "点", "plain_note": "全球科技与AI巨头聚集地，长期成长强但波动大。"},
    {"id": "dow", "name": "道琼斯", "group": "us", "yf": "^DJI", "tc": "usDJI", "unit": "点", "plain_note": "美国30家老牌工业与消费龙头，走势偏稳健。"},
    # Asia & Europe
    {"id": "nikkei", "name": "日经225", "group": "intl", "yf": "^N225", "tc": "", "unit": "点", "plain_note": "日本股市代表指数，反映出口制造与日元汇率影响。"},
    {"id": "dax", "name": "德国DAX", "group": "intl", "yf": "^GDAXI", "tc": "", "unit": "点", "plain_note": "欧洲最大经济体股市代表，工业与汽车巨头云集。"},
    # Macro & Safe Haven
    {"id": "gold", "name": "国际黄金", "group": "macro", "yf": "GC=F", "tc": "", "unit": "美元/盎司", "plain_note": "传统避险与抗通胀资产，乱世/降息周期往往更强。"},
    {"id": "vix", "name": "VIX恐慌指数", "group": "macro", "yf": "^VIX", "tc": "", "unit": "", "plain_note": "美股市场焦虑值：<15很平静，20–30紧张，>30极度恐慌。"},
    {"id": "us10y", "name": "10Y美债利率", "group": "macro", "yf": "^TNX", "tc": "", "unit": "%", "plain_note": "全球资产定价之锚，收益率飙升通常压制科技股估值。"},
    {"id": "usdcny", "name": "美元/人民币", "group": "macro", "yf": "CNY=X", "tc": "", "unit": "", "plain_note": "数字升表示美元强、人民币弱；影响港股与外资流向。"},
    {"id": "btc", "name": "比特币 BTC", "group": "macro", "yf": "BTC-USD", "tc": "", "unit": "美元", "plain_note": "高波动加密资产，不建议新手重仓，仅作风险偏好观察。"},
]


def parse_yahoo_chart(payload: dict[str, Any]) -> dict[str, Any] | None:
    results = ((payload.get("chart") or {}).get("result")) or []
    if not results:
        return None
    item = results[0] or {}
    meta = item.get("meta") or {}
    price = core._safe_float(meta.get("regularMarketPrice"))
    if price is None or price <= 0:
        return None
    closes_raw = (((item.get("indicators") or {}).get("quote") or [{}])[0]).get("close") or []
    closes = [round(float(c), 4) for c in closes_raw if c is not None and core._safe_float(c) is not None and float(c) > 0]
    if closes:
        closes[-1] = round(price, 4)
    prev = closes[-2] if len(closes) >= 2 else core._safe_float(meta.get("chartPreviousClose"))
    chg = (price / prev - 1.0) if (prev and prev > 0) else 0.0
    ts = meta.get("regularMarketTime")
    dt_str = (
        datetime.fromtimestamp(float(ts), tz=UTC).astimezone(BEIJING_TZ).strftime("%Y-%m-%d")
        if ts
        else ""
    )
    return {
        "price": round(price, 4 if price < 20 else 2),
        "change_1d": round(chg, 4),
        "sparkline": closes[-5:] if closes else [round(price, 2)],
        "date": dt_str,
    }


def fetch_tencent_global_map(client: httpx.Client) -> dict[str, dict[str, Any]]:
    syms = [a["tc"] for a in GLOBAL_ASSETS if a.get("tc")]
    out: dict[str, dict[str, Any]] = {}
    if not syms:
        return out
    try:
        r = client.get(TENCENT_QUOTE_URL.format(syms=",".join(syms)), timeout=12.0)
        for line in r.text.splitlines():
            if '="' not in line:
                continue
            key = line.split("=", 1)[0].replace("v_", "").strip()
            parts = line.split('="', 1)[1].rstrip('";').split("~")
            if len(parts) < 34:
                continue
            px = core._safe_float(parts[3])
            chg_pct = core._safe_float(parts[32])
            raw_ts = parts[30].strip() if len(parts) > 30 else ""
            dt_fmt = ""
            if len(raw_ts) >= 8 and raw_ts[:8].isdigit():
                dt_fmt = f"{raw_ts[:4]}-{raw_ts[4:6]}-{raw_ts[6:8]}"
            elif len(raw_ts) >= 10 and raw_ts[4] in {"-", "/"} and raw_ts[7] in {"-", "/"}:
                dt_fmt = raw_ts[:10].replace("/", "-")
            if px is not None and px > 0:
                out[key] = {
                    "price": round(px, 2),
                    "change_1d": round((chg_pct or 0.0) / 100.0, 4),
                    "sparkline": [round(px, 2)],
                    "date": dt_fmt,
                }
    except Exception:  # noqa: BLE001
        pass
    return out


def fetch_global_assets(client: httpx.Client) -> list[dict[str, Any]]:
    tc_map = fetch_tencent_global_map(client)
    out: list[dict[str, Any]] = []
    for spec in GLOBAL_ASSETS:
        parsed: dict[str, Any] | None = None
        yf_sym = spec.get("yf") or ""
        if yf_sym:
            try:
                r = client.get(YAHOO_CHART_URL.format(sym=yf_sym), timeout=12.0)
                if r.status_code == 200:
                    parsed = parse_yahoo_chart(r.json())
            except Exception:  # noqa: BLE001
                parsed = None
        if not parsed and spec.get("tc") in tc_map:
            parsed = tc_map[spec["tc"]]
        if not parsed:
            continue
        # Always prefer Tencent official closing/live quote for China/HK/US indices while keeping Yahoo 5d sparkline
        tc_sym = spec.get("tc") or ""
        if tc_sym in tc_map and spec["group"] in {"cn_hk", "us"}:
            tc_q = tc_map[tc_sym]
            parsed["price"] = tc_q["price"]
            parsed["change_1d"] = tc_q["change_1d"]
            if tc_q.get("date"):
                parsed["date"] = tc_q["date"]
            if parsed.get("sparkline"):
                parsed["sparkline"][-1] = tc_q["price"]
        out.append({
            "id": spec["id"],
            "name": spec["name"],
            "group": spec["group"],
            "unit": spec["unit"],
            "plain_note": spec["plain_note"],
            "price": parsed["price"],
            "change_1d": parsed["change_1d"],
            "sparkline": parsed["sparkline"],
            "date": parsed["date"],
        })
    return out


def parse_cnn_fear_greed(payload: dict[str, Any]) -> dict[str, Any] | None:
    fg = payload.get("fear_and_greed")
    if not isinstance(fg, dict):
        return None
    score = core._safe_float(fg.get("score"))
    if score is None:
        return None
    score_r = round(max(0.0, min(100.0, score)), 1)
    if score_r < 25:
        regime, tone, plain = "极度恐慌", "cold", "美股大家吓坏了，历史上往往伴随好资产打折机会，但波动仍大、宜分批。"
    elif score_r < 45:
        regime, tone, plain = "恐慌", "cool", "美股情绪偏谨慎，比狂热时更安全，适合按计划定投标普500/纳指。"
    elif score_r < 55:
        regime, tone, plain = "中性", "neutral", "美股不狂热也不恐慌，维持正常定投节奏即可。"
    elif score_r < 75:
        regime, tone, plain = "贪婪", "warm", "美股市场情绪偏乐观，避免盲目追高热门股，注意分散。"
    else:
        regime, tone, plain = "极度贪婪", "hot", "美股情绪亢奋拥挤，安全边际变薄，留足现金别追涨。"

    hist_raw = ((payload.get("fear_and_greed_historical") or {}).get("data")) or []
    series = []
    for pt in hist_raw[-60:]:
        x_ms = pt.get("x")
        y_val = core._safe_float(pt.get("y"))
        if x_ms is not None and y_val is not None:
            dt = datetime.fromtimestamp(float(x_ms) / 1000.0, tz=UTC).strftime("%Y-%m-%d")
            series.append({"d": dt, "v": round(y_val, 1)})

    ts_raw = str(fg.get("timestamp") or "")[:10]
    return {
        "score": score_r,
        "rating_en": str(fg.get("rating") or ""),
        "regime": regime,
        "tone": tone,
        "plain_summary": plain,
        "prev_close": round(core._safe_float(fg.get("previous_close")) or score_r, 1),
        "prev_1w": round(core._safe_float(fg.get("previous_1_week")) or score_r, 1),
        "prev_1m": round(core._safe_float(fg.get("previous_1_month")) or score_r, 1),
        "date": ts_raw,
        "series": series,
    }


def fetch_cnn_fear_greed(client: httpx.Client) -> dict[str, Any]:
    try:
        r = client.get(
            CNN_FG_URL,
            headers={
                "Referer": "https://edition.cnn.com/markets/fear-and-greed",
                "Origin": "https://edition.cnn.com",
            },
            timeout=15.0,
        )
        if r.status_code == 200:
            parsed = parse_cnn_fear_greed(r.json())
            if parsed:
                return parsed
    except Exception as exc:  # noqa: BLE001
        print(f"[WARN] CNN Fear & Greed unavailable: {exc}", file=sys.stderr)
    return {
        "score": 50.0,
        "rating_en": "unavailable",
        "regime": "暂不可用",
        "tone": "neutral",
        "plain_summary": "美股情绪接口暂时不可用，请以美股指数及 VIX 波动率作为辅助参考。",
        "prev_close": 50.0,
        "prev_1w": 50.0,
        "prev_1m": 50.0,
        "date": "",
        "series": [],
    }


def write_global_snapshot_atomic(snapshot: dict[str, Any], target_path: Path = OUTPUT_PATH) -> None:
    target_path.parent.mkdir(parents=True, exist_ok=True)
    ga = len(snapshot.get("global_assets") or [])
    idx = len(snapshot.get("indices") or [])
    stk = len(snapshot.get("stocks") or [])
    if ga < 8 or idx < 15 or stk < 140 or sum(s.get("exch")=="HK" for s in snapshot["stocks"]) < 7:
        raise RuntimeError(f"Refusing to write degraded global snapshot: assets={ga}, indices={idx}, stocks={stk}")
    if target_path.exists():
        try:
            old = json.loads(target_path.read_text(encoding="utf-8"))
            fresh = {(s["exch"],s["code"]) for s in snapshot["stocks"]}
            target = {(s["exch"],s["code"]) for s in core.STOCK_POOL}
            for row in old.get("stocks", []):
                key = (row["exch"],row["code"])
                if key in target - fresh:
                    snapshot["stocks"].append({**row,"stale":True})
            snapshot["meta"]["stock_count"] = len(snapshot["stocks"])
            old_meta = old.get("meta") or {}
            new_meta = snapshot.setdefault("meta", {})
            stale_sections: list[str] = list(new_meta.get("stale_sections") or [])

            # Inherit prior market breadth if both breadth sources failed / returned incomplete universe
            old_breadth = old.get("breadth") if isinstance(old.get("breadth"), dict) else None
            new_breadth = snapshot.get("breadth") if isinstance(snapshot.get("breadth"), dict) else None
            if (
                old_breadth is not None
                and new_breadth is not None
                and int(new_breadth.get("total_stocks") or 0) < 3000
                and int(old_breadth.get("total_stocks") or 0) >= 3000
            ):
                snapshot["breadth"] = {**old_breadth, "stale": True}
                if "breadth" not in stale_sections:
                    stale_sections.append("breadth")

            # Inherit prior US CNN Fear & Greed if upstream returned unavailable
            old_us = old.get("us_sentiment") if isinstance(old.get("us_sentiment"), dict) else None
            new_us = snapshot.get("us_sentiment") if isinstance(snapshot.get("us_sentiment"), dict) else None
            if (
                old_us is not None
                and new_us is not None
                and str(new_us.get("rating_en") or "") == "unavailable"
                and str(old_us.get("rating_en") or "") not in ("", "unavailable")
            ):
                snapshot["us_sentiment"] = {**old_us, "stale": True}
                if "us_sentiment" not in stale_sections:
                    stale_sections.append("us_sentiment")

            if stale_sections:
                new_meta["stale_sections"] = stale_sections

            # Compare ashare_trade_date (decoupled from 24/7 crypto) to avoid weekend BTC date regressions
            old_ashare_dt = str(old_meta.get("ashare_trade_date") or "")
            new_ashare_dt = str(new_meta.get("ashare_trade_date") or "")
            if old_ashare_dt and new_ashare_dt:
                if new_ashare_dt < old_ashare_dt:
                    raise RuntimeError(
                        f"Refusing to regress global snapshot ashare_trade_date from {old_ashare_dt} to {new_ashare_dt}"
                    )
            else:
                old_dt = str(old_meta.get("latest_date") or "")
                new_dt = str(new_meta.get("latest_date") or "")
                if old_dt and new_dt and new_dt < old_dt:
                    raise RuntimeError(f"Refusing to regress global snapshot date from {old_dt} to {new_dt}")
        except json.JSONDecodeError:
            pass
    tmp = target_path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(snapshot, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(target_path)


def build_global_snapshot() -> dict[str, Any]:
    now_bj = datetime.now(UTC).astimezone(BEIJING_TZ)
    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
    }
    with httpx.Client(timeout=18.0, headers=headers, follow_redirects=True) as client:
        global_assets = fetch_global_assets(client)
        us_sentiment = fetch_cnn_fear_greed(client)

    ashare = core.build_snapshot()
    # Exclude 24/7 crypto (e.g. BTC-USD) so weekend crypto fetches never skew equity snapshot dates
    date_candidates = [
        str(ashare["meta"].get("latest_trade_date") or ""),
        *[str(a.get("date") or "") for a in global_assets if a.get("date") and a.get("id") != "btc"],
        str(us_sentiment.get("date") or ""),
    ]
    latest_date = max(
        [d for d in date_candidates if d] or [now_bj.strftime("%Y-%m-%d")],
    )

    return {
        "meta": {
            "generated_at": now_bj.isoformat(),
            "latest_date": latest_date,
            "ashare_trade_date": ashare["meta"]["latest_trade_date"],
            "global_asset_count": len(global_assets),
            "index_count": ashare["meta"]["index_count"],
            "stock_count": ashare["meta"]["stock_count"],
            "stock_errors": ashare["meta"]["stock_errors"],
            "sources": ["yahoo_finance", "cnn_fear_greed", *ashare["meta"]["sources"]],
            "version": "wealth-compass-global-v1",
        },
        "global_assets": global_assets,
        "us_sentiment": us_sentiment,
        "thermometer": ashare["thermometer"],
        "treasury": ashare["treasury"],
        "erp": ashare["erp"],
        "breadth": ashare["breadth"],
        "margin": ashare["margin"],
        "indices": ashare["indices"],
        "stocks": ashare["stocks"],
    }


def main() -> int:
    snap = build_global_snapshot()
    write_global_snapshot_atomic(snap, OUTPUT_PATH)
    kb = OUTPUT_PATH.stat().st_size / 1024.0
    print(f"[OK] Wrote {OUTPUT_PATH} ({kb:.1f} KB) latest={snap['meta']['latest_date']}")
    print(f"[DUAL] A股={snap['thermometer']['temperature']}°({snap['thermometer']['regime']}) | 美股CNN={snap['us_sentiment']['score']}({snap['us_sentiment']['regime']})")
    m = snap.get("margin") or {}
    print(f"[COVERAGE] assets={len(snap['global_assets'])} indices={len(snap['indices'])} stocks={len(snap['stocks'])} margin_pts={len(m.get('series') or [])} margin_bal={m.get('balance_yi')} erp_pts={len((snap.get('erp') or {}).get('series') or [])} errors={snap['meta']['stock_errors']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
