"""Multi-platform personal finance news noise-filter collector for 明镜理财 (Wealth Compass).

Sources (all public, zero API keys):
- YouTube official Atom RSS (10 verified Chinese + English finance channels, with thumbnails)
- Xueqiu (雪球) hot posts & today topics via RSSHub (filters short spam)
- X native posts via RSSHub
- Classic investing blogs & macro essays (8 RSS/Atom feeds)
- WallstreetCN macro articles

Zero-key automatic Chinese translation via translate.googleapis.com gtx endpoint
with numeric delimiter `|||9911|||`, 6-worker concurrency, 180s time budget, and
persistent caching across incremental merges.
"""

from __future__ import annotations

import hashlib
import html
import json
import math
import re
import sys
import time
import xml.etree.ElementTree as ET
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import UTC, datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import Any
from urllib.parse import parse_qsl, quote, urlencode, urlparse, urlunparse

import httpx

APP_ROOT = Path(__file__).resolve().parents[1]
SOURCES_PATH = APP_ROOT / "scripts" / "sources.json"
OUTPUT_PATH = APP_ROOT / "public" / "data" / "news-snapshot.json"
BEIJING_TZ = timezone(timedelta(hours=8))

RETENTION_DAYS = 90
MAX_ITEMS = 500
_GTRANS_URL = "https://translate.googleapis.com/translate_a/single"
_TRANS_SEP = "\n|||9911|||\n"
_TRANS_SEP_RE = re.compile(r"\s*\|\|\|\s*9911\s*\|\|\|\s*")

