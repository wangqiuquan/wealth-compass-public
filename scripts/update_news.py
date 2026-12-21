"""Multi-platform personal finance news noise-filter collector for 明镜理财 (Wealth Compass).

Unifies Wealth Compass & X-Digest ingestion engines into one snapshot:
- YouTube official Atom RSS (10 verified Chinese + English finance channels, with thumbnails)
- Xueqiu (雪球) hot posts & today topics via RSSHub (filters short <25-char spam)
- X native posts (12 handles):
    Priority: TWITTERAPI_IO_KEY -> X_BEARER_TOKEN -> RSSHUB_BASE_URL -> free community RSSHub
    + api.fxtwitter.com engagement enrichment for top 12 X posts (likes/retweets/replies/full text)
- Verified author essays (14 RSS/Atom feeds, kind="essay")
- Hacker News Algolia (points > 200, platform="hn", kind="community", engagement.points)
- WallstreetCN global information flow (kind="flash")

Optional Chinese LLM summarization:
  If GEMINI_API_KEY or OPENAI_API_KEY is set, upgrades up to 15 newly added top English items
  with Chinese titles and 3 concise key takeaways.

Zero-key automatic Chinese translation via translate.googleapis.com gtx endpoint
with numeric delimiter `|||9911|||`, 6-worker concurrency, 180s time budget, and
persistent caching across incremental merges.
"""

from __future__ import annotations

import hashlib
import html
import json
import math
import os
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
MAX_ITEMS = 600
MAX_FX_ENRICH = 12
_GTRANS_URL = "https://translate.googleapis.com/translate_a/single"
_TRANS_SEP = "\n|||9911|||\n"
_TRANS_SEP_RE = re.compile(r"\s*\|\|\|\s*9911\s*\|\|\|\s*")

