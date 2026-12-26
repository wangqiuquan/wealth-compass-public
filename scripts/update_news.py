"""Multi-platform personal finance news noise-filter collector for 明镜理财 (Wealth Compass).

Strict curation focused on financial literacy (财商), asset allocation, valuation,
behavioral finance, and macro investing:
- YouTube official Atom RSS (11 verified channels; sponsor/member ad descriptions stripped)
- Xueqiu (雪球) curated author + strictly filtered hot deep articles (zero plaza gossip)
- X native posts (curated finance/investing handles, polite delay to avoid 429 + fxtwitter enrichment)
- Master essays (16 full-text verified finance/economics/behavioral RSS/Atom feeds)
- Hacker News Algolia (strictly finance/economics/investing stories with points > 180)
- WallstreetCN global information flow (strictly macro/valuation/policy/earnings flashes)

Supports `--rebuild` to purge legacy noisy/removed sources while preserving cached
Chinese translations for surviving items.
"""

from __future__ import annotations

import argparse
import hashlib
import html
import json
import math
import os
import re
import sys
import time
from defusedxml import ElementTree as ET
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import UTC, datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse, quote

import httpx

try:
    import trafilatura  # type: ignore[import-untyped]
except ImportError:
    trafilatura = None  # type: ignore[assignment]

APP_ROOT = Path(__file__).resolve().parents[1]
SOURCES_PATH = APP_ROOT / "scripts" / "sources.json"
OUTPUT_PATH = APP_ROOT / "public" / "data" / "news-snapshot.json"
ARTICLES_DIR = APP_ROOT / "public" / "data" / "articles"
BEIJING_TZ = timezone(timedelta(hours=8))

RETENTION_DAYS = 90
FULL_ARTICLE_RETENTION_DAYS = 7
MAX_FULL_ARTICLE_CHARS = 12000
MIN_BLOG_FULL_CHARS = 600
MAX_ITEMS = 600
MAX_FX_ENRICH = 18
MIN_X_ESSAY_CHARS = 800
MAX_X_ARTICLE_CHARS = 60000
_GTRANS_URL = "https://translate.googleapis.com/translate_a/single"
_TRANS_SEP = "\n|||9911|||\n"
_TRANS_SEP_RE = re.compile(r"\s*\|\|\|\s*9911\s*\|\|\|\s*")

