import React, { useMemo, useState } from 'react';
import { BOOKS, BOOK_STAGES, CURATED_CHANNELS } from '../data/books';
import type { BookStage, BookStatus } from '../types';

interface Props {
  bookStatus: Record<string, BookStatus>;
  onSetStatus: (bookId: string, status: BookStatus) => void;
}

const STAGE_THEME: Record<BookStage, { spine: string; bg: string; ink: string; en: string }> = {
  mindset: { spine: '#0f514a', bg: '#e6f2ef', ink: '#0f514a', en: 'STAGE I' },
  index: { spine: '#1d4ed8', bg: '#eff6ff', ink: '#1e40af', en: 'STAGE II' },
  value: { spine: '#b69148', bg: '#f7f0df', ink: '#856422', en: 'STAGE III' },
  cycle: { spine: '#7f1d1d', bg: '#fef2f2', ink: '#7f1d1d', en: 'STAGE IV' },
};

export function BooksTab({ bookStatus, onSetStatus }: Props) {
  const [stage, setStage] = useState<'all' | BookStage>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | BookStatus>('all');
  const [channelPlatform, setChannelPlatform] = useState<'all' | 'YouTube' | '博客'>('all');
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
    <div className="stack">
      {/* Editorial Private Study Cover Header */}
      <section
        className="editorial-cover"
        style={{
          position: 'relative',
          borderRadius: 18,
          overflow: 'hidden',
          minHeight: 210,
          display: 'flex',
          alignItems: 'flex-end',
          background: '#2b241c',
          color: '#fcfbf7',
          boxShadow: '0 10px 30px rgba(43, 36, 28, 0.18)',
        }}
      >
        <img
          src="./images/books-cover.png"
          alt="经典理财书单书房封面"
          className="editorial-cover-bg"
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'center' }}
        />
        <div
          className="editorial-cover-scrim"
          style={{
            position: 'absolute',
            inset: 0,
            background: 'linear-gradient(105deg, rgba(28,22,16,0.92) 0%, rgba(43,35,26,0.72) 55%, rgba(20,27,26,0.45) 100%)',
          }}
        />
        <div
          className="editorial-cover-inner"
          style={{ position: 'relative', zIndex: 1, padding: '28px 30px', width: '100%', display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-end', gap: 16 }}
        >
          <div style={{ maxWidth: 640 }}>
            <div className="editorial-kicker" style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.16em', color: '#e6c98a', textTransform: 'uppercase', marginBottom: 8 }}>
              PRIVATE LIBRARY · 四阶经典书单与免费频道
            </div>
            <h1 style={{ margin: 0, fontFamily: 'var(--font-serif, Georgia, "Songti SC", serif)', fontSize: 'clamp(26px, 4vw, 38px)', fontWeight: 700, lineHeight: 1.18 }}>
              书单与课程
            </h1>
            <p style={{ margin: '10px 0 0', fontSize: 14, color: 'rgba(252,251,247,0.88)', lineHeight: 1.6 }}>
              不用盲目买一堆书。按 4 阶顺序读透每阶 1–2 本，就足以建立跑赢 80% 瞎炒散户的底层投资框架。
            </p>
          </div>

          <div
            style={{
              background: 'rgba(255,255,255,0.1)',
              backdropFilter: 'blur(8px)',
              border: '1px solid rgba(230,201,138,0.38)',
              borderRadius: 12,
              padding: '12px 16px',
              minWidth: 220,
            }}
          >
            <div className="reading-stats mono" style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 12.5, marginBottom: 8, color: '#fcfbf7' }}>
              <span>已读 <strong>{stats.done}</strong></span>
              <span>在读 <strong>{stats.reading}</strong></span>
              <span>想读 <strong>{stats.want}</strong></span>
            </div>
            <div style={{ height: 7, background: 'rgba(255,255,255,0.18)', borderRadius: 999, overflow: 'hidden' }}>
              <div style={{ width: `${Math.max(3, stats.pct)}%`, height: '100%', background: 'linear-gradient(90deg, #b69148, #e6c98a)', borderRadius: 999 }} />
            </div>
            <div style={{ fontSize: 11.5, color: 'rgba(252,251,247,0.82)', marginTop: 6 }}>
              阅读通关进度：{stats.done} / {BOOKS.length} 本（{stats.pct}%）
            </div>
          </div>
        </div>
      </section>

      {/* Filter Toolbar */}
      <section className="card">
        <div className="toolbar-line" style={{ marginBottom: 10 }}>
          <div className="chip-row wrap">
            <button type="button" className={`chip-btn ${stage === 'all' ? 'active' : ''}`} onClick={() => setStage('all')}>
              全部 ({BOOKS.length})
            </button>
            {BOOK_STAGES.map((s) => {
              const t = STAGE_THEME[s.id];
              const isActive = stage === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  className={`chip-btn ${isActive ? 'active' : ''}`}
                  style={isActive ? { background: t.spine, borderColor: t.spine, color: '#fff' } : { borderColor: `${t.spine}35`, color: t.ink }}
                  onClick={() => setStage(s.id)}
                >
                  {s.label} ({BOOKS.filter((b) => b.stage === s.id).length})
                </button>
              );
            })}
          </div>
          <input
            type="search"
            className="input search-sm"
            placeholder="搜索书名 / 作者 / 标签…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className="chip-row wrap">
          <span className="muted-sm">阅读状态：</span>
          {([
            ['all', '全部'],
            ['done', `✓ 已读 (${stats.done})`],
            ['reading', `在读 (${stats.reading})`],
            ['want', `想读 (${stats.want})`],
          ] as const).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              className={`chip-btn ${statusFilter === k ? 'active' : ''}`}
              style={{ fontSize: 11.5, padding: '4px 10px' }}
              onClick={() => setStatusFilter(k)}
            >
              {lbl}
            </button>
          ))}
        </div>
      </section>

      {/* 24 Books Grid with Stage-Colored Book Spine Accent Strips */}
      <div className="books-grid">
        {filtered.map((b) => {
          const st = bookStatus[b.id] || 'none';
          const theme = STAGE_THEME[b.stage];
          return (
            <article
              key={b.id}
              className="book-card card"
              style={{
                position: 'relative',
                paddingLeft: 24,
                overflow: 'hidden',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                borderLeft: `6px solid ${theme.spine}`,
                background: 'linear-gradient(180deg, #ffffff 0%, #fcfbf7 100%)',
              }}
            >
              <div>
                <div className="book-top" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                  <span
                    className="pill"
                    style={{ background: theme.bg, color: theme.ink, borderColor: `${theme.spine}30`, fontSize: 11, fontWeight: 700 }}
                  >
                    {stageMap.get(b.stage)}
                  </span>
                  <span className="stars" style={{ color: '#b69148', fontSize: 12, letterSpacing: '0.05em' }} aria-label={`难度 ${b.difficulty} 星`}>
                    {'★'.repeat(b.difficulty)}{'☆'.repeat(5 - b.difficulty)}
                  </span>
                </div>

                <h3 style={{ margin: '2px 0 4px', fontFamily: 'var(--font-serif, Georgia, "Songti SC", serif)', fontSize: 18, color: '#141b1a', lineHeight: 1.3 }}>
                  《{b.title}》
                </h3>
                <div className="book-meta" style={{ fontSize: 12.5, color: '#66706d', marginBottom: 10 }}>
                  {b.author} · 适合：{b.audience}
                </div>

                <ul className="book-highlights" style={{ margin: '0 0 12px', paddingLeft: 18, fontSize: 13, color: '#35403e', lineHeight: 1.65 }}>
                  {b.highlights.map((h, i) => (
                    <li key={i} style={{ marginBottom: 4 }}>{h}</li>
                  ))}
                </ul>

                <div
                  className="book-tip"
                  style={{
                    background: '#f7f5f0',
                    borderRadius: 9,
                    padding: '9px 11px',
                    fontSize: 12.5,
                    color: '#141b1a',
                    lineHeight: 1.55,
                    marginBottom: 10,
                  }}
                >
                  <strong style={{ color: theme.ink }}>读完就能做：</strong>{b.action_tip}
                </div>

                <div className="chip-row wrap" style={{ marginBottom: 12 }}>
                  {b.tags.map((tg) => (
                    <span key={tg} className="pill" style={{ fontSize: 10.5, padding: '1px 7px', background: '#fff' }}>#{tg}</span>
                  ))}
                </div>
              </div>

              <div className="book-actions" style={{ display: 'flex', gap: 6, borderTop: '1px solid #ece8df', paddingTop: 10 }}>
                {([
                  ['want', '想读'],
                  ['reading', '在读'],
                  ['done', '✓ 已读'],
                ] as const).map(([k, label]) => {
                  const isOn = st === k;
                  return (
                    <button
                      key={k}
                      type="button"
                      className={`btn-soft ${isOn ? (k === 'done' ? 'is-ok' : k === 'reading' ? 'is-gold' : '') : ''}`}
                      style={{
                        flex: 1,
                        padding: '6px 8px',
                        fontSize: 12,
                        ...(isOn && k === 'want' ? { background: '#e6f2ef', borderColor: '#0f514a', color: '#0f514a' } : {}),
                      }}
                      onClick={() => onSetStatus(b.id, isOn ? 'none' : k)}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </article>
          );
        })}
        {filtered.length === 0 && (
          <div className="card muted-sm" style={{ gridColumn: '1 / -1', textAlign: 'center', padding: 32 }}>
            没有符合当前筛选条件的书目，试试切换阶段或清空搜索框。
          </div>
        )}
      </div>

      {/* 12 Curated Free YouTube / Blog Channels Wall */}
      <section className="card">
        <div className="card-head" style={{ flexWrap: 'wrap' }}>
          <div>
            <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.12em', color: '#b69148', textTransform: 'uppercase' }}>
              CURATED CHANNELS · {CURATED_CHANNELS.length} 位高质量创作者
            </span>
            <h2 style={{ fontFamily: 'var(--font-serif, Georgia, "Songti SC", serif)', fontSize: 20, marginTop: 2 }}>
              精选免费 YouTube 理财频道与大师博客墙
            </h2>
            <p className="card-sub">不想啃大部头书？从这些口碑最好的免费创作者开始（「全网精选」已自动同步其最新内容）。</p>
          </div>
          <div className="chip-row">
            {(['all', 'YouTube', '博客'] as const).map((p) => (
              <button
                key={p}
                type="button"
                className={`chip-btn ${channelPlatform === p ? 'active' : ''}`}
                onClick={() => setChannelPlatform(p)}
              >
                {p === 'all' ? `全部 (${CURATED_CHANNELS.length})` : p}
              </button>
            ))}
          </div>
        </div>

        <div className="channel-grid">
          {filteredChannels.map((c) => (
            <a
              key={c.name}
              className="channel-card"
              href={c.url}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 7,
                padding: '14px 16px',
                borderRadius: 12,
                background: '#fcfbf7',
                border: '1px solid #e7e2d8',
                textDecoration: 'none',
                color: '#141b1a',
              }}
            >
              <div className="chip-row wrap">
                <span className="pill dark">{c.platform}</span>
                <span className="pill" style={{ background: c.lang === '中文' ? '#e6f2ef' : '#f7f0df', color: c.lang === '中文' ? '#0f514a' : '#856422', borderColor: 'transparent' }}>
                  {c.lang}
                </span>
                <span className="pill">{c.style}</span>
              </div>
              <strong style={{ fontSize: 15, color: '#0f514a' }}>{c.name} ↗</strong>
              <p className="muted-sm" style={{ margin: 0, lineHeight: 1.55 }}>{c.why}</p>
            </a>
          ))}
        </div>
      </section>
    </div>
  );
}
