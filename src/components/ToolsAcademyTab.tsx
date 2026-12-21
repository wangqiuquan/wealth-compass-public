import React, { useMemo, useState } from 'react';
import type { GlobalSnapshot } from '../types';
import type { TabKey } from '../App';
import { ANTI_SCAM_CHECKLIST, GLOSSARY, ROADMAP_STEPS } from '../data/academy';
import { toneColor } from '../format';

interface Props {
  globalSnap: GlobalSnapshot;
  doneSteps: Set<string>;
  onToggleStep: (stepId: string) => void;
  onJump: (tab: TabKey) => void;
}

type SectionTab = 'tools' | 'roadmap' | 'glossary';
type ToolKey = 'dca' | 'risk' | 'fire' | 'scam';

const GLOSSARY_CATS = ['全部', '基础', '估值', '宏观', '财报', '风控'] as const;

const QUIZ_QUESTIONS = [
  { q: '这笔钱你打算多久不碰？', opts: [{ t: '1 年内要用', s: 0 }, { t: '1–3 年', s: 1 }, { t: '3–5 年', s: 2 }, { t: '5 年以上', s: 3 }] },
  { q: '如果账面临时跌了 20%，你会？', opts: [{ t: '睡不着立刻割肉', s: 0 }, { t: '很焦虑想减仓', s: 1 }, { t: '有点难受但拿得住', s: 2 }, { t: '开心分批加仓', s: 3 }] },
  { q: '你存够 6 个月应急生活费了吗？', opts: [{ t: '还没有', s: 0 }, { t: '存了约一半', s: 1 }, { t: '刚好存够', s: 2 }, { t: '超过 1 年', s: 3 }] },
  { q: '你的本职收入稳定性如何？', opts: [{ t: '波动大/待业', s: 0 }, { t: '一般', s: 1 }, { t: '较稳定', s: 2 }, { t: '非常稳定', s: 3 }] },
  { q: '你的投资经验？', opts: [{ t: '纯小白刚了解', s: 0 }, { t: '买过余额宝/债基', s: 1 }, { t: '定投过指数基金', s: 2 }, { t: '经历过牛熊', s: 3 }] },
];