_TAG_RE = re.compile(r"<[^>]+>")
_SPACE_RE = re.compile(r"\s+")
_CJK_RE = re.compile(r"[\u4e00-\u9fff]")
_URL_RE = re.compile(r"https?://\S+")
_TWEET_URL_RE = re.compile(r"https?://(?:www\.)?(?:x|twitter)\.com/([A-Za-z0-9_]+)/status/(\d+)")
_STRIP_QUERY_KEYS = {"utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "ref", "s", "t"}

TOPIC_KEYWORDS: dict[str, tuple[str, ...]] = {
    "beginner": (
        "beginner", "scam", "fraud", "saving", "budget", "emergency", "debt", "mistake",
        "personal finance", "psychology", "habit", "behavior", "behaviour", "bias", "cognitive",
        "小白", "新手", "防骗", "避坑", "储蓄", "应急", "负债", "保本", "心态", "消费", "行为金融", "偏误",
    ),
    "macro": (
        "fed", "interest rate", "inflation", "deflation", "tariff", "treasury", "bond",
        "economy", "economic", "gdp", "cpi", "currency", "dollar", "gold", "recession",
        "central bank", "fiscal", "monetary", "macro", "credit",
        "宏观", "美联储", "利率", "降息", "加息", "通胀", "通缩", "国债", "债券", "黄金", "汇率", "经济", "关税", "央行", "周期",
    ),
    "index_dca": (
        "index fund", "etf", "s&p 500", "dca", "dollar cost", "allocation", "rebalance",
        "dividend", "vanguard", "bogle", "portfolio", "passive", "asset allocation", "retirement", "fire", "safe withdrawal",
        "指数", "定投", "宽基", "配置", "再平衡", "红利", "股息", "沪深300", "标普500", "纳斯达克", "基金", "资产配置", "养老",
    ),
    "companies": (
        "earnings", "valuation", "dcf", "moat", "pe ", "roe", "roic", "balance sheet",
        "cash flow", "free cash", "margin", "buffett", "berkshire", "munger", "apple",
        "nvidia", "tencent", "stock", "bank", "banking", "equity", "intrinsic", "ipo", "financial statement",
        "财报", "估值", "护城河", "巴菲特", "芒格", "茅台", "腾讯", "苹果", "英伟达", "营收", "利润", "自由现金流", "现金流", "净利率", "毛利率", "商业模式", "分红", "安全边际", "赔率",
    ),
    "wealth": (
        "wealth", "compounding", "compound", "freedom", "rich", "money", "equity", "career",
        "leverage", "wisdom", "decision", "thinking", "mindset", "growth", "financial independence", "risk",
        "财富", "财商", "复利", "自由", "致富", "认知", "思维", "长期主义", "人生", "资产", "风险", "长期",
    ),
    "tech_ai": (
        "ai", "llm", "gpt", "claude", "gemini", "agent", "chip", "semiconductor", "gpu",
        "software", "robot", "cloud", "startup", "openai", "anthropic", "deepseek",
        "科技", "人工智能", "大模型", "芯片", "半导体", "算力", "机器人", "互联网",
    ),
}

# Strict noise blocklist: short-term stock pumping, gossip, spam, off-topic OS/gadget tinkering
NOISE_BLOCKLIST_ZH: tuple[str, ...] = (
    "涨停", "跌停", "连板", "打板", "首板", "妖股", "游资", "龙虎榜", "主力洗盘",
    "抄底逃顶", "画的线", "图形", "冲动了", "首开", "网约车", "地铁涨价", "裤衩子",
    "求救", "大肉", "吃面", "满仓干", "梭哈", "反包", "起爆", "仙股", "叫价",
    "情绪溢价", "黑客攻击", "蓝屏", "oppo pad", "平板上运行", "加入会员", "会员专享",
    "使用代码", "电力交易", "竞价", "滚搓", "摘挂牌", "明天也许", "懂王救命", "老黄误我",
    "翻白肚", "不能和美联储作对", "年底又有盼头", "可以躺平了",
)

NOISE_BLOCKLIST_EN: tuple[str, ...] = (
    "windows blue screen", "crowdstrike", "anna's archive", "macos", "boot loop",
    "best budget apps", "best budgeting app", "surfshark", "nordvpn", "monarch money",
    "#ad", "fundingpips",
)

FINANCE_CORE_KWS_ZH: tuple[str, ...] = (
    "投資", "風險", "報酬", "資產配置", "指數", "股價", "營收", "財報", "現金流", "債券", "匯率", "通膨",
    "理财", "财商", "估值", "市盈率", "市净率", "分红", "股息", "护城河", "商业模式",
    "资产配置", "指数", "定投", "复利", "利率", "国债", "通胀", "通缩", "宏观",
    "财报", "现金流", "自由现金流", "毛利率", "净利率", "负债", "安全边际", "赔率",
    "周期", "长期", "风险", "分散", "再平衡", "养老", "储蓄", "消费", "基金", "债券",
    "黄金", "汇率", "美联储", "央行", "降息", "加息", "股市", "股票", "投资", "收益",
    "资本", "银行", "金融", "盈利", "利润", "营收", "净资产", "经济", "ipo", "roe",
    "pe", "pb", "etf", "gdp", "cpi", "erp", "dcf", "回撤", "仓位", "胜率",
)

FINANCE_CORE_KWS_EN: tuple[str, ...] = (
    "invest", "valuation", "compound", "portfolio", "allocation", "index", "etf",
    "dividend", "bond", "yield", "treasury", "inflation", "deflation", "recession",
    "fed", "federal reserve", "central bank", "macro", "earnings", "cash flow", "moat",
    "balance sheet", "risk", "behavior", "behaviour", "psychology", "saving", "retire",
    "retirement", "wealth", "asset", "market", "equity", "stock", "finance", "financial",
    "money", "economy", "economic", "capital", "bubble", "debt", "tariff", "tax",
    "buffett", "munger", "bogle", "graham", "interest rate", "monetary", "fiscal",
    "rebalance", "diversif", "withdrawal", "hedge", "fund", "dollar", "currency",
    "bank", "credit", "gdp", "cpi", "pricing", "intrinsic", "margin of safety", "dcf",
    "s&p", "nasdaq", "vanguard", "index fund", "personal finance", "net worth",
)

_YT_SPONSOR_PATTERNS = re.compile(
    r"(sponsor|surfshark|nordvpn|expressvpn|incogni|monarch money|ground news|"
    r"squarespace|skillshare|brilliant\.org|audible|promo code|use code|discount|"
    r"referral|affiliate|patreon|buy me a coffee|merch\b|subscribe\b|follow me|"
    r"twitter\.com|instagram\.com|tiktok\.com|discord\.gg|mailto:|#ad\b|fundingpips|"
    r"newsletter|early access|exclusive q&a|时事通讯|尽早观看|独家问答|"
    r"使用代码|折扣|加入会员|会员专享|订购链接|优惠码|赞助|课程链接|社群|微信|"
    r"点这里|免费尝试|check out my|sign up for|my book|order now|link below|in the description|"
    r"[▀▬━]{3,})",
    flags=re.IGNORECASE,
)

_TIMESTAMP_LINE_RE = re.compile(r"^\s*\d{1,2}:\d{2}(?::\d{2})?\b")
_XQ_BOILERPLATE_RE = re.compile(
    r"^\s*来源[：:]\s*雪球(?:App)?[^（(]*[（(]https?://[^)）]+[)）]\s*",
    flags=re.IGNORECASE,
)
_XQ_STOCK_TAG_RE = re.compile(r"\$([^($\n]{1,20})\([A-Z]{2,4}[A-Za-z0-9.]+\)\$")


def strip_html(raw: str) -> str:
    if not raw:
        return ""
    text = html.unescape(raw)
    text = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", text, flags=re.IGNORECASE | re.DOTALL)
    text = re.sub(r"<br\s*/?>|</p>|</li>|</div>|</h[1-6]>", "\n", text, flags=re.IGNORECASE)
    text = _TAG_RE.sub(" ", text)
    lines = [_SPACE_RE.sub(" ", ln).strip() for ln in text.splitlines()]
    return "\n".join(ln for ln in lines if ln).strip()


def clean_xueqiu_text(raw: str) -> str:
    if not raw:
        return ""
    text = strip_html(raw)
    text = _XQ_BOILERPLATE_RE.sub("", text)
    text = re.sub(r"来源[：:]\s*雪球(?:App)?[^\n]*", "", text, flags=re.IGNORECASE)
    text = text.replace("网页链接", " ")
    text = _XQ_STOCK_TAG_RE.sub(r"\1", text)
    text = _URL_RE.sub(" ", text)
    lines = [_SPACE_RE.sub(" ", ln).strip() for ln in text.splitlines()]
    return "\n".join(ln for ln in lines if ln).strip()


def clean_youtube_description(raw: str, title: str, channel_desc: str = "") -> str:
    if not raw:
        return f"{title}。{channel_desc}".strip() if channel_desc else title
    text = strip_html(raw)
    kept_lines: list[str] = []
    for ln in text.splitlines():
        s = ln.strip()
        if not s:
            continue
        if _YT_SPONSOR_PATTERNS.search(s):
            continue
        if _TIMESTAMP_LINE_RE.match(s):
            continue
        # Drop lines that are mostly URLs or hashtags
        no_url = _URL_RE.sub("", s).strip()
        if len(no_url) < 12:
            continue
        if no_url.count("#") >= 3 and len(no_url) < 90:
            continue
        if re.fullmatch(r"[\s\-_=*~·•★☆#]+", no_url):
            continue
        kept_lines.append(_SPACE_RE.sub(" ", no_url).strip())
        if sum(len(x) for x in kept_lines) >= 1200:
            break
    cleaned = "\n".join(kept_lines).strip()
    if len(cleaned) < 40:
        fallback = f"{title}。{channel_desc}".strip() if channel_desc else title
        return fallback
    return cleaned[:1200]


def clean_tweet_text(raw: str) -> str:
    text = strip_html(raw)
    text = _URL_RE.sub("", text)
    lines = [_SPACE_RE.sub(" ", ln).strip() for ln in text.splitlines()]
    return "\n".join(ln for ln in lines if ln).strip()


def count_finance_hits(title: str, body: str) -> int:
    text = f"{title} {body[:1600]}".lower()
    hits = 0
    seen: set[str] = set()
    for kw in FINANCE_CORE_KWS_ZH:
        if kw in text and kw not in seen:
            seen.add(kw)
            hits += 1
    for kw in FINANCE_CORE_KWS_EN:
        if kw in seen:
            continue
        # Use word boundary for short English acronyms / words to avoid false positives
        if len(kw) <= 4 and kw.isascii():
            if re.search(rf"\b{re.escape(kw)}\b", text):
                seen.add(kw)
                hits += 1
        elif kw in text:
            seen.add(kw)
            hits += 1
    return hits


def matches_noise_blocklist(title: str, body: str) -> bool:
    hay = f"{title} {body[:800]}".lower()
    for kw in NOISE_BLOCKLIST_ZH:
        if kw.lower() in hay:
            return True
    for kw in NOISE_BLOCKLIST_EN:
        if kw.lower() in hay:
            return True
    return False


def is_high_signal_item(
    *,
    platform: str,
    title: str,
    body: str,
    strict_filter: bool = True,
) -> bool:
    if not title or len(title.strip()) < 4:
        return False
    if matches_noise_blocklist(title, body):
        return False

    non_url_body = _URL_RE.sub("", body).strip()
    fin_hits = count_finance_hits(title, non_url_body)
    title_hits = count_finance_hits(title, "")

    if platform == "xueqiu":
        if strict_filter:
            return len(non_url_body) >= 260 and fin_hits >= 2
        return len(non_url_body) >= 70
    if platform == "hn":
        return title_hits >= 1 and len(title) >= 10
    if platform == "wallstreetcn":
        return len(non_url_body) >= 40 and fin_hits >= 1
    if platform == "blog":
        return len(non_url_body) >= 120
    if platform == "x":
        return len(non_url_body) >= 45
    if platform == "youtube":
        return len(title.strip()) >= 6
    return len(non_url_body) >= 40


def canonicalize_url(url: str) -> str:
    u = (url or "").strip()
    if not u:
        return ""
    tweet = _TWEET_URL_RE.match(u)
    if tweet:
        return f"https://x.com/{tweet[1]}/status/{tweet[2]}"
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
        return 8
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


def _resolve_rsshub_bases(cfg: dict[str, Any]) -> list[str]:
    """Return ordered deduplicated RSSHub base URLs from RSSHUB_BASE_URL + config defaults."""
    raw_env = os.getenv("RSSHUB_BASE_URL", "").strip()
    bases: list[str] = []
    if raw_env:
        for part in raw_env.split(","):
            b = part.strip().rstrip("/")
            if b and b not in bases:
                bases.append(b)
    for part in cfg.get("default_rsshub_instances") or []:
        b = str(part).strip().rstrip("/")
        if b and b not in bases:
            bases.append(b)
    return bases


def _rsshub_candidate_urls(original_url: str, bases: list[str]) -> list[str]:
    """Rewrite a feed URL's scheme+host across fallback RSSHub bases while preserving path/query."""
    parsed = urlparse(original_url)
    path_and_query = parsed.path + (f"?{parsed.query}" if parsed.query else "")
    urls: list[str] = []
    for base in bases:
        cand = f"{base.rstrip('/')}{path_and_query}"
        if cand not in urls:
            urls.append(cand)
    if original_url not in urls:
        urls.append(original_url)
    return urls


def _http_get(
    client: httpx.Client,
    url: str,
    *,
    headers: dict[str, str] | None = None,
    retries: int = 2,
    backoff_base: float = 0.4,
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
            status = getattr(getattr(exc, "response", None), "status_code", None)
            if status in {401, 403, 404, 429}:
                break
            if status == 503:
                time.sleep(max(0.8, backoff_base * 2) * (2 ** attempt))
            else:
                time.sleep(backoff_base * (2 ** attempt))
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
    art = tw.get("article") or {}
    content = art.get("content") or {}
    blocks = content.get("blocks") or []
    paragraphs = [strip_html(b["text"]) for b in blocks
                  if isinstance(b, dict) and isinstance(b.get("text"), str)]
    text = "\n\n".join(p for p in paragraphs if p)
    return {
        "article_title": str(art.get("title") or "").strip(),
        "has_media": bool(art.get("media_entities")),
        "text": text or str(tw.get("text") or "").strip(),
        "article_body": bool(text),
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
    for chunk in cleaned[:12]:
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
    *,
    platform: str = "",
    topic: str = "",
    source_name: str = "",
    finance_hits: int = 0,
) -> int:
    # 1. Source authority (0-34)
    s = 34.0 * max(0.4, min(1.0, weight))
    # 2. Content depth (0-26)
    depth_target = 600.0 if kind == "essay" else (320.0 if kind in {"video", "flash"} else 550.0)
    s += 26.0 * (0.20 + 0.80 * min(1.0, body_len / depth_target))
    # 3. Financial-literacy substance bonus (0-16)
    s += 11.0 * min(1.0, finance_hits / 6.0)
    if kind == "essay":
        s += 3.0
    if topic in {"beginner", "index_dca", "wealth", "companies"}:
        s += 2.0
    # 4. Engagement / Editorial baseline (0-12)
    eng = engagement or {}
    likes = max(0, int(eng.get("likes") or 0))
    rts = max(0, int(eng.get("retweets") or 0))
    points = max(0, int(eng.get("points") or 0))
    if likes or rts:
        s += 12.0 * min(1.0, math.log1p(likes + rts * 2.5) / math.log1p(3000))
    elif points:
        s += 12.0 * min(1.0, math.log1p(points) / math.log1p(1000))
    else:
        s += 7.5 if kind in {"essay", "video"} else 5.0
    # 5. Recency (0-12, gentler decay so timeless wealth essays stay elevated)
    age_days = max(0.0, (now - pub_dt).total_seconds() / 86400.0)
    s += 12.0 * math.exp(-age_days / 35.0)

    val = round(s)
    # Hard caps so short flashes & hot posts never drown out deep master essays
    if kind == "flash":
        val = min(val, 78)
    if platform == "xueqiu":
        val = min(val, 85 if "方三文" in source_name else 82)
    return max(10, min(98, val))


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
            for tw in tweets[:20]:
                if tw.get("isReply") or tw.get("retweeted_tweet"):
                    continue
                raw_text = str((tw.get("note_tweet") or {}).get("text") or tw.get("text") or "").strip()
                clean = clean_tweet_text(raw_text)
                if matches_noise_blocklist(clean, clean):
                    continue
                tid = str(tw.get("id") or "")
                url = f"https://x.com/{handle}/status/{tid}" if tid else f"https://x.com/{handle}"
                out.append({
                    "title": clean.partition("\n")[0][:100],
                    "_article_hint": not clean or "/i/article/" in str(tw),
                    "body": clean,
                    "url": url,
                    "author": h.get("author") or handle,
                    "source_name": f"X · @{handle}",
                    "platform": "x",
                    "kind": "community",
                    "lang": h.get("lang") or detect_lang(clean),
                    "topic_hint": h.get("topic_hint", "wealth"),
                    "weight": float(h.get("weight", 0.92)),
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
                f"https://api.x.com/2/users/{uid}/tweets?max_results=20&exclude=retweets,replies&tweet.fields=created_at,public_metrics,note_tweet",
                headers=auth,
                retries=1,
            )
            for tw in (t_resp.json().get("data") or []):
                clean = clean_tweet_text(str((tw.get("note_tweet") or {}).get("text") or tw.get("text") or ""))
                if matches_noise_blocklist(clean, clean):
                    continue
                pm = tw.get("public_metrics") or {}
                out.append({
                    "title": clean.partition("\n")[0][:100],
                    "_article_hint": not clean or "/i/article/" in str(tw),
                    "body": clean,
                    "url": f"https://x.com/{handle}/status/{tw.get('id')}",
                    "author": h.get("author") or handle,
                    "source_name": f"X · @{handle}",
                    "platform": "x",
                    "kind": "community",
                    "lang": h.get("lang") or detect_lang(clean),
                    "topic_hint": h.get("topic_hint", "wealth"),
                    "weight": float(h.get("weight", 0.92)),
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
) -> tuple[list[dict[str, Any]], dict[str, str]]:
    out: list[dict[str, Any]] = []
    errs: dict[str, str] = {}
    for idx, h in enumerate(handles):
        if idx > 0:
            time.sleep(0.6)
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
                if getattr(getattr(exc, "response", None), "status_code", None) in (403, 429):
                    break
        if fetched_items is None:
            errs[f"x_{handle}"] = last_err
            continue
        for e in fetched_items[:40]:
            raw_title = strip_html(e.get("title") or "")
            if raw_title.startswith("RT ") or raw_title.startswith("Re "):
                continue
            body_clean = clean_tweet_text(e.get("body") or raw_title)
            title_clean = clean_tweet_text(raw_title or body_clean.partition("\n")[0])
            if matches_noise_blocklist(title_clean, body_clean):
                continue
            rec = {
                "title": (title_clean or body_clean.partition("\n")[0])[:100],
                "body": body_clean,
                "_article_hint": "/i/article/" in (raw_title + str(e.get("body"))) or not body_clean,
                "url": e["url"],
                "author": h.get("author") or handle,
                "source_name": f"X · @{handle}",
                "platform": "x",
                "kind": "community",
                "lang": h.get("lang") or detect_lang(body_clean),
                "topic_hint": h.get("topic_hint", "wealth"),
                "weight": float(h.get("weight", 0.92)),
                "published_raw": e.get("published_raw") or "",
                "engagement": {},
            }
            out.append(rec)
    return out, errs


def curate_x_posts(
    client: httpx.Client,
    rows: list[dict[str, Any]],
    handles: list[dict[str, Any]],
    picks: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], int]:
    """Resolve native X Articles before length checks and quotas, regardless of discovery API."""
    authors = {h["handle"].lower(): h for h in handles}
    editorial = {canonicalize_url(p["url"]).lower(): p for p in picks}
    candidates: dict[str, dict[str, Any]] = {}
    for row in [*rows, *picks]:
        match = _TWEET_URL_RE.match(row["url"])
        if not match or match[1].lower() not in authors:
            continue
        h = authors[match[1].lower()]
        url = f"https://x.com/{h['handle']}/status/{match[2]}"
        previous = candidates.get(url)
        if not previous or len(row.get("body", "")) > len(previous.get("body", "")):
            candidates[url] = {**row, "url": url, "_handle": h}

    # Prioritize explicit picks and article links. Interleave the rest by author.
    counts: Counter[str] = Counter()
    def priority(row: dict[str, Any]) -> tuple[int, int]:
        handle = row["_handle"]["handle"]
        counts[handle] += 1
        # Reserve discovery capacity for likely long-form candidates, including URL-only previews.
        rank = (0 if row.get("_article_hint") and row["url"].lower() not in editorial
                else 1 if row["url"].lower() in editorial
                else 2 if row["_handle"].get("long_only") and len(row.get("body", "")) < MIN_X_ESSAY_CHARS
                else 3)
        return rank, counts[handle]

    out: list[dict[str, Any]] = []
    quotas: Counter[tuple[str, bool]] = Counter()
    attempts = fx_ok = 0
    skip_fx = os.getenv("NEWS_SKIP_FX") == "1"
    for row in sorted(candidates.values(), key=priority):
        h = row["_handle"]
        handle = h["handle"]
        url = row["url"]
        pick = editorial.get(url.lower())
        tid = url.rsplit("/", 1)[-1]
        parsed = None
        complete_feed = (len(row.get("body", "")) >= MIN_X_ESSAY_CHARS
                         and not row.get("_article_hint") and not pick)
        if not complete_feed and not skip_fx and attempts < MAX_FX_ENRICH:
            attempts += 1
            try:
                r = client.get(f"https://api.fxtwitter.com/{handle}/status/{tid}", timeout=8.0)
                if r.status_code in (403, 429) or r.headers.get("cf-mitigated") == "challenge":
                    skip_fx = True
                    print(f"[X] enrichment stopped (HTTP {r.status_code}); keeping feed and editorial metadata")
                elif r.status_code == 200:
                    parsed = parse_fxtwitter_tweet(r.json())
            except (httpx.HTTPError, ValueError, TypeError, AttributeError):
                pass
        body = str(row.get("body") or "")
        engagement = row.get("engagement") or {}
        published = row.get("published_raw")
        native = bool(parsed and parsed["article_body"])
        if parsed:
            if parsed["handle"] and parsed["handle"].lower() != handle.lower():
                continue
            fx_ok += 1
            richer = clean_tweet_text(parsed["text"])
            if native:
                body = parsed["text"]
            elif len(richer) > len(body):
                body = richer
            published = parsed["created_at"] or published
            engagement = {k: parsed[k] for k in ("likes", "retweets", "replies")}
        if not native and pick and pick.get("title") and pick.get("summary_zh") and pick.get("published_raw"):
            # A verified reading link is still useful. Never treat its abstract as the article.
            out.append({
                "url": url, "platform": "x", "kind": "essay", "editorial": pick,
                "title": pick["title"], "body": pick["summary_zh"], "link_only": True,
                "published_raw": pick["published_raw"], "lang": h["lang"], "weight": h["weight"],
                "topic_hint": h["topic_hint"], "author": h["author"], "source_name": f"X · @{handle}",
                "engagement": engagement,
            })
            continue
        if not published or not body or (not native and (row.get("_article_hint") or pick)):
            continue
        title = (parsed["article_title"] if native else "") or body.partition("\n")[0][:100]
        n = sum(len(p.strip()) for p in body.splitlines())
        essay = n >= MIN_X_ESSAY_CHARS and count_finance_hits(title, body) >= 2
        if not essay and (h.get("long_only") or native or pick):
            continue
        if not is_high_signal_item(platform="x", title=title, body=body):
            continue
        if quotas[handle, essay] >= 4:
            continue
        quotas[handle, essay] += 1
        rec = {
            "title": title, "body": body[:1600], "_raw_full_html": body,
            "url": url, "platform": "x", "kind": "essay" if essay else "community",
            "author": h.get("author") or handle, "source_name": f"X · @{handle}",
            "lang": detect_lang(body), "weight": h.get("weight", 0.92),
            "topic_hint": h.get("topic_hint", "wealth"), "published_raw": published,
            "engagement": engagement,
        }
        if essay:
            rec["source_char_count"] = n
            rec["source_media"] = bool(parsed and parsed["has_media"])
            if pick:
                rec["editorial"] = pick
        out.append(rec)
    return out, fx_ok


def fetch_community_apis(
    client: httpx.Client,
    cfg: dict[str, Any],
) -> tuple[list[dict[str, Any]], dict[str, dict[str, Any]]]:
    out: list[dict[str, Any]] = []
    health: dict[str, dict[str, Any]] = {}

    if cfg.get("hn_enabled", True):
        min_pts = int(cfg.get("hn_min_points", 180))
        limit = int(cfg.get("hn_max_items", 30))
        try:
            r = _http_get(
                client,
                f"https://hn.algolia.com/api/v1/search?query=investing%20OR%20economy%20OR%20finance%20OR%20inflation%20OR%20market&tags=story&numericFilters=points>{min_pts}&hitsPerPage={limit}",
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
                body = story_body[:1200] if story_body else f"Hacker News finance & economics discussion ({pts} points, {comments} comments)."
                if not is_high_signal_item(platform="hn", title=title, body=body):
                    continue
                out.append({
                    "title": title[:140],
                    "body": body,
                    "url": url,
                    "author": h.get("author") or "HN",
                    "source_name": "Hacker News",
                    "platform": "hn",
                    "kind": "community",
                    "lang": detect_lang(title),
                    "topic_hint": "macro",
                    "weight": 0.85,
                    "published_raw": h.get("created_at") or "",
                    "engagement": {"points": pts, "replies": comments},
                })
                kept += 1
            health["hacker_news"] = {"name": "Hacker News", "status": "ok", "count": kept}
        except Exception as exc:  # noqa: BLE001
            health["hacker_news"] = {"name": "Hacker News", "status": "error", "count": 0, "error": type(exc).__name__}

    if cfg.get("wscn_enabled", True):
        limit = int(cfg.get("wscn_max_items", 20))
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
                if not title or not uri:
                    continue
                if not is_high_signal_item(platform="wallstreetcn", title=title, body=summary):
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
                    "weight": 0.82,
                    "published_raw": res.get("display_time") or "",
                    "engagement": {},
                })
                kept += 1
            health["wallstreetcn"] = {"name": "华尔街见闻", "status": "ok" if kept else "empty", "count": kept}
        except Exception as exc:  # noqa: BLE001
            health["wallstreetcn"] = {"name": "华尔街见闻", "status": "error", "count": 0, "error": type(exc).__name__}

    return out, health


def _optional_llm_enrich(client: httpx.Client, new_items: list[dict[str, Any]]) -> int:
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


_ARTICLE_NOISE_RE = re.compile(
    r"(subscribe to|sign up for|leave a comment|filed under|share this|cookie policy|"
    r"all rights reserved|privacy policy|terms of service|click here to|follow us on|"
    r"read more at|related posts|post navigation|previous post|next post|"
    r"add your comment|join our newsletter|get our free|this post may contain affiliate|"
    r"the post .+ appeared first on|copyright \xa9|©\s*20\d{2}|"
    r"advertisement|sponsored content|support our work|buy me a coffee|"
    r"reply to|posted in|tagged with|you must be logged in|"
    r"订阅我们|版权所有|点击关注|免责声明：本文仅)",
    flags=re.IGNORECASE,
)


def _strip_noise_containers(raw_html: str) -> str:
    cleaned = html.unescape(raw_html or "")
    for tag in ("script", "style", "noscript", "svg", "iframe", "nav", "footer", "aside", "header", "form"):
        cleaned = re.sub(rf"<{tag}\b[^>]*>.*?</{tag}>", " ", cleaned, flags=re.IGNORECASE | re.DOTALL)
    # Remove HTML comments
    cleaned = re.sub(r"<!--.*?-->", " ", cleaned, flags=re.DOTALL)
    return cleaned


def _locate_article_body_html(cleaned_html: str) -> str:
    patterns = (
        r"<article\b[^>]*>(.*?)</article>",
        r"<div\b[^>]*class=[\"'][^\"']*\b(?:entry-content|post-content|article-content|article-body|post-body|bbp-reply-content|body\s+markup|single-content|story-body)\b[^\"']*[\"'][^>]*>(.*?)</div>",
        r"<main\b[^>]*>(.*?)</main>",
    )
    best = ""
    for pat in patterns:
        matches = re.findall(pat, cleaned_html, flags=re.IGNORECASE | re.DOTALL)
        if matches:
            cand = max(matches, key=lambda x: len(_TAG_RE.sub("", x)))
            if len(_TAG_RE.sub("", cand).strip()) >= 220:
                best = cand
                break
    return best if best else cleaned_html


def extract_paragraphs_from_html(raw_html: str, max_chars: int = MAX_FULL_ARTICLE_CHARS) -> tuple[list[str], bool]:
    if not raw_html or not raw_html.strip():
        return [], False
    # If input looks like plain text (no HTML tags), split on newlines cleanly
    if "<" not in raw_html or ">" not in raw_html:
        raw_lines = [_SPACE_RE.sub(" ", ln).strip() for ln in raw_html.splitlines()]
        paras: list[str] = []
        total = 0
        truncated = False
        for ln in raw_lines:
            if len(ln) < 18 or _ARTICLE_NOISE_RE.search(ln):
                continue
            if paras and paras[-1] == ln:
                continue
            if total + len(ln) > max_chars and paras:
                truncated = True
                break
            paras.append(ln)
            total += len(ln)
        return paras, truncated

    cleaned = _strip_noise_containers(raw_html)
    scope = _locate_article_body_html(cleaned)
    blocks = re.findall(r"<(h[2-4]|p|li|blockquote)\b[^>]*>(.*?)</\1>", scope, flags=re.IGNORECASE | re.DOTALL)

    paras: list[str] = []
    seen_recent: set[str] = set()
    total = 0
    truncated = False

    if blocks:
        for tag, inner in blocks:
            txt = _TAG_RE.sub(" ", inner)
            txt = _SPACE_RE.sub(" ", html.unescape(txt)).strip()
            t_low = tag.lower()
            min_len = 6 if t_low.startswith("h") else 18
            if len(txt) < min_len:
                continue
            # Drop URL-only lines
            if len(_URL_RE.sub("", txt).strip()) < min_len:
                continue
            if _ARTICLE_NOISE_RE.search(txt) and len(txt) < 220:
                continue
            norm = txt.lower()[:120]
            if norm in seen_recent:
                continue
            seen_recent.add(norm)
            if t_low == "li" and not txt.startswith(("•", "-", "·")):
                txt = f"• {txt}"
            if total + len(txt) > max_chars and paras:
                truncated = True
                break
            paras.append(txt)
            total += len(txt)
    else:
        plain = strip_html(scope)
        for ln in plain.splitlines():
            s = ln.strip()
            if len(s) < 18 or _ARTICLE_NOISE_RE.search(s):
                continue
            if paras and paras[-1] == s:
                continue
            if total + len(s) > max_chars and paras:
                truncated = True
                break
            paras.append(s)
            total += len(s)

    return paras, truncated


def extract_paragraphs_with_trafilatura(
    raw_html: str,
    max_chars: int = MAX_FULL_ARTICLE_CHARS,
) -> tuple[list[str], bool]:
    if trafilatura is None or not raw_html or not raw_html.strip():
        return [], False
    try:
        extracted = trafilatura.extract(
            raw_html,
            include_comments=False,
            include_tables=False,
            no_fallback=False,
        )
    except Exception:  # noqa: BLE001
        return [], False
    if not extracted or not extracted.strip():
        return [], False
    chunks = re.split(r"\n\s*\n|\n", extracted)
    paras: list[str] = []
    seen_recent: set[str] = set()
    total = 0
    truncated = False
    for ch in chunks:
        s = _TAG_RE.sub(" ", html.unescape(ch))
        s = _SPACE_RE.sub(" ", s).strip()
        if len(s) < 18:
            continue
        if len(_URL_RE.sub("", s).strip()) < 18:
            continue
        if _ARTICLE_NOISE_RE.search(s) and len(s) < 220:
            continue
        norm = s.lower()[:120]
        if norm in seen_recent:
            continue
        seen_recent.add(norm)
        if total + len(s) > max_chars and paras:
            truncated = True
            break
        paras.append(s)
        total += len(s)
    return paras, truncated


def fetch_article_paragraphs_from_web(client: httpx.Client, url: str) -> tuple[list[str], bool]:
    host = urlparse(url).netloc.lower()
    if any(skip in host for skip in ("youtube.com", "youtu.be", "x.com", "twitter.com", "xueqiu.com", "wallstreetcn.com")):
        return [], False
    try:
        r = client.get(url, timeout=12.0, follow_redirects=True)
        if r.status_code != 200 or "text/html" not in r.headers.get("content-type", "").lower():
            return [], False
        if "sg-captcha" in {k.lower() for k in r.headers}:
            return [], False
        text = r.text
        # Quick bailout on obvious bot / login walls
        low_head = text[:4000].lower()
        if any(w in low_head for w in ("cf-browser-verification", "just a moment...", "captcha", "enable javascript and cookies")):
            return [], False
        if trafilatura is not None:
            t_paras, t_trunc = extract_paragraphs_with_trafilatura(text)
            if sum(len(p) for p in t_paras) >= 350:
                return t_paras, t_trunc
        return extract_paragraphs_from_html(text)
    except Exception:  # noqa: BLE001
        return [], False


def fetch_oaktree_memos(client: httpx.Client, max_items: int = 6) -> list[dict[str, Any]]:
    """Fetch latest Howard Marks memos from Oaktree Capital (fail-safe, never blocks main run)."""
    index_url = "https://www.oaktreecapital.com/insights/memos"
    out: list[dict[str, Any]] = []
    try:
        r = _http_get(client, index_url, retries=1)
        page = r.text
    except Exception:  # noqa: BLE001
        return []

    memo_entries: list[tuple[str, str, str]] = []
    seen_slugs: set[str] = set()

    # Primary pattern: capture full <time>...</time> block then pull ISO date robustly (Oaktree emits datetime=">2026-...")
    card_pat = re.compile(
        r'(<time\b[^>]*>([^<]*)</time>)'
        r'.{0,600}?'
        r'<a[^>]*href=["\'](/insights/memo/[a-z0-9\-]+)["\'][^>]*>(.*?)</a>',
        flags=re.IGNORECASE | re.DOTALL,
    )
    for m in card_pat.finditer(page):
        time_tag, dt_text, href, raw_title = m.group(1), m.group(2) or "", m.group(3), m.group(4)
        slug = href.lower()
        if slug in seen_slugs:
            continue
        title = _SPACE_RE.sub(" ", strip_html(raw_title)).strip()
        if not title or len(title) < 4:
            continue
        seen_slugs.add(slug)
        iso_m = re.search(r"(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}:\d{2}))?", time_tag)
        if iso_m:
            pub_raw = f"{iso_m.group(1)}T{iso_m.group(2)}Z" if iso_m.group(2) else f"{iso_m.group(1)}T00:00:00Z"
        else:
            pub_raw = dt_text.strip()
        memo_entries.append((href, title, pub_raw))
        if len(memo_entries) >= max_items:
            break

    # Fallback pattern if card markup changes
    if not memo_entries:
        link_pat = re.compile(
            r'<a[^>]*href=["\'](/insights/memo/[a-z0-9\-]+)["\'][^>]*>(.*?)</a>',
            flags=re.IGNORECASE | re.DOTALL,
        )
        for m in link_pat.finditer(page):
            href, raw_title = m.group(1), m.group(2)
            slug = href.lower()
            if slug in seen_slugs:
                continue
            title = _SPACE_RE.sub(" ", strip_html(raw_title)).strip()
            if not title or len(title) < 4:
                continue
            seen_slugs.add(slug)
            memo_entries.append((href, title, ""))
            if len(memo_entries) >= max_items:
                break

    for href, title, pub_raw in memo_entries:
        full_url = f"https://www.oaktreecapital.com{href}"
        paras, _ = fetch_article_paragraphs_from_web(client, full_url)
        if not paras:
            continue
        body_full = "\n\n".join(paras)
        body_excerpt = "\n".join(paras)[:2400]
        if len(body_excerpt) < 120:
            continue
        out.append({
            "title": title[:140],
            "body": body_excerpt,
            "_raw_full_html": body_full,
            "url": full_url,
            "author": "Howard Marks",
            "source_name": "Oaktree Memos",
            "platform": "blog",
            "kind": "essay",
            "lang": "en",
            "topic_hint": "macro",
            "weight": 0.99,
            "published_raw": pub_raw,
            "engagement": {},
        })
    return out


def translate_paragraphs_zh(client: httpx.Client, paragraphs: list[str]) -> list[str]:
    if not paragraphs:
        return []
    out_all: list[str] = []
    batches: list[list[str]] = []
    cur: list[str] = []
    cur_len = 0
    for p in paragraphs:
        if cur and cur_len + len(p) + len(_TRANS_SEP) > 1350:
            batches.append(cur)
            cur = []
            cur_len = 0
        cur.append(p)
        cur_len += len(p) + len(_TRANS_SEP)
    if cur:
        batches.append(cur)

    for batch in batches:
        packed = _TRANS_SEP.join(batch)
        translated = translate_text_zh(client, packed, max_chunk=1450)
        if translated:
            segs = [s.strip() for s in _TRANS_SEP_RE.split(translated)]
            if len(segs) == len(batch) and all(segs):
                out_all.extend(segs)
                continue
        # Fallback: translate paragraph by paragraph to preserve strict 1-to-1 alignment
        for p in batch:
            t = translate_text_zh(client, p, max_chunk=1200)
            if not t:
                return []
            out_all.append(t)
    return out_all if len(out_all) == len(paragraphs) else []


def _write_json_atomic(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(path)


def _hydrate_one_article(
    it: dict[str, Any],
    raw_html: str,
    expires_date: str,
    client: httpx.Client,
) -> tuple[str, bool, bool, bool]:
    """Return (id, ok, is_new_hydration, dropped_short_blog)."""
    iid = str(it.get("id") or "")
    art_path = ARTICLES_DIR / f"{iid}.json"
    lang = str(it.get("lang") or "en")
    is_blog = str(it.get("platform") or "") == "blog"
    is_x_essay = it.get("platform") == "x" and it.get("kind") == "essay"

    # 1. Reuse existing valid cached article JSON with zero network cost
    if art_path.exists():
        try:
            old = json.loads(art_path.read_text(encoding="utf-8"))
            paras = old.get("paragraphs") or []
            paras_zh = old.get("paragraphs_zh") or []
            zh_ok = (lang != "en") or (bool(paras_zh) and len(paras_zh) == len(paras))
            same_source = not is_x_essay or (
                it.get("source_char_count") and old.get("source_char_count") == it["source_char_count"]
            )
            if paras and zh_ok and same_source:
                char_cnt = int(old.get("char_count") or sum(len(x) for x in paras))
                if is_blog and char_cnt < MIN_BLOG_FULL_CHARS:
                    it["has_full_article"] = False
                    it.pop("full_expires_at", None)
                    it.pop("full_char_count", None)
                    return iid, False, False, True
                if old.get("expires_date") != expires_date:
                    old["expires_date"] = expires_date
                    _write_json_atomic(art_path, old)
                it["has_full_article"] = True
                it["full_expires_at"] = expires_date
                it["full_char_count"] = char_cnt
                if char_cnt > 400:
                    it["read_minutes"] = max(1, min(30, math.ceil(char_cnt / (380 if lang == "zh" else 1100))))
                return iid, True, False, False
        except (json.JSONDecodeError, OSError):
            pass

    # 2. Extract paragraphs from RSS full HTML first, then web fallback if short essay
    if is_x_essay:
        # Native article blocks are already plain text. Keep short section headings.
        text = raw_html[:MAX_X_ARTICLE_CHARS]
        paras = [p.strip() for p in text.splitlines() if p.strip()]
        truncated = len(raw_html) > MAX_X_ARTICLE_CHARS
        if not paras or not it.get("source_char_count"):
            it["has_full_article"] = False
            it.pop("full_expires_at", None)
            it.pop("full_char_count", None)
            return iid, False, False, False
    else:
        paras, truncated = extract_paragraphs_from_html(raw_html)
    rss_len = sum(len(x) for x in paras)
    if not is_x_essay and it.get("kind") == "essay" and rss_len < 1200 and it.get("url"):
        web_paras, web_trunc = fetch_article_paragraphs_from_web(client, str(it["url"]))
        web_len = sum(len(x) for x in web_paras)
        if web_len > max(rss_len * 1.25, 450):
            paras, truncated = web_paras, web_trunc

    if not paras:
        fallback_txt = str(it.get("body_excerpt") or it.get("summary") or "").strip()
        paras, truncated = extract_paragraphs_from_html(fallback_txt)
    if not paras:
        it["has_full_article"] = False
        it.pop("full_expires_at", None)
        it.pop("full_char_count", None)
        return iid, False, False, is_blog

    char_count = sum(len(x) for x in paras)
    if is_blog and char_count < MIN_BLOG_FULL_CHARS:
        it["has_full_article"] = False
        it.pop("full_expires_at", None)
        it.pop("full_char_count", None)
        return iid, False, False, True

    paras_zh: list[str] = []
    if lang == "en":
        paras_zh = translate_paragraphs_zh(client, paras)
        if not paras_zh:
            # Keep has_full_article False if translation failed; retries next run
            it["has_full_article"] = False
            it.pop("full_expires_at", None)
            it.pop("full_char_count", None)
            return iid, False, False, False

    payload: dict[str, Any] = {
        "id": iid,
        "url": str(it.get("url") or ""),
        "lang": lang,
        "published_date": str(it.get("published_date") or ""),
        "expires_date": expires_date,
        "source_name": str(it.get("source_name") or ""),
        "title": str(it.get("title") or ""),
        "title_zh": str(it.get("title_zh") or ""),
        "paragraphs": paras,
        "char_count": char_count,
        "is_truncated": truncated,
    }
    if is_x_essay:
        payload["source_char_count"] = it["source_char_count"]
    if paras_zh:
        payload["paragraphs_zh"] = paras_zh

    _write_json_atomic(art_path, payload)
    it["has_full_article"] = True
    it["full_expires_at"] = expires_date
    it["full_char_count"] = char_count
    it["read_minutes"] = max(1, min(30, math.ceil(char_count / (380 if lang == "zh" else 1100))))
    return iid, True, True, False


def sync_full_articles(
    client: httpx.Client,
    items: list[dict[str, Any]],
    raw_full_by_id: dict[str, str],
    *,
    now: datetime,
    max_workers: int = 4,
    time_budget_seconds: float = 240.0,
) -> dict[str, int]:
    """Hydrate 7-day rolling full-text articles, drop short (<600 char) 7-day blog posts, and GC expired JSON."""
    ARTICLES_DIR.mkdir(parents=True, exist_ok=True)
    full_cutoff = now - timedelta(days=FULL_ARTICLE_RETENTION_DAYS)

    candidates: list[tuple[dict[str, Any], str]] = []
    for it in items:
        pub_dt = parse_dt(it.get("published_at"), fallback=now)
        kind = str(it.get("kind") or "")
        if kind == "video" or pub_dt < full_cutoff:
            it["has_full_article"] = False
            it.pop("full_expires_at", None)
            it.pop("full_char_count", None)
            continue
        expires_date = (pub_dt.astimezone(BEIJING_TZ).date() + timedelta(days=FULL_ARTICLE_RETENTION_DAYS)).isoformat()
        candidates.append((it, expires_date))

    active_ids: set[str] = set()
    short_blog_drop_ids: set[str] = set()
    newly_hydrated = 0
    t0 = time.monotonic()

    # Fast path: reuse already cached files synchronously first
    to_fetch: list[tuple[dict[str, Any], str]] = []
    for it, exp in candidates:
        iid = str(it.get("id") or "")
        art_path = ARTICLES_DIR / f"{iid}.json"
        if art_path.exists():
            _, ok, is_new, dropped_short = _hydrate_one_article(it, raw_full_by_id.get(iid, ""), exp, client)
            if dropped_short:
                short_blog_drop_ids.add(iid)
                continue
            if ok:
                active_ids.add(iid)
                if is_new:
                    newly_hydrated += 1
                continue
        to_fetch.append((it, exp))

    if to_fetch:
        with ThreadPoolExecutor(max_workers=max_workers) as pool:
            futs = [
                pool.submit(_hydrate_one_article, it, raw_full_by_id.get(str(it.get("id") or ""), ""), exp, client)
                for it, exp in to_fetch
            ]
            for i, fut in enumerate(as_completed(futs), 1):
                try:
                    iid, ok, is_new, dropped_short = fut.result()
                    if dropped_short:
                        short_blog_drop_ids.add(iid)
                    elif ok:
                        active_ids.add(iid)
                    if is_new:
                        newly_hydrated += 1
                except Exception:  # noqa: BLE001
                    pass
                if i % 5 == 0 or i == len(to_fetch):
                    print(f"[FULL_ARTICLES] {i}/{len(to_fetch)} processed (new={newly_hydrated}, dropped_short={len(short_blog_drop_ids)}, {time.monotonic() - t0:.1f}s)", flush=True)
                if time.monotonic() - t0 > time_budget_seconds:
                    print(f"[FULL_ARTICLES] Time budget reached ({time_budget_seconds:.0f}s); remaining retry next run.", flush=True)
                    for rem in futs:
                        rem.cancel()
                    break

    # Remove confirmed 7-day short (<600 chars) blog posts from output items in place
    if short_blog_drop_ids:
        items[:] = [it for it in items if str(it.get("id") or "") not in short_blog_drop_ids]

    # Garbage collect expired or removed article JSON files
    deleted = 0
    total_bytes = 0
    for p in ARTICLES_DIR.glob("*.json"):
        if p.stem not in active_ids:
            try:
                p.unlink()
                deleted += 1
            except OSError:
                pass
        else:
            total_bytes += p.stat().st_size

    return {
        "active": len(active_ids),
        "new": newly_hydrated,
        "deleted": deleted,
        "dropped_short": len(short_blog_drop_ids),
        "total_kb": round(total_bytes / 1024.0, 1),
    }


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


def build_allowed_sources(cfg: dict[str, Any]) -> set[str]:
    allowed: set[str] = {"Hacker News", "华尔街见闻", "Oaktree Memos"}
    for ch in cfg.get("youtube_channels") or []:
        allowed.add(ch["name"])
    for xq in cfg.get("xueqiu_feeds") or []:
        allowed.add(xq["name"])
    for h in cfg.get("x_handles") or []:
        allowed.add(f"X · @{h['handle']}")
    for feed in cfg.get("rss_feeds") or []:
        allowed.add(feed["name"])
    return allowed


def build_translation_cache(existing_items: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    cache: dict[str, dict[str, Any]] = {}
    for it in existing_items:
        iid = str(it.get("id") or "")
        if not iid:
            continue
        if it.get("title_zh") and it.get("summary_zh"):
            # Do not reuse translations of old sponsor/noise descriptions
            old_sum = str(it.get("summary") or "")
            if _YT_SPONSOR_PATTERNS.search(old_sum):
                continue
            cache[iid] = {
                "title_zh": it["title_zh"],
                "summary_zh": it["summary_zh"],
                "body_excerpt_zh": it.get("body_excerpt_zh") or it["summary_zh"],
                "takeaways_zh": it.get("takeaways_zh") or [],
            }
    return cache


def normalize_and_merge(
    raw_records: list[dict[str, Any]],
    existing_items: list[dict[str, Any]],
    *,
    now: datetime,
    allowed_sources: set[str] | None = None,
    translation_cache: dict[str, dict[str, Any]] | None = None,
    rebuild: bool = False,
) -> tuple[list[dict[str, Any]], int]:
    cutoff = now - timedelta(days=RETENTION_DAYS)
    by_id: dict[str, dict[str, Any]] = {}
    tr_cache = translation_cache or {}

    if not rebuild:
        for old in existing_items:
            iid = str(old.get("id") or "")
            if not iid:
                continue
            src = str(old.get("source_name") or "")
            if allowed_sources is not None and src not in allowed_sources:
                continue
            old_title = str(old.get("title") or "")
            old_body = str(old.get("body_excerpt") or old.get("summary") or "")
            old_plat = str(old.get("platform") or "")
            if not is_high_signal_item(
                platform=old_plat,
                title=old_title,
                body=old_body,
                strict_filter=("方三文" not in src),
            ):
                continue
            copy = dict(old)
            if "read_minutes" not in copy:
                copy["read_minutes"] = estimate_read_minutes(
                    old_body or old_title,
                    str(copy.get("lang") or "en"),
                    str(copy.get("kind") or "essay"),
                )
            if "engagement" not in copy or not isinstance(copy.get("engagement"), dict):
                copy["engagement"] = {}
            by_id[iid] = copy

    seen_titles = {re.sub(r"[^a-z0-9\u4e00-\u9fff]+", "", (x.get("title") or "").lower())[:60] for x in by_id.values()}
    new_cnt = 0
    for rec in raw_records:
        url = canonicalize_url(rec.get("url") or "")
        title = _SPACE_RE.sub(" ", strip_html(str(rec.get("title") or ""))).strip()
        if not title or not url:
            continue
        fid = item_id_of(url, title)
        tkey = re.sub(r"[^a-z0-9\u4e00-\u9fff]+", "", title.lower())[:60]
        old = by_id.get(fid)
        x_essay = rec.get("platform") == "x" and rec.get("kind") == "essay"
        if old and (not x_essay or (rec.get("link_only") and old.get("source_char_count"))):
            new_eng = rec.get("engagement") or {}
            if any(new_eng.values()):
                by_id[fid]["engagement"] = new_eng
            continue
        if not old and tkey and tkey in seen_titles:
            continue
        body = strip_html(str(rec.get("body") or title))[:1600]
        plat = str(rec.get("platform") or "web")
        src_name = str(rec.get("source_name") or "")
        if not is_high_signal_item(
            platform=plat,
            title=title,
            body=body,
            strict_filter=bool(rec.get("strict_filter", True)),
        ):
            continue

        pub_dt = parse_dt(rec.get("published_raw"), fallback=now)
        if pub_dt > now + timedelta(days=1):
            pub_dt = now
        lang = rec.get("lang") or detect_lang(f"{title} {body[:200]}")
        topic, tags = classify_topic(title, body, rec.get("topic_hint", "macro"))
        kind = str(rec.get("kind", "essay"))
        engagement = rec.get("engagement") if isinstance(rec.get("engagement"), dict) else {}
        fin_hits = count_finance_hits(title, body)
        q_score = score_item(
            float(rec.get("weight", 0.85)),
            max(len(body), MIN_X_ESSAY_CHARS) if x_essay else len(body),
            pub_dt,
            now,
            kind,
            engagement,
            platform=plat,
            topic=topic,
            source_name=src_name,
            finance_hits=fin_hits,
        )
        summary = body[:440] + ("…" if len(body) > 440 else "")
        item: dict[str, Any] = {
            "id": fid,
            "title": title[:160],
            "summary": summary,
            "body_excerpt": body[:1600],
            "url": url,
            "author": rec.get("author") or src_name,
            "source_name": src_name,
            "platform": plat,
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
        # Reuse verified Chinese translation cache if item survived unchanged
        if x_essay and not rec.get("link_only"):
            item["source_char_count"] = rec["source_char_count"]
            item["source_media"] = rec["source_media"]
            item["read_minutes"] = estimate_read_minutes(rec["_raw_full_html"], lang)
        cached = tr_cache.get(fid) if not old or old.get("title") == item["title"] else None
        if cached:
            item["title_zh"] = cached["title_zh"]
            item["summary_zh"] = cached["summary_zh"]
            item["body_excerpt_zh"] = cached["body_excerpt_zh"]
            if cached.get("takeaways_zh"):
                item["takeaways_zh"] = cached["takeaways_zh"]
        pick = rec.get("editorial")
        if pick and pick.get("summary_zh"):
            item["editorial_note"] = True
            item["summary_zh"] = pick["summary_zh"]
            item["read_minutes"] = pick.get("read_minutes", item["read_minutes"])
            item["topic"] = rec["topic_hint"]
            if rec.get("link_only"):
                item["takeaways"] = []
            if lang == "en":
                item["title_zh"] = pick.get("title_zh") or item["title"]
                item["body_excerpt_zh"] = pick["summary_zh"]
        by_id[fid] = item
        seen_titles.add(tkey)
        if not old:
            new_cnt += 1

    kept = [
        it for it in by_id.values()
        if parse_dt(it.get("published_at"), fallback=now) >= cutoff or it.get("quality_score", 0) >= 75
    ]
    kept.sort(key=lambda x: (x.get("quality_score", 0), x.get("published_at", "")), reverse=True)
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
    """Balanced, diverse Top 6: 2 deep essays + 2 educational videos + 1 high-signal X/Xueqiu + 1 macro/flash."""
    pool = sorted(items, key=lambda x: (x.get("quality_score", 0), x.get("published_at", "")), reverse=True)
    chosen: list[str] = []
    used_sources: set[str] = set()

    def _pick_first(pred) -> bool:
        for it in pool:
            if it["id"] in chosen:
                continue
            src = str(it.get("source_name") or it["id"])
            if src in used_sources:
                continue
            if pred(it):
                chosen.append(it["id"])
                used_sources.add(src)
                return True
        return False

    if not _pick_first(lambda x: x.get("platform") == "x" and x.get("kind") == "essay"
                       and x.get("has_full_article") and x.get("quality_score", 0) >= 85):
        _pick_first(lambda x: x.get("kind") == "essay")
    if not _pick_first(lambda x: x.get("kind") == "essay"):
        _pick_first(lambda x: x.get("kind") == "community" and x.get("quality_score", 0) >= 76)
    _pick_first(lambda x: x.get("kind") == "video")
    _pick_first(lambda x: x.get("kind") == "video")
    if not _pick_first(lambda x: x.get("platform") in {"xueqiu", "x"} and int(x.get("quality_score") or 0) >= 76):
        _pick_first(lambda x: x.get("kind") == "essay")
    if not _pick_first(lambda x: x.get("kind") == "flash"):
        _pick_first(lambda x: x.get("topic") == "macro")

    for it in pool:
        if len(chosen) >= 6:
            break
        src = str(it.get("source_name") or it["id"])
        if it["id"] not in chosen and src not in used_sources:
            chosen.append(it["id"])
            used_sources.add(src)
    for it in pool:
        if len(chosen) >= 6:
            break
        if it["id"] not in chosen:
            chosen.append(it["id"])
    return chosen[:6]


def write_news_snapshot_atomic(
    snapshot: dict[str, Any],
    target_path: Path = OUTPUT_PATH,
    *,
    allow_shrink: bool = False,
) -> None:
    target_path.parent.mkdir(parents=True, exist_ok=True)
    cnt = len(snapshot.get("items") or [])
    if cnt == 0:
        raise RuntimeError("Refusing to write empty news snapshot")
    if target_path.exists() and not allow_shrink:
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


def build_news_snapshot(*, rebuild: bool = False) -> dict[str, Any]:
    cfg = json.loads(SOURCES_PATH.read_text(encoding="utf-8"))
    allowed_sources = build_allowed_sources(cfg)
    now = datetime.now(UTC)
    now_bj = now.astimezone(BEIJING_TZ)
    existing: list[dict[str, Any]] = []
    prior_health: dict[str, Any] = {}
    if OUTPUT_PATH.exists():
        try:
            prior = json.loads(OUTPUT_PATH.read_text(encoding="utf-8"))
            existing = prior.get("items") or []
            prior_health = (prior.get("stats") or {}).get("source_health") or {}
        except json.JSONDecodeError:
            existing = []
    tr_cache = build_translation_cache(existing)

    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
        "Accept": "application/rss+xml, application/atom+xml, application/xml, application/json, text/xml;q=0.9, */*;q=0.8",
    }
    raw: list[dict[str, Any]] = []
    health: dict[str, dict[str, Any]] = {}

    rsshub_bases = _resolve_rsshub_bases(cfg)
    yt_headers = {
        "Accept": "application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9,zh-CN;q=0.8,zh;q=0.7",
        "Cache-Control": "no-cache",
    }

    with httpx.Client(timeout=18.0, headers=headers, follow_redirects=True) as client:
        # 1. YouTube official Atom RSS (10 verified channels, sponsor-stripped)
        for ch_idx, ch in enumerate(cfg.get("youtube_channels") or []):
            if ch_idx > 0:
                time.sleep(0.8)
            cid = ch["channel_id"]
            try:
                r = _http_get(
                    client,
                    f"https://www.youtube.com/feeds/videos.xml?channel_id={cid}",
                    headers=yt_headers,
                    retries=2,
                    backoff_base=1.0,
                )
                vids = parse_youtube_atom(r.text)[:6]
                kept = 0
                for v in vids:
                    clean_desc = clean_youtube_description(v.get("body") or "", v["title"], ch.get("desc", ""))
                    if matches_noise_blocklist(v["title"], clean_desc):
                        continue
                    raw.append({
                        **v,
                        "body": clean_desc,
                        "author": ch["name"],
                        "source_name": ch["name"],
                        "platform": "youtube",
                        "kind": "video",
                        "lang": ch.get("lang", "en"),
                        "topic_hint": ch.get("topic_hint", "macro"),
                        "weight": ch.get("weight", 0.92),
                        "engagement": {},
                    })
                    kept += 1
                health[ch["id"]] = {"name": f"YT·{ch['name']}", "status": "ok" if kept else "empty", "count": kept}
            except Exception as exc:  # noqa: BLE001
                health[ch["id"]] = {"name": f"YT·{ch['name']}", "status": "error", "count": 0, "error": type(exc).__name__}

        # 2. Xueqiu curated author + strictly filtered hot deep articles (reuses RSSHUB_BASE_URL + fallback instances)
        for xq in cfg.get("xueqiu_feeds") or []:
            strict = bool(xq.get("strict_filter", True))
            try:
                entries: list[dict[str, Any]] | None = None
                last_exc: Exception | None = None
                for cand_url in _rsshub_candidate_urls(xq["url"], rsshub_bases):
                    try:
                        r = _http_get(client, cand_url, retries=1)
                        entries = parse_rss_or_atom(r.text)[:20]
                        break
                    except Exception as exc:  # noqa: BLE001
                        last_exc = exc
                        status = getattr(getattr(exc, "response", None), "status_code", None)
                        if status in {403, 429}:
                            continue
                if entries is None:
                    raise last_exc or RuntimeError("no_rsshub_instance")
                kept = 0
                for e in entries:
                    clean_body = clean_xueqiu_text(e.get("body") or "")
                    raw_title = clean_xueqiu_text(e.get("title") or "")
                    title = (raw_title or clean_body.splitlines()[0] if (raw_title or clean_body) else "")[:120]
                    if not is_high_signal_item(platform="xueqiu", title=title, body=clean_body, strict_filter=strict):
                        continue
                    raw.append({
                        "title": title,
                        "body": clean_body,
                        "_raw_full_html": str(e.get("body") or clean_body),
                        "url": e["url"],
                        "author": e.get("author") or xq["name"],
                        "source_name": xq["name"],
                        "platform": "xueqiu",
                        "kind": "community",
                        "lang": "zh",
                        "topic_hint": xq.get("topic_hint", "companies"),
                        "weight": xq.get("weight", 0.80),
                        "strict_filter": strict,
                        "published_raw": e.get("published_raw") or "",
                        "engagement": {},
                    })
                    kept += 1
                health[xq["id"]] = {"name": xq["name"], "status": "ok", "count": kept}
            except Exception as exc:  # noqa: BLE001
                health[xq["id"]] = {"name": xq["name"], "status": "error", "count": 0, "error": type(exc).__name__}

        # 3. X native posts (curated finance/investing handles)
        twitterapi_key = os.getenv("TWITTERAPI_IO_KEY", "").strip()
        x_bearer = os.getenv("X_BEARER_TOKEN", "").strip()
        custom_rsshub = os.getenv("RSSHUB_BASE_URL", "").strip()
        x_handles = cfg.get("x_handles") or []

        if twitterapi_key:
            x_engine = "twitterapi_io"
            x_rows, x_errs = fetch_x_via_twitterapi_io(client, twitterapi_key, x_handles)
        elif x_bearer:
            x_engine = "x_official_api"
            x_rows, x_errs = fetch_x_via_official_api(client, x_bearer, x_handles)
        else:
            x_engine = "rsshub_custom" if custom_rsshub else "rsshub_community"
            x_rows, x_errs = fetch_x_via_rsshub(client, rsshub_bases, x_handles)

        x_rows, fx_ok = curate_x_posts(client, x_rows, x_handles, cfg.get("x_article_picks") or [])

        raw.extend(x_rows)
        health["x_native"] = {
            "name": f"X 精选博主 ({x_engine})",
            "status": ("error" if len(x_errs) >= len(x_handles) else "partial") if x_errs else ("ok" if x_rows else "empty"),
            "count": len(x_rows),
            "failed_handles": len(x_errs),
            "auto_long_reads": sum(r["kind"] == "essay" and not r.get("editorial") for r in x_rows),
            "editorial_long_reads": sum(bool(r.get("editorial")) for r in x_rows),
            "fx_enriched": fx_ok,
            "long_reads": sum(r["kind"] == "essay" for r in x_rows),
        }

        # 4. Verified full-text finance/economics/behavioral RSS/Atom blogs
        for feed in cfg.get("rss_feeds") or []:
            try:
                r = _http_get(client, feed["url"], retries=2)
                if r.status_code == 202 or "sg-captcha" in {k.lower() for k in r.headers}:
                    raise RuntimeError("CaptchaBlocked")
                max_items = int(feed.get("max_items", 10))
                entries = parse_rss_or_atom(r.text)[:max_items]
                kept = 0
                for e in entries:
                    title = strip_html(e.get("title") or "")
                    raw_entry_body = str(e.get("body") or "")
                    body = strip_html(raw_entry_body)
                    if not title or not e.get("url"):
                        continue
                    # Feeds like Paul Graham Essays omit <description>; hydrate full essay body from web
                    if len(body) < 120:
                        web_paras, _ = fetch_article_paragraphs_from_web(client, str(e["url"]))
                        if web_paras:
                            raw_entry_body = "\n\n".join(web_paras)
                            body = "\n".join(web_paras)
                    if not is_high_signal_item(platform="blog", title=title, body=body):
                        continue
                    raw.append({
                        "title": title[:140],
                        "body": body[:2400],
                        "_raw_full_html": raw_entry_body or body,
                        "url": e["url"],
                        "author": feed.get("author") or feed["name"],
                        "source_name": feed["name"],
                        "platform": "blog",
                        "kind": "essay",
                        "lang": feed.get("lang") or detect_lang(f"{title} {body[:200]}"),
                        "topic_hint": feed.get("topic_hint", "wealth"),
                        "weight": float(feed.get("weight", 0.94)),
                        "published_raw": e.get("published_raw") or "",
                        "engagement": {},
                    })
                    kept += 1
                health[feed["id"]] = {"name": feed["name"], "status": "ok" if kept else "empty", "count": kept}
            except Exception as exc:  # noqa: BLE001
                err_name = str(exc) if isinstance(exc, RuntimeError) and str(exc) == "CaptchaBlocked" else type(exc).__name__
                health[feed["id"]] = {"name": feed["name"], "status": "error", "count": 0, "error": err_name}

        # 4b. Howard Marks Oaktree Capital Memos (latest 6)
        oaktree_rows = fetch_oaktree_memos(client, max_items=6)
        raw.extend(oaktree_rows)
        health["oaktree_memos"] = {
            "name": "Oaktree Memos",
            "status": "ok" if oaktree_rows else "error",
            "count": len(oaktree_rows),
        }

        # 5. Community APIs: HN finance/economics + WallstreetCN macro/policy/earnings
        comm_cfg = cfg.get("community_apis") or {}
        comm_rows, comm_health = fetch_community_apis(client, comm_cfg)
        raw.extend(comm_rows)
        health.update(comm_health)

        # 6. Merge, purge disallowed/noisy legacy entries, translate surviving EN items
        raw_full_by_id: dict[str, str] = {}
        for rec in raw:
            u = canonicalize_url(rec.get("url") or "")
            t = _SPACE_RE.sub(" ", strip_html(str(rec.get("title") or ""))).strip()
            if u and t and not rec.get("link_only"):
                raw_full_by_id[item_id_of(u, t)] = str(rec.get("_raw_full_html") or rec.get("body") or "")

        existing_ids = {str(x.get("id") or "") for x in existing}
        items, _ = normalize_and_merge(
            raw,
            existing,
            now=now,
            allowed_sources=allowed_sources,
            translation_cache=tr_cache,
            rebuild=rebuild,
        )
        new_items = [it for it in items if it.get("id") not in existing_ids]
        llm_enriched = _optional_llm_enrich(client, new_items)
        translated_cnt = translate_english_items(client, items, max_per_run=250)

        # 7. Hydrate 7-day rolling full-text articles (with 1-to-1 Chinese translation) & GC expired
        full_stats = sync_full_articles(client, items, raw_full_by_id, now=now)
        print(f"[FULL_ARTICLES] active={full_stats['active']} new={full_stats['new']} dropped_short={full_stats['dropped_short']} deleted={full_stats['deleted']} total_kb={full_stats['total_kb']}", flush=True)

    for key, info in health.items():
        previous = prior_health.get(key) or {}
        info["last_success"] = (now_bj.isoformat() if info["status"] == "ok" and info["count"]
                                else previous.get("last_success"))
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
            "new_this_run": sum(it["id"] not in existing_ids for it in items),
            "translated_this_run": translated_cnt,
            "full_article_days": FULL_ARTICLE_RETENTION_DAYS,
            "full_article_active": full_stats["active"],
            "dropped_short_blogs": full_stats["dropped_short"],
            "trafilatura_enabled": trafilatura is not None,
            "version": "wealth-compass-news-v7",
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
    parser = argparse.ArgumentParser(description="Update Wealth Compass curated finance news snapshot")
    parser.add_argument("--rebuild", action="store_true", help="Purge legacy items and rebuild cleanly from curated sources")
    args = parser.parse_args()

    snap = build_news_snapshot(rebuild=args.rebuild)
    write_news_snapshot_atomic(snap, OUTPUT_PATH, allow_shrink=args.rebuild)
    kb = OUTPUT_PATH.stat().st_size / 1024.0
    st = snap["stats"]
    ok_src = sum(1 for v in st["source_health"].values() if v["status"] == "ok")
    en_items = [it for it in snap["items"] if it.get("lang") == "en"]
    tr_items = [it for it in en_items if it.get("title_zh") and it.get("summary_zh")]
    print(f"[OK] Wrote {OUTPUT_PATH} ({kb:.1f} KB) rebuild={args.rebuild} total={st['total_items']} new={snap['meta']['new_this_run']} translated={snap['meta']['translated_this_run']} x_engine={snap['meta']['x_engine']}")
    print(f"[PLATFORMS] {st['by_platform']}")
    print(f"[KINDS] {st['by_kind']}")
    print(f"[TOPICS] {st['by_topic']}")
    print(f"[TRANSLATED_EN] {len(tr_items)}/{len(en_items)}")
    print(f"[SOURCES] {ok_src}/{len(st['source_health'])} ok")
    return 0


if __name__ == "__main__":
    sys.exit(main())
