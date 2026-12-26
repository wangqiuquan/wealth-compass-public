"""Unit tests for multi-platform finance news, X-Digest merge, YouTube RSS & translation pipeline."""

from __future__ import annotations

import json
import sys
from datetime import UTC, datetime, timedelta, timezone
from pathlib import Path

import pytest

SCRIPTS_DIR = Path(__file__).resolve().parents[1] / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import update_news  # noqa: E402


def test_parse_youtube_atom_extracts_video_and_thumbnail() -> None:
    xml = """<?xml version="1.0" encoding="UTF-8"?>
    <feed xmlns:yt="http://www.youtube.com/xml/schemas/2015"
          xmlns:media="http://search.yahoo.com/mrss/"
          xmlns="http://www.w3.org/2005/Atom">
      <entry>
        <yt:videoId>abc123XYZ</yt:videoId>
        <title>Why Index Funds Win</title>
        <link rel="alternate" href="https://www.youtube.com/watch?v=abc123XYZ"/>
        <published>2026-12-20T12:00:00+00:00</published>
        <media:group>
          <media:thumbnail url="https://i.ytimg.com/vi/abc123XYZ/hqdefault.jpg"/>
          <media:description>A plain explanation of low-cost index investing.</media:description>
        </media:group>
      </entry>
    </feed>"""
    vids = update_news.parse_youtube_atom(xml)
    assert len(vids) == 1
    assert vids[0]["thumbnail"] == "https://i.ytimg.com/vi/abc123XYZ/hqdefault.jpg"
    assert "abc123XYZ" in vids[0]["url"]


def test_parse_fxtwitter_engagement_and_scoring() -> None:
    parsed = update_news.parse_fxtwitter_tweet({
        "tweet": {
            "text": "Compounding works best when you survive every cycle.",
            "author": {"name": "Morgan Housel", "screen_name": "morganhousel"},
            "url": "https://x.com/morganhousel/status/123456",
            "likes": 1200,
            "retweets": 300,
            "replies": 45,
            "created_at": "Mon Dec 21 08:00:00 +0000 2026",
        }
    })
    assert parsed is not None
    assert parsed["likes"] == 1200
    assert parsed["retweets"] == 300
    now = datetime(2026, 12, 21, tzinfo=UTC)
    s_low = update_news.score_item(0.9, 100, now, now, "community", {})
    s_high = update_news.score_item(0.9, 100, now, now, "community", {"likes": 1200, "retweets": 300})
    assert s_high > s_low


def test_merge_sets_read_minutes_engagement_and_preserves_cache() -> None:
    now = datetime(2026, 12, 21, 10, 0, tzinfo=UTC)
    existing = [
        {
            "id": update_news.item_id_of("https://example.com/cached", "Old Cached Item"),
            "title": "Old Cached Item",
            "summary": "Cached summary body text.",
            "body_excerpt": "Cached summary body text. " * 8,
            "title_zh": "旧缓存标题",
            "summary_zh": "旧缓存摘要",
            "url": "https://example.com/cached",
            "platform": "blog",
            "kind": "essay",
            "lang": "en",
            "published_at": now.isoformat(),
            "published_date": "2026-12-21",
            "quality_score": 82,
        }
    ]
    raw = [
        {
            "title": "HN Trending AI Paper",
            "body": " ".join(["token"] * 250),
            "url": "https://news.ycombinator.com/item?id=99999",
            "author": "pg",
            "source_name": "Hacker News",
            "platform": "hn",
            "kind": "community",
            "lang": "en",
            "topic_hint": "tech_ai",
            "weight": 0.85,
            "published_raw": now.isoformat(),
            "engagement": {"points": 512, "replies": 140},
        },
        {
            "title": "Old Cached Item",
            "body": "Cached summary body text.",
            "url": "https://example.com/cached",
            "engagement": {"likes": 88, "retweets": 12},
        },
    ]
    merged, new_cnt = update_news.normalize_and_merge(raw, existing, now=now)
    assert new_cnt == 1
    by_plat = {it["platform"]: it for it in merged}
    assert by_plat["hn"]["engagement"] == {"points": 512, "replies": 140}
    assert by_plat["hn"]["read_minutes"] >= 2
    assert by_plat["blog"]["title_zh"] == "旧缓存标题"
    assert by_plat["blog"]["summary_zh"] == "旧缓存摘要"
    assert by_plat["blog"]["engagement"]["likes"] == 88
    assert by_plat["blog"]["read_minutes"] >= 1


