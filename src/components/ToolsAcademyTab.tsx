import React, { useMemo, useState } from 'react';
import type { GlobalSnapshot } from '../types';
import type { TabKey } from '../App';
import { ANTI_SCAM_CHECKLIST, GLOSSARY, ROADMAP_STEPS } from '../data/academy';
import { toneColor } from '../format';

interface Props {
  globalSnap: GlobalSnapshot | null;
  doneSteps: Set<string>;
  onToggleStep: (stepId: string) => void;
  onJump: (tab: TabKey) => void;
}

type SectionTab = 'tools' | 'roadmap' | 'glossary';
type ToolKey = 'dca' | 'risk' | 'fire' | 'scam';

const GLOSSARY_CATS = ['全部', '基础', '估值', '宏观', '财报', '风控'] as const;

const QUIZ_QUESTIONS = [
  { q: '这笔钱你打算多久不碰？', opts: [{ t: '1 年内要用', s: 0 }, { t: '1–3 年', s: 1 }, { t: '3–5 年', s: 2 }, { t: '5 年以上', s: 3 }] },
  { q: '如果账面临时跌了 20%，你会？', opts: [{ t: '立刻割肉', s: 0 }, { t: '焦虑想减仓', s: 1 }, { t: '有点难受但拿得住', s: 2 }, { t: '分批加仓', s: 3 }] },
  { q: '你存够 6 个月应急生活费了吗？', opts: [{ t: '还没有', s: 0 }, { t: '存了约一半', s: 1 }, { t: '刚好存够', s: 2 }, { t: '超过 1 年', s: 3 }] },
  { q: '你的本职收入稳定性如何？', opts: [{ t: '波动大/待业', s: 0 }, { t: '一般', s: 1 }, { t: '较稳定', s: 2 }, { t: '非常稳定', s: 3 }] },
  { q: '你的投资经验？', opts: [{ t: '纯新手刚了解', s: 0 }, { t: '买过货基/债基', s: 1 }, { t: '定投过宽基指数', s: 2 }, { t: '经历过牛熊', s: 3 }] },
];

