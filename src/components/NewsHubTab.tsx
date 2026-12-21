import React, { useMemo, useState } from 'react';
import type { NewsItem, NewsKind, NewsSnapshot, UserState } from '../types';
import { kindLabel, platformLabel } from '../format';
import { exportNotesMarkdown } from '../storage';

interface Props {
  newsSnap: NewsSnapshot;
  state: UserState;
  onOpenNews: (item: NewsItem) => void;
  onToggleRead: (id: string) => void;
  onToggleFav: (id: string) => void;
}

export function NewsHubTab({ newsSnap, state, onOpenNews, onToggleRead, onToggleFav }: Props) {
  const [topic, setTopic] = useState<string>('all');
  const [kind, setKind] = useState<NewsKind | 'all'>('all');
  const [status, setStatus] = useState<'all' | 'unread' | 'fav' | 'noted'>('all');
  const [sortBy, setSortBy] = useState<'score' | 'latest'>('score');
  const [bilingual, setBilingual] = useState(false);
  const [query, setQuery] = useState('');

  const readSet = useMemo(() => new Set(state.readNewsIds), [state.readNewsIds]);
  const favSet = useMemo(() => new Set(state.favNewsIds), [state.favNewsIds]);
  const topicMap = useMemo(() => new Map(newsSnap.topics.map((t) => [t.id, t])), [newsSnap.topics]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = newsSnap.items.filter((it) => {
      if (topic !== 'all' && it.topic !== topic) return false;
      if (kind !== 'all' && it.kind !== kind) return false;
      if (status === 'unread' && readSet.has(it.id)) return false;
      if (status === 'fav' && !favSet.has(it.id)) return false;
      if (status === 'noted' && !(state.notesById[it.id] || '').trim()) return false;
      if (q) {
        const hay = `${it.title} ${it.title_zh || ''} ${it.summary} ${it.summary_zh || ''} ${it.author} ${it.source_name} ${it.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return [...list].sort((a, b) =>
      sortBy === 'latest'
        ? b.published_at.localeCompare(a.published_at)
        : b.quality_score - a.quality_score || b.published_at.localeCompare(a.published_at),
    );
  }, [newsSnap.items, topic, kind, status, sortBy, query, readSet, favSet, state.notesById]);

  const onExport = () => {
    const md = exportNotesMarkdown(newsSnap.items, state);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `mingjing-notes-${newsSnap.meta.latest_date}.md`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="stack">
      <section className="card">
        <div className="card-head compact">
          <div>
            <h2>多平台理财消息降噪广场</h2>
            <p className="card-sub">
              聚合 YouTube 理财频道、雪球热帖与今日话题、X 原帖、大师专栏及华尔街见闻；已自动过滤短水帖并中译英文内容。
            </p>
          </div>
          <button type="button" className="btn-soft" onClick={onExport}>导出收藏/笔记 (.md)</button>
        </div>

        <div className="chip-row wrap" style={{ marginBottom: 10 }}>
          <button type="button" className={`chip-btn ${topic === 'all' ? 'active' : ''}`} onClick={() => setTopic('all')}>
            全部 ({newsSnap.stats.total_items})
          </button>
          {newsSnap.topics.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`chip-btn ${topic === t.id ? 'active' : ''}`}
              onClick={() => setTopic(t.id)}
            >
              {t.label} ({newsSnap.stats.by_topic[t.id] || 0})
            </button>
          ))}
        </div>

        <div className="filter-bar">
          <input
            type="search"
            className="input"
            placeholder="搜索标题、作者、雪球/YouTube 关键词…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <select className="input" value={kind} onChange={(e) => setKind(e.target.value as NewsKind | 'all')} aria-label="内容形式">
            <option value="all">全部形式</option>
            <option value="video">🎬 YouTube 视频</option>
            <option value="community">💬 雪球 / X 社区</option>
            <option value="essay">📝 深度专栏</option>
            <option value="flash">⚡ 宏观快讯</option>
          </select>
          <select className="input" value={status} onChange={(e) => setStatus(e.target.value as 'all' | 'unread' | 'fav' | 'noted')} aria-label="阅读状态">
            <option value="all">全部状态</option>
            <option value="unread">只看未读</option>
            <option value="fav">我的收藏</option>
            <option value="noted">已有笔记</option>
          </select>
          <select className="input" value={sortBy} onChange={(e) => setSortBy(e.target.value as 'score' | 'latest')} aria-label="排序">
            <option value="score">质量优先</option>
            <option value="latest">最新发布</option>
          </select>
          <button type="button" className={`btn-soft ${bilingual ? 'is-ok' : ''}`} onClick={() => setBilingual((v) => !v)}>
            {bilingual ? '中英双语' : '中文优先'}
          </button>
        </div>

        <div className="muted-sm" style={{ marginTop: 8 }}>
          共筛选出 <strong>{filtered.length}</strong> 条 · 平台分布：
          {Object.entries(newsSnap.stats.by_platform).map(([k, v]) => ` ${platformLabel(k as NewsItem['platform'])} ${v}`).join(' ·')}
        </div>
      </section>

      {filtered.length === 0 ? (
        <div className="card empty-box">没有匹配的内容，试试清空关键词或切换筛选条件。</div>
      ) : (
        <div className="news-grid-3">
          {filtered.slice(0, 90).map((it) => {
            const tp = topicMap.get(it.topic);
            const isRead = readSet.has(it.id);
            const isFav = favSet.has(it.id);
            return (
              <article key={it.id} className={`news-card ${isRead ? 'is-read' : ''}`} onClick={() => onOpenNews(it)}>
                {it.thumbnail && (
                  <div className="thumb-wrap">
                    <img src={it.thumbnail} alt={it.title_zh || it.title} loading="lazy" />
                    <span className="play-badge">▶ 观看视频</span>
                  </div>
                )}
                <div className="news-card-body">
                  <div className="chip-row">
                    {tp && (
                      <span className="pill" style={{ color: tp.color, background: `${tp.color}14`, borderColor: `${tp.color}38` }}>
                        {tp.label}
                      </span>
                    )}
                    <span className="pill dark">{platformLabel(it.platform)}</span>
                    {!it.thumbnail && <span className="pill">{kindLabel(it.kind)}</span>}
                  </div>
                  <h3>{it.title_zh || it.title}</h3>
                  {bilingual && it.title_zh && it.title_zh !== it.title && <div className="orig-sub">{it.title}</div>}
                  <p className="clamp-3">{it.summary_zh || it.summary}</p>
                  <div className="news-foot">
                    <span className="meta-ellipsis">{it.source_name} · {it.published_date}</span>
                    <div className="card-mini-actions">
                      <button
                        type="button"
                        className={`mini-btn ${isRead ? 'ok' : ''}`}
                        onClick={(e) => { e.stopPropagation(); onToggleRead(it.id); }}
                      >
                        {isRead ? '已读' : '标读'}
                      </button>
                      <button
                        type="button"
                        className={`mini-btn ${isFav ? 'gold' : ''}`}
                        onClick={(e) => { e.stopPropagation(); onToggleFav(it.id); }}
                        aria-label="收藏"
                      >
                        {isFav ? '★' : '☆'}
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