def test_daily_14d_histogram_and_balanced_top6() -> None:
    bj = timezone(timedelta(hours=8))
    now_bj = datetime(2026, 12, 21, 20, 0, tzinfo=bj)
    items = [
        {"id": "v1", "kind": "video", "platform": "youtube", "topic": "macro", "published_date": "2026-12-21", "quality_score": 90, "published_at": "2026-12-21T10:00:00+00:00"},
        {"id": "v2", "kind": "video", "platform": "youtube", "topic": "index_dca", "published_date": "2026-12-20", "quality_score": 88, "published_at": "2026-12-20T10:00:00+00:00"},
        {"id": "x1", "kind": "community", "platform": "x", "topic": "wealth", "published_date": "2026-12-21", "quality_score": 92, "published_at": "2026-12-21T09:00:00+00:00"},
        {"id": "xq1", "kind": "community", "platform": "xueqiu", "topic": "companies", "published_date": "2026-12-21", "quality_score": 86, "published_at": "2026-12-21T08:00:00+00:00"},
        {"id": "e1", "kind": "essay", "platform": "blog", "topic": "index_dca", "published_date": "2026-12-19", "quality_score": 91, "published_at": "2026-12-19T08:00:00+00:00"},
        {"id": "f1", "kind": "flash", "platform": "wallstreetcn", "topic": "macro", "published_date": "2026-12-21", "quality_score": 84, "published_at": "2026-12-21T07:00:00+00:00"},
        {"id": "v3", "kind": "video", "platform": "youtube", "topic": "tech_ai", "published_date": "2026-12-21", "quality_score": 95, "published_at": "2026-12-21T11:00:00+00:00"},
    ]
    hist = update_news.compute_daily_14d(items, now_bj)
    assert len(hist) == 14
    assert hist[-1] == {"date": "2026-12-21", "count": 5}
    assert hist[-2] == {"date": "2026-12-20", "count": 1}
    picks = update_news.pick_top6(items)
    assert len(picks) == 6
    assert {"x1", "xq1", "e1", "f1"}.issubset(set(picks))


def test_translate_numeric_delimiter_and_cache_preservation(monkeypatch: pytest.MonkeyPatch) -> None:
    def fake_tr(_client: object, text: str, max_chunk: int = 1200) -> str:
        assert "|||9911|||" in text
        return "指数基金为什么赢\n|||9911|||\n低成本指数基金长期跑赢多数主动基金。\n|||9911|||\n核心要点一"

    monkeypatch.setattr(update_news, "translate_text_zh", fake_tr)
    now = datetime(2026, 12, 21, tzinfo=UTC)
    existing = [
        {
            "id": "cached1",
            "title": "Old EN",
            "title_zh": "已缓存中文",
            "summary": "Old summary",
            "summary_zh": "已缓存摘要",
            "lang": "en",
            "published_at": now.isoformat(),
            "quality_score": 85,
            "url": "https://example.com/old",
        }
    ]
    items = [
        {
            "id": "yt1",
            "title": "Why Index Funds Win",
            "summary": "Low-cost index funds beat most active funds.",
            "takeaways": ["Key point 1"],
            "lang": "en",
        },
        *existing,
    ]
    cnt = update_news.translate_english_items(object(), items, max_workers=1)  # type: ignore[arg-type]
    assert cnt == 1
    assert items[0]["title_zh"] == "指数基金为什么赢"
    assert items[0]["summary_zh"] == "低成本指数基金长期跑赢多数主动基金。"
    assert items[0]["takeaways_zh"] == ["核心要点一"]
    assert items[1]["title_zh"] == "已缓存中文"


def test_news_fail_closed_guard(tmp_path: Path) -> None:
    target = tmp_path / "news.json"
    good = {"items": [{"id": str(i)} for i in range(30)]}
    update_news.write_news_snapshot_atomic(good, target)
    with pytest.raises(RuntimeError, match="empty"):
        update_news.write_news_snapshot_atomic({"items": []}, target)
    with pytest.raises(RuntimeError, match="shrink"):
        update_news.write_news_snapshot_atomic({"items": [{"id": "1"}]}, target)
    assert len(json.loads(target.read_text(encoding="utf-8"))["items"]) == 30