_TAG_RE = re.compile(r"<[^>]+>")
_SPACE_RE = re.compile(r"\s+")
_CJK_RE = re.compile(r"[\u4e00-\u9fff]")
_STRIP_QUERY_KEYS = {"utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "ref", "s", "t"}

TOPIC_KEYWORDS: dict[str, tuple[str, ...]] = {
    "beginner": ("beginner", "scam", "fraud", "saving", "budget", "emergency", "debt", "mistake", "personal finance", "psychology", "habit", "小白", "新手", "防骗", "避坑", "储蓄", "应急", "负债", "保本", "心态", "消费"),
    "macro": ("fed", "interest rate", "inflation", "tariff", "treasury", "bond", "economy", "gdp", "currency", "dollar", "gold", "recession", "central bank", "宏观", "美联储", "利率", "降息", "加息", "通胀", "国债", "黄金", "汇率", "经济", "关税", "全球"),
    "index_dca": ("index fund", "etf", "s&p 500", "dca", "dollar cost", "allocation", "rebalance", "dividend", "vanguard", "bogle", "portfolio", "指数", "定投", "宽基", "配置", "再平衡", "红利", "股息", "沪深300", "标普500", "纳斯达克", "基金"),
    "companies": ("earnings", "valuation", "moat", "pe ", "roe", "balance sheet", "buffett", "berkshire", "apple", "nvidia", "tencent", "stock", "财报", "估值", "护城河", "巴菲特", "茅台", "腾讯", "苹果", "英伟达", "营收", "利润", "龙头", "白马", "个股"),
    "wealth": ("wealth", "compounding", "freedom", "rich", "money", "equity", "career", "leverage", "wisdom", "decision", "life", "财富", "复利", "自由", "致富", "认知", "思维", "长期主义", "人生", "创业", "资产"),
    "tech_ai": ("ai", "llm", "gpt", "claude", "agent", "chip", "semiconductor", "gpu", "software", "robot", "cloud", "startup", "科技", "人工智能", "大模型", "芯片", "半导体", "算力", "机器人", "开源", "互联网"),
}


def strip_html(raw: str) -> str:
    if not raw:
        return ""
    text = html.unescape(raw)
    text = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", text, flags=re.IGNORECASE | re.DOTALL)
    text = re.sub(r"<br\s*/?>|</p>|</li>|</div>|</h[1-6]>", "\n", text, flags=re.IGNORECASE)
    text = _TAG_RE.sub(" ", text)
    lines = [_SPACE_RE.sub(" ", ln).strip() for ln in text.splitlines()]
    return "\n".join(ln for ln in lines if ln).strip()


def canonicalize_url(url: str) -> str:
    u = (url or "").strip()
    if not u:
        return ""
    p = urlparse(u)
    host = p.netloc.lower()
    if host.startswith("www."):
        host = host[4:]
    if host == "twitter.com":
        host = "x.com"
    q = [(k, v) for k, v in parse_qsl(p.query, keep_blank_values=False) if k.lower() not in _STRIP_QUERY_KEYS]
    return urlunparse((p.scheme or "https", host, p.path.rstrip("/") or "/", "", urlencode(q), ""))


def item_id_of(url: str, title: str) -> str:
    norm = re.sub(r"[^a-z0-9\u4e00-\u9fff]+", "", (title or "").lower())[:80]
    key = canonicalize_url(url) or norm
    return hashlib.sha1(key.encode("utf-8")).hexdigest()[:16]


def detect_lang(text: str) -> str:
    if not text:
        return "en"
    cjk = len(_CJK_RE.findall(text))
    return "zh" if cjk >= max(3, len(text) * 0.08) else "en"


def parse_dt(raw: str | int | float | None, fallback: datetime | None = None) -> datetime:
    fb = fallback or datetime.now(UTC)
    if raw is None or raw == "":
        return fb
    if isinstance(raw, (int, float)):
        try:
            return datetime.fromtimestamp(float(raw), tz=UTC)
        except (OSError, ValueError, OverflowError):
            return fb
    s = str(raw).strip()
    try:
        dt = parsedate_to_datetime(s)
        return dt.replace(tzinfo=UTC) if dt.tzinfo is None else dt.astimezone(UTC)
    except (TypeError, ValueError):
        pass
    try:
        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        return dt.replace(tzinfo=UTC) if dt.tzinfo is None else dt.astimezone(UTC)
    except ValueError:
        return fb


def _local_tag(tag: str) -> str:
    return tag.split("}", 1)[-1].lower() if "}" in tag else tag.lower()


def parse_youtube_atom(xml_text: str) -> list[dict[str, Any]]:
    xml_clean = re.sub(r"^\s*<\?xml[^>]*\?>", "", xml_text.strip(), count=1)
    xml_clean = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", xml_clean)
    root = ET.fromstring(xml_clean)
    out: list[dict[str, Any]] = []
    for entry in root:
        if _local_tag(entry.tag) != "entry":
            continue
        vid = ""
        title = ""
        link = ""
        pub = ""
        desc = ""
        thumb = ""
        for ch in entry:
            ln = _local_tag(ch.tag)
            if ln == "videoid":
                vid = (ch.text or "").strip()
            elif ln == "title":
                title = (ch.text or "").strip()
            elif ln == "link":
                href = ch.attrib.get("href", "")
                if href and not link:
                    link = href.strip()
            elif ln == "published":
                pub = (ch.text or "").strip()
            elif ln == "group":
                for sub in ch:
                    sln = _local_tag(sub.tag)
                    if sln == "description":
                        desc = (sub.text or "").strip()
                    elif sln == "thumbnail" and not thumb:
                        thumb = sub.attrib.get("url", "").strip()
        if not thumb and vid:
            thumb = f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"
        if not link and vid:
            link = f"https://www.youtube.com/watch?v={vid}"
        if title and link:
            out.append({
                "title": title,
                "url": link,
                "body": desc or title,
                "published_raw": pub,
                "thumbnail": thumb,
            })
    return out


def parse_rss_or_atom(xml_text: str) -> list[dict[str, Any]]:
    xml_clean = re.sub(r"^\s*<\?xml[^>]*\?>", "", xml_text.strip(), count=1)
    xml_clean = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", xml_clean)
    root = ET.fromstring(xml_clean)
    items: list[dict[str, Any]] = []
    if _local_tag(root.tag) == "rss" or root.findall(".//item"):
        for node in root.findall(".//item"):
            title = link = desc = content = pub = author = ""
            for ch in node:
                ln = _local_tag(ch.tag)
                if ln == "title":
                    title = (ch.text or "").strip()
                elif ln == "link":
                    link = (ch.text or "").strip()
                elif ln == "description":
                    desc = ch.text or ""
                elif ln == "encoded":
                    content = ch.text or ""
                elif ln in {"pubdate", "date"}:
                    pub = (ch.text or "").strip()
                elif ln in {"author", "creator"}:
                    author = (ch.text or "").strip()
            items.append({"title": title, "url": link, "body": content or desc, "published_raw": pub, "author": author})
    else:
        for node in root:
            if _local_tag(node.tag) != "entry":
                continue
            title = link = summary = content = pub = ""
            for ch in node:
                ln = _local_tag(ch.tag)
                if ln == "title":
                    title = (ch.text or "").strip()
                elif ln == "link":
                    href = ch.attrib.get("href", "")
                    if href and (not link or ch.attrib.get("rel", "alternate") == "alternate"):
                        link = href.strip()
                elif ln == "summary":
                    summary = ch.text or ""
                elif ln == "content":
                    content = ch.text or ""
                elif ln in {"published", "updated"} and not pub:
                    pub = (ch.text or "").strip()
            items.append({"title": title, "url": link, "body": content or summary, "published_raw": pub, "author": ""})
    return items


def classify_topic(title: str, body: str, hint: str) -> tuple[str, list[str]]:
    text = f"{title} {title} {body[:1000]}".lower()
    scores = {t: 0.0 for t in TOPIC_KEYWORDS}
    if hint in scores:
        scores[hint] += 2.5
    matched: list[tuple[float, str]] = []
    for topic, kws in TOPIC_KEYWORDS.items():
        for kw in kws:
            if kw in text:
                w = 1.6 if kw in title.lower() else 1.0
                scores[topic] += w
                matched.append((w, kw.strip()))
    best = max(scores, key=lambda k: scores[k])
    tags: list[str] = []
    for _, kw in sorted(matched, key=lambda x: -x[0]):
        if kw not in tags and len(kw) <= 16:
            tags.append(kw)
        if len(tags) >= 3:
            break
    if not tags:
        labels = {"beginner": "入门", "macro": "宏观", "index_dca": "指数定投", "companies": "财报", "wealth": "财商", "tech_ai": "科技"}
        tags = [labels.get(best, "精选")]
    return best, tags


def extract_takeaways(title: str, body: str, lang: str) -> list[str]:
    cleaned = [ln.strip(" -•*·") for ln in body.splitlines() if len(ln.strip()) >= 16]
    if not cleaned:
        return [title[:120]] if title else []
    sep = r"[。！？；\n]+" if lang == "zh" else r"(?<=[.!?])\s+|\n+"
    out: list[str] = []
    for chunk in cleaned[:8]:
        for s in re.split(sep, chunk):
            s = s.strip()
            if len(s) >= (14 if lang == "zh" else 30):
                out.append(s[:150] + ("…" if len(s) > 150 else ""))
            if len(out) >= 3:
                return out
    return out[:3] if out else [cleaned[0][:150]]


def score_item(weight: float, body_len: int, pub_dt: datetime, now: datetime, kind: str) -> int:
    s = 38.0 * max(0.4, min(1.0, weight))
    depth_target = 300.0 if kind in {"video", "flash"} else (450.0 if kind == "community" else 1300.0)
    s += 28.0 * (0.3 + 0.7 * min(1.0, body_len / depth_target))
    age_days = max(0.0, (now - pub_dt).total_seconds() / 86400.0)
    s += 34.0 * math.exp(-age_days / 18.0)
    return max(10, min(99, round(s)))


def translate_text_zh(client: httpx.Client, text: str, max_chunk: int = 1200) -> str:
    raw = (text or "").strip()
    if not raw:
        return ""
    chunks: list[str] = []
    cur = raw
    while len(cur) > max_chunk:
        idx = max(cur.rfind("\n", 0, max_chunk), cur.rfind(". ", 0, max_chunk), cur.rfind(" ", 0, max_chunk))
        if idx < max_chunk // 3:
            idx = max_chunk
        chunks.append(cur[:idx].strip())
        cur = cur[idx:].strip()
    if cur:
        chunks.append(cur)
    parts: list[str] = []
    for ch in chunks:
        url = f"{_GTRANS_URL}?client=gtx&sl=auto&tl=zh-CN&dt=t&q={quote(ch)}"
        ok = False
        for attempt in range(2):
            try:
                r = client.get(url, timeout=12.0)
                if r.status_code == 200:
                    data = r.json()
                    if isinstance(data, list) and data and isinstance(data[0], list):
                        seg = "".join(str(p[0]) for p in data[0] if p and p[0])
                        if seg.strip():
                            parts.append(seg.strip())
                            ok = True
                            break
                elif r.status_code == 429:
                    time.sleep(0.8 * (attempt + 1))
            except Exception:  # noqa: BLE001
                time.sleep(0.25)
        if not ok:
            return ""
    return "\n".join(parts).strip()


def _translate_one(it: dict[str, Any], client: httpx.Client) -> bool:
    title = str(it.get("title") or "").strip()
    summary = str(it.get("summary") or "").strip()
    tks = [str(x).strip() for x in (it.get("takeaways") or [])[:3] if str(x).strip()]
    packed = _TRANS_SEP.join([title, summary, *tks])
    out = translate_text_zh(client, packed)
    if out:
        segs = [s.strip() for s in _TRANS_SEP_RE.split(out)]
        if segs and segs[0] and not it.get("title_zh"):
            it["title_zh"] = segs[0][:160]
        if len(segs) >= 2 and segs[1] and not it.get("summary_zh"):
            it["summary_zh"] = segs[1][:600]
        if len(segs) > 2 and tks:
            tk_zh = [x[:200] for x in segs[2 : 2 + len(tks)] if x]
            if tk_zh:
                it["takeaways_zh"] = tk_zh
    if it.get("summary_zh") and not it.get("body_excerpt_zh"):
        it["body_excerpt_zh"] = it["summary_zh"]
    return bool(it.get("title_zh") or it.get("summary_zh"))


def translate_english_items(
    client: httpx.Client,
    items: list[dict[str, Any]],
    *,
    max_per_run: int = 200,
    max_workers: int = 6,
    time_budget_seconds: float = 180.0,
) -> int:
    targets = [
        it for it in items
        if (it.get("lang") == "en" or detect_lang(it.get("title", "")) == "en")
        and not (it.get("title_zh") and it.get("summary_zh"))
    ][:max_per_run]
    if not targets:
        return 0
    t0 = time.monotonic()
    ok_cnt = 0
    if max_workers <= 1 or len(targets) <= 2:
        for it in targets:
            if time.monotonic() - t0 > time_budget_seconds:
                break
            if _translate_one(it, client):
                ok_cnt += 1
        return ok_cnt

    with ThreadPoolExecutor(max_workers=max_workers) as pool:
        futs = [pool.submit(_translate_one, it, client) for it in targets]
        for i, fut in enumerate(as_completed(futs), 1):
            try:
                if fut.result():
                    ok_cnt += 1
            except Exception:  # noqa: BLE001
                pass
            if i % 25 == 0:
                print(f"[TRANSLATE] {i}/{len(targets)} done ({ok_cnt} ok, {time.monotonic() - t0:.1f}s)", flush=True)
            if time.monotonic() - t0 > time_budget_seconds:
                for rem in futs:
                    rem.cancel()
                break
    return ok_cnt


def normalize_and_merge(
    raw_records: list[dict[str, Any]],
    existing_items: list[dict[str, Any]],
    *,
    now: datetime,
) -> tuple[list[dict[str, Any]], int]:
    cutoff = now - timedelta(days=RETENTION_DAYS)
    by_id: dict[str, dict[str, Any]] = {}
    for old in existing_items:
        if old.get("id"):
            by_id[old["id"]] = dict(old)
    seen_titles = {re.sub(r"[^a-z0-9\u4e00-\u9fff]+", "", (x.get("title") or "").lower())[:60] for x in by_id.values()}
    new_cnt = 0
    for rec in raw_records:
        url = canonicalize_url(rec.get("url") or "")
        title = _SPACE_RE.sub(" ", strip_html(str(rec.get("title") or ""))).strip()
        if not title or not url:
            continue
        fid = item_id_of(url, title)
        tkey = re.sub(r"[^a-z0-9\u4e00-\u9fff]+", "", title.lower())[:60]
        if fid in by_id or (tkey and tkey in seen_titles):
            continue
        body = strip_html(str(rec.get("body") or title))[:1200]
        pub_dt = parse_dt(rec.get("published_raw"), fallback=now)
        if pub_dt > now + timedelta(days=1):
            pub_dt = now
        lang = rec.get("lang") or detect_lang(f"{title} {body[:200]}")
        topic, tags = classify_topic(title, body, rec.get("topic_hint", "macro"))
        kind = rec.get("kind", "essay")
        q_score = score_item(float(rec.get("weight", 0.85)), len(body), pub_dt, now, kind)
        summary = body[:380] + ("…" if len(body) > 380 else "")
        by_id[fid] = {
            "id": fid,
            "title": title[:160],
            "summary": summary,
            "body_excerpt": body[:1200],
            "url": url,
            "author": rec.get("author") or rec.get("source_name") or "",
            "source_name": rec.get("source_name") or "",
            "platform": rec.get("platform") or "web",
            "kind": kind,
            "topic": topic,
            "tags": tags,
            "lang": lang,
            "thumbnail": rec.get("thumbnail") or "",
            "published_at": pub_dt.isoformat(),
            "published_date": pub_dt.astimezone(BEIJING_TZ).strftime("%Y-%m-%d"),
            "quality_score": q_score,
            "takeaways": extract_takeaways(title, body, lang),
        }
        seen_titles.add(tkey)
        new_cnt += 1

    kept = [it for it in by_id.values() if parse_dt(it.get("published_at"), fallback=now) >= cutoff or it.get("quality_score", 0) >= 75]
    kept.sort(key=lambda x: (x.get("published_at", ""), x.get("quality_score", 0)), reverse=True)
    return kept[:MAX_ITEMS], new_cnt


def pick_top6(items: list[dict[str, Any]]) -> list[str]:
    pool = sorted(items[:140], key=lambda x: (x.get("quality_score", 0), x.get("published_at", "")), reverse=True)
    chosen: list[str] = []
    # Guarantee format diversity first: 2 videos + 2 community (xueqiu/x) + 2 essay/flash
    for want_kind, limit in (("video", 2), ("community", 2), ("essay", 1), ("flash", 1)):
        got = 0
        for it in pool:
            if it["id"] not in chosen and it.get("kind") == want_kind:
                chosen.append(it["id"])
                got += 1
                if got >= limit:
                    break
    for it in pool:
        if it["id"] not in chosen:
            chosen.append(it["id"])
        if len(chosen) >= 6:
            break
    return chosen[:6]


def write_news_snapshot_atomic(snapshot: dict[str, Any], target_path: Path = OUTPUT_PATH) -> None:
    target_path.parent.mkdir(parents=True, exist_ok=True)
    cnt = len(snapshot.get("items") or [])
    if cnt == 0:
        raise RuntimeError("Refusing to write empty news snapshot")
    if target_path.exists():
        try:
            old = json.loads(target_path.read_text(encoding="utf-8"))
            old_cnt = len(old.get("items") or [])
            if old_cnt >= 20 and cnt < old_cnt * 0.5:
                raise RuntimeError(f"Refusing to shrink news snapshot from {old_cnt} to {cnt}")
        except json.JSONDecodeError:
            pass
    tmp = target_path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(snapshot, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(target_path)


def build_news_snapshot() -> dict[str, Any]:
    cfg = json.loads(SOURCES_PATH.read_text(encoding="utf-8"))
    now = datetime.now(UTC)
    now_bj = now.astimezone(BEIJING_TZ)
    existing: list[dict[str, Any]] = []
    if OUTPUT_PATH.exists():
        try:
            existing = json.loads(OUTPUT_PATH.read_text(encoding="utf-8")).get("items") or []
        except json.JSONDecodeError:
            existing = []

    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
    }
    raw: list[dict[str, Any]] = []
    health: dict[str, dict[str, Any]] = {}

    with httpx.Client(timeout=15.0, headers=headers, follow_redirects=True) as client:
        # 1. YouTube official Atom RSS
        yt_ok = 0
        for ch in cfg.get("youtube_channels") or []:
            cid = ch["channel_id"]
            try:
                r = client.get(f"https://www.youtube.com/feeds/videos.xml?channel_id={cid}")
                r.raise_for_status()
                vids = parse_youtube_atom(r.text)[:6]
                for v in vids:
                    raw.append({
                        **v,
                        "author": ch["name"],
                        "source_name": ch["name"],
                        "platform": "youtube",
                        "kind": "video",
                        "lang": ch.get("lang", "en"),
                        "topic_hint": ch.get("topic_hint", "macro"),
                        "weight": ch.get("weight", 0.90),
                    })
                health[ch["id"]] = {"name": f"YT·{ch['name']}", "status": "ok" if vids else "empty", "count": len(vids)}
                if vids:
                    yt_ok += 1
            except Exception as exc:  # noqa: BLE001
                health[ch["id"]] = {"name": f"YT·{ch['name']}", "status": "error", "count": 0, "error": type(exc).__name__}

        # 2. Xueqiu hot posts & today topics via RSSHub
        for xq in cfg.get("xueqiu_feeds") or []:
            try:
                r = client.get(xq["url"])
                r.raise_for_status()
                entries = parse_rss_or_atom(r.text)[:20]
                kept = 0
                for e in entries:
                    body = strip_html(e.get("body") or "")
                    title = strip_html(e.get("title") or "")
                    if len(body) + len(title) < 25:
                        continue
                    raw.append({
                        "title": title[:120] if title else body[:60],
                        "body": body or title,
                        "url": e["url"],
                        "author": e.get("author") or xq["name"],
                        "source_name": xq["name"],
                        "platform": "xueqiu",
                        "kind": "community",
                        "lang": "zh",
                        "topic_hint": xq.get("topic_hint", "companies"),
                        "weight": xq.get("weight", 0.84),
                        "published_raw": e.get("published_raw") or "",
                    })
                    kept += 1
                health[xq["id"]] = {"name": xq["name"], "status": "ok" if kept else "empty", "count": kept}
            except Exception as exc:  # noqa: BLE001
                health[xq["id"]] = {"name": xq["name"], "status": "error", "count": 0, "error": type(exc).__name__}

        # 3. X native posts via RSSHub
        x_base = (cfg.get("default_rsshub_instances") or ["https://rsshub.ktachibana.party"])[0].rstrip("/")
        x_total = 0
        for hcfg in cfg.get("x_handles") or []:
            try:
                r = client.get(f"{x_base}/twitter/user/{hcfg['handle']}")
                if r.status_code != 200:
                    continue
                entries = parse_rss_or_atom(r.text)[:6]
                for e in entries:
                    body = strip_html(e.get("body") or "")
                    if len(body) < 35:
                        continue
                    raw.append({
                        "title": body.splitlines()[0][:100],
                        "body": body,
                        "url": e["url"],
                        "author": hcfg["author"],
                        "source_name": f"X · @{hcfg['handle']}",
                        "platform": "x",
                        "kind": "community",
                        "topic_hint": hcfg.get("topic_hint", "wealth"),
                        "weight": hcfg.get("weight", 0.90),
                        "published_raw": e.get("published_raw") or "",
                    })
                    x_total += 1
            except Exception:  # noqa: BLE001
                continue
        health["x_native"] = {"name": "X 精选博主", "status": "ok" if x_total else "empty", "count": x_total}

        # 4. Author essays RSS
        for feed in cfg.get("rss_feeds") or []:
            try:
                r = client.get(feed["url"])
                r.raise_for_status()
                entries = parse_rss_or_atom(r.text)[:6]
                for e in entries:
                    raw.append({
                        "title": e["title"],
                        "body": e["body"],
                        "url": e["url"],
                        "author": feed["author"],
                        "source_name": feed["name"],
                        "platform": "blog",
                        "kind": "essay",
                        "topic_hint": feed.get("topic_hint", "wealth"),
                        "weight": feed.get("weight", 0.92),
                        "published_raw": e.get("published_raw") or "",
                    })
                health[feed["id"]] = {"name": feed["name"], "status": "ok" if entries else "empty", "count": len(entries)}
            except Exception as exc:  # noqa: BLE001
                health[feed["id"]] = {"name": feed["name"], "status": "error", "count": 0, "error": type(exc).__name__}

        # 5. WallstreetCN macro news
        wscn_url = cfg.get("wallstreetcn_url")
        if wscn_url:
            try:
                r = client.get(wscn_url)
                r.raise_for_status()
                arts = (((r.json().get("data") or {}).get("items")) or [])[:15]
                kept = 0
                for a in arts:
                    title = strip_html(str(a.get("title") or ""))
                    uri = str(a.get("uri") or "")
                    if not title or not uri:
                        continue
                    summary = strip_html(str(a.get("content_short") or title))
                    raw.append({
                        "title": title,
                        "body": summary,
                        "url": uri,
                        "author": (a.get("author") or {}).get("display_name") or "华尔街见闻",
                        "source_name": "华尔街见闻",
                        "platform": "wallstreetcn",
                        "kind": "flash",
                        "lang": "zh",
                        "topic_hint": "macro",
                        "weight": 0.85,
                        "published_raw": a.get("display_time") or "",
                    })
                    kept += 1
                health["wallstreetcn"] = {"name": "华尔街见闻", "status": "ok" if kept else "empty", "count": kept}
            except Exception as exc:  # noqa: BLE001
                health["wallstreetcn"] = {"name": "华尔街见闻", "status": "error", "count": 0, "error": type(exc).__name__}

        # 6. Merge & auto-translate English content to Chinese
        items, new_cnt = normalize_and_merge(raw, existing, now=now)
        translated_cnt = translate_english_items(client, items, max_per_run=200)

    by_topic = Counter(it["topic"] for it in items)
    by_kind = Counter(it["kind"] for it in items)
    by_platform = Counter(it["platform"] for it in items)
    top_picks = pick_top6(items)

    return {
        "meta": {
            "generated_at": now_bj.isoformat(),
            "latest_date": max((it["published_date"] for it in items), default=now_bj.strftime("%Y-%m-%d")),
            "new_this_run": new_cnt,
            "translated_this_run": translated_cnt,
            "version": "wealth-compass-news-v1",
        },
        "topics": cfg["topics"],
        "stats": {
            "total_items": len(items),
            "by_topic": {t["id"]: int(by_topic.get(t["id"], 0)) for t in cfg["topics"]},
            "by_kind": dict(by_kind),
            "by_platform": dict(by_platform),
            "today_picks": top_picks,
            "source_health": health,
        },
        "items": items,
    }


def main() -> int:
    snap = build_news_snapshot()
    write_news_snapshot_atomic(snap, OUTPUT_PATH)
    kb = OUTPUT_PATH.stat().st_size / 1024.0
    st = snap["stats"]
    ok_src = sum(1 for v in st["source_health"].values() if v["status"] == "ok")
    print(f"[OK] Wrote {OUTPUT_PATH} ({kb:.1f} KB) total={st['total_items']} new={snap['meta']['new_this_run']} translated={snap['meta']['translated_this_run']}")
    print(f"[PLATFORMS] {st['by_platform']}")
    print(f"[TOPICS] {st['by_topic']}")
    print(f"[SOURCES] {ok_src}/{len(st['source_health'])} ok")
    return 0


if __name__ == "__main__":
    sys.exit(main())