/** Editorial FT-style stacked area chart for DCA compounding */
function DcaCalculator() {
  const [initWan, setInitWan] = useState(5);
  const [monthly, setMonthly] = useState(2000);
  const [years, setYears] = useState(15);
  const [rate, setRate] = useState(8);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const calc = useMemo(() => {
    const r = rate / 100 / 12;
    const pts: { year: number; principal: number; total: number; gain: number }[] = [];
    let bal = initWan * 10000;
    let principal = initWan * 10000;
    pts.push({ year: 0, principal, total: bal, gain: 0 });
    for (let y = 1; y <= years; y++) {
      for (let m = 0; m < 12; m++) {
        bal = bal * (1 + r) + monthly;
        principal += monthly;
      }
      pts.push({ year: y, principal, total: bal, gain: Math.max(0, bal - principal) });
    }
    const last = pts[pts.length - 1];
    return { pts, total: last.total, principal: last.principal, gain: last.gain };
  }, [initWan, monthly, years, rate]);

  const W = 640;
  const H = 232;
  const padL = 56;
  const padR = 14;
  const padT = 18;
  const padB = 28;
  const iW = W - padL - padR;
  const iH = H - padT - padB;
  const maxV = Math.max(10000, calc.total * 1.08);
  const xOf = (i: number) => padL + (i / Math.max(1, calc.pts.length - 1)) * iW;
  const yOf = (v: number) => padT + ((maxV - v) / maxV) * iH;

  const principalArea =
    `M ${xOf(0).toFixed(1)} ${padT + iH} ` +
    calc.pts.map((p, i) => `L ${xOf(i).toFixed(1)} ${yOf(p.principal).toFixed(1)}`).join(' ') +
    ` L ${xOf(calc.pts.length - 1).toFixed(1)} ${padT + iH} Z`;

  const gainStackedArea =
    calc.pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(p.total).toFixed(1)}`).join(' ') +
    ' ' +
    [...calc.pts]
      .reverse()
      .map((p, revI) => {
        const i = calc.pts.length - 1 - revI;
        return `L ${xOf(i).toFixed(1)} ${yOf(p.principal).toFixed(1)}`;
      })
      .join(' ') +
    ' Z';

  const totalLine = calc.pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(p.total).toFixed(1)}`).join(' ');
  const active = hoverIdx !== null && calc.pts[hoverIdx] ? calc.pts[hoverIdx] : calc.pts[calc.pts.length - 1];

  return (
    <div className="tool-flow">
      <div className="slider-grid">
        <label className="slider-field">
          <span>初始本金 <strong className="mono">{initWan} 万元</strong></span>
          <input type="range" min={0} max={100} step={1} value={initWan} onChange={(e) => setInitWan(Number(e.target.value))} />
        </label>
        <label className="slider-field">
          <span>每月定投 <strong className="mono">{monthly.toLocaleString()} 元</strong></span>
          <input type="range" min={500} max={20000} step={500} value={monthly} onChange={(e) => setMonthly(Number(e.target.value))} />
        </label>
        <label className="slider-field">
          <span>坚持年限 <strong className="mono">{years} 年</strong></span>
          <input type="range" min={1} max={35} step={1} value={years} onChange={(e) => setYears(Number(e.target.value))} />
        </label>
        <label className="slider-field">
          <span>假设年化收益 <strong className="mono">{rate}%</strong></span>
          <input type="range" min={1} max={15} step={0.5} value={rate} onChange={(e) => setRate(Number(e.target.value))} />
        </label>
      </div>

      <div className="kpi-ledger-3">
        <div>
          <span>第 {active.year} 年总资产</span>
          <strong className="mono">{(active.total / 10000).toFixed(1)} 万</strong>
        </div>
        <div>
          <span>累计投入本金</span>
          <strong className="mono">{(active.principal / 10000).toFixed(1)} 万</strong>
        </div>
        <div>
          <span>复利增益</span>
          <strong className="mono accent-ink">+{(active.gain / 10000).toFixed(1)} 万</strong>
        </div>
      </div>

      <div className="chart-bar-meta">
        <span className="muted-sm">滑过图表查看任意年份拆分</span>
        <div className="chart-legend">
          <span><i className="leg-box" style={{ background: '#141413' }} />累计本金</span>
          <span><i className="leg-box" style={{ background: '#8C2D19' }} />复利收益</span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="svg-chart"
        style={{ width: '100%', height: 'auto', display: 'block', cursor: 'crosshair' }}
        role="img"
        aria-label="定投复利堆叠面积图"
        onMouseLeave={() => setHoverIdx(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((e.clientX - rect.left) / rect.width) * W;
          const t = (relX - padL) / iW;
          const idx = Math.max(0, Math.min(calc.pts.length - 1, Math.round(t * (calc.pts.length - 1))));
          setHoverIdx(idx);
        }}
        onTouchMove={(e) => {
          const touch = e.touches[0];
          if (!touch) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((touch.clientX - rect.left) / rect.width) * W;
          const t = (relX - padL) / iW;
          const idx = Math.max(0, Math.min(calc.pts.length - 1, Math.round(t * (calc.pts.length - 1))));
          setHoverIdx(idx);
        }}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const y = padT + (1 - t) * iH;
          return (
            <g key={t}>
              <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="#EAE5DC" />
              <text x={padL - 7} y={y + 3.5} textAnchor="end" fontSize="10" fill="#767168" fontFamily="ui-monospace, monospace">
                {((maxV * t) / 10000).toFixed(0)}万
              </text>
            </g>
          );
        })}

        <path d={principalArea} fill="rgba(20, 20, 19, 0.14)" stroke="#141413" strokeWidth="1.2" strokeDasharray="4 3" />
        <path d={gainStackedArea} fill="rgba(140, 45, 25, 0.22)" />
        <path d={totalLine} fill="none" stroke="#8C2D19" strokeWidth="1.8" strokeLinejoin="round" />

        <text x={padL} y={H - 8} fontSize="10" fill="#767168" fontFamily="ui-monospace, monospace">第 0 年</text>
        <text x={xOf(Math.floor(years / 2))} y={H - 8} textAnchor="middle" fontSize="10" fill="#767168" fontFamily="ui-monospace, monospace">第 {Math.floor(years / 2)} 年</text>
        <text x={W - padR} y={H - 8} textAnchor="end" fontSize="10" fill="#767168" fontFamily="ui-monospace, monospace">第 {years} 年</text>

        {hoverIdx !== null && calc.pts[hoverIdx] && (
          <g>
            <line x1={xOf(hoverIdx)} y1={padT} x2={xOf(hoverIdx)} y2={padT + iH} stroke="#141413" strokeWidth="1" strokeDasharray="2 2" />
            <circle cx={xOf(hoverIdx)} cy={yOf(calc.pts[hoverIdx].total)} r="4" fill="#8C2D19" stroke="#FAF8F4" strokeWidth="1.5" />
            <circle cx={xOf(hoverIdx)} cy={yOf(calc.pts[hoverIdx].principal)} r="3.2" fill="#141413" stroke="#FAF8F4" strokeWidth="1.4" />
          </g>
        )}
      </svg>
      <p className="editorial-footnote">
        注：年化 6%–9% 仅为长期宽基演示假设，不构成收益承诺。真正拉开差距的是尽早开始、纪律投入与克制恐慌。
      </p>
    </div>
  );
}

