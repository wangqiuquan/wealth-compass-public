import React, { useMemo, useState } from 'react';
import type { NewsItem, NewsKind, NewsPlatform, NewsSnapshot, UserState } from '../types';
import {
  computeStreak,
  editorialPlateStyle,
  fmtCompact,
  kindLabel,
  platformLabel,
  todayDateKey,
} from '../format';
import { exportNotesMarkdown } from '../storage';
import { ManualClipModal } from './ManualClipModal';

interface Props {
  newsSnap: NewsSnapshot;
  state: UserState;
  onOpenNews: (item: NewsItem) => void;
  onToggleRead: (id: string) => void;
  onToggleFav: (id: string) => void;
  onSaveClip: (item: NewsItem) => void;
  onToast: (msg: string) => void;
}

const PLATFORM_ORDER: (NewsPlatform | 'all' | 'clips')[] = [
  'all',
  'x',
  'xueqiu',
  'youtube',
  'blog',
  'hn',
  'wallstreetcn',
  'clips',
];

function buildFallbackDaily14d(items: NewsItem[]): { date: string; count: number }[] {
  const counts = new Map<string, number>();
  items.forEach((it) => {
    const d = (it.published_date || '').slice(0, 10);
    if (d) counts.set(d, (counts.get(d) || 0) + 1);
  });
  const base = new Date();
  const out: { date: string; count: number }[] = [];
  for (let i = 13; i >= 0; i -= 1) {
    const dt = new Date(base.getFullYear(), base.getMonth(), base.getDate() - i);
    const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    out.push({ date: key, count: counts.get(key) || 0 });
  }
  return out;
}

