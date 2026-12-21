import React, { useMemo, useState } from 'react';
import { GLOSSARY, ROADMAP_STEPS } from '../data/academy';
import type { TabKey } from '../App';

interface Props {
  doneSteps: Set<string>;
  onToggleStep: (id: string) => void;
  onJump: (tab: TabKey) => void;
}

const CATS = ['全部', '基础', '估值', '宏观', '财报', '风控'] as const;

export function AcademyTab({ doneSteps, onToggleStep, onJump }: Props) {
  const [cat, setCat] = useState<(typeof CATS)[number]>('全部');
  const [q, setQ] = useState('');

  const pct = Math.round((doneSteps.size / ROADMAP_STEPS.length) * 100);
  const terms = useMemo(() => {
    const kw = q.trim().toLowerCase();
    return GLOSSARY.filter((g) => {
      if (cat !== '全部' && g.cat !== cat) return false;
      if (kw && !`${g.term} ${g.plain}`.toLowerCase().includes(kw)) return false;
      return true;
    });
  }, [cat, q]);

  return (
    <div className="stack">
      <section className="card">
        <div className="card-head compact">
          <div>
            <h2>零基础新手 7 步通关路线</h2>
            <p className="card-sub">不用急着明天赚钱，先按顺序把这 7 步打完勾，就能避开 90% 普通人的亏损大坑。</p>
          </div>
          <span className="pill ok-pill mono">已完成 {doneSteps.size} / {ROADMAP_STEPS.length}</span>
        </div>
        <div className="progress-track" style={{ marginBottom: 14 }}>
          <div className="progress-fill" style={{ width: `${Math.max(2, pct)}%` }} />
        </div>
        <div className="roadmap-list">
          {ROADMAP_STEPS.map((st) => {
            const ok = doneSteps.has(st.id);
            return (
              <div key={st.id} className={`roadmap-row ${ok ? 'is-done' : ''}`}>
                <button
                  type="button"
                  className={`step-check ${ok ? 'on' : ''}`}
                  onClick={() => onToggleStep(st.id)}
                  aria-label={ok ? '取消完成' : '标记完成'}
                >
                  {ok ? '✓' : st.num}
                </button>
                <div className="roadmap-copy">
                  <h3>{st.title}</h3>
                  <p>{st.plain_desc}</p>
                  <div className="roadmap-foot">
                    <span className="muted-sm">行动建议：{st.action}</span>
                    {st.jumpTab && (
                      <button type="button" className="link-btn" onClick={() => onJump(st.jumpTab!)}>
                        {st.jumpLabel}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="card">
        <div className="card-head compact">
          <div>
            <h2>金融大白话词典（{GLOSSARY.length} 个高频词）</h2>
            <p className="card-sub">在雪球、YouTube 或财报里看到不懂的词，随时来这里一秒翻译成人话。</p>
          </div>
        </div>
        <div className="toolbar-line">
          <div className="chip-row wrap">
            {CATS.map((c) => (
              <button key={c} type="button" className={`chip-btn ${cat === c ? 'active' : ''}`} onClick={() => setCat(c)}>
                {c}
              </button>
            ))}
          </div>
          <input
            type="search"
            className="input search-sm"
            placeholder="搜索如 PE / ETF / VIX…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <div className="glossary-grid">
          {terms.map((t) => (
            <div key={t.term} className="gloss-card">
              <div className="gloss-top">
                <strong>{t.term}</strong>
                <span className="pill">{t.cat}</span>
              </div>
              <p>{t.plain}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
