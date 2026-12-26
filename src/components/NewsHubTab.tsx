import { formatTimeShort } from '../format';
import React, { useEffect, useMemo, useState } from 'react';
import type {
  MasterLibraryArticle,
  MasterLibraryCategory,
  NewsItem,
  NewsKind,
  NewsPlatform,
  NewsSnapshot,
  UserState,
} from '../types';
import {
  computeStreak,
  fmtCompact,
  kindLabel,
  platformLabel,
  todayDateKey,
} from '../format';
import { exportNotesMarkdown } from '../storage';
import {
  MASTER_CATEGORIES,
  MASTERS_LIBRARY,
  libraryArticleToReaderData,
} from '../data/mastersLibrary';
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

type HubTrack = 'daily' | 'library';

const PLATFORM_ORDER: (NewsPlatform | 'all' | 'clips')[] = [
  'all',
  'x',
  'xueqiu',
  'youtube',
  'blog',
  'hn',
  'wallstreetcn',
  'douyin',
  'taoguba',
  'classic',
  'clips',
];

const MASTER_CAT_DISPLAY: Record<MasterLibraryCategory, string> = {
  legends: '传世大师',
  cn_masters: '华语实战',
  modern_wealth: '当代财商与风控',
};

function isDeepEssay(it: NewsItem): boolean {
  return (
    it.kind === 'essay' &&
    (it.platform === 'x' || Boolean(it.has_full_article)) &&
    ((it.source_char_count ?? it.full_char_count ?? 0) >= 800 || (it.read_minutes ?? 0) >= 3)
  );
}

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
  const [track, setTrack] = useState<HubTrack>('daily');
  const [platform, setPlatform] = useState<NewsPlatform | 'all' | 'clips'>('all');
  const [topic, setTopic] = useState<string>('all');
  const [kind, setKind] = useState<NewsKind | 'all'>('all');
  const [status, setStatus] = useState<'all' | 'unread' | 'fav' | 'noted'>('all');
  const [sortBy, setSortBy] = useState<'curated' | 'score' | 'latest'>('curated');
  const [bilingual, setBilingual] = useState(false);
  const [onlyDeepEssays, setOnlyDeepEssays] = useState(false);
  const [query, setQuery] = useState('');
  const [clipOpen, setClipOpen] = useState(false);
  const [clipSource, setClipSource] = useState<NewsItem>();
  const [limit, setLimit] = useState(48);
  useEffect(() => setLimit(48), [platform, topic, kind, status, onlyDeepEssays, sortBy, query]);

  // Masters Library state
  const [libCat, setLibCat] = useState<MasterLibraryCategory | 'all'>('all');
  const [libQuery, setLibQuery] = useState('');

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

  const feeds = Object.values(newsSnap.stats.source_health ?? {});
  const unavailable = feeds.filter(f=>f.status!=='ok');
  const discovered = newsSnap.items.filter(it => it.platform==='x' && isDeepEssay(it) && !it.editorial_note).length;
  const curated = newsSnap.items.filter(it => it.platform==='x' && isDeepEssay(it) && it.editorial_note).length;
  const xLongCount = allItems.filter(it => it.platform === 'x' && isDeepEssay(it)).length;
  const xLongActive = platform === 'x' && kind === 'essay' && onlyDeepEssays;
  const deepEssayCount = useMemo(
    () => allItems.filter(isDeepEssay).length,
    [allItems],
  );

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
    const term = query.trim().toLowerCase();
    const q = term.match(/(?:x|twitter)\.com\/\w+\/status\/(\d+)/)?.[1] || term;
    const list = allItems.filter((it) => {
      if (platform === 'clips') {
        if (!it.id.startsWith('clip-')) return false;
      } else if (platform !== 'all' && it.platform !== platform) {
        return false;
      }
      if (topic !== 'all' && it.topic !== topic) return false;
      if (kind !== 'all' && it.kind !== kind) return false;
      if (onlyDeepEssays && !isDeepEssay(it)) return false;
      if (status === 'unread' && readSet.has(it.id)) return false;
      if (status === 'fav' && !favSet.has(it.id)) return false;
      if (status === 'noted' && !(state.notesById[it.id] || '').trim()) return false;
      if (q) {
        const hay = `${it.title} ${it.title_zh || ''} ${it.summary} ${it.summary_zh || ''} ${it.author} ${it.source_name} ${it.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(q) && !it.url.toLowerCase().includes(q)) return false;
      }
      return true;
    });
    list.sort((a, b) => {
      const recent = b.published_at.localeCompare(a.published_at);
      if (sortBy === 'latest') return recent;
      if (sortBy === 'curated') {
        const readable = (it: NewsItem) => Number(it.lang === 'zh' || Boolean(it.summary_zh));
        const byLanguage = readable(b) - readable(a);
        if (byLanguage) return byLanguage;
      }
      return b.quality_score - a.quality_score || recent;
    });
    if (sortBy !== 'curated' || platform !== 'all' || q) return list;
    // Feature up to two recent long reads from different X authors without changing scores.
    const latestTs = Date.parse(newsSnap.meta.latest_date);
    if (!Number.isFinite(latestTs)) return list;
    const cutoff = latestTs - 30 * 86400000;
    const featured = new Map<string, NewsItem>();
    for (const it of list) {
      const pubTs = Date.parse(it.published_date);
      if (it.platform !== 'x' || !isDeepEssay(it) || it.id.startsWith('clip-') ||
          !Number.isFinite(pubTs) || pubTs < cutoff || featured.has(it.source_name)) continue;
      featured.set(it.source_name, it);
      if (featured.size === 2) break;
    }
    const rest = list.filter(it => featured.get(it.source_name) !== it);
    Array.from(featured.values()).forEach((it, index) => rest.splice(1 + index * 4, 0, it));
    return rest;
  }, [allItems, platform, topic, kind, onlyDeepEssays, status, sortBy, query, readSet, favSet, state.notesById, newsSnap.meta.latest_date]);

  const libCatCounts = useMemo(() => {
    const map: Record<string, number> = { all: MASTERS_LIBRARY.length };
    MASTERS_LIBRARY.forEach((art) => {
      map[art.category] = (map[art.category] || 0) + 1;
    });
    return map;
  }, []);

  const libReadCount = useMemo(
    () => MASTERS_LIBRARY.filter((a) => readSet.has(`lib-${a.id}`)).length,
    [readSet],
  );

  const filteredLibrary = useMemo(() => {
    const q = libQuery.trim().toLowerCase();
    return MASTERS_LIBRARY.filter((art) => {
      if (libCat !== 'all' && art.category !== libCat) return false;
      if (q) {
        const hay = `${art.author} ${art.era} ${art.title} ${art.subtitle} ${art.takeaways.join(' ')} ${art.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [libCat, libQuery]);

  const activeLibCatMeta = useMemo(
    () => (libCat === 'all' ? null : MASTER_CATEGORIES.find((c) => c.id === libCat) || null),
    [libCat],
  );

  const handleOpenMaster = (art: MasterLibraryArticle) => {
    const { item } = libraryArticleToReaderData(art);
    onOpenNews(item);
  };

  const onExport = () => {
    const libItems = MASTERS_LIBRARY.map((a) => libraryArticleToReaderData(a).item);
    const md = exportNotesMarkdown([...newsSnap.items, ...libItems], state);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = `mingjing-notes-${newsSnap.meta.latest_date || todayDateKey()}.md`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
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
              关注资产配置、估值与市场周期。站内全文保留 7 天，标有「原文导读」的长文可跳转原站，也可剪藏到本机。
            </p>
          </div>
          <div className="page-header-actions">
            <button type="button" className="btn-ink" onClick={() => { setClipSource(undefined); setClipOpen(true); }}>
              剪藏全网好文
            </button>
            <button type="button" className="btn-soft" onClick={onExport}>
              导出笔记
            </button>
          </div>
        </div>

        {feeds.length > 0 && <details className="source-health">
          <summary>资讯快照 {formatTimeShort(newsSnap.meta.generated_at)} · {feeds.length-unavailable.length}/{feeds.length} 个来源正常
            {' · '}X 长文自动发现 {discovered} 篇，指定收录 {curated} 篇</summary>
          <p>来源状态按本轮采集统计。长文数量按当前文库统计，包含已有导读。</p>
          {unavailable.map(f=><div key={f.name}>{f.name} · {f.status==='partial' ? '部分作者未返回' : f.status==='empty' ? '暂无新内容' : '本轮读取失败'}
            {f.last_success && ' · 上次成功 '+formatTimeShort(f.last_success)}</div>)}
        </details>}

        {/* Dual-track switcher: Daily Digest vs Permanent Masters Library */}
        <div className="news-track-switch" role="tablist" aria-label="精选阅读模式">
          <button
            type="button"
            role="tab"
            aria-selected={track === 'daily'}
            className={`news-track-btn ${track === 'daily' ? 'active' : ''}`}
            onClick={() => setTrack('daily')}
          >
            每日深度精选
            <span className="news-track-count mono">{allItems.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={track === 'library'}
            className={`news-track-btn ${track === 'library' ? 'active' : ''}`}
            onClick={() => setTrack('library')}
          >
            大师文库与实战语录（常驻精读）
            <span className="news-track-count mono">{MASTERS_LIBRARY.length}</span>
          </button>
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

      {track === 'daily' ? (
        <>
          {/* Clean hairline filter strip */}
          <section className="filter-ledger">
            <div className="filter-row">
              <span className="filter-label">信源</span>
              <div className="text-tabs">
                {xLongCount > 0 && (
                  <button type="button" className={`text-tab ${xLongActive ? 'active' : ''}`}
                    aria-pressed={xLongActive}
                    onClick={() => {
                      setPlatform(xLongActive ? 'all' : 'x');
                      setKind(xLongActive ? 'all' : 'essay');
                      setOnlyDeepEssays(!xLongActive);
                      setTopic('all'); setStatus('all'); setQuery('');
                    }}>
                    X 长文 <span className="mono muted-sm">{xLongCount}</span>
                  </button>
                )}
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
                      className={`text-tab ${!xLongActive && platform === p ? 'active' : ''}`}
                      onClick={() => {
                        if (xLongActive) { setKind('all'); setOnlyDeepEssays(false); }
                        setPlatform(p);
                      }}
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
                placeholder="搜索标题、作者、X 链接…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <select className="input" value={kind} onChange={(e) => {
                if (e.target.value !== 'essay') setOnlyDeepEssays(false);
                setKind(e.target.value as NewsKind | 'all');
              }} aria-label="内容形式">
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
              <select className="input" value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)} aria-label="排序">
                <option value="curated">综合精选</option>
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

            <div className="filter-bar-clean">
              <div className="filter-count mono">
                共 {filtered.length} 条结果 · 更新于 {newsSnap.meta.latest_date}
              </div>
              <button
                type="button"
                className={`btn-soft news-essay-toggle ${onlyDeepEssays ? 'is-ok' : ''}`}
                aria-pressed={onlyDeepEssays}
                onClick={() => {
                  if (!onlyDeepEssays || xLongActive) setKind('all');
                  setOnlyDeepEssays(v => !v);
                }}
              >
                {onlyDeepEssays ? '✓ 只看深度长文' : '只看深度长文'}
                <span className="mono muted-sm"> {deepEssayCount}</span>
              </button>
            </div>
          </section>

          {filtered.length === 0 ? (
            <div className="empty-box">没有匹配的内容，试试清空关键词或切换筛选条件。</div>
          ) : (
            <div className="news-editorial-grid">
              {filtered.slice(0, limit).map((it) => {
                const tp = topicMap.get(it.topic);
                const isRead = readSet.has(it.id);
                const isFav = favSet.has(it.id);
                const isClip = it.id.startsWith('clip-');
                const isXEssay = !isClip && it.platform === 'x' && it.kind === 'essay';
                const eng = it.engagement;
                const sourceBadge = isClip
                  ? `个人剪藏 · ${platformLabel(it.platform)}`
                  : platformLabel(it.platform);
                return (
                  <article
                    key={it.id}
                    className={`ed-card ${isRead ? 'is-read' : ''}`}
                    role="button"
                    tabIndex={0}
                    onClick={() => onOpenNews(it)}
                    onKeyDown={(e) => {
                      if (e.target !== e.currentTarget) return;
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onOpenNews(it);
                      }
                    }}
                  >
                    {it.thumbnail && (
                      <div className="story-thumb">
                        <img src={it.thumbnail} alt={it.title_zh || it.title} loading="lazy" />
                        <span className="thumb-tag">VIDEO</span>
                      </div>
                    )}

                    <div className="story-eyebrow-row">
                      <span className="accent-ink">{sourceBadge}</span>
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
                      {isXEssay && (!it.has_full_article || (it.full_expires_at && it.full_expires_at < todayDateKey())) &&
                        <span className="full-tag">原文导读</span>}
                      {it.has_full_article && (isClip || !it.full_expires_at || it.full_expires_at >= todayDateKey()) && (
                        <>
                          <span className="sep">/</span>
                          <span className="full-tag">{isClip ? '本地永久' : '站内全文'}</span>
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
                        {isXEssay && <button type="button" className="text-action-btn"
                          onClick={(e) => { e.stopPropagation(); setClipSource(it); setClipOpen(true); }}>剪藏</button>}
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
          {filtered.length > limit && (
            <button className="btn-soft" type="button" onClick={() => setLimit(n => n + 48)}>
              加载更多 · 还剩 {filtered.length - limit} 条
            </button>
          )}
        </>
      ) : (
        <>
          {/* Permanent Masters Library Filter Ledger */}
          <section className="filter-ledger master-filter-ledger">
            <div className="filter-row">
              <span className="filter-label">分类</span>
              <div className="text-tabs">
                <button
                  type="button"
                  className={`text-tab ${libCat === 'all' ? 'active' : ''}`}
                  onClick={() => setLibCat('all')}
                >
                  全部 <span className="mono muted-sm">{libCatCounts.all}</span>
                </button>
                {MASTER_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    className={`text-tab ${libCat === cat.id ? 'active' : ''}`}
                    onClick={() => setLibCat(cat.id)}
                  >
                    {MASTER_CAT_DISPLAY[cat.id] || cat.label}{' '}
                    <span className="mono muted-sm">{libCatCounts[cat.id] || 0}</span>
                  </button>
                ))}
              </div>
            </div>

            {activeLibCatMeta && (
              <p className="master-cat-desc">{activeLibCatMeta.desc}</p>
            )}

            <div className="filter-bar-clean">
              <input
                type="search"
                className="input search-sm"
                placeholder="搜索大师、标题、要点或标签…"
                value={libQuery}
                onChange={(e) => setLibQuery(e.target.value)}
                aria-label="搜索大师文库"
              />
              <div className="filter-count mono">
                共 {filteredLibrary.length} 篇常驻精读 · 已读 {libReadCount} / {MASTERS_LIBRARY.length} · 永久保存
              </div>
            </div>
          </section>

          {filteredLibrary.length === 0 ? (
            <div className="empty-box">没有匹配的大师文库文章，试试清空关键词或切换分类。</div>
          ) : (
            <div className="master-grid">
              {filteredLibrary.map((art) => {
                const stableId = `lib-${art.id}`;
                const isRead = readSet.has(stableId);
                const isFav = favSet.has(stableId);
                const catLabel = MASTER_CAT_DISPLAY[art.category] || art.category;
                return (
                  <article
                    key={art.id}
                    className={`ed-card master-card ${isRead ? 'is-read' : ''}`}
                    role="button"
                    tabIndex={0}
                    onClick={() => handleOpenMaster(art)}
                    onKeyDown={(e) => {
                      if (e.target !== e.currentTarget) return;
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleOpenMaster(art);
                      }
                    }}
                  >
                    <div className="story-eyebrow-row master-card-head">
                      <span className="accent-ink">{catLabel}</span>
                      <span className="sep">/</span>
                      <span className="mono">{art.read_minutes} 分钟精读</span>
                      <span className="sep">/</span>
                      <span className="full-tag master-perm-tag">常驻</span>
                      {art.risk_note && (
                        <span className="master-risk-badge" title={art.risk_note}>
                          冷静提示
                        </span>
                      )}
                    </div>

                    <div className="master-card-author">
                      <strong>{art.author}</strong>
                      <span className="sep">·</span>
                      <span className="mono muted-sm">{art.era}</span>
                    </div>

                    <h3 className="ed-card-title master-card-title">{art.title}</h3>
                    <p className="master-card-subtitle">{art.subtitle}</p>

                    {art.takeaways.length > 0 && (
                      <ul className="master-card-takeaways">
                        {art.takeaways.slice(0, 2).map((tk, idx) => (
                          <li key={idx}>{tk}</li>
                        ))}
                      </ul>
                    )}

                    {art.tags.length > 0 && (
                      <div className="master-card-tags">
                        {art.tags.map((tag) => (
                          <span key={tag} className="master-tag">{tag}</span>
                        ))}
                      </div>
                    )}

                    <div className="ed-card-foot">
                      <span className="meta-ellipsis mono muted-sm">
                        打开站内永久全文 →
                      </span>
                      <div className="card-mini-actions">
                        <button
                          type="button"
                          className={`text-action-btn ${isRead ? 'is-active' : ''}`}
                          onClick={(e) => { e.stopPropagation(); onToggleRead(stableId); }}
                        >
                          {isRead ? '已读' : '标读'}
                        </button>
                        <button
                          type="button"
                          className={`text-action-btn ${isFav ? 'is-accent' : ''}`}
                          onClick={(e) => { e.stopPropagation(); onToggleFav(stableId); }}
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
        </>
      )}

      {clipOpen && <ManualClipModal
        source={clipSource}
        open={clipOpen}
        topics={newsSnap.topics}
        onClose={() => setClipOpen(false)}
        onSave={onSaveClip}
      />}
    </div>
  );
}