_TAG_RE = re.compile(r"<[^>]+>")
_SPACE_RE = re.compile(r"\s+")
_CJK_RE = re.compile(r"[\u4e00-\u9fff]")
_TWEET_URL_RE = re.compile(r"https?://(?:www\.)?(?:x|twitter)\.com/([A-Za-z0-9_]+)/status/(\d+)")
_STRIP_QUERY_KEYS = {"utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "ref", "s", "t"}

TOPIC_KEYWORDS: dict[str, tuple[str, ...]] = {
    "beginner": ("beginner", "scam", "fraud", "saving", "budget", "emergency", "debt", "mistake", "personal finance", "psychology", "habit", "小白", "新手", "防骗", "避坑", "储蓄", "应急", "负债", "保本", "心态", "消费"),
    "macro": ("fed", "interest rate", "inflation", "tariff", "treasury", "bond", "economy", "gdp", "currency", "dollar", "gold", "recession", "central bank", "宏观", "美联储", "利率", "降息", "加息", "通胀", "国债", "黄金", "汇率", "经济", "关税", "全球"),
    "index_dca": ("index fund", "etf", "s&p 500", "dca", "dollar cost", "allocation", "rebalance", "dividend", "vanguard", "bogle", "portfolio", "指数", "定投", "宽基", "配置", "再平衡", "红利", "股息", "沪深300", "标普500", "纳斯达克", "基金"),
    "companies": ("earnings", "valuation", "moat", "pe ", "roe", "balance sheet", "buffett", "berkshire", "apple", "nvidia", "tencent", "stock", "bank", "banking", "ipo", "财报", "估值", "护城河", "巴菲特", "茅台", "腾讯", "苹果", "英伟达", "营收", "利润", "龙头", "白马", "个股", "银行"),
    "wealth": ("wealth", "compounding", "freedom", "rich", "money", "equity", "career", "leverage", "wisdom", "decision", "life", "thinking", "mindset", "growth", "财富", "复利", "自由", "致富", "认知", "思维", "长期主义", "人生", "创业", "资产", "成长", "读书"),
    "tech_ai": ("ai", "llm", "gpt", "claude", "gemini", "agent", "chip", "semiconductor", "gpu", "software", "robot", "cloud", "startup", "openai", "anthropic", "deepseek", "open source", "developer", "科技", "人工智能", "大模型", "芯片", "半导体", "算力", "机器人", "开源", "互联网", "编程"),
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


def estimate_read_minutes(text: str, lang: str, kind: str = "essay") -> int:
    if not text:
        return 1
    if kind == "video":
        return max(3, min(20, 8))
    if lang == "zh":
        chars = len(_CJK_RE.findall(text))
        return max(1, min(30, math.ceil(max(chars, len(text) * 0.5) / 380)))
    words = len(text.split())
    return max(1, min(30, math.ceil(words / 220)))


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


def _http_get(
    client: httpx.Client,
    url: str,
    *,
    headers: dict[str, str] | None = None,
    retries: int = 2,
) -> httpx.Response:
    last_err: Exception | None = None
    for attempt in range(retries + 1):
        try:
            r = client.get(url, headers=headers)
            r.raise_for_status()
            return r
        except Exception as exc:  # noqa: BLE001
            last_err = exc
            if attempt >= retries:
                break
            time.sleep(0.4 * (attempt + 1))
    assert last_err is not None
    raise last_err


def parse_youtube_atom(xml_text: str) -> list[dict[str, Any]]:
    xml_clean = re.sub(r"^\s*<\?xml[^>]*\?>", "", xml_text.strip(), count=1)
    xml_clean = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", xml_clean)
    root = ET.fromstring(xml_clean)
    out: list[dict[str, Any]] = []
    for entry in root:
        if _local_tag(entry.tag) != "entry":
            continue
        vid = title = link = pub = desc = thumb = ""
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
                    elif not link and ch.text:
                        link = ch.text.strip()
                elif ln == "summary":
                    summary = ch.text or ""
                elif ln == "content":
                    content = ch.text or ""
                elif ln in {"published", "updated"} and not pub:
                    pub = (ch.text or "").strip()
            items.append({"title": title, "url": link, "body": content or summary, "published_raw": pub, "author": ""})
    return items


def parse_fxtwitter_tweet(payload: dict[str, Any]) -> dict[str, Any] | None:
    tw = payload.get("tweet")
    if not isinstance(tw, dict):
        return None
    author = tw.get("author") or {}
    text = str(tw.get("text") or "").strip()
    if not text and isinstance(tw.get("article"), dict):
        art = tw["article"]
        text = f"{art.get('title', '')}\n{art.get('preview_text', '')}".strip()
    return {
        "text": text,
        "author_name": author.get("name") or author.get("screen_name") or "",
        "handle": author.get("screen_name") or "",
        "url": str(tw.get("url") or ""),
        "likes": int(tw.get("likes") or 0),
        "retweets": int(tw.get("retweets") or 0),
        "replies": int(tw.get("replies") or 0),
        "created_at": tw.get("created_at") or "",
    }


def classify_topic(title: str, body: str, hint: str) -> tuple[str, list[str]]:
    text = f"{title} {title} {body[:1200]}".lower()
    scores = {t: 0.0 for t in TOPIC_KEYWORDS}
    if hint in scores:
        scores[hint] += 2.6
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
        if kw not in tags and len(kw) <= 18:
            tags.append(kw)
        if len(tags) >= 4:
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
    for chunk in cleaned[:10]:
        for s in re.split(sep, chunk):
            s = s.strip()
            if len(s) >= (14 if lang == "zh" else 30):
                out.append(s[:160] + ("…" if len(s) > 160 else ""))
            if len(out) >= 3:
                return out
    return out[:3] if out else [cleaned[0][:160]]


def score_item(
    weight: float,
    body_len: int,
    pub_dt: datetime,
    now: datetime,
    kind: str,
    engagement: dict[str, int] | None = None,
) -> int:
    # 1. Source authority (0-35)
    s = 35.0 * max(0.4, min(1.0, weight))
    # 2. Content depth (0-25)
    depth_target = 300.0 if kind in {"video", "flash"} else (450.0 if kind == "community" else 1350.0)
    s += 25.0 * (0.25 + 0.75 * min(1.0, body_len / depth_target))
    # 3. Engagement signal (0-20)
    eng = engagement or {}
    likes = max(0, int(eng.get("likes") or 0))
    rts = max(0, int(eng.get("retweets") or 0))
    points = max(0, int(eng.get("points") or 0))
    if likes or rts:
        s += 20.0 * min(1.0, math.log1p(likes + rts * 2.5) / math.log1p(3000))
    elif points:
        s += 20.0 * min(1.0, math.log1p(points) / math.log1p(1000))
    else:
        s += 10.0 if kind in {"essay", "video"} else 7.0
    # 4. Recency (0-20)
    age_days = max(0.0, (now - pub_dt).total_seconds() / 86400.0)
    s += 20.0 * math.exp(-age_days / 21.0)
    return max(10, min(99, round(s)))


def fetch_x_via_twitterapi_io(
    client: httpx.Client,
    api_key: str,
    handles: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], dict[str, str]]:
    out: list[dict[str, Any]] = []
    errs: dict[str, str] = {}
    for h in handles:
        handle = h["handle"]
        try:
            r = _http_get(
                client,
                f"https://api.twitterapi.io/twitter/user/last_tweets?userName={handle}",
                headers={"X-API-Key": api_key},
                retries=1,
            )
            tweets = ((r.json().get("data") or {}).get("tweets")) or []
            for tw in tweets[:8]:
                if tw.get("isReply") or tw.get("retweeted_tweet"):
                    continue
                text = str(tw.get("text") or "").strip()
                if len(text) < 45:
                    continue
                tid = str(tw.get("id") or "")
                url = f"https://x.com/{handle}/status/{tid}" if tid else f"https://x.com/{handle}"
                out.append({
                    "title": text.splitlines()[0][:100],
                    "body": text[:2000],
                    "url": url,
                    "author": h.get("author") or h.get("name") or handle,
                    "source_name": f"X · @{handle}",
                    "platform": "x",
                    "kind": "community",
                    "lang": h.get("lang") or detect_lang(text),
                    "topic_hint": h.get("topic_hint", "wealth"),
                    "weight": float(h.get("weight", 0.90)),
                    "published_raw": tw.get("createdAt") or "",
                    "engagement": {
                        "likes": int(tw.get("likeCount") or 0),
                        "retweets": int(tw.get("retweetCount") or 0),
                        "replies": int(tw.get("replyCount") or 0),
                    },
                })
        except Exception as exc:  # noqa: BLE001
            errs[f"x_{handle}"] = type(exc).__name__
    return out, errs


def fetch_x_via_official_api(
    client: httpx.Client,
    bearer: str,
    handles: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], dict[str, str]]:
    out: list[dict[str, Any]] = []
    errs: dict[str, str] = {}
    auth = {"Authorization": f"Bearer {bearer}"}
    for h in handles:
        handle = h["handle"]
        try:
            u_resp = _http_get(client, f"https://api.x.com/2/users/by/username/{handle}", headers=auth, retries=1)
            uid = (u_resp.json().get("data") or {}).get("id")
            if not uid:
                continue
            t_resp = _http_get(
                client,
                f"https://api.x.com/2/users/{uid}/tweets?max_results=10&exclude=retweets,replies&tweet.fields=created_at,public_metrics",
                headers=auth,
                retries=1,
            )
            for tw in (t_resp.json().get("data") or []):
                text = str(tw.get("text") or "").strip()
                if len(text) < 45:
                    continue
                pm = tw.get("public_metrics") or {}
                out.append({
                    "title": text.splitlines()[0][:100],
                    "body": text[:2000],
                    "url": f"https://x.com/{handle}/status/{tw.get('id')}",
                    "author": h.get("author") or h.get("name") or handle,
                    "source_name": f"X · @{handle}",
                    "platform": "x",
                    "kind": "community",
                    "lang": h.get("lang") or detect_lang(text),
                    "topic_hint": h.get("topic_hint", "wealth"),
                    "weight": float(h.get("weight", 0.90)),
                    "published_raw": tw.get("created_at") or "",
                    "engagement": {
                        "likes": int(pm.get("like_count") or 0),
                        "retweets": int(pm.get("retweet_count") or 0),
                        "replies": int(pm.get("reply_count") or 0),
                    },
                })
        except Exception as exc:  # noqa: BLE001
            errs[f"x_{handle}"] = type(exc).__name__
    return out, errs