export function NewsHubTab({
  newsSnap,
  state,
  onOpenNews,
  onToggleRead,
  onToggleFav,
  onSaveClip,
  onToast,
}: Props) {
  const [platform, setPlatform] = useState<NewsPlatform | 'all' | 'clips'>('all');
  const [topic, setTopic] = useState<string>('all');
  const [kind, setKind] = useState<NewsKind | 'all'>('all');
  const [status, setStatus] = useState<'all' | 'unread' | 'fav' | 'noted'>('all');
  const [sortBy, setSortBy] = useState<'score' | 'latest'>('score');
  const [bilingual, setBilingual] = useState(false);
  const [query, setQuery] = useState('');
  const [clipOpen, setClipOpen] = useState(false);

  const allItems = useMemo(
    () => [...state.customClips, ...newsSnap.items],
    [state.customClips, newsSnap.items],
  );

  const readSet = useMemo(() => new Set(state.readNewsIds), [state.readNewsIds]);
  const favSet = useMemo(() => new Set(state.favNewsIds), [state.favNewsIds]);
  const topicMap = useMemo(() => new Map(newsSnap.topics.map((t) => [t.id, t])), [newsSnap.topics]);

  const platformCounts = useMemo(() => {
    const map: Record<string, number> = {};
    allItems.forEach((it) => {
      map[it.platform] = (map[it.platform] || 0) + 1;
    });
    return map;
  }, [allItems]);

  const streakDays = useMemo(() => computeStreak(state.streakDates), [state.streakDates]);
  const hasReadToday = state.streakDates.includes(todayDateKey());

  const trend14d = useMemo(() => {
    if (newsSnap.stats.daily_14d && newsSnap.stats.daily_14d.length > 0) {
      return newsSnap.stats.daily_14d.slice(-14);
    }
    return buildFallbackDaily14d(newsSnap.items);
  }, [newsSnap.stats.daily_14d, newsSnap.items]);

  const maxTrend = Math.max(1, ...trend14d.map((d) => d.count));

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = allItems.filter((it) => {
      if (platform === 'clips') {
        if (!it.id.startsWith('clip-')) return false;
      } else if (platform !== 'all' && it.platform !== platform) {
        return false;
      }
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
  }, [allItems, platform, topic, kind, status, sortBy, query, readSet, favSet, state.notesById]);

  const onExport = () => {
    const md = exportNotesMarkdown(newsSnap.items, state);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `mingjing-notes-${newsSnap.meta.latest_date}.md`;
    a.click();
    URL.revokeObjectURL(a.href);
    onToast('已导出 Markdown 收藏与笔记');
  };

  return (
    <div className="stack">
      {/* Learning Progress & 14-Day Trend Bar */}
      <section className="card news-header-card">
        <div className="card-head compact">
          <div>
            <span className="section-eyebrow">INTELLIGENCE DESK</span>
            <h2 className="serif-heading">全网理财消息降噪精选</h2>
            <p className="card-sub">
              统一聚合 X、雪球、YouTube、大师长文、Hacker News 与华尔街见闻；自动过滤短水帖并中译英文观点。
            </p>
          </div>
          <div className="chip-row wrap">
            <button type="button" className="btn-gold" onClick={() => setClipOpen(true)}>
              + 剪藏 X 推文
            </button>
            <button type="button" className="btn-soft" onClick={onExport}>
              导出笔记 (.md)
            </button>
          </div>
        </div>

        <div className="progress-trend-panel">
          <div className="learning-kpis">
            <div className="learn-kpi">
              <span>已读</span>
              <strong className="mono">{state.readNewsIds.length}</strong>
            </div>
            <div className="learn-kpi">
              <span>收藏</span>
              <strong className="mono gold-ink">{state.favNewsIds.length}</strong>
            </div>
            <div className="learn-kpi">
              <span>连续打卡</span>
              <strong className="mono teal-ink">{streakDays} 天</strong>
              <small>{hasReadToday ? '今日已读' : '读一篇即打卡'}</small>
            </div>
            <div className="learn-kpi">
              <span>个人剪藏</span>
              <strong className="mono">{state.customClips.length}</strong>
            </div>
          </div>

          <div className="trend-14d-box">
            <div className="trend-14d-head">
              <span>近 14 日精选更新量</span>
              <span className="mono muted-sm">累计 {allItems.length} 条</span>
            </div>
            <div className="trend-14d-bars" role="img" aria-label="近14日更新趋势柱状图">
              {trend14d.map((d) => {
                const h = Math.max(8, Math.round((d.count / maxTrend) * 100));
                return (
                  <div key={d.date} className="trend-bar-col" title={`${d.date}：${d.count} 条`}>
                    <div
                      className={`trend-bar-fill ${d.count > 0 ? 'has-data' : ''}`}
                      style={{ height: `${h}%` }}
                    />
                  </div>
                );
              })}
            </div>
            <div className="trend-14d-axis mono">
              <span>{trend14d[0]?.date.slice(5)}</span>
              <span>{trend14d[trend14d.length - 1]?.date.slice(5)}</span>
            </div>
          </div>
        </div>

        {/* Platform Pills */}
        <div className="filter-section">
          <span className="filter-label">信源</span>
          <div className="chip-row wrap">
            {PLATFORM_ORDER.map((p) => {
              const count =
                p === 'all'
                  ? allItems.length
                  : p === 'clips'
                  ? state.customClips.length
                  : platformCounts[p] || 0;
              if (p !== 'all' && p !== 'clips' && count === 0 && platform !== p) return null;
              const label = p === 'all' ? '全部平台' : p === 'clips' ? '我的剪藏' : platformLabel(p);
              return (
                <button
                  key={p}
                  type="button"
                  className={`chip-btn platform-chip ${platform === p ? 'active' : ''}`}
                  onClick={() => setPlatform(p)}
                >
                  {label} <span className="chip-count mono">{count}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Topic Pills */}
        <div className="filter-section">
          <span className="filter-label">主题</span>
          <div className="chip-row wrap">
            <button type="button" className={`chip-btn ${topic === 'all' ? 'active' : ''}`} onClick={() => setTopic('all')}>
              全部 ({allItems.length})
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
        </div>

        <div className="filter-bar">
          <input
            type="search"
            className="input"
            placeholder="搜索标题、作者、X / 雪球 / YouTube 关键词…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <select className="input" value={kind} onChange={(e) => setKind(e.target.value as NewsKind | 'all')} aria-label="内容形式">
            <option value="all">全部形式</option>
            <option value="video">YouTube 视频</option>
            <option value="community">雪球 / X 社区</option>
            <option value="essay">深度长文</option>
            <option value="flash">宏观 / 科技快讯</option>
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
          <button
            type="button"
            className={`btn-soft ${bilingual ? 'is-ok' : ''}`}
            onClick={() => setBilingual((v) => !v)}
          >
            {bilingual ? '中英双语' : '中文优先'}
          </button>
        </div>

        <div className="muted-sm" style={{ marginTop: 10 }}>
          当前匹配 <strong>{filtered.length}</strong> 条 · 快照更新于 {newsSnap.meta.latest_date}
        </div>
      </section>

      {filtered.length === 0 ? (
        <div className="card empty-box">没有匹配的内容，试试清空搜索词或切换信源筛选。</div>
      ) : (
        <div className="news-grid-3">
          {filtered.slice(0, 96).map((it) => {
            const tp = topicMap.get(it.topic);
            const isRead = readSet.has(it.id);
            const isFav = favSet.has(it.id);
            const isClip = it.id.startsWith('clip-');
            const plate = editorialPlateStyle(it.platform, it.kind);
            const eng = it.engagement;
            return (
              <article key={it.id} className={`news-card ${isRead ? 'is-read' : ''}`} onClick={() => onOpenNews(it)}>
                {it.thumbnail ? (
                  <div className="thumb-wrap">
                    <img src={it.thumbnail} alt={it.title_zh || it.title} loading="lazy" />
                    <span className="play-badge">▶ 观看视频</span>
                  </div>
                ) : (
                  <div className="editorial-plate compact" style={{ background: plate.bg }}>
                    <span className="plate-eyebrow" style={{ color: plate.accent }}>
                      {isClip ? 'PERSONAL CLIP · 我的剪藏' : plate.eyebrow}
                    </span>
                    <span className="plate-monogram" style={{ color: plate.accent }} aria-hidden="true">
                      {plate.monogram}
                    </span>
                    <div className="plate-foot">
                      <span>{it.source_name}</span>
                      {it.read_minutes ? <span className="mono">{it.read_minutes} min</span> : null}
                    </div>
                  </div>
                )}

                <div className="news-card-body">
                  <div className="chip-row wrap">
                    {tp && (
                      <span className="pill" style={{ color: tp.color, background: `${tp.color}14`, borderColor: `${tp.color}36` }}>
                        {tp.label}
                      </span>
                    )}
                    <span className="pill dark">{platformLabel(it.platform)}</span>
                    {isClip && <span className="pill gold-pill">个人剪藏</span>}
                    {!it.thumbnail && !isClip && <span className="pill">{kindLabel(it.kind)}</span>}
                  </div>
                  <h3>{it.title_zh || it.title}</h3>
                  {bilingual && it.title_zh && it.title_zh !== it.title && (
                    <div className="orig-sub">{it.title}</div>
                  )}
                  <p className="clamp-3">{it.summary_zh || it.summary}</p>

                  {(eng?.likes || eng?.retweets || eng?.points) && (
                    <div className="eng-row mono">
                      {eng.points ? <span>▲ {fmtCompact(eng.points)}</span> : null}
                      {eng.likes ? <span>♥ {fmtCompact(eng.likes)}</span> : null}
                      {eng.retweets ? <span>↻ {fmtCompact(eng.retweets)}</span> : null}
                    </div>
                  )}

                  <div className="news-foot">
                    <span className="meta-ellipsis">{it.author} · {it.published_date}</span>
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

      <ManualClipModal
        open={clipOpen}
        topics={newsSnap.topics}
        onClose={() => setClipOpen(false)}
        onSave={onSaveClip}
      />
    </div>
  );
}