/** Stacked Area Chart for DCA Compounding (Principal base + Compound Gain stacked cleanly above) */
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
  const H = 236;
  const padL = 56;
  const padR = 16;
  const padT = 18;
  const padB = 30;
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
    <div className="tool-body">
      <div className="slider-grid">
        <label className="slider-box">
          <span>初始本金 <strong>{initWan} 万元</strong></span>
          <input type="range" min={0} max={100} step={1} value={initWan} onChange={(e) => setInitWan(Number(e.target.value))} />
        </label>
        <label className="slider-box">
          <span>每月定投 <strong>{monthly.toLocaleString()} 元</strong></span>
          <input type="range" min={500} max={20000} step={500} value={monthly} onChange={(e) => setMonthly(Number(e.target.value))} />
        </label>
        <label className="slider-box">
          <span>坚持年限 <strong>{years} 年</strong></span>
          <input type="range" min={1} max={35} step={1} value={years} onChange={(e) => setYears(Number(e.target.value))} />
        </label>
        <label className="slider-box">
          <span>假设年化收益 <strong>{rate}%</strong></span>
          <input type="range" min={1} max={15} step={0.5} value={rate} onChange={(e) => setRate(Number(e.target.value))} />
        </label>
      </div>

      <div className="kpi-3">
        <div className="kpi-tile">
          <span className="muted-sm">{active.year} 年后总资产</span>
          <strong className="mono big-teal">{(active.total / 10000).toFixed(1)} 万</strong>
        </div>
        <div className="kpi-tile">
          <span className="muted-sm">累计投入本金</span>
          <strong className="mono">{(active.principal / 10000).toFixed(1)} 万</strong>
        </div>
        <div className="kpi-tile">
          <span className="muted-sm">复利帮赚利润</span>
          <strong className="mono" style={{ color: '#926f2b' }}>
            +{(active.gain / 10000).toFixed(1)} 万
          </strong>
        </div>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 6, fontSize: 12 }}>
        <span className="muted-sm">鼠标/手指滑过图表可查看任意年份本金与复利拆分</span>
        <div style={{ display: 'flex', gap: 14 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <i style={{ width: 10, height: 10, borderRadius: 2, background: '#0f514a', display: 'inline-block' }} />累计本金
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <i style={{ width: 10, height: 10, borderRadius: 2, background: '#b69148', display: 'inline-block' }} />复利收益
          </span>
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
      >
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const y = padT + (1 - t) * iH;
          return (
            <g key={t}>
              <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="#e7e2d8" />
              <text x={padL - 7} y={y + 3.5} textAnchor="end" fontSize="10" fill="#66706d" fontFamily="ui-monospace, monospace">
                {((maxV * t) / 10000).toFixed(0)}万
              </text>
            </g>
          );
        })}

        {/* Stacked Areas */}
        <path d={principalArea} fill="rgba(15, 81, 74, 0.28)" stroke="#0f514a" strokeWidth="1.4" strokeDasharray="4 3" />
        <path d={gainStackedArea} fill="rgba(182, 145, 72, 0.42)" />
        <path d={totalLine} fill="none" stroke="#926f2b" strokeWidth="2.2" strokeLinejoin="round" />

        <text x={padL} y={H - 8} fontSize="10" fill="#66706d" fontFamily="ui-monospace, monospace">第 0 年</text>
        <text x={xOf(Math.floor(years / 2))} y={H - 8} textAnchor="middle" fontSize="10" fill="#66706d" fontFamily="ui-monospace, monospace">第 {Math.floor(years / 2)} 年</text>
        <text x={W - padR} y={H - 8} textAnchor="end" fontSize="10" fill="#66706d" fontFamily="ui-monospace, monospace">第 {years} 年</text>

        {hoverIdx !== null && calc.pts[hoverIdx] && (
          <g>
            <line x1={xOf(hoverIdx)} y1={padT} x2={xOf(hoverIdx)} y2={padT + iH} stroke="#141b1a" strokeWidth="1" strokeDasharray="2 2" />
            <circle cx={xOf(hoverIdx)} cy={yOf(calc.pts[hoverIdx].total)} r="4.5" fill="#b69148" stroke="#fff" strokeWidth="1.8" />
            <circle cx={xOf(hoverIdx)} cy={yOf(calc.pts[hoverIdx].principal)} r="3.5" fill="#0f514a" stroke="#fff" strokeWidth="1.5" />
          </g>
        )}
      </svg>
      <p className="muted-sm" style={{ marginBottom: 0 }}>
        注：年化 6%–9% 仅为历史宽基指数长期演示假设，不构成收益承诺。真正拉开差距的是<strong>尽早开始 + 持续纪律投入 + 别在恐慌底部割肉</strong>。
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
      ? { name: '稳健保守型', cash: 30, bond: 45, index: 20, growth: 5, note: '先把应急金和国债固收底仓夯实，少量尝试红利低波宽基定投，晚上睡得香最重要。' }
      : total <= 9
      ? { name: '均衡长期型（多数上班族首选）', cash: 15, bond: 25, index: 45, growth: 15, note: '最适合省心长期主义：宽基/红利打底 + 小比例全球科技或优质白马，每年再平衡 1–2 次。' }
      : { name: '进取成长型', cash: 10, bond: 10, index: 50, growth: 30, note: '可承受较高波动，但仍建议保留 50% 宽基核心仓位，单只成长股不超过总资产 10%。' };

  const aTip = aTemp < 40 ? 'A股当前处于偏冷打折区，适合分批稳步定投、避免梭哈' : aTemp < 65 ? 'A股处于合理中枢，正常按月定投即可' : 'A股偏热，新增资金注意控制节奏、别盲目追高';
  const usTip = usScore < 35 ? '美股情绪偏恐慌' : usScore > 65 ? '美股情绪偏贪婪，留意回调风险' : '美股情绪相对温和';

  return (
    <div className="tool-body">
      <div className="quiz-list">
        {QUIZ_QUESTIONS.map((item, qi) => (
          <div key={qi} className="quiz-row">
            <strong>{qi + 1}. {item.q}</strong>
            <div className="chip-row wrap">
              {item.opts.map((o, oi) => (
                <button
                  key={oi}
                  type="button"
                  className={`chip-btn ${ans[qi] === o.s ? 'active' : ''}`}
                  onClick={() => setAns((prev) => prev.map((v, idx) => (idx === qi ? o.s : v)))}
                >
                  {o.t}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="quiz-result" style={{ background: '#fcfbf7', border: '1px solid #e7e2d8', borderRadius: 12, padding: 16 }}>
        <div className="card-head compact" style={{ flexWrap: 'wrap' }}>
          <div>
            <span className="muted-sm">自测得分：{total} / 15 分</span>
            <h3 style={{ fontFamily: 'var(--font-serif, Georgia, "Songti SC", serif)', fontSize: 19, color: '#0f514a' }}>{profile.name}</h3>
          </div>
          <span
            className="pill mono"
            style={{
              color: toneColor(globalSnap.thermometer.tone),
              borderColor: `${toneColor(globalSnap.thermometer.tone)}55`,
              background: `${toneColor(globalSnap.thermometer.tone)}12`,
            }}
          >
            今日 A股 {aTemp.toFixed(1)}° · 美股 {usScore.toFixed(1)}
          </span>
        </div>

        <div className="alloc-bar" style={{ display: 'flex', height: 14, borderRadius: 999, overflow: 'hidden', margin: '12px 0 10px' }}>
          <div style={{ width: `${profile.cash}%`, background: '#94a3b8' }} title={`现金 ${profile.cash}%`} />
          <div style={{ width: `${profile.bond}%`, background: '#1d4ed8' }} title={`国债固收 ${profile.bond}%`} />
          <div style={{ width: `${profile.index}%`, background: '#0f514a' }} title={`宽基/红利 ${profile.index}%`} />
          <div style={{ width: `${profile.growth}%`, background: '#b69148' }} title={`白马/科技成长 ${profile.growth}%`} />
        </div>
        <div className="alloc-legend" style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 14px', fontSize: 12.5 }}>
          <span><i style={{ background: '#94a3b8' }} />现金/货基 {profile.cash}%</span>
          <span><i style={{ background: '#1d4ed8' }} />国债/固收 {profile.bond}%</span>
          <span><i style={{ background: '#0f514a' }} />宽基/红利指数 {profile.index}%</span>
          <span><i style={{ background: '#b69148' }} />白马/科技成长 {profile.growth}%</span>
        </div>
        <p style={{ margin: '10px 0 12px', fontSize: 13, color: '#35403e', lineHeight: 1.65 }}>
          {profile.note}<br />
          <strong>实时温度联动参考：</strong>{aTip}；{usTip}（{globalSnap.us_sentiment.regime}）。
        </p>
        <div className="chip-row wrap">
          <button type="button" className="btn-soft" onClick={() => onJump('markets')}>去看指数估值表 →</button>
          <button type="button" className="btn-soft" onClick={() => onJump('stocks')}>去看 50 家优质公司 →</button>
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
    <div className="tool-body">
      <div className="slider-grid">
        <label className="slider-box">
          <span>理想月生活费 <strong>{monthlyExp.toLocaleString()} 元</strong></span>
          <input type="range" min={3000} max={30000} step={500} value={monthlyExp} onChange={(e) => setMonthlyExp(Number(e.target.value))} />
        </label>
        <label className="slider-box">
          <span>安全提取率（FIRE法则） <strong>{swr.toFixed(1)}%</strong></span>
          <input type="range" min={3} max={5} step={0.5} value={swr} onChange={(e) => setSwr(Number(e.target.value))} />
        </label>
        <label className="slider-box">
          <span>假设年均通胀 <strong>{inflation.toFixed(1)}%</strong></span>
          <input type="range" min={1} max={5} step={0.5} value={inflation} onChange={(e) => setInflation(Number(e.target.value))} />
        </label>
        <label className="slider-box">
          <span>看购买力年限 <strong>{yearsToHold} 年后</strong></span>
          <input type="range" min={5} max={30} step={1} value={yearsToHold} onChange={(e) => setYearsToHold(Number(e.target.value))} />
        </label>
      </div>

      <div className="kpi-3">
        <div className="kpi-tile">
          <span className="muted-sm">每年生活费</span>
          <strong className="mono">{(annualExp / 10000).toFixed(1)} 万</strong>
        </div>
        <div className="kpi-tile">
          <span className="muted-sm">财务自由目标资产</span>
          <strong className="mono big-teal">{(targetNest / 10000).toFixed(0)} 万</strong>
        </div>
        <div className="kpi-tile">
          <span className="muted-sm">今天的 100 万，{yearsToHold} 年后仅值</span>
          <strong className="mono down">{futurePower.toFixed(1)} 万</strong>
        </div>
      </div>

      {/* Visual Purchasing Power Comparison */}
      <div style={{ background: '#fcfbf7', border: '1px solid #e7e2d8', borderRadius: 12, padding: '14px 16px' }}>
        <div className="muted-sm" style={{ marginBottom: 10 }}>购买力缩水可视化（假设年均通胀 {inflation.toFixed(1)}%，现金躺活期）</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginBottom: 4 }}>
              <span>今天的 100 万现金</span>
              <strong className="mono">100.0 万</strong>
            </div>
            <div style={{ height: 10, background: '#ece8df', borderRadius: 999, overflow: 'hidden' }}>
              <div style={{ width: '100%', height: '100%', background: '#0f514a', borderRadius: 999 }} />
            </div>
          </div>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginBottom: 4 }}>
              <span>{yearsToHold} 年后的真实购买力</span>
              <strong className="mono down">{futurePower.toFixed(1)} 万</strong>
            </div>
            <div style={{ height: 10, background: '#ece8df', borderRadius: 999, overflow: 'hidden' }}>
              <div style={{ width: `${Math.max(4, futurePower)}%`, height: '100%', background: '#b69148', borderRadius: 999 }} />
            </div>
          </div>
        </div>
      </div>

      <p className="muted-sm" style={{ marginBottom: 0 }}>
        提示：现金长期躺活期会被通胀悄悄吃掉，这也是普通人需要学习「低成本宽基指数 + 国债资产配置」的核心原因。
      </p>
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
    <div className="tool-body">
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
        <div
          className={`scam-banner ${hit === 0 ? 'safe' : hit <= 2 ? 'warn' : 'danger'}`}
          style={{ flex: '1 1 280px' }}
        >
          {hit === 0
            ? '✓ 当前未触发红线。若确实符合你的风险承受力，再决定是否小额分批行动。'
            : `⚠ 警报：你已触发 ${hit} / ${ANTI_SCAM_CHECKLIST.length} 条红线！强烈建议立即停手、先冷静 48 小时并多查权威信息。`}
        </div>
        {hit > 0 && (
          <button type="button" className="btn-soft" onClick={() => setChecked(new Set())}>
            重置勾选
          </button>
        )}
      </div>
      <div className="scam-list">
        {ANTI_SCAM_CHECKLIST.map((it) => {
          const on = checked.has(it.id);
          return (
            <label key={it.id} className={`scam-row ${on ? 'is-hit' : ''}`}>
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
    <div className="stack">
      {/* Editorial Architectural Cover Header */}
      <section
        className="editorial-cover"
        style={{
          position: 'relative',
          borderRadius: 18,
          overflow: 'hidden',
          minHeight: 210,
          display: 'flex',
          alignItems: 'flex-end',
          background: '#0a3833',
          color: '#fcfbf7',
          boxShadow: '0 10px 30px rgba(10, 56, 51, 0.16)',
        }}
      >
        <img
          src="./images/academy-cover.png"
          alt="工具与学院建筑封面"
          className="editorial-cover-bg"
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'center' }}
        />
        <div
          className="editorial-cover-scrim"
          style={{
            position: 'absolute',
            inset: 0,
            background: 'linear-gradient(105deg, rgba(10,56,51,0.92) 0%, rgba(15,81,74,0.72) 55%, rgba(20,27,26,0.44) 100%)',
          }}
        />
        <div
          className="editorial-cover-inner"
          style={{ position: 'relative', zIndex: 1, padding: '28px 30px', width: '100%', display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-end', gap: 16 }}
        >
          <div style={{ maxWidth: 640 }}>
            <div className="editorial-kicker" style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.16em', color: '#e6c98a', textTransform: 'uppercase', marginBottom: 8 }}>
              ACADEMY &amp; CALCULATORS · 零基础工具箱与系统学院
            </div>
            <h1 style={{ margin: 0, fontFamily: 'var(--font-serif, Georgia, "Songti SC", serif)', fontSize: 'clamp(26px, 4vw, 38px)', fontWeight: 700, lineHeight: 1.18 }}>
              工具与学院
            </h1>
            <p style={{ margin: '10px 0 0', fontSize: 14, color: 'rgba(252,251,247,0.88)', lineHeight: 1.6 }}>
              所有计算 100% 在你本机浏览器完成，绝不上传任何个人资产数据。把复利、风险配置、防骗与金融术语一次搞懂。
            </p>
          </div>
          <div className="editorial-cover-actions" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <span className="pill mono" style={{ background: 'rgba(255,255,255,0.12)', borderColor: 'rgba(230,201,138,0.45)', color: '#fcfbf7', padding: '6px 12px' }}>
              4 件互动工具
            </span>
            <span className="pill mono" style={{ background: 'rgba(255,255,255,0.12)', borderColor: 'rgba(255,255,255,0.28)', color: '#fcfbf7', padding: '6px 12px' }}>
              通关 {doneSteps.size}/{ROADMAP_STEPS.length} 步
            </span>
            <span className="pill mono" style={{ background: 'rgba(255,255,255,0.12)', borderColor: 'rgba(255,255,255,0.28)', color: '#fcfbf7', padding: '6px 12px' }}>
              {GLOSSARY.length} 个大白话词条
            </span>
          </div>
        </div>
      </section>

      {/* Main Sub-Tabs */}
      <div className="sub-tabs" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <button type="button" className={`sub-tab-btn ${section === 'tools' ? 'active' : ''}`} onClick={() => setSection('tools')}>
          🧮 4 件互动工具
        </button>
        <button type="button" className={`sub-tab-btn ${section === 'roadmap' ? 'active' : ''}`} onClick={() => setSection('roadmap')}>
          🗺 新手 7 步通关路线 ({doneSteps.size}/{ROADMAP_STEPS.length})
        </button>
        <button type="button" className={`sub-tab-btn ${section === 'glossary' ? 'active' : ''}`} onClick={() => setSection('glossary')}>
          📖 {GLOSSARY.length} 词大白话词典
        </button>
      </div>

      {/* Sub-view 1: 4 Interactive Tools */}
      {section === 'tools' && (
        <section className="card">
          <div className="card-head compact">
            <div>
              <h2>小白互动理财工具箱</h2>
              <p className="card-sub">本地实时计算，零隐私泄露。风险自测已实时联动首页 A股 / 美股双温度计。</p>
            </div>
          </div>
          <div className="chip-row wrap" style={{ marginBottom: 16 }}>
            <button type="button" className={`chip-btn ${tool === 'dca' ? 'active' : ''}`} onClick={() => setTool('dca')}>
              📈 定投复利计算器
            </button>
            <button type="button" className={`chip-btn ${tool === 'risk' ? 'active' : ''}`} onClick={() => setTool('risk')}>
              🧭 1分钟风险配置自测
            </button>
            <button type="button" className={`chip-btn ${tool === 'fire' ? 'active' : ''}`} onClick={() => setTool('fire')}>
              🏖 通胀与退休测算
            </button>
            <button type="button" className={`chip-btn ${tool === 'scam' ? 'active' : ''}`} onClick={() => setTool('scam')}>
              🛡 防骗红线10条自检
            </button>
          </div>
          {tool === 'dca' && <DcaCalculator />}
          {tool === 'risk' && <RiskQuiz globalSnap={globalSnap} onJump={onJump} />}
          {tool === 'fire' && <FireCalculator />}
          {tool === 'scam' && <ScamChecklist />}
        </section>
      )}

      {/* Sub-view 2: 7-Step Beginner Roadmap */}
      {section === 'roadmap' && (
        <section className="card">
          <div className="card-head compact">
            <div>
              <h2>零基础新手 7 步通关路线</h2>
              <p className="card-sub">不用急着明天赚钱，按顺序把这 7 步打完勾，就能避开 90% 普通人的亏损大坑。</p>
            </div>
            <span className="pill ok-pill mono">已完成 {doneSteps.size} / {ROADMAP_STEPS.length}（{roadmapPct}%）</span>
          </div>
          <div className="progress-track" style={{ marginBottom: 16 }}>
            <div className="progress-fill" style={{ width: `${Math.max(2, roadmapPct)}%` }} />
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
                        <button type="button" className="link-btn" onClick={() => handleRoadmapJump(st.jumpTab!, st.id)}>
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
      )}

      {/* Sub-view 3: 32-Term Searchable Plain-Chinese Glossary */}
      {section === 'glossary' && (
        <section className="card">
          <div className="card-head compact">
            <div>
              <h2>金融大白话词典（{GLOSSARY.length} 个高频词）</h2>
              <p className="card-sub">在雪球、X、YouTube 或财报里看到不懂的术语，随时来这里一秒翻译成人话。</p>
            </div>
          </div>
          <div className="toolbar-line" style={{ marginBottom: 14 }}>
            <div className="chip-row wrap">
              {GLOSSARY_CATS.map((c) => (
                <button key={c} type="button" className={`chip-btn ${glossCat === c ? 'active' : ''}`} onClick={() => setGlossCat(c)}>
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
            {terms.length === 0 && (
              <div className="muted-sm" style={{ gridColumn: '1 / -1', textAlign: 'center', padding: 28 }}>
                没有找到匹配的词条，试试换个关键词。
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
