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
            "id": "cached_old",
            "title": "Old Cached Item",
            "summary": "Cached summary body text.",
            "body_excerpt": "Cached summary body text.",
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