def test_native_x_essay_precedes_teaser_and_survives_expiry(tmp_path, monkeypatch) -> None:
    import httpx

    monkeypatch.delenv("NEWS_SKIP_FX", raising=False)
    monkeypatch.setattr(update_news, "ARTICLES_DIR", tmp_path)
    now = datetime(2026, 12, 23, tzinfo=UTC)
    url = "https://x.com/editor/status/12345"
    teaser = "https://x.com/i/article/2222"
    paragraph = "定投基金需要考虑汇率与长期成本。" * 65
    payload = {"tweet": {
        "text": teaser, "created_at": now.isoformat(), "author": {"screen_name": "Editor"},
        "article": {"title": "指数基金的长期成本", "content": {"blocks": [
            {"text": "第一章"}, {"text": " "}, {"text": paragraph}, {"text": paragraph * 13},
        ]}},
    }}
    authors = [{"handle": "editor", "topic_hint": "index_dca", "long_only": True}]
    rows = [{"url": url + "?a=abc&s=46", "_article_hint": True, "body": teaser}, {"url": url}]
    transport = httpx.MockTransport(lambda req: httpx.Response(200, json=payload))
    with httpx.Client(transport=transport) as client:
        raw, count = update_news.curate_x_posts(client, rows, authors, [])
        assert count == len(raw) == 1
        iid = update_news.item_id_of(url, "")
        old = {"id": iid, "title": "原来的短导语", "body_excerpt": "导语" * 30, "kind": "community",
               "url": url, "platform": "x", "published_at": now.isoformat()}
        update_news._write_json_atomic(tmp_path / f"{iid}.json", {"paragraphs": ["原来的短导语"]})
        items, new = update_news.normalize_and_merge(raw, [old], now=now)
        assert not new and items[0]["kind"] == "essay" and items[0]["id"] == iid
        assert items[0]["title"] == "指数基金的长期成本" and len(items[0]["body_excerpt"]) <= 1600
        update_news.sync_full_articles(client, items, {iid: raw[0]["_raw_full_html"]}, now=now)
        data = json.loads((tmp_path / f"{iid}.json").read_text(encoding="utf-8"))
        assert data["paragraphs"] == ["第一章", paragraph, paragraph * 13]
        assert items[0]["full_char_count"] > 12000
        update_news.sync_full_articles(client, items, {}, now=now + timedelta(days=8))
        assert not items[0]["has_full_article"] and not (tmp_path / f"{iid}.json").exists()
        assert items[0]["source_char_count"] > 12000


def test_x_challenge_stops_enrichment_and_does_not_cache_abstract(tmp_path, monkeypatch) -> None:
    import httpx

    monkeypatch.delenv("NEWS_SKIP_FX", raising=False)
    monkeypatch.setattr(update_news, "ARTICLES_DIR", tmp_path)
    cfg = json.loads(update_news.SOURCES_PATH.read_text(encoding="utf-8"))
    calls = []

    def challenge(req):
        calls.append(req.url)
        return httpx.Response(403, headers={"cf-mitigated": "challenge"})

    with httpx.Client(transport=httpx.MockTransport(challenge)) as client:
        raw, count = update_news.curate_x_posts(client, [], cfg["x_handles"], cfg["x_article_picks"])
        assert len(calls) == 1 and count == 0
        now = datetime(2026, 12, 23, tzinfo=UTC)
        items, _ = update_news.normalize_and_merge(raw, [], now=now)
        assert {"Noah", "Ruier"} <= {it["author"] for it in items}
        update_news.sync_full_articles(client, items, {}, now=now)
        assert not list(tmp_path.glob("*.json"))
        assert all(not it["has_full_article"] for it in items)


def test_long_feed_beats_teaser_without_spending_enrichment_budget(monkeypatch):
    import httpx
    monkeypatch.delenv("NEWS_SKIP_FX", raising=False)
    body = "長期投資指數基金，分散風險並比較資產配置與實際報酬。" * 45
    h = {"handle": "sample", "lang": "zh", "long_only": True}
    post = {"url": "https://x.com/sample/status/1234", "published_raw": datetime.now(UTC).isoformat()}
    rows = [{**post, "body": "預覽"}, {**post, "body": body}]
    with httpx.Client(transport=httpx.MockTransport(lambda req: pytest.fail("unnecessary request"))) as client:
        found, count = update_news.curate_x_posts(client, rows, [h], [])
    assert count == 0 and len(found) == 1
    assert found[0]["kind"] == "essay" and found[0]["source_char_count"] == len(body)


def test_rsshub_base_resolution_and_defusedxml_entity_guard(monkeypatch: pytest.MonkeyPatch) -> None:
    from defusedxml.common import EntitiesForbidden

    monkeypatch.setenv("RSSHUB_BASE_URL", "https://my-rsshub.example/, https://backup-rsshub.example")
    cfg = {"default_rsshub_instances": ["https://rsshub.ktachibana.party"]}
    bases = update_news._resolve_rsshub_bases(cfg)
    assert bases == [
        "https://my-rsshub.example",
        "https://backup-rsshub.example",
        "https://rsshub.ktachibana.party",
    ]
    cands = update_news._rsshub_candidate_urls("https://rsshub.ktachibana.party/xueqiu/hots", bases)
    assert cands == [
        "https://my-rsshub.example/xueqiu/hots",
        "https://backup-rsshub.example/xueqiu/hots",
        "https://rsshub.ktachibana.party/xueqiu/hots",
    ]

    bomb = """<?xml version="1.0"?>
    <!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;">]>
    <rss><channel><item><title>&lol2;</title></item></channel></rss>"""
    with pytest.raises(EntitiesForbidden):
        update_news.parse_rss_or_atom(bomb)

    sources = json.loads(update_news.SOURCES_PATH.read_text(encoding="utf-8"))
    assert all(not f["url"].startswith("http://") for f in sources["rss_feeds"])
