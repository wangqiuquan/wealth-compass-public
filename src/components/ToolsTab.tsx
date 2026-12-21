import React, { useMemo, useState } from 'react';
import type { GlobalSnapshot } from '../types';
import { ANTI_SCAM_CHECKLIST } from '../data/academy';
import { toneColor } from '../format';

interface Props {
  globalSnap: GlobalSnapshot;
}

type ToolKey = 'dca' | 'risk' | 'fire' | 'scam';

function DcaCalculator() {
  const [initWan, setInitWan] = useState(5);
  const [monthly, setMonthly] = useState(2000);
  const [years, setYears] = useState(15);
  const [rate, setRate] = useState(8);

  const calc = useMemo(() => {
    const r = rate / 100 / 12;
    const pts: { year: number; principal: number; total: number }[] = [];
    let bal = initWan * 10000;
    let principal = initWan * 10000;
    pts.push({ year: 0, principal, total: bal });
    for (let y = 1; y <= years; y++) {
      for (let m = 0; m < 12; m++) {
        bal = bal * (1 + r) + monthly;
        principal += monthly;
      }
      pts.push({ year: y, principal, total: bal });
    }
    const last = pts[pts.length - 1];
    return { pts, total: last.total, principal: last.principal, gain: last.total - last.principal };
  }, [initWan, monthly, years, rate]);

  const W = 620;
  const H = 220;
  const padL = 54;
  const padR = 16;
  const padT = 18;
  const padB = 28;
  const iW = W - padL - padR;
  const iH = H - padT - padB;
  const maxV = Math.max(10000, calc.total * 1.08);
  const xOf = (i: number) => padL + (i / Math.max(1, calc.pts.length - 1)) * iW;
  const yOf = (v: number) => padT + ((maxV - v) / maxV) * iH;
  const totalArea = `M ${padL} ${padT + iH} ` + calc.pts.map((p, i) => `L ${xOf(i).toFixed(1)} ${yOf(p.total).toFixed(1)}`).join(' ') + ` L ${xOf(calc.pts.length - 1).toFixed(1)} ${padT + iH} Z`;
  const prinArea = `M ${padL} ${padT + iH} ` + calc.pts.map((p, i) => `L ${xOf(i).toFixed(1)} ${yOf(p.principal).toFixed(1)}`).join(' ') + ` L ${xOf(calc.pts.length - 1).toFixed(1)} ${padT + iH} Z`;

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
          <span className="muted-sm">{years} 年后总资产</span>
          <strong className="mono big-teal">{(calc.total / 10000).toFixed(1)} 万</strong>
        </div>
        <div className="kpi-tile">
          <span className="muted-sm">累计投入本金</span>
          <strong className="mono">{(calc.principal / 10000).toFixed(1)} 万</strong>
        </div>
        <div className="kpi-tile">
          <span className="muted-sm">复利帮赚利润</span>
          <strong className="mono up">{(calc.gain / 10000).toFixed(1)} 万</strong>
        </div>
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} className="svg-chart" role="img" aria-label="定投复利增长曲线">
        {[0, 0.5, 1].map((t) => {
          const y = padT + (1 - t) * iH;
          return (
            <g key={t}>
              <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="#e2e8f0" />
              <text x={padL - 6} y={y + 3.5} textAnchor="end" fontSize="10" fill="#64748b">
                {((maxV * t) / 10000).toFixed(0)}万
              </text>
            </g>
          );
        })}
        <path d={totalArea} fill="rgba(15, 118, 110, 0.22)" stroke="#0f766e" strokeWidth="2" />
        <path d={prinArea} fill="rgba(100, 116, 139, 0.26)" stroke="#475569" strokeWidth="1.5" strokeDasharray="4 3" />
        <text x={padL} y={H - 8} fontSize="10" fill="#64748b">第0年</text>
        <text x={W - padR} y={H - 8} textAnchor="end" fontSize="10" fill="#64748b">第{years}年</text>
      </svg>
      <p className="muted-sm">深绿区域 = 总资产；灰色虚线 = 自己掏出的本金。注：年化 6%–9% 仅为历史宽基长期演示假设，非收益承诺。</p>
    </div>
  );
}

const QUESTIONS = [
  { q: '这笔钱你打算多久不碰？', opts: [{ t: '1 年内要用', s: 0 }, { t: '1–3 年', s: 1 }, { t: '3–5 年', s: 2 }, { t: '5 年以上', s: 3 }] },
  { q: '如果账面临时跌了 20%，你会？', opts: [{ t: '睡不着立刻割肉', s: 0 }, { t: '很焦虑想减仓', s: 1 }, { t: '有点难受但拿得住', s: 2 }, { t: '开心分批加仓', s: 3 }] },
  { q: '你存够 6 个月应急生活费了吗？', opts: [{ t: '还没有', s: 0 }, { t: '存了约一半', s: 1 }, { t: '刚好存够', s: 2 }, { t: '超过 1 年', s: 3 }] },
  { q: '你的本职收入稳定性如何？', opts: [{ t: '波动大/待业', s: 0 }, { t: '一般', s: 1 }, { t: '较稳定', s: 2 }, { t: '非常稳定', s: 3 }] },
  { q: '你的投资经验？', opts: [{ t: '纯小白刚了解', s: 0 }, { t: '买过余额宝/债基', s: 1 }, { t: '定投过指数基金', s: 2 }, { t: '经历过牛熊', s: 3 }] },
];

