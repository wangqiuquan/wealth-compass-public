import React, { useMemo, useState } from 'react';
import { BOOKS, BOOK_STAGES, CURATED_CHANNELS } from '../data/books';
import type { BookStage, BookStatus } from '../types';

interface Props {
  bookStatus: Record<string, BookStatus>;
  onSetStatus: (bookId: string, status: BookStatus) => void;
}

export function BooksTab({ bookStatus, onSetStatus }: Props) {
  const [stage, setStage] = useState<'all' | BookStage>('all');
  const [query, setQuery] = useState('');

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
      if (stage !== 'all' && b.stage !== stage) return false;
      if (q && !`${b.title} ${b.author} ${b.audience} ${b.tags.join(' ')}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [stage, query]);

  const stageMap = new Map(BOOK_STAGES.map((s) => [s.id, s.label]));

  return (
    <div className="stack">
      <section className="card">
        <div className="card-head compact">
          <div>
            <h2>普通人 4 阶经典理财书单（{BOOKS.length} 本）</h2>
            <p className="card-sub">不用盲目买一堆书，按顺序读透每阶 1–2 本就够跑赢 80% 的瞎炒散户。进度保存在本机浏览器。</p>
          </div>
          <div className="reading-stats mono">
            <span>已读 <strong>{stats.done}</strong></span>
            <span>在读 <strong>{stats.reading}</strong></span>
            <span>想读 <strong>{stats.want}</strong></span>
          </div>
        </div>
        <div className="progress-track">
          <div className="progress-fill" style={{ width: `${Math.max(2, stats.pct)}%` }} />
        </div>
        <div className="muted-sm" style={{ margin: '6px 0 12px' }}>当前阅读通关进度：{stats.done} / {BOOKS.length} 本（{stats.pct}%）</div>

        <div className="toolbar-line">
          <div className="chip-row wrap">
            <button type="button" className={`chip-btn ${stage === 'all' ? 'active' : ''}`} onClick={() => setStage('all')}>
              全部 ({BOOKS.length})
            </button>
            {BOOK_STAGES.map((s) => (
              <button key={s.id} type="button" className={`chip-btn ${stage === s.id ? 'active' : ''}`} onClick={() => setStage(s.id)}>
                {s.label}
              </button>
            ))}
          </div>
          <input
            type="search"
            className="input search-sm"
            placeholder="搜索书名/作者…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </section>

      <div className="books-grid">
        {filtered.map((b) => {
          const st = bookStatus[b.id] || 'none';
          return (
            <article key={b.id} className="book-card card">
              <div className="book-top">
                <span className="pill">{stageMap.get(b.stage)}</span>
                <span className="stars" aria-label={`难度 ${b.difficulty} 星`}>
                  {'★'.repeat(b.difficulty)}{'☆'.repeat(5 - b.difficulty)}
                </span>
              </div>
              <h3>《{b.title}》</h3>
              <div className="book-meta">{b.author} · 适合：{b.audience}</div>
              <ul className="book-highlights">
                {b.highlights.map((h, i) => <li key={i}>{h}</li>)}
              </ul>
              <div className="book-tip">
                <strong>读完就能做：</strong>{b.action_tip}
              </div>
              <div className="book-actions">
                {(['want', 'reading', 'done'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    className={`mini-btn ${st === k ? (k === 'done' ? 'ok' : k === 'reading' ? 'gold' : 'active') : ''}`}
                    onClick={() => onSetStatus(b.id, st === k ? 'none' : k)}
                  >
                    {k === 'want' ? '想读' : k === 'reading' ? '在读' : '✓ 已读'}
                  </button>
                ))}
              </div>
            </article>
          );
        })}
      </div>

      <section className="card">
        <div className="card-head compact">
          <div>
            <h2>精选免费 YouTube 理财频道与大师博客</h2>
            <p className="card-sub">不想看大部头书？从这些口碑最好的免费创作者开始（本站「消息降噪」已自动抓取其最新内容）</p>
          </div>
        </div>
        <div className="channel-grid">
          {CURATED_CHANNELS.map((c) => (
            <a key={c.name} className="channel-card" href={c.url} target="_blank" rel="noopener noreferrer">
              <div className="chip-row">
                <span className="pill dark">{c.platform}</span>
                <span className="pill">{c.lang}</span>
                <span className="pill">{c.style}</span>
              </div>
              <strong>{c.name} ↗</strong>
              <p className="muted-sm">{c.why}</p>
            </a>
          ))}
        </div>
      </section>
    </div>
  );
}