function RiskQuiz({ globalSnap, onJump }: { globalSnap: GlobalSnapshot; onJump: (tab: TabKey) => void }) {
  const [ans, setAns] = useState<number[]>([2, 2, 2, 2, 1]);
  const total = ans.reduce((a, b) => a + b, 0);
  const aTemp = globalSnap.thermometer.temperature;
  const usScore = globalSnap.us_sentiment.score;

  const profile =
    total <= 4
      ? { name: '稳健保守型', cash: 30, bond: 45, index: 20, growth: 5, note: '先把应急金和国债固收底仓夯实，少量尝试红利低波宽基定投，睡得踏实最重要。' }
      : total <= 9
      ? { name: '均衡长期型', cash: 15, bond: 25, index: 45, growth: 15, note: '多数上班族的稳妥方案：宽基与红利打底，辅以少量全球科技或优质白马，每年再平衡 1–2 次。' }
      : { name: '进取成长型', cash: 10, bond: 10, index: 50, growth: 30, note: '可承受较高波动，但仍建议保留半数宽基核心仓位，单只成长股不超过总资产 10%。' };

  const aTip = aTemp < 40 ? 'A股当前偏冷打折，适合分批稳步定投' : aTemp < 65 ? 'A股处于合理中枢，维持常规节奏' : 'A股偏热，新增资金注意控制节奏';
  const usTip = usScore < 35 ? '美股情绪偏恐慌' : usScore > 65 ? '美股情绪偏贪婪，留意回调' : '美股情绪相对温和';

  return (
    <div className="tool-flow">
      <div className="quiz-ledger">
        {QUIZ_QUESTIONS.map((item, qi) => (
          <div key={qi} className="quiz-ledger-row">
            <strong>{qi + 1}. {item.q}</strong>
            <div className="text-tabs">
              {item.opts.map((o, oi) => (
                <button
                  key={oi}
                  type="button"
                  className={`text-tab ${ans[qi] === o.s ? 'active' : ''}`}
                  onClick={() => setAns((prev) => prev.map((v, idx) => (idx === qi ? o.s : v)))}
                >
                  {o.t}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="quiz-result-ledger">
        <div className="section-head" style={{ borderTop: 0, paddingTop: 0, marginBottom: 12 }}>
          <div>
            <span className="eyebrow mono">SCORE {total} / 15</span>
            <h3 className="ledger-subhead">{profile.name}</h3>
          </div>
          <span className="mono muted-sm" style={{ color: toneColor(globalSnap.thermometer.tone) }}>
            今日 A股 {aTemp.toFixed(1)}° · 美股 {usScore.toFixed(1)}
          </span>
        </div>

        <div className="breadth-bar-flat" style={{ height: 10 }}>
          <div style={{ width: `${profile.cash}%`, background: '#B8B0A2' }} title={`现金 ${profile.cash}%`} />
          <div style={{ width: `${profile.bond}%`, background: '#1D4E68' }} title={`固收 ${profile.bond}%`} />
          <div style={{ width: `${profile.index}%`, background: '#141413' }} title={`宽基红利 ${profile.index}%`} />
          <div style={{ width: `${profile.growth}%`, background: '#8C2D19' }} title={`成长 ${profile.growth}%`} />
        </div>
        <div className="chart-legend" style={{ marginTop: 10 }}>
          <span><i className="leg-box" style={{ background: '#B8B0A2' }} />现金/货基 {profile.cash}%</span>
          <span><i className="leg-box" style={{ background: '#1D4E68' }} />国债/固收 {profile.bond}%</span>
          <span><i className="leg-box" style={{ background: '#141413' }} />宽基/红利 {profile.index}%</span>
          <span><i className="leg-box" style={{ background: '#8C2D19' }} />白马/科技 {profile.growth}%</span>
        </div>
        <p className="editorial-note" style={{ marginTop: 14 }}>
          {profile.note} <strong>市场快照联动：</strong>{aTip}；{usTip}（{globalSnap.us_sentiment.regime}）。
        </p>
        <div className="inline-actions">
          <button type="button" className="link-arrow" onClick={() => onJump('markets')}>查看指数估值表 →</button>
          <button type="button" className="link-arrow" onClick={() => onJump('stocks')}>查看 {globalSnap.stocks.length} 家公司 →</button>
        </div>
      </div>
    </div>
  );
}

function FireCalculator() {
  const [monthlyExp, setMonthlyExp] = useState(8000);
  const [inflation, setInflation] = useState(2.5);
  const [swr, setSwr] = useState(4.0);
  const [yearsToHold, setYearsToHold] = useState(15);

  const annualExp = monthlyExp * 12;
  const targetNest = annualExp / (swr / 100);
  const futurePower = 100 / Math.pow(1 + inflation / 100, yearsToHold);

  return (
    <div className="tool-flow">
      <div className="slider-grid">
        <label className="slider-field">
          <span>理想月生活费 <strong className="mono">{monthlyExp.toLocaleString()} 元</strong></span>
          <input type="range" min={3000} max={30000} step={500} value={monthlyExp} onChange={(e) => setMonthlyExp(Number(e.target.value))} />
        </label>
        <label className="slider-field">
          <span>安全提取率 (FIRE) <strong className="mono">{swr.toFixed(1)}%</strong></span>
          <input type="range" min={3} max={5} step={0.5} value={swr} onChange={(e) => setSwr(Number(e.target.value))} />
        </label>
        <label className="slider-field">
          <span>假设年均通胀 <strong className="mono">{inflation.toFixed(1)}%</strong></span>
          <input type="range" min={1} max={5} step={0.5} value={inflation} onChange={(e) => setInflation(Number(e.target.value))} />
        </label>
        <label className="slider-field">
          <span>观察购买力年限 <strong className="mono">{yearsToHold} 年后</strong></span>
          <input type="range" min={5} max={30} step={1} value={yearsToHold} onChange={(e) => setYearsToHold(Number(e.target.value))} />
        </label>
      </div>

      <div className="kpi-ledger-3">
        <div>
          <span>年度生活支出</span>
          <strong className="mono">{(annualExp / 10000).toFixed(1)} 万</strong>
        </div>
        <div>
          <span>财务自由目标资产</span>
          <strong className="mono">{(targetNest / 10000).toFixed(0)} 万</strong>
        </div>
        <div>
          <span>今日 100 万购买力缩至</span>
          <strong className="mono accent-ink">{futurePower.toFixed(1)} 万</strong>
        </div>
      </div>

      <div className="power-compare">
        <div className="power-row">
          <div className="power-top mono">
            <span>今天的 100 万现金</span>
            <strong>100.0 万</strong>
          </div>
          <div className="pct-bar-track"><div className="pct-bar-fill" style={{ width: '100%', background: '#141413' }} /></div>
        </div>
        <div className="power-row">
          <div className="power-top mono">
            <span>{yearsToHold} 年后的真实购买力（按年通胀 {inflation.toFixed(1)}%）</span>
            <strong className="accent-ink">{futurePower.toFixed(1)} 万</strong>
          </div>
          <div className="pct-bar-track"><div className="pct-bar-fill" style={{ width: `${Math.max(4, futurePower)}%`, background: '#8C2D19' }} /></div>
        </div>
      </div>
    </div>
  );
}

function ScamChecklist() {
  const [checked, setChecked] = useState<Set<string>>(() => new Set());
  const toggle = (id: string) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const hit = checked.size;
  return (
    <div className="tool-flow">
      <div className="scam-head">
        <div className={`scam-status ${hit === 0 ? 'safe' : 'danger'}`}>
          {hit === 0
            ? '当前未触发红线。确认符合自身风险承受力后，再考虑小额分批行动。'
            : `警报：已触发 ${hit} / ${ANTI_SCAM_CHECKLIST.length} 条红线，建议立刻停手冷静 48 小时并多方核实。`}
        </div>
        {hit > 0 && (
          <button type="button" className="btn-soft" onClick={() => setChecked(new Set())}>重置勾选</button>
        )}
      </div>
      <div className="scam-ledger">
        {ANTI_SCAM_CHECKLIST.map((it) => {
          const on = checked.has(it.id);
          return (
            <label key={it.id} className={`scam-item ${on ? 'is-hit' : ''}`}>
              <input type="checkbox" checked={on} onChange={() => toggle(it.id)} />
              <div>
                <strong>{it.text}</strong>
                {on && <div className="scam-risk">{it.risk}</div>}
              </div>
            </label>
          );
        })}
      </div>
    </div>
  );
}

export function ToolsAcademyTab({ globalSnap, doneSteps, onToggleStep, onJump }: Props) {
  const [section, setSection] = useState<SectionTab>('tools');
  const [tool, setTool] = useState<ToolKey>('dca');
  const [glossCat, setGlossCat] = useState<(typeof GLOSSARY_CATS)[number]>('全部');
  const [glossQ, setGlossQ] = useState('');

  const roadmapPct = Math.round((doneSteps.size / ROADMAP_STEPS.length) * 100);
  const terms = useMemo(() => {
    const kw = glossQ.trim().toLowerCase();
    return GLOSSARY.filter((g) => {
      if (glossCat !== '全部' && g.cat !== glossCat) return false;
      if (kw && !`${g.term} ${g.plain}`.toLowerCase().includes(kw)) return false;
      return true;
    });
  }, [glossCat, glossQ]);

  const handleRoadmapJump = (tab: NonNullable<(typeof ROADMAP_STEPS)[number]['jumpTab']>, stepId: string) => {
    if (tab === 'tools') {
      setSection('tools');
      setTool(stepId === 'step_4' ? 'scam' : 'risk');
    } else {
      onJump(tab);
    }
  };

  return (
    <div className="editorial-flow">
      {/* Split Broadsheet Cover */}
      <section className="split-cover">
        <div className="split-cover-text">
          <span className="eyebrow accent-ink">ACADEMY &amp; CALCULATORS</span>
          <h1 className="page-title">工具与学院</h1>
          <p className="page-deck">
            全部计算均在浏览器本地完成，不上传任何资产信息。把复利、风险配置、防骗清单与金融术语一次讲清。
          </p>
          <div className="cover-meta-strip mono">
            <div><span>互动工具</span><strong>4 件</strong></div>
            <div><span>入门进度</span><strong>{doneSteps.size} / {ROADMAP_STEPS.length} 步</strong></div>
            <div><span>词典词条</span><strong>{GLOSSARY.length} 词</strong></div>
          </div>
        </div>
        <div className="editorial-panel-art">
          <div className="panel-art-head mono">
            <span>复利增长与七步通关</span>
            <span>本金 vs 复利</span>
          </div>
          <svg viewBox="0 0 300 84" className="academy-mini-svg" aria-hidden="true">
            <line x1="8" y1="74" x2="292" y2="74" stroke="#E4DFD5" strokeWidth="1" />
            <path d="M 8 70 Q 150 58 292 42" fill="none" stroke="#9A9389" strokeWidth="1.3" strokeDasharray="4 4" />
            <path d="M 8 70 Q 140 62 210 38 T 292 10" fill="none" stroke="#8C2D19" strokeWidth="2" />
            <circle cx="292" cy="10" r="3.4" fill="#8C2D19" />
            <text x="286" y="25" textAnchor="end" fontSize="9.5" fill="#8C2D19" fontFamily="ui-monospace, monospace">时间 + 纪律</text>
            <text x="286" y="55" textAnchor="end" fontSize="9.5" fill="#767168" fontFamily="ui-monospace, monospace">线性本金</text>
          </svg>
          <div className="step-dots-row" role="group" aria-label="新手七步进度">
            {ROADMAP_STEPS.map((st, idx) => {
              const ok = doneSteps.has(st.id);
              return (
                <button
                  key={st.id}
                  type="button"
                  className={`step-dot-node mono ${ok ? 'is-done' : ''}`}
                  title={st.title}
                  onClick={() => setSection('roadmap')}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Underlined Section Sub-tabs */}
      <div className="subtab-ledger">
        <button type="button" className={`subtab-link ${section === 'tools' ? 'active' : ''}`} onClick={() => setSection('tools')}>
          互动计算工具
        </button>
        <button type="button" className={`subtab-link ${section === 'roadmap' ? 'active' : ''}`} onClick={() => setSection('roadmap')}>
          新手七步路线 ({doneSteps.size}/{ROADMAP_STEPS.length})
        </button>
        <button type="button" className={`subtab-link ${section === 'glossary' ? 'active' : ''}`} onClick={() => setSection('glossary')}>
          {GLOSSARY.length} 词白话词典
        </button>
      </div>

      {section === 'tools' && (
        <section className="editorial-section" style={{ borderTop: 0, paddingTop: 4 }}>
          <div className="text-tabs" style={{ marginBottom: 20 }}>
            <button type="button" className={`text-tab ${tool === 'dca' ? 'active' : ''}`} onClick={() => setTool('dca')}>定投复利测算</button>
            <button type="button" className={`text-tab ${tool === 'risk' ? 'active' : ''}`} onClick={() => setTool('risk')}>风险配置自测</button>
            <button type="button" className={`text-tab ${tool === 'fire' ? 'active' : ''}`} onClick={() => setTool('fire')}>通胀与退休</button>
            <button type="button" className={`text-tab ${tool === 'scam' ? 'active' : ''}`} onClick={() => setTool('scam')}>防骗红线自检</button>
          </div>
          {tool === 'dca' && <DcaCalculator />}
          {tool === 'risk' && !globalSnap && <p>风险测评需要市场快照，请稍后重试。</p>}
          {tool === 'risk' && globalSnap && <RiskQuiz globalSnap={globalSnap} onJump={onJump} />}
          {tool === 'fire' && <FireCalculator />}
          {tool === 'scam' && <ScamChecklist />}
        </section>
      )}

      {section === 'roadmap' && (
        <section className="editorial-section" style={{ borderTop: 0, paddingTop: 4 }}>
          <div className="section-head" style={{ borderTop: 0, paddingTop: 0 }}>
            <div>
              <h2 className="section-title">零基础新手 7 步通关路线</h2>
              <p className="section-sub">不必急着赚钱，按顺序逐项完成，足以避开绝大多数常见亏损。</p>
            </div>
            <span className="mono accent-ink">已完成 {doneSteps.size} / {ROADMAP_STEPS.length}（{roadmapPct}%）</span>
          </div>
          <div className="thin-progress-track" style={{ marginBottom: 20 }}>
            <div className="thin-progress-fill" style={{ width: `${Math.max(2, roadmapPct)}%` }} />
          </div>
          <div className="roadmap-ledger">
            {ROADMAP_STEPS.map((st) => {
              const ok = doneSteps.has(st.id);
              return (
                <div key={st.id} className={`roadmap-item ${ok ? 'is-done' : ''}`}>
                  <button
                    type="button"
                    className={`step-box mono ${ok ? 'on' : ''}`}
                    onClick={() => onToggleStep(st.id)}
                    aria-label={ok ? '取消完成' : '标记完成'}
                  >
                    {ok ? '✓' : st.num}
                  </button>
                  <div className="roadmap-copy">
                    <h3>{st.title}</h3>
                    <p>{st.plain_desc}</p>
                    <div className="roadmap-foot">
                      <span className="muted-sm">行动：{st.action}</span>
                      {st.jumpTab && (
                        <button type="button" className="link-arrow" onClick={() => handleRoadmapJump(st.jumpTab!, st.id)}>
                          {st.jumpLabel} →
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {section === 'glossary' && (
        <section className="editorial-section" style={{ borderTop: 0, paddingTop: 4 }}>
          <div className="filter-bar-clean">
            <div className="text-tabs">
              {GLOSSARY_CATS.map((c) => (
                <button key={c} type="button" className={`text-tab ${glossCat === c ? 'active' : ''}`} onClick={() => setGlossCat(c)}>
                  {c} {c === '全部' ? `(${GLOSSARY.length})` : `(${GLOSSARY.filter((g) => g.cat === c).length})`}
                </button>
              ))}
            </div>
            <input
              type="search"
              className="input search-sm"
              placeholder="搜索如 PE / ETF / VIX…"
              value={glossQ}
              onChange={(e) => setGlossQ(e.target.value)}
            />
          </div>
          <div className="glossary-ledger-grid" style={{ marginTop: 18 }}>
            {terms.map((t) => (
              <div key={t.term} className="gloss-item">
                <div className="gloss-top">
                  <strong>{t.term}</strong>
                  <span className="muted-sm mono">{t.cat}</span>
                </div>
                <p>{t.plain}</p>
              </div>
            ))}
            {terms.length === 0 && (
              <div className="empty-box" style={{ gridColumn: '1 / -1' }}>
                没有找到匹配的词条，试试换个关键词。
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