def fetch_x_via_rsshub(
    client: httpx.Client,
    bases: list[str],
    handles: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], dict[str, str], int]:
    out: list[dict[str, Any]] = []
    errs: dict[str, str] = {}
    candidates_for_fx: list[dict[str, Any]] = []
    for h in handles:
        handle = h["handle"]
        fetched_items: list[dict[str, Any]] | None = None
        last_err = "no_instance"
        for base in bases:
            try:
                url = f"{base.rstrip('/')}/twitter/user/{handle}"
                r = _http_get(client, url, retries=1)
                fetched_items = parse_rss_or_atom(r.text)
                break
            except Exception as exc:  # noqa: BLE001
                last_err = type(exc).__name__
        if fetched_items is None:
            errs[f"x_{handle}"] = last_err
            continue
        kept = 0
        for e in fetched_items:
            raw_title = strip_html(e.get("title") or "")
            body = strip_html(e.get("body") or "") or raw_title
            if raw_title.startswith("RT ") or raw_title.startswith("Re "):
                continue
            if len(body) < 35:
                continue
            rec = {
                "title": (raw_title or body.splitlines()[0])[:100],
                "body": body[:2000],
                "url": e["url"],
                "author": h.get("author") or h.get("name") or handle,
                "source_name": f"X · @{handle}",
                "platform": "x",
                "kind": "community",
                "lang": h.get("lang") or detect_lang(body),
                "topic_hint": h.get("topic_hint", "wealth"),
                "weight": float(h.get("weight", 0.90)),
                "published_raw": e.get("published_raw") or "",
                "engagement": {},
            }
            out.append(rec)
            candidates_for_fx.append(rec)
            kept += 1
            if kept >= 4:
                break

    # Bounded engagement enrichment via api.fxtwitter.com for top 12 X posts (newest high-weight across diverse handles)
    candidates_for_fx.sort(
        key=lambda x: (float(x.get("weight", 0.9)), parse_dt(x.get("published_raw"), fallback=datetime(1970, 1, 1, tzinfo=UTC)).timestamp()),
        reverse=True,
    )
    # Prefer newest high-weight posts across diverse handles
    seen_handles: set[str] = set()
    ordered_fx: list[dict[str, Any]] = []
    for rec in candidates_for_fx:
        sn = rec.get("source_name", "")
        if sn not in seen_handles:
            ordered_fx.append(rec)
            seen_handles.add(sn)
    for rec in candidates_for_fx:
        if rec not in ordered_fx:
            ordered_fx.append(rec)

    fx_ok = 0
    for rec in ordered_fx[:MAX_FX_ENRICH]:
        m = _TWEET_URL_RE.match(rec["url"])
        if not m:
            continue
        handle, tid = m.group(1), m.group(2)
        try:
            r = client.get(f"https://api.fxtwitter.com/{handle}/status/{tid}", timeout=8.0)
            if r.status_code != 200:
                continue
            parsed = parse_fxtwitter_tweet(r.json())
            if not parsed:
                continue
            if parsed["text"]:
                rec["body"] = parsed["text"][:2400]
                rec["title"] = parsed["text"].splitlines()[0][:100]
            rec["engagement"] = {
                "likes": parsed["likes"],
                "retweets": parsed["retweets"],
                "replies": parsed["replies"],
            }
            if parsed["created_at"]:
                rec["published_raw"] = parsed["created_at"]
            fx_ok += 1
        except Exception:  # noqa: BLE001
            continue
    return out, errs, fx_ok


