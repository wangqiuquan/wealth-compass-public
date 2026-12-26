import {Library,Reading,useShelf} from './Library';
import React, { useMemo, useState } from 'react';
import { BOOKS, BOOK_STAGES, CURATED_CHANNELS } from '../data/books';
import { isSafeHttpUrl } from '../format';
import type { BookStage, BookStatus } from '../types';

interface Props {
  bookStatus: Record<string, BookStatus>;
  onSetStatus: (bookId: string, status: BookStatus) => void;
}

const STAGE_META: Record<BookStage, { spine: string; roman: string }> = {
  mindset: { spine: '#1B6B4F', roman: 'I' },
  index: { spine: '#1D4E68', roman: 'II' },
  value: { spine: '#9A5B13', roman: 'III' },
  cycle: { spine: '#8C2D19', roman: 'IV' },
};

export function BooksTab({ bookStatus, onSetStatus }: Props) {
  const [stage, setStage] = useState<'all' | BookStage>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | BookStatus>('all');
  const [channelPlatform, setChannelPlatform] = useState<'all' | 'YouTube' | '博客'>('all');
  const [query, setQuery] = useState(() => {
    const term = window.location.hash.split('/')[1] ?? '';
    try { return decodeURIComponent(term).slice(0, 100); } catch { return ''; }
  });
  const [request,setRequest]=useState(() => query && !BOOKS.some(b=>b.title===query)?1:0);
  const shelf=useShelf();
  const search=(q:string)=>{setQuery(q);setRequest(n=>n+1);};

  const stats = useMemo(() => {
    let want = 0;
    let reading = 0;
    let done = 0;
    BOOKS.forEach((b) => {
      const s = bookStatus[b.id];
      if (s === 'want') want++;
      else if (s === 'reading') reading++;
      else if (s === 'done') done++;
    });
    return { want, reading, done, pct: Math.round((done / BOOKS.length) * 100) };
  }, [bookStatus]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return BOOKS.filter((b) => {
      const st = bookStatus[b.id] || 'none';
      if (stage !== 'all' && b.stage !== stage) return false;
      if (statusFilter !== 'all' && st !== statusFilter) return false;
      if (q && !`${b.title} ${b.author} ${b.audience} ${b.tags.join(' ')}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [stage, statusFilter, query, bookStatus]);

  const filteredChannels = useMemo(
    () => (channelPlatform === 'all' ? CURATED_CHANNELS : CURATED_CHANNELS.filter((c) => c.platform === channelPlatform)),
    [channelPlatform],
  );

  const stageMap = new Map(BOOK_STAGES.map((s) => [s.id, s.label]));

  return (
    <div className="editorial-flow">
      {/* Split Broadsheet Cover */}
      <section className="split-cover">
        <div className="split-cover-text">
          <span className="eyebrow accent-ink">PRIVATE LIBRARY · 四阶经典书单</span>
          <h1 className="page-title">书单与课程</h1>
          <p className="page-deck">
            不必盲目买一堆书。按四阶顺序读透每阶 1–2 本，足以建立稳健的长期投资框架。阅读进度仅存于本地浏览器。
          </p>
          <div className="cover-progress-box">
            <div className="cover-progress-nums mono">
              <span>已读 <strong>{stats.done}</strong></span>
              <span>在读 <strong>{stats.reading}</strong></span>
              <span>想读 <strong>{stats.want}</strong></span>
              <span className="muted-sm">{stats.done} / {BOOKS.length} ({stats.pct}%)</span>
            </div>
            <div className="thin-progress-track">
              <div className="thin-progress-fill" style={{ width: `${Math.max(2, stats.pct)}%` }} />
            </div>
          </div>
        </div>
        <div className="editorial-panel-art">
          <div className="panel-art-head mono">
            <span>四阶书脊阅读图谱</span>
            <span>点击阶数快速筛选</span>
          </div>
          <div className="spine-chart">
            {BOOK_STAGES.map((st) => {
              const list = BOOKS.filter((b) => b.stage === st.id);
              const doneCnt = list.filter((b) => bookStatus[b.id] === 'done').length;
              const pct = list.length ? Math.round((doneCnt / list.length) * 100) : 0;
              return (
                <button
                  key={st.id}
                  type="button"
                  className={`spine-row ${stage === st.id ? 'active' : ''}`}
                  onClick={() => setStage(stage === st.id ? 'all' : st.id)}
                >
                  <span className="spine-roman mono" style={{ color: STAGE_META[st.id].spine }}>{STAGE_META[st.id].roman}</span>
                  <span className="spine-label">{st.label}</span>
                  <span className="thin-progress-track">
                    <span className="thin-progress-fill" style={{ width: `${Math.max(4, pct)}%`, background: STAGE_META[st.id].spine }} />
                  </span>
                  <span className="mono spine-cnt">{doneCnt}/{list.length}</span>
                </button>
              );
            })}
          </div>
          <div className="panel-art-foot muted-sm">
            下一本推荐：{BOOKS.find((b) => (bookStatus[b.id] || 'none') !== 'done')?.title || '已全部读完，恭喜通关'}
          </div>
        </div>
      </section>

      {/* Filter Ledger */}
      <section className="filter-ledger">
        <div className="filter-bar-clean">
          <div className="text-tabs">
            <button type="button" className={`text-tab ${stage === 'all' ? 'active' : ''}`} onClick={() => setStage('all')}>
              全部 ({BOOKS.length})
            </button>
            {BOOK_STAGES.map((s) => (
              <button
                key={s.id}
                type="button"
                className={`text-tab ${stage === s.id ? 'active' : ''}`}
                onClick={() => setStage(s.id)}
              >
                {s.label} ({BOOKS.filter((b) => b.stage === s.id).length})
              </button>
            ))}
          </div>
          <input
            type="search"
            className="input search-sm"
            placeholder="书名 / 作者 / ISBN"
            aria-label="图书搜索"
            onKeyDown={e=>{if(e.key==='Enter' && !e.nativeEvent.isComposing)search(query);}}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className="filter-row">
          <span className="filter-label">状态</span>
          <div className="text-tabs">
            {([
              ['all', '全部'],
              ['done', `已读 ${stats.done}`],
              ['reading', `在读 ${stats.reading}`],
              ['want', `想读 ${stats.want}`],
            ] as const).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                className={`text-tab ${statusFilter === k ? 'active' : ''}`}
                onClick={() => setStatusFilter(k)}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>
      </section>

      <Library query={query} shelf={shelf} request={request}/>
      <h2 className="section-title">四阶精选 · {filtered.length} 本</h2>
      <div className="books-editorial-grid">
        {filtered.map((b) => {
          const st = bookStatus[b.id] || 'none';
          const meta = STAGE_META[b.stage];
          return (
            <article key={b.id} className="book-ed-card" style={{ borderLeftColor: meta.spine }}>
              <div>
                <div className="book-ed-top">
                  <span className="eyebrow" style={{ color: meta.spine }}>
                    第 {meta.roman} 阶 · {stageMap.get(b.stage)}
                  </span>
                  <span className="mono muted-sm" aria-label={`难度 ${b.difficulty} / 5`}>
                    难度 {b.difficulty}/5
                  </span>
                </div>
                <h3 className="book-ed-title">《{b.title}》</h3>
                <div className="book-ed-author">
                  {b.author} · 适合：{b.audience}
                </div>
                <ul className="book-ed-points">
                  {b.highlights.map((h, i) => (
                    <li key={i}>{h}</li>
                  ))}
                </ul>
                <p className="book-ed-tip">
                  <strong>读完即做：</strong>{b.action_tip}
                </p>
              </div>

              <Reading b={b} search={search} shelf={shelf}/>
              <div className="book-ed-actions">
                {([
                  ['want', '想读'],
                  ['reading', '在读'],
                  ['done', '已读'],
                ] as const).map(([k, label]) => {
                  const isOn = st === k;
                  return (
                    <button
                      key={k}
                      type="button"
                      className={`text-action-btn ${isOn ? (k === 'done' ? 'is-accent' : 'is-active') : ''}`}
                      onClick={() => onSetStatus(b.id, isOn ? 'none' : k)}
                    >
                      {isOn ? `· ${label}` : label}
                    </button>
                  );
                })}
              </div>
            </article>
          );
        })}
        {filtered.length === 0 && (
          <div className="empty-box" style={{ gridColumn: '1 / -1' }}>
            本地四阶书单没有匹配项。可清空筛选，或在上方搜索全品类。
          </div>
        )}
      </div>

      {/* Curated Channels Hairline Directory */}
      <section className="editorial-section">
        <div className="section-head">
          <div>
            <span className="eyebrow">CURATED CHANNELS</span>
            <h2 className="section-title">免费优质频道与大师博客目录</h2>
            <p className="section-sub">共收录 {CURATED_CHANNELS.length} 位创作者；全网精选页已自动同步其最新更新。</p>
          </div>
          <div className="text-tabs">
            {(['all', 'YouTube', '博客'] as const).map((p) => (
              <button
                key={p}
                type="button"
                className={`text-tab ${channelPlatform === p ? 'active' : ''}`}
                onClick={() => setChannelPlatform(p)}
              >
                {p === 'all' ? `全部 (${CURATED_CHANNELS.length})` : p}
              </button>
            ))}
          </div>
        </div>

        <div className="channel-directory">
          {filteredChannels.filter((c) => isSafeHttpUrl(c.url)).map((c) => (
            <a
              key={c.name}
              className="channel-row"
              href={c.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              <div className="channel-row-meta mono">
                <span>{c.platform}</span>
                <span className="sep">/</span>
                <span>{c.lang}</span>
                <span className="sep">/</span>
                <span>{c.style}</span>
              </div>
              <div className="channel-row-name">
                <strong>{c.name}</strong>
                <span className="link-arrow">访问 →</span>
              </div>
              <p className="muted-sm">{c.why}</p>
            </a>
          ))}
        </div>
      </section>
    </div>
  );
}