function RiskQuiz({ globalSnap }: { globalSnap: GlobalSnapshot }) {
  const [ans, setAns] = useState<number[]>([2, 2, 2, 2, 1]);
  const total = ans.reduce((a, b) => a + b, 0);
  const aTemp = globalSnap.thermometer.temperature;
  const usScore = globalSnap.us_sentiment.score;

  const profile =
    total <= 4
      ? { name: '稳健保守型', cash: 30, bond: 45, index: 20, growth: 5, note: '先把应急金和固收底仓夯实，少量尝试低波宽基定投。' }
      : total <= 9
      ? { name: '均衡长期型', cash: 15, bond: 25, index: 45, growth: 15, note: '最适合上班族的省心组合：宽基/红利打底 + 小比例全球科技或优质白马。' }
      : { name: '进取成长型', cash: 10, bond: 10, index: 50, growth: 30, note: '可承受较大波动，仍建议保留 50% 宽基核心仓位，单只成长股不超过 10%。' };

  return (
    <div className="tool-body">
      <div className="quiz-list">
        {QUESTIONS.map((item, qi) => (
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

      <div className="quiz-result">
        <div className="card-head compact">
          <div>
            <span className="muted-sm">自测结果（{total} / 15 分）</span>
            <h3>{profile.name}</h3>
          </div>
          <span className="pill" style={{ color: toneColor(globalSnap.thermometer.tone), borderColor: toneColor(globalSnap.thermometer.tone) }}>
            今日 A股 {aTemp.toFixed(0)}° · 美股 {usScore.toFixed(0)}
          </span>
        </div>

        <div className="alloc-bar">
          <div style={{ width: `${profile.cash}%`, background: '#94a3b8' }} title={`现金 ${profile.cash}%`} />
          <div style={{ width: `${profile.bond}%`, background: '#0284c7' }} title={`国债固收 ${profile.bond}%`} />
          <div style={{ width: `${profile.index}%`, background: '#0f766e' }} title={`宽基/红利 ${profile.index}%`} />
          <div style={{ width: `${profile.growth}%`, background: '#d97706' }} title={`白马/全球科技 ${profile.growth}%`} />
        </div>
        <div className="alloc-legend">
          <span><i style={{ background: '#94a3b8' }} />现金/货基 {profile.cash}%</span>
          <span><i style={{ background: '#0284c7' }} />国债/固收 {profile.bond}%</span>
          <span><i style={{ background: '#0f766e' }} />宽基/红利指数 {profile.index}%</span>
          <span><i style={{ background: '#d97706' }} />白马/科技成长 {profile.growth}%</span>
        </div>
        <p className="muted-sm" style={{ marginTop: 8 }}>
          {profile.note} 当前 A股温度 {aTemp.toFixed(1)}°（{globalSnap.thermometer.regime}）、美股恐慌贪婪 {usScore.toFixed(1)}（{globalSnap.us_sentiment.regime}），{aTemp < 45 ? '适合分批稳步布局、避免一把梭哈。' : '注意克制追高，留足安全垫。'}
        </p>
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
          <span className="muted-sm">今天的 100 万，{yearsToHold} 年后只值</span>
          <strong className="mono down">{futurePower.toFixed(1)} 万</strong>
        </div>
      </div>
      <p className="muted-sm">提示：现金长期躺活期会被通胀悄悄吃掉，这也是普通人需要学习「低成本宽基+债券资产配置」的核心原因。</p>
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
      <div className={`scam-banner ${hit === 0 ? 'safe' : hit <= 2 ? 'warn' : 'danger'}`}>
        {hit === 0
          ? '✓ 当前未触发红线。若确实符合你的风险承受力，再决定是否小额分批行动。'
          : `⚠ 警报：你已触发 ${hit} 条红线！强烈建议立即停手、先冷静 48 小时并多查权威信息。`}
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

export function ToolsTab({ globalSnap }: Props) {
  const [tool, setTool] = useState<ToolKey>('dca');
  return (
    <div className="stack">
      <section className="card">
        <div className="card-head compact">
          <div>
            <h2>小白互动理财工具箱</h2>
            <p className="card-sub">所有数字 100% 在你手机/电脑本地实时计算，绝不上传任何个人资产隐私。</p>
          </div>
        </div>
        <div className="chip-row wrap" style={{ marginBottom: 14 }}>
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
        {tool === 'risk' && <RiskQuiz globalSnap={globalSnap} />}
        {tool === 'fire' && <FireCalculator />}
        {tool === 'scam' && <ScamChecklist />}
      </section>
    </div>
  );
}