def fetch_community_apis(
    client: httpx.Client,
    cfg: dict[str, Any],
) -> tuple[list[dict[str, Any]], dict[str, dict[str, Any]]]:
    out: list[dict[str, Any]] = []
    health: dict[str, dict[str, Any]] = {}

    if cfg.get("hn_enabled", True):
        min_pts = int(cfg.get("hn_min_points", 200))
        limit = int(cfg.get("hn_max_items", 20))
        try:
            r = _http_get(
                client,
                f"https://hn.algolia.com/api/v1/search?tags=story&numericFilters=points>{min_pts}&hitsPerPage={limit}",
                retries=2,
            )
            hits = r.json().get("hits") or []
            kept = 0
            for h in hits:
                title = (h.get("title") or "").strip()
                url = h.get("url") or f"https://news.ycombinator.com/item?id={h.get('objectID')}"
                if not title:
                    continue
                pts = int(h.get("points") or 0)
                comments = int(h.get("num_comments") or 0)
                story_body = strip_html(h.get("story_text") or "")
                out.append({
                    "title": title[:140],
                    "body": story_body[:1200] if story_body else f"Hacker News trending discussion: {pts} points and {comments} comments.",
                    "url": url,
                    "author": h.get("author") or "HN",
                    "source_name": "Hacker News",
                    "platform": "hn",
                    "kind": "community",
                    "lang": detect_lang(title),
                    "topic_hint": "tech_ai",
                    "weight": 0.85,
                    "published_raw": h.get("created_at") or "",
                    "engagement": {"points": pts, "replies": comments},
                })
                kept += 1
            health["hacker_news"] = {"name": "Hacker News", "status": "ok" if kept else "empty", "count": kept}
        except Exception as exc:  # noqa: BLE001
            health["hacker_news"] = {"name": "Hacker News", "status": "error", "count": 0, "error": type(exc).__name__}

    if cfg.get("wscn_enabled", True):
        limit = int(cfg.get("wscn_max_items", 15))
        try:
            r = _http_get(
                client,
                f"https://api-one-wscn.awtmt.com/apiv1/content/information-flow?channel=global-channel&limit={limit}",
                retries=2,
            )
            arts = ((r.json().get("data") or {}).get("items")) or []
            kept = 0
            for entry in arts:
                res = entry.get("resource") or {}
                title = strip_html(str(res.get("title") or ""))
                uri = str(res.get("uri") or "")
                summary = strip_html(str(res.get("content_short") or res.get("content") or ""))
                if not title or not uri or len(summary) < 12:
                    continue
                author_info = res.get("author") or {}
                out.append({
                    "title": title[:140],
                    "body": summary[:1200],
                    "url": uri,
                    "author": author_info.get("display_name") or "华尔街见闻",
                    "source_name": "华尔街见闻",
                    "platform": "wallstreetcn",
                    "kind": "flash",
                    "lang": "zh",
                    "topic_hint": "macro",
                    "weight": 0.86,
                    "published_raw": res.get("display_time") or "",
                    "engagement": {},
                })
                kept += 1
            health["wallstreetcn"] = {"name": "华尔街见闻", "status": "ok" if kept else "empty", "count": kept}
        except Exception as exc:  # noqa: BLE001
            health["wallstreetcn"] = {"name": "华尔街见闻", "status": "error", "count": 0, "error": type(exc).__name__}

    return out, health


