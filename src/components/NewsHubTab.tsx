import React, { useMemo, useState } from 'react';
import type { NewsItem, NewsKind, NewsPlatform, NewsSnapshot, UserState } from '../types';
import {
  computeStreak,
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
    onToast('已导出 Markdown 笔记');
  };

  return (
    <div className="editorial-flow">
      <section className="page-header-ledger">
        <div className="page-header-top">
          <div>
            <span className="eyebrow">INTELLIGENCE DESK</span>
            <h1 className="page-title">全网精选</h1>
            <p className="page-deck">
              精选全球估值、资产配置、行为金融与宏观长文（Damodaran / HumbleDollar / Monevator / Ben Felix 等），严格过滤雪球短线喊单、水帖与广告；英文内容自动中译并支持原文对照。
            </p>
          </div>
          <div className="page-header-actions">
            <button type="button" className="btn-ink" onClick={() => setClipOpen(true)}>
              剪藏 X 推文
            </button>
            <button type="button" className="btn-soft" onClick={onExport}>
              导出笔记
            </button>
          </div>
        </div>

        {/* Quiet inline reading stats + monochrome 14d histogram */}
        <div className="reading-ledger">
          <div className="reading-kpis">
            <div><span>已读</span><strong className="mono">{state.readNewsIds.length}</strong></div>
            <div><span>收藏</span><strong className="mono">{state.favNewsIds.length}</strong></div>
            <div><span>连续阅读</span><strong className="mono">{streakDays} 天</strong><small>{hasReadToday ? '今日已读' : '打开即打卡'}</small></div>
            <div><span>个人剪藏</span><strong className="mono">{state.customClips.length}</strong></div>
          </div>

          <div className="histogram-box">
            <div className="histogram-head">
              <span>近 14 日更新量</span>
              <span className="mono">{allItems.length} 条</span>
            </div>
            <div className="histogram-bars" role="img" aria-label="近14日更新趋势柱状图">
              {trend14d.map((d) => {
                const h = Math.max(6, Math.round((d.count / maxTrend) * 100));
                return (
                  <div key={d.date} className="hist-col" title={`${d.date}：${d.count} 条`}>
                    <div className={`hist-fill ${d.count > 0 ? 'on' : ''}`} style={{ height: `${h}%` }} />
                  </div>
                );
              })}
            </div>
            <div className="histogram-axis mono">
              <span>{trend14d[0]?.date.slice(5)}</span>
              <span>{trend14d[trend14d.length - 1]?.date.slice(5)}</span>
            </div>
          </div>
        </div>
      </section>

      {/* Clean hairline filter strip */}
      <section className="filter-ledger">
        <div className="filter-row">
          <span className="filter-label">信源</span>
          <div className="text-tabs">
            {PLATFORM_ORDER.map((p) => {
              const count =
                p === 'all'
                  ? allItems.length
                  : p === 'clips'
                  ? state.customClips.length
                  : platformCounts[p] || 0;
              if (p !== 'all' && p !== 'clips' && count === 0 && platform !== p) return null;
              const label = p === 'all' ? '全部' : p === 'clips' ? '剪藏' : platformLabel(p);
              return (
                <button
                  key={p}
                  type="button"
                  className={`text-tab ${platform === p ? 'active' : ''}`}
                  onClick={() => setPlatform(p)}
                >
                  {label} <span className="mono muted-sm">{count}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="filter-row">
          <span className="filter-label">主题</span>
          <div className="text-tabs">
            <button type="button" className={`text-tab ${topic === 'all' ? 'active' : ''}`} onClick={() => setTopic('all')}>
              全部
            </button>
            {newsSnap.topics.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`text-tab ${topic === t.id ? 'active' : ''}`}
                onClick={() => setTopic(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="filter-bar">
          <input
            type="search"
            className="input"
            placeholder="搜索标题、作者、关键词…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <select className="input" value={kind} onChange={(e) => setKind(e.target.value as NewsKind | 'all')} aria-label="内容形式">
            <option value="all">全部形式</option>
            <option value="video">YouTube 视频</option>
            <option value="community">雪球 / X 社区</option>
            <option value="essay">深度长文</option>
            <option value="flash">宏观快讯</option>
          </select>
          <select className="input" value={status} onChange={(e) => setStatus(e.target.value as 'all' | 'unread' | 'fav' | 'noted')} aria-label="阅读状态">
            <option value="all">全部状态</option>
            <option value="unread">未读</option>
            <option value="fav">已收藏</option>
            <option value="noted">有笔记</option>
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
            {bilingual ? '中英双语' : '仅看中文'}
          </button>
        </div>

        <div className="filter-count mono">
          共 {filtered.length} 条结果 · 更新于 {newsSnap.meta.latest_date}
        </div>
      </section>

      {filtered.length === 0 ? (
        <div className="empty-box">没有匹配的内容，试试清空关键词或切换筛选条件。</div>
      ) : (
        <div className="news-editorial-grid">
          {filtered.slice(0, 96).map((it) => {
            const tp = topicMap.get(it.topic);
            const isRead = readSet.has(it.id);
            const isFav = favSet.has(it.id);
            const isClip = it.id.startsWith('clip-');
            const eng = it.engagement;
            return (
              <article key={it.id} className={`ed-card ${isRead ? 'is-read' : ''}`} onClick={() => onOpenNews(it)}>
                {it.thumbnail && (
                  <div className="story-thumb">
                    <img src={it.thumbnail} alt={it.title_zh || it.title} loading="lazy" />
                    <span className="thumb-tag">VIDEO</span>
                  </div>
                )}

                <div className="story-eyebrow-row">
                  <span className="accent-ink">{isClip ? '个人剪藏' : platformLabel(it.platform)}</span>
                  {tp && (
                    <>
                      <span className="sep">/</span>
                      <span>{tp.label}</span>
                    </>
                  )}
                  {!it.thumbnail && (
                    <>
                      <span className="sep">/</span>
                      <span>{kindLabel(it.kind)}</span>
                    </>
                  )}
                  {it.read_minutes ? (
                    <>
                      <span className="sep">/</span>
                      <span className="mono">{it.read_minutes}m</span>
                    </>
                  ) : null}
                  {it.has_full_article && (!it.full_expires_at || it.full_expires_at >= todayDateKey()) && (
                    <>
                      <span className="sep">/</span>
                      <span className="full-tag">站内全文</span>
                    </>
                  )}
                </div>

                <h3 className="ed-card-title">{it.title_zh || it.title}</h3>
                {bilingual && it.title_zh && it.title_zh !== it.title && (
                  <div className="orig-sub">{it.title}</div>
                )}
                <p className="ed-card-excerpt clamp-3">{it.summary_zh || it.summary}</p>

                <div className="ed-card-foot">
                  <span className="meta-ellipsis">
                    {it.author} · <span className="mono">{it.published_date}</span>
                    {eng?.points ? <span className="mono"> · {fmtCompact(eng.points)} 分</span> : null}
                    {eng?.likes ? <span className="mono"> · {fmtCompact(eng.likes)} 赞</span> : null}
                  </span>
                  <div className="card-mini-actions">
                    <button
                      type="button"
                      className={`text-action-btn ${isRead ? 'is-active' : ''}`}
                      onClick={(e) => { e.stopPropagation(); onToggleRead(it.id); }}
                    >
                      {isRead ? '已读' : '标读'}
                    </button>
                    <button
                      type="button"
                      className={`text-action-btn ${isFav ? 'is-accent' : ''}`}
                      onClick={(e) => { e.stopPropagation(); onToggleFav(it.id); }}
                    >
                      {isFav ? '已藏' : '收藏'}
                    </button>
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
