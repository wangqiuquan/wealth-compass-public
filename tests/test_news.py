"""Unit tests for multi-platform finance news, YouTube RSS & translation pipeline."""

from __future__ import annotations

import json
import sys
from datetime import UTC, datetime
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