def _optional_llm_enrich(client: httpx.Client, new_items: list[dict[str, Any]]) -> int:
    """Optional Chinese title + 3-point takeaway enrichment if GEMINI_API_KEY / OPENAI_API_KEY is configured."""
    gemini_key = os.getenv("GEMINI_API_KEY", "").strip()
    openai_key = os.getenv("OPENAI_API_KEY", "").strip()
    if not gemini_key and not openai_key:
        return 0
    targets = [
        it for it in sorted(new_items, key=lambda x: -x.get("quality_score", 0))
        if it.get("lang") == "en"
    ][:15]
    if not targets:
        return 0
    enriched = 0
    for it in targets:
        prompt = (
            '请把下面英文内容提炼成简洁中文JSON，字段为 {"title_zh": "中文标题", "takeaways_zh": ["要点1", "要点2", "要点3"]}。\n'
            f"Title: {it['title']}\nBody: {it['summary'][:900]}"
        )
        try:
            text_out = ""
            if gemini_key:
                r = client.post(
                    f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key={gemini_key}",
                    json={"contents": [{"parts": [{"text": prompt}]}]},
                    timeout=18.0,
                )
                if r.status_code == 200:
                    cands = r.json().get("candidates") or []
                    if cands:
                        parts = (cands[0].get("content") or {}).get("parts") or []
                        text_out = "".join(p.get("text", "") for p in parts)
            elif openai_key:
                r = client.post(
                    "https://api.openai.com/v1/chat/completions",
                    headers={"Authorization": f"Bearer {openai_key}"},
                    json={"model": "gpt-4o-mini", "messages": [{"role": "user", "content": prompt}], "temperature": 0.2},
                    timeout=18.0,
                )
                if r.status_code == 200:
                    choices = r.json().get("choices") or []
                    if choices:
                        text_out = (choices[0].get("message") or {}).get("content") or ""
            m = re.search(r"\{.*\}", text_out, flags=re.DOTALL)
            if not m:
                continue
            parsed = json.loads(m.group(0))
            if parsed.get("title_zh"):
                it["title_zh"] = str(parsed["title_zh"]).strip()[:160]
            if isinstance(parsed.get("takeaways_zh"), list) and parsed["takeaways_zh"]:
                it["takeaways_zh"] = [str(x).strip()[:200] for x in parsed["takeaways_zh"][:3] if str(x).strip()]
            enriched += 1
        except Exception:  # noqa: BLE001
            continue
    return enriched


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
        if len(segs) > 2 and tks and not it.get("takeaways_zh"):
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
    max_per_run: int = 250,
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
                print(f"[TRANSLATE] Time budget reached ({time_budget_seconds:.0f}s); remaining items will finish next run.", flush=True)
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
            copy = dict(old)
            if "read_minutes" not in copy:
                copy["read_minutes"] = estimate_read_minutes(
                    str(copy.get("body_excerpt") or copy.get("summary") or copy.get("title") or ""),
                    str(copy.get("lang") or "en"),
                    str(copy.get("kind") or "essay"),
                )
            if "engagement" not in copy or not isinstance(copy.get("engagement"), dict):
                copy["engagement"] = {}
            by_id[copy["id"]] = copy

    seen_titles = {re.sub(r"[^a-z0-9\u4e00-\u9fff]+", "", (x.get("title") or "").lower())[:60] for x in by_id.values()}
    new_cnt = 0
    for rec in raw_records:
        url = canonicalize_url(rec.get("url") or "")
        title = _SPACE_RE.sub(" ", strip_html(str(rec.get("title") or ""))).strip()
        if not title or not url:
            continue
        fid = item_id_of(url, title)
        tkey = re.sub(r"[^a-z0-9\u4e00-\u9fff]+", "", title.lower())[:60]
        if fid in by_id:
            # Refresh engagement metrics if freshly enriched while preserving cached Chinese translations
            new_eng = rec.get("engagement") or {}
            if any(new_eng.values()):
                by_id[fid]["engagement"] = new_eng
            continue
        if tkey and tkey in seen_titles:
            continue
        body = strip_html(str(rec.get("body") or title))[:1600]
        pub_dt = parse_dt(rec.get("published_raw"), fallback=now)
        if pub_dt > now + timedelta(days=1):
            pub_dt = now
        lang = rec.get("lang") or detect_lang(f"{title} {body[:200]}")
        topic, tags = classify_topic(title, body, rec.get("topic_hint", "macro"))
        kind = rec.get("kind", "essay")
        engagement = rec.get("engagement") if isinstance(rec.get("engagement"), dict) else {}
        q_score = score_item(float(rec.get("weight", 0.85)), len(body), pub_dt, now, kind, engagement)
        summary = body[:440] + ("…" if len(body) > 440 else "")
        by_id[fid] = {
            "id": fid,
            "title": title[:160],
            "summary": summary,
            "body_excerpt": body[:1600],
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
            "read_minutes": estimate_read_minutes(body, lang, kind),
            "quality_score": q_score,
            "engagement": engagement,
            "takeaways": extract_takeaways(title, body, lang),
        }
        seen_titles.add(tkey)
        new_cnt += 1

    kept = [
        it for it in by_id.values()
        if parse_dt(it.get("published_at"), fallback=now) >= cutoff or it.get("quality_score", 0) >= 72
    ]
    kept.sort(key=lambda x: (x.get("published_at", ""), x.get("quality_score", 0)), reverse=True)
    return kept[:MAX_ITEMS], new_cnt


def compute_daily_14d(items: list[dict[str, Any]], now_bj: datetime) -> list[dict[str, Any]]:
    daily_counts = Counter(str(it.get("published_date") or "") for it in items)
    return [
        {
            "date": (now_bj.date() - timedelta(days=offset)).isoformat(),
            "count": int(daily_counts.get((now_bj.date() - timedelta(days=offset)).isoformat(), 0)),
        }
        for offset in range(13, -1, -1)
    ]


def pick_top6(items: list[dict[str, Any]]) -> list[str]:
    """Balanced Top 6 spanning video + X/Xueqiu + essay + macro/flash."""
    pool = sorted(items[:160], key=lambda x: (x.get("quality_score", 0), x.get("published_at", "")), reverse=True)
    chosen: list[str] = []

    def _pick_first(pred) -> bool:
        for it in pool:
            if it["id"] not in chosen and pred(it):
                chosen.append(it["id"])
                return True
        return False

    # 2 videos, 1 X post, 1 Xueqiu post, 1 essay, 1 macro/flash (or HN fallback)
    _pick_first(lambda x: x.get("kind") == "video")
    _pick_first(lambda x: x.get("kind") == "video")
    _pick_first(lambda x: x.get("platform") == "x")
    _pick_first(lambda x: x.get("platform") == "xueqiu")
    _pick_first(lambda x: x.get("kind") == "essay")
    _pick_first(lambda x: x.get("kind") == "flash" or x.get("topic") == "macro")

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
        "Accept": "application/rss+xml, application/atom+xml, application/xml, application/json, text/xml;q=0.9, */*;q=0.8",
    }
    raw: list[dict[str, Any]] = []
    health: dict[str, dict[str, Any]] = {}

    with httpx.Client(timeout=18.0, headers=headers, follow_redirects=True) as client:
        # 1. YouTube official Atom RSS (10 verified channels)
        for ch in cfg.get("youtube_channels") or []:
            cid = ch["channel_id"]
            try:
                r = _http_get(client, f"https://www.youtube.com/feeds/videos.xml?channel_id={cid}", retries=1)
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
                        "engagement": {},
                    })
                health[ch["id"]] = {"name": f"YT·{ch['name']}", "status": "ok" if vids else "empty", "count": len(vids)}
            except Exception as exc:  # noqa: BLE001
                health[ch["id"]] = {"name": f"YT·{ch['name']}", "status": "error", "count": 0, "error": type(exc).__name__}

        # 2. Xueqiu hot posts & today topics via RSSHub (filter <25-char spam)
        for xq in cfg.get("xueqiu_feeds") or []:
            try:
                r = _http_get(client, xq["url"], retries=1)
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
                        "engagement": {},
                    })
                    kept += 1
                health[xq["id"]] = {"name": xq["name"], "status": "ok" if kept else "empty", "count": kept}
            except Exception as exc:  # noqa: BLE001
                health[xq["id"]] = {"name": xq["name"], "status": "error", "count": 0, "error": type(exc).__name__}

        # 3. X native posts (12 handles, pluggable engine + fxtwitter top-12 enrichment)
        twitterapi_key = os.getenv("TWITTERAPI_IO_KEY", "").strip()
        x_bearer = os.getenv("X_BEARER_TOKEN", "").strip()
        custom_rsshub = os.getenv("RSSHUB_BASE_URL", "").strip()
        x_handles = cfg.get("x_handles") or []

        if twitterapi_key:
            x_engine = "twitterapi_io"
            x_rows, x_errs = fetch_x_via_twitterapi_io(client, twitterapi_key, x_handles)
            fx_ok = 0
        elif x_bearer:
            x_engine = "x_official_api"
            x_rows, x_errs = fetch_x_via_official_api(client, x_bearer, x_handles)
            fx_ok = 0
        else:
            x_engine = "rsshub_custom" if custom_rsshub else "rsshub_community"
            bases = [custom_rsshub] if custom_rsshub else list(cfg.get("default_rsshub_instances") or [])
            x_rows, x_errs, fx_ok = fetch_x_via_rsshub(client, bases, x_handles)

        raw.extend(x_rows)
        health["x_native"] = {
            "name": f"X 精选博主 ({x_engine})",
            "status": "ok" if x_rows else ("error" if x_errs else "empty"),
            "count": len(x_rows),
            "failed_handles": len(x_errs),
            "fx_enriched": fx_ok,
        }

        # 4. All 14 verified author essays RSS/Atom feeds
        for feed in cfg.get("rss_feeds") or []:
            try:
                r = _http_get(client, feed["url"], retries=2)
                max_items = int(feed.get("max_items", 10))
                entries = parse_rss_or_atom(r.text)[:max_items]
                kept = 0
                for e in entries:
                    title = strip_html(e.get("title") or "")
                    body = strip_html(e.get("body") or "")
                    if not title or not e.get("url"):
                        continue
                    raw.append({
                        "title": title[:140],
                        "body": body[:2400] if body else title,
                        "url": e["url"],
                        "author": feed.get("author") or feed["name"],
                        "source_name": feed["name"],
                        "platform": "blog",
                        "kind": "essay",
                        "lang": feed.get("lang") or detect_lang(f"{title} {body[:200]}"),
                        "topic_hint": feed.get("topic_hint", "wealth"),
                        "weight": float(feed.get("weight", 0.92)),
                        "published_raw": e.get("published_raw") or "",
                        "engagement": {},
                    })
                    kept += 1
                health[feed["id"]] = {"name": feed["name"], "status": "ok" if kept else "empty", "count": kept}
            except Exception as exc:  # noqa: BLE001
                health[feed["id"]] = {"name": feed["name"], "status": "error", "count": 0, "error": type(exc).__name__}

        # 5. Community APIs: HN Algolia (points > 200) + WallstreetCN global flow
        comm_cfg = cfg.get("community_apis") or {}
        comm_rows, comm_health = fetch_community_apis(client, comm_cfg)
        raw.extend(comm_rows)
        health.update(comm_health)

        # 6. Merge & optional LLM enrichment + zero-key concurrent Chinese auto-translation
        existing_ids = {str(x.get("id") or "") for x in existing}
        items, new_cnt = normalize_and_merge(raw, existing, now=now)
        new_items = [it for it in items if it.get("id") not in existing_ids]
        llm_enriched = _optional_llm_enrich(client, new_items)
        translated_cnt = translate_english_items(client, items, max_per_run=250)

    by_topic = Counter(it["topic"] for it in items)
    by_kind = Counter(it["kind"] for it in items)
    by_platform = Counter(it["platform"] for it in items)
    daily_14d = compute_daily_14d(items, now_bj)
    top_picks = pick_top6(items)

    return {
        "meta": {
            "generated_at": now_bj.isoformat(),
            "latest_date": max((it["published_date"] for it in items), default=now_bj.strftime("%Y-%m-%d")),
            "x_engine": x_engine,
            "llm_enriched": llm_enriched,
            "new_this_run": new_cnt,
            "translated_this_run": translated_cnt,
            "version": "wealth-compass-news-v2",
        },
        "topics": cfg["topics"],
        "stats": {
            "total_items": len(items),
            "by_topic": {t["id"]: int(by_topic.get(t["id"], 0)) for t in cfg["topics"]},
            "by_kind": dict(by_kind),
            "by_platform": dict(by_platform),
            "daily_14d": daily_14d,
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
    en_items = [it for it in snap["items"] if it.get("lang") == "en"]
    tr_items = [it for it in en_items if it.get("title_zh")]
    print(f"[OK] Wrote {OUTPUT_PATH} ({kb:.1f} KB) total={st['total_items']} new={snap['meta']['new_this_run']} translated={snap['meta']['translated_this_run']} x_engine={snap['meta']['x_engine']}")
    print(f"[PLATFORMS] {st['by_platform']}")
    print(f"[KINDS] {st['by_kind']}")
    print(f"[TOPICS] {st['by_topic']}")
    print(f"[TRANSLATED_EN] {len(tr_items)}/{len(en_items)}")
    print(f"[SOURCES] {ok_src}/{len(st['source_health'])} ok")
    return 0


if __name__ == "__main__":
    sys.exit(main())
