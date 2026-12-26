import { Validation } from './Validation';
import { useFeed } from '../services/live';
import { Observation, quotes, type Quote } from './Observation';
import React, { useMemo, useRef, useState } from 'react';
import type { GlobalSnapshot, MasterStylePref, StockItem, StockStyle, WatchItem } from '../types';
import { chgClass, fmtNum, fmtPct, fmtYi, tempColor, toneColor } from '../format';
import { MASTER_STYLES, evaluateCuratedStockMasters, type MasterReport } from '../services/masters';
import { buildFinancialOneLiner } from '../services/analysis';

interface Props {
  globalSnap: GlobalSnapshot;
  favStocks: Set<string>;
  masterStyle: MasterStylePref;
  onChangeMasterStyle: (pref: MasterStylePref) => void;
  onToggleFavStock: (code: string) => void;
  onOpenChart?: (item: WatchItem) => void;
  onOpenProChart?: (item: WatchItem) => void;
  onOpenReport?: (item: WatchItem) => void;
}

type StyleFilter = 'all' | StockStyle;
type SortKey = 'ref_score' | 'val_pct' | 'ann_roe' | 'market_cap_yi' | 'change_1d';

const TAG_FILTERS = ['5年低估', '高ROE', '营收利润双增', '低负债稳健', '硬科技先锋', '港股独角兽', '我的收藏'] as const;

const STYLE_LABELS: Record<StockStyle, { short: string; full: string }> = {
  blue_chip: { short: '蓝筹', full: '稳健蓝筹' },
  white_horse: { short: '白马', full: '核心白马' },
  hard_tech: { short: '硬科技', full: 'A股硬科技' },
  hk_unicorn: { short: '独角兽', full: '港股独角兽' },
};

const FIN_GLOSSARY = [
  { k: '营收', v: '主营业务总收入' },
  { k: 'YoY', v: '同比去年增减（红涨绿跌）' },
  { k: 'ROE', v: '净资产回报率，>15% 较优' },
  { k: '毛利率', v: '定价权与产品壁垒' },
  { k: '净利率', v: '扣费后净留存比例' },
  { k: '负债率', v: '实体公司 <45% 较稳健' },
  { k: 'EPS', v: '每股摊薄净利润' },
];

const VALUE_PILLARS = [
  {
    num: '01',
    title: '买股票就是买公司的一小份股权',
    desc: '把自己当成这家公司的小股东——如果市场休市三年不报价，你愿不愿意靠它的利润和分红拿回报？',
  },
  {
    num: '02',
    title: '护城河：别人抢不走它的生意吗？',
    desc: '真正的好公司都有深壁垒：品牌定价权（茅台）、网络效应（腾讯/美团）、特许经营（长江电力）、技术与成本壁垒（宁德时代/北方华创）。',
  },
  {
    num: '03',
    title: '安全边际：再好的东西也别买太贵',
    desc: '好公司买在天价照样亏大钱。用五毛钱去买值一块钱的资产，那五毛的折扣就是防止犯大错的安全垫。',
  },
  {
    num: '04',
    title: '市场先生：情绪波动是你的朋友',
    desc: '市场每天情绪化地报价——冷清时甩卖，狂热时哄抢。配合温度计在偏冷时分批积累，在过热时克制贪婪。',
  },
];

const UNLISTED_UNICORNS = [
  {
    name: 'DeepSeek（深度求索）',
    area: '开源大模型 / AGI',
    why: '未上市私营企业，普通人无法直接买其股票。',
    proxy: '已上市观察：中际旭创、海光信息、金山办公、腾讯控股',
  },
  {
    name: '宇树科技（Unitree）',
    area: '人形与四足机器人',
    why: '未上市，但代表中国具身智能出海最高热度。',
    proxy: '已上市观察：汇川技术、美的集团、立讯精密、比亚迪',
  },
  {
    name: '字节跳动（ByteDance）',
    area: '全球内容社交与 AI',
    why: '全球估值最高未上市科技独角兽之一，无直接二级通道。',
    proxy: '已上市观察：腾讯控股、快手、阿里巴巴、美团',
  },
  {
    name: '大疆创新（DJI）',
    area: '全球无人机与影像',
    why: '未上市，全球消费级无人机绝对领先者。',
    proxy: '已上市观察：石头科技、福耀玻璃、小米集团、海康威视',
  },
  {
    name: '华为（Huawei）',
    area: '通信、芯片、智能汽车',
    why: '全员持股未上市，中国硬科技综合实力标杆。',
    proxy: '已上市观察：中芯国际、北方华创、中微公司、海光信息',
  },
  {
    name: '智谱 AI / 月之暗面',
    area: '国内头部大模型厂商',
    why: '一级市场估值高且未在主板上市，商业化波动较大。',
    proxy: '稳健分享 AI 红利，优先关注已有现金流的云与办公龙头',
  },
];

function pxSymbol(st: StockItem): string {
  return st.currency === 'HKD' ? 'HK$' : '¥';
}

function mcapText(st: StockItem): string {
  return `${fmtYi(st.market_cap_yi)}${st.currency === 'HKD' ? '港元' : ''}`;
}

function valuationPctOf(st: StockItem): number | null {
  if (st.pe_5y_pct !== null && st.pe_5y_pct !== undefined) return st.pe_5y_pct;
  if (st.pb_5y_pct != null) return st.pb_5y_pct;
  return null;
}

function PeOrPriceChannelChart({ stock }: { stock: StockItem }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const pePts = stock.val_series.filter((p) => p.pe !== null && p.pe > 0 && p.pe < 200);
  const usePe = pePts.length >= 2;
  const pts = usePe ? pePts : stock.val_series.filter((p) => p.px > 0);
  const bands = usePe ? stock.pe_bands : (stock.price_bands || { p20: 0, p50: 0, p80: 0 });
  const sym = pxSymbol(stock);

  const chart = useMemo(() => {
    if (pts.length < 2) return null;
    const W = 640;
    const H = 204;
    const padL = 48;
    const padR = 14;
    const padT = 16;
    const padB = 26;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;
    const seriesVals = pts.map((p) => (usePe ? (p.pe as number) : p.px));
    const bandVals = [bands.p20, bands.p50, bands.p80].filter((x) => x > 0);
    const minV = Math.max(0, Math.min(...seriesVals, ...bandVals) * 0.9);
    const maxV = Math.max(...seriesVals, ...bandVals) * 1.08;
    const span = Math.max(1, maxV - minV);
    const xOf = (i: number) => padL + (i / (pts.length - 1)) * innerW;
    const yOf = (v: number) => padT + ((maxV - v) / span) * innerH;
    const lineD = seriesVals.map((v, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(v).toFixed(1)}`).join(' ');
    const yTicks = [0, 0.33, 0.66, 1].map((t) => minV + t * span);
    const xTicks = [0, Math.floor(pts.length * 0.5), pts.length - 1];
    return { W, H, padL, padR, padT, innerW, innerH, xOf, yOf, lineD, yTicks, xTicks, seriesVals };
  }, [pts, bands.p20, bands.p50, bands.p80, usePe]);

  if (!chart) return <div className="muted-sm">暂无足够 5 年估值/股价数据</div>;
  const active = hoverIdx !== null ? pts[hoverIdx] : pts[pts.length - 1];
  const activeVal = hoverIdx !== null ? chart.seriesVals[hoverIdx] : chart.seriesVals[chart.seriesVals.length - 1];

  return (
    <div>
      <div className="chart-bar-meta">
        <div className="chart-readout mono">
          <span><strong>{active.d}</strong></span>
          {usePe ? (
            <>
              <span>PE <strong className="accent-ink">{fmtNum(active.pe, 2)}</strong></span>
              <span>股价 <strong>{sym}{fmtNum(active.px, 2)}</strong></span>
              <span>PB <strong>{fmtNum(active.pb, 2)}</strong></span>
            </>
          ) : (
            <>
              <span>股价 <strong className="accent-ink">{sym}{fmtNum(active.px, 2)}</strong></span>
              {stock.pe_ttm !== null && <span>PE <strong>{fmtNum(stock.pe_ttm, 1)}</strong></span>}
            </>
          )}
        </div>
        <div className="chart-legend mono">
          <span>20分位({usePe ? bands.p20 : `${sym}${bands.p20}`})</span>
          <span>中位({usePe ? bands.p50 : `${sym}${bands.p50}`})</span>
          <span>80分位({usePe ? bands.p80 : `${sym}${bands.p80}`})</span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${chart.W} ${chart.H}`}
        className="svg-chart"
        style={{ width: '100%', height: 'auto', display: 'block', cursor: 'crosshair' }}
        onMouseLeave={() => setHoverIdx(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((e.clientX - rect.left) / rect.width) * chart.W;
          const t = (relX - chart.padL) / chart.innerW;
          const idx = Math.max(0, Math.min(pts.length - 1, Math.round(t * (pts.length - 1))));
          setHoverIdx(idx);
        }}
        onTouchMove={(e) => {
          const touch = e.touches[0];
          if (!touch) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((touch.clientX - rect.left) / rect.width) * chart.W;
          const t = (relX - chart.padL) / chart.innerW;
          const idx = Math.max(0, Math.min(pts.length - 1, Math.round(t * (pts.length - 1))));
          setHoverIdx(idx);
        }}
      >
        {bands.p80 > bands.p20 && (
          <rect
            x={chart.padL}
            y={chart.yOf(bands.p80)}
            width={chart.innerW}
            height={Math.max(0, chart.yOf(bands.p20) - chart.yOf(bands.p80))}
            fill="#F4F1EA"
          />
        )}
        {chart.yTicks.map((v, i) => (
          <g key={i}>
            <line x1={chart.padL} y1={chart.yOf(v)} x2={chart.W - chart.padR} y2={chart.yOf(v)} stroke="#EAE5DC" strokeWidth="1" />
            <text x={chart.padL - 7} y={chart.yOf(v) + 3.5} textAnchor="end" fontSize="10" fill="#767168" fontFamily="ui-monospace, monospace">
              {v.toFixed(0)}
            </text>
          </g>
        ))}
        {bands.p80 > 0 && <line x1={chart.padL} y1={chart.yOf(bands.p80)} x2={chart.W - chart.padR} y2={chart.yOf(bands.p80)} stroke="#8C2D19" strokeDasharray="4 4" strokeWidth="1" />}
        {bands.p50 > 0 && <line x1={chart.padL} y1={chart.yOf(bands.p50)} x2={chart.W - chart.padR} y2={chart.yOf(bands.p50)} stroke="#9A9389" strokeDasharray="3 3" strokeWidth="1" />}
        {bands.p20 > 0 && <line x1={chart.padL} y1={chart.yOf(bands.p20)} x2={chart.W - chart.padR} y2={chart.yOf(bands.p20)} stroke="#1B6B4F" strokeDasharray="4 4" strokeWidth="1" />}
        <path d={chart.lineD} fill="none" stroke="#141413" strokeWidth="1.7" strokeLinejoin="round" />

        {chart.xTicks.map((idx) => (
          <text
            key={idx}
            x={chart.xOf(idx)}
            y={chart.H - 7}
            textAnchor={idx === 0 ? 'start' : idx === pts.length - 1 ? 'end' : 'middle'}
            fontSize="10"
            fill="#767168"
            fontFamily="ui-monospace, monospace"
          >
            {pts[idx].d.slice(0, 7)}
          </text>
        ))}

        {hoverIdx !== null && (
          <g>
            <line
              x1={chart.xOf(hoverIdx)}
              y1={chart.padT}
              x2={chart.xOf(hoverIdx)}
              y2={chart.padT + chart.innerH}
              stroke="#8C2D19"
              strokeWidth="1"
              strokeDasharray="2 2"
            />
            <circle cx={chart.xOf(hoverIdx)} cy={chart.yOf(activeVal)} r="3.8" fill="#8C2D19" stroke="#FAF8F4" strokeWidth="1.5" />
          </g>
        )}
      </svg>
    </div>
  );
}

function RevenueProfitBarChart({ stock }: { stock: StockItem }) {
  const periods = [...stock.financials].slice(0, 6).reverse();
  if (!periods.length) return <div className="muted-sm">暂无财报数据</div>;

  const hasLoss = periods.some((p) => (p.profit_yi ?? 0) < 0);
  const W = 640;
  const H = hasLoss ? 222 : 192;
  const padL = 50;
  const padR = 14;
  const padT = 18;
  const padB = hasLoss ? 44 : 34;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;
  const maxPos = Math.max(1, ...periods.map((p) => Math.max(p.revenue_yi || 0, Math.max(0, p.profit_yi || 0)))) * 1.15;
  const maxNeg = hasLoss ? Math.max(...periods.map((p) => Math.max(0, -(p.profit_yi || 0)))) * 1.25 : 0;
  const totalSpan = Math.max(1, maxPos + maxNeg);
  const yOf = (v: number) => padT + ((maxPos - v) / totalSpan) * innerH;
  const zeroY = yOf(0);
  const slotW = innerW / periods.length;
  const barW = Math.min(26, slotW * 0.34);

  const ticks = hasLoss
    ? [-maxNeg * 0.8, 0, maxPos * 0.5, maxPos]
    : [0, maxPos * 0.5, maxPos];

  return (
    <div>
      <div className="chart-bar-meta">
        <span className="muted-sm">单位：亿（报告期累计营业收入与归母净利润{hasLoss ? '，亏损向下青绿柱' : ''}）</span>
        <div className="chart-legend">
          <span><i className="leg-box" style={{ background: '#141413' }} />营业收入</span>
          <span><i className="leg-box" style={{ background: '#8C2D19' }} />归母净利润</span>
          {hasLoss && <span><i className="leg-box" style={{ background: '#1B6B4F' }} />亏损</span>}
        </div>
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} className="svg-chart" style={{ width: '100%', height: 'auto', display: 'block' }}>
        {ticks.map((val, i) => {
          const y = yOf(val);
          const isZero = Math.abs(val) < 1e-6;
          return (
            <g key={i}>
              <line
                x1={padL}
                y1={y}
                x2={W - padR}
                y2={y}
                stroke={isZero && hasLoss ? '#3A3835' : '#EAE5DC'}
                strokeWidth={isZero && hasLoss ? '1.2' : '1'}
              />
              <text x={padL - 7} y={y + 3.5} textAnchor="end" fontSize="10" fill="#767168" fontFamily="ui-monospace, monospace">
                {Math.abs(val) >= 10000 ? `${(val / 10000).toFixed(1)}万` : val.toFixed(0)}
              </text>
            </g>
          );
        })}

        {periods.map((p, i) => {
          const cx = padL + i * slotW + slotW / 2;
          const rev = p.revenue_yi || 0;
          const prof = p.profit_yi || 0;
          const revTop = yOf(Math.max(0, rev));
          const revH = Math.max(rev > 0 ? 2 : 0, Math.abs(zeroY - revTop));
          const isNegProf = prof < 0;
          const profEnd = yOf(prof);
          const profY = isNegProf ? zeroY : profEnd;
          const profH = Math.max(Math.abs(prof) > 0 ? 2 : 0, Math.abs(profEnd - zeroY));
          return (
            <g key={p.report_date}>
              <rect x={cx - barW - 2} y={revTop} width={barW} height={revH} fill="#141413" />
              <rect x={cx + 2} y={profY} width={barW} height={profH} fill={isNegProf ? '#1B6B4F' : '#8C2D19'} />
              {isNegProf && (
                <text
                  x={cx + 2 + barW / 2}
                  y={Math.min(H - 28, zeroY + profH + 11)}
                  textAnchor="middle"
                  fontSize="9"
                  fontWeight="600"
                  className="loss-bar-label"
                  fill="#1B6B4F"
                  fontFamily="ui-monospace, monospace"
                >
                  亏{Math.abs(prof) >= 100 ? Math.abs(prof).toFixed(0) : Math.abs(prof).toFixed(1)}亿
                </text>
              )}
              <text x={cx} y={H - 15} textAnchor="middle" fontSize="10" fill="#3A3835" fontFamily="ui-monospace, monospace">
                {p.period.replace('20', "'")}
              </text>
              {p.profit_yoy !== null && (
                <text x={cx} y={H - 2} textAnchor="middle" fontSize="9.5" fontWeight="600" fill={p.profit_yoy >= 0 ? '#B83227' : '#1B6B4F'} fontFamily="ui-monospace, monospace">
                  利{p.profit_yoy >= 0 ? '+' : ''}{(p.profit_yoy * 100).toFixed(0)}%
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function CompaniesTab({ globalSnap, favStocks, masterStyle, onChangeMasterStyle, onToggleFavStock, onOpenChart, onOpenProChart, onOpenReport }: Props) {
  const stocks = globalSnap.stocks;
  const th = globalSnap.thermometer;
  const masterMap = useMemo(() => {
    const m = new Map<string, MasterReport>();
    for (const s of stocks) {
      m.set(s.code, evaluateCuratedStockMasters(s, globalSnap, masterStyle));
    }
    return m;
  }, [stocks, globalSnap, masterStyle]);
  const [styleFilter, setStyleFilter] = useState<StyleFilter>('all');
  const [sector, setSector] = useState<string>('全部行业');
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('ref_score');
  const [selectedCode, setSelectedCode] = useState<string | null>(() => stocks[0]?.code ?? null);
  const [guideOpen, setGuideOpen] = useState(true);
  const detailRef = useRef<HTMLDivElement | null>(null);

  const counts = useMemo(() => {
    const c: Record<StyleFilter, number> = { all: stocks.length, blue_chip: 0, white_horse: 0, hard_tech: 0, hk_unicorn: 0 };
    stocks.forEach((s) => {
      c[s.style] = (c[s.style] || 0) + 1;
    });
    return c;
  }, [stocks]);

  const sectors = useMemo(() => {
    const s = new Set<string>();
    stocks.forEach((st) => s.add(st.sector));
    return ['全部行业', ...Array.from(s)];
  }, [stocks]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = stocks.filter((st) => {
      if (styleFilter !== 'all' && st.style !== styleFilter) return false;
      if (sector !== '全部行业' && st.sector !== sector) return false;
      if (tagFilter === '我的收藏' && !favStocks.has(st.code)) return false;
      if (tagFilter && tagFilter !== '我的收藏' && !st.tags.includes(tagFilter)) return false;
      if (q && !`${st.name} ${st.code} ${st.sector} ${st.one_liner || ''} ${st.moat || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const asc = sortKey === 'val_pct';
    const val = (st: StockItem) => {
      if (sortKey === 'val_pct') {
        const x = valuationPctOf(st);
        return x === null ? 9999 : x;
      }
      const x = st[sortKey];
      if (x === null || x === undefined || !Number.isFinite(x)) return -9999;
      return x;
    };
    list.sort((a, b) => (asc ? val(a) - val(b) : val(b) - val(a)));
    return list;
  }, [stocks, styleFilter, sector, tagFilter, query, sortKey, favStocks]);

  const selected = useMemo(
    () => filtered.find((s) => s.code === selectedCode) ?? filtered[0] ?? null,
    [selectedCode, filtered],
  );

  const id=selected ? selected.code+'.'+selected.exch : '';
  const [ticker,setTicker]=useState<(Quote & {id:string})|null>(null);
  const [failedId,setFailedId]=useState('');
  useFeed('company/'+id,5,!!id,async current=>{
    if(!id)return;
    try{
      const q=(await quotes([{id}]))[id];
      if(!current())return;
      if(!q)throw Error();
      setTicker(old=>old?.id===id && old.stamp>q.stamp ? old : {...q,id});
      setFailedId('');
    }catch{if(current())setFailedId(id);return false;}
  },false);
  const live=selected && ticker?.id===id && ticker.stamp.slice(0,8)>=selected.date.replace(/-/g,'')?ticker:null;
  const initial=selected ? masterMap.get(selected.code) : undefined;
  const currentReport=useMemo(()=>{
    if(!selected || !live || !initial || selected.stale || selected.price<=0 || selected.price===live.price)return initial;
    const multiple=live.price/selected.price;
    const field=selected.pe_5y_pct!=null?'pe':'pb';
    const value=field==='pe'?selected.pe_ttm:selected.pb_mrq;
    const prior=field==='pe'?selected.pe_5y_pct:selected.pb_5y_pct;
    const series=selected.val_series.map(v=>v[field]).filter((v):v is number=>v!=null && v>0);
    if(value==null || value<=0 || prior==null || series.length<20)return initial;
    // Only apply the change in the sampled distribution to the full-history percentile.
    const count=(v:number)=>series.filter(x=>x<v).length;
    const rank=Math.min(1,Math.max(0,prior+(count(value*multiple)-count(value))/series.length));
    return evaluateCuratedStockMasters({...selected,price:live.price,
      [field==='pe'?'pe_5y_pct':'pb_5y_pct']:rank},globalSnap,masterStyle);
  },[selected,live,initial,globalSnap,masterStyle]);

  const onSelect = (code: string) => {
    setSelectedCode(code);
    if (window.innerWidth <= 900 && detailRef.current) {
      setTimeout(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
    }
  };

  const hasPeHistory = selected ? selected.val_series.filter((p) => p.pe !== null && p.pe > 0 && p.pe < 200).length >= 2 : false;
  const diag = selected?.plain_diagnosis;

  return (
    <div className="editorial-flow">
      {/* Typographic Broadsheet Header */}
      <section className="page-header-ledger">
        <div className="page-header-top">
          <div>
            <span className="eyebrow accent-ink">EQUITY RESEARCH · {stocks.length} 家企业档案</span>
            <h1 className="page-title">公司与价值</h1>
            <p className="page-deck">
              稳健蓝筹 {counts.blue_chip} / 核心白马 {counts.white_horse} / A股硬科技 {counts.hard_tech} / 港股独角兽 {counts.hk_unicorn}。按行业阅读基本面、估值通道与财报，缺失项目单独标注。
            </p>
          </div>
          <button
            type="button"
            className="btn-soft"
            onClick={() => {
              setGuideOpen(true);
              document.getElementById('sec-value-guide')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
          >
            价值原则与独角兽清单 ↓
          </button>
        </div>
      </section>

      <Observation
        style={masterStyle}
        onOpenChart={onOpenChart}
        onOpenProChart={onOpenProChart}
        archiveCodes={new Set(stocks.map((s) => s.code))}
        onSelectArchiveStock={(code) => {
          const found = stocks.find((s) => s.code === code);
          if (found) {
            setSelectedCode(found.code);
            requestAnimationFrame(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
          }
        }}
      />
      <Validation />
      {/* Filter Ledger */}
      <section className="filter-ledger">
        <div className="filter-bar-clean">
          <div className="text-tabs">
            {([
              ['all', `全部 ${counts.all}`],
              ['blue_chip', `稳健蓝筹 ${counts.blue_chip}`],
              ['white_horse', `核心白马 ${counts.white_horse}`],
              ['hard_tech', `硬科技 ${counts.hard_tech}`],
              ['hk_unicorn', `港股独角兽 ${counts.hk_unicorn}`],
            ] as const).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                className={`text-tab ${styleFilter === k ? 'active' : ''}`}
                onClick={() => setStyleFilter(k)}
              >
                {lbl}
              </button>
            ))}
          </div>
          <div className="filter-controls-inline">
            <input
              type="search"
              className="input search-sm"
              placeholder="搜索公司 / 代码 / 业务…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <select className="input" value={sector} onChange={(e) => setSector(e.target.value)} aria-label="行业筛选">
              {sectors.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <select className="input" value={sortKey} onChange={(e) => setSortKey(e.target.value as SortKey)} aria-label="排序方式">
              <option value="ref_score">参考分 高 → 低</option>
              <option value="val_pct">5年位置 低 → 高</option>
              <option value="ann_roe">ROE 高 → 低</option>
              <option value="market_cap_yi">市值 高 → 低</option>
              <option value="change_1d">日涨跌 高 → 低</option>
            </select>
          </div>
        </div>

        <div className="filter-row">
          <span className="filter-label">筛选</span>
          <div className="text-tabs">
            {TAG_FILTERS.map((t) => (
              <button
                key={t}
                type="button"
                className={`text-tab ${tagFilter === t ? 'active' : ''}`}
                onClick={() => setTagFilter(tagFilter === t ? null : t)}
              >
                {t === '我的收藏' ? `收藏 (${favStocks.size})` : t}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Master-Detail Institutional Research Sheet */}
      <div className="research-split">
        <aside className="research-list">
          <div className="research-list-head mono">
            <span>共 {filtered.length} 家</span>
            <span className="muted-sm">选择查看报告</span>
          </div>
          <div className="research-list-scroll">
            {filtered.map((st) => {
              const latestFin = st.financials[0];
              const isSel = selected?.code === st.code;
              const isFav = favStocks.has(st.code);
              const valP = valuationPctOf(st);
              const pDisp = valP !== null ? valP * 100 : null;
              return (
                <button
                  key={`${st.exch}.${st.code}`}
                  type="button"
                  className={`r-row ${isSel ? 'active' : ''}`}
                  onClick={() => onSelect(st.code)}
                >
                  <div className="r-row-top">
                    <span className="r-name">
                      <strong>{st.name}</strong>
                      <small className="mono muted-sm">{st.code}</small>
                      {isFav && <span className="accent-ink"> *</span>}
                    </span>
                    <span className="mono r-px">{pxSymbol(st)}{st.price.toFixed(2)}</span>
                  </div>
                  <div className="r-row-sub mono">
                    <span>{STYLE_LABELS[st.style].short}</span>
                    <span className={chgClass(st.change_1d)}>{fmtPct(st.change_1d, 2, true)}</span>
                    <span style={{ color: tempColor(pDisp) }}>
                      {st.pe_5y_pct !== null ? 'PE位' : 'PB位'}{pDisp !== null ? `${pDisp.toFixed(0)}%` : '—'}
                    </span>
                    <span>ROE {fmtPct(st.ann_roe, 0)}</span>
                    <span className={chgClass(latestFin?.profit_yoy)}>利{fmtPct(latestFin?.profit_yoy, 0, true)}</span>
                    {masterMap.get(st.code) && (
                      <span className={`verdict-micro tone-${masterMap.get(st.code)!.verdictTone}`}>
                        大师{masterMap.get(st.code)!.compositeScore}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
            {filtered.length === 0 && (
              <div className="empty-box" style={{ padding: 24 }}>没有符合条件的公司</div>
            )}
          </div>
        </aside>

        <div ref={detailRef} className="research-sheet">
          {selected ? (
            <div className="sheet-flow">
              <header className="sheet-head">
                <div>
                  <div className="story-eyebrow-row">
                    <span className="accent-ink">{STYLE_LABELS[selected.style].full}</span>
                    <span className="sep">/</span>
                    <span>{selected.sector}</span>
                    <span className="sep">/</span>
                    <span className="mono">{selected.exch}.{selected.code}</span>
                  </div>
                  <h2 className="sheet-title">{selected.name}{selected.stale?' · 沿用旧档案':''}</h2>
                  <div className="sheet-tags">
                    {selected.tags.map((tg) => (
                      <span key={tg} className="plain-tag">{tg}</span>
                    ))}
                  </div>
                </div>
                <div className="sheet-price-col">
                  <div className="sheet-price mono">{pxSymbol(selected)}{(live?.price??selected.price).toFixed(2)}</div>
                  <div className={`mono sheet-chg ${chgClass(live?.change??selected.change_1d)}`}>
                    {fmtPct(live?.change??selected.change_1d, 2, true)} · {live?live.stamp.replace(/^(....)(..)(..)(..)(..)(..)$/, '$1-$2-$3 $4:$5:$6'):'快照 '+selected.date}
                    {failedId===id?' · 更新失败':''}
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    {onOpenReport && (
                      <button
                        type="button"
                        className="btn-ink"
                        onClick={() =>
                          onOpenReport({
                            code: selected.code,
                            name: selected.name,
                            secid: selected.exch === 'HK'
                              ? `116.${selected.code}`
                              : `${selected.exch === 'SH' ? '1' : '0'}.${selected.code}`,
                            exch: selected.exch === 'SH' ? 'SH' : 'SZ',
                            isEtf: false,
                          })
                        }
                      >
                        财报深度讲读 →
                      </button>
                    )}
                    {(selected.exch === 'SH' || selected.exch === 'SZ') && onOpenChart && (
                      <button
                        type="button"
                        className={onOpenReport ? 'btn-soft' : 'btn-ink'}
                        onClick={() =>
                          onOpenChart({
                            code: selected.code,
                            name: selected.name,
                            secid: `${selected.exch === 'SH' ? '1' : '0'}.${selected.code}`,
                            exch: selected.exch as 'SH' | 'SZ',
                            isEtf: false,
                          })
                        }
                      >
                        打开 K 线看盘 →
                      </button>
                    )}
                    {(selected.exch === 'SH' || selected.exch === 'SZ') && onOpenProChart && (
                      <button
                        type="button"
                        className="btn-soft"
                        onClick={() =>
                          onOpenProChart({
                            code: selected.code,
                            name: selected.name,
                            secid: `${selected.exch === 'SH' ? '1' : '0'}.${selected.code}`,
                            exch: selected.exch as 'SH' | 'SZ',
                            isEtf: false,
                          })
                        }
                      >
                        专业看盘 →
                      </button>
                    )}
                    <button
                      type="button"
                      className={`btn-soft ${favStocks.has(selected.code) ? 'is-ok' : ''}`}
                      onClick={() => onToggleFavStock(selected.code)}
                    >
                      {favStocks.has(selected.code) ? '已收藏' : '加入收藏'}
                    </button>
                  </div>
                </div>
              </header>

              {(selected.one_liner || selected.moat) && (
                <div className="sheet-thesis">
                  {selected.one_liner && (
                    <p><strong>一句话看懂：</strong>{selected.one_liner}</p>
                  )}
                  {selected.moat && (
                    <p><strong>核心护城河：</strong>{selected.moat}</p>
                  )}
                </div>
              )}

              {(() => {
                const latestFin = selected.financials[0];
                const ncoToProfit = latestFin?.ocf_to_profit != null && Number.isFinite(latestFin.ocf_to_profit)
                  ? latestFin.ocf_to_profit
                  : latestFin?.ocf_yi != null && latestFin?.profit_yi != null && latestFin.profit_yi > 0
                    ? latestFin.ocf_yi / latestFin.profit_yi
                    : null;
                const deductRatio = latestFin?.deduct_profit_yi != null && latestFin?.profit_yi != null && latestFin.profit_yi > 0
                  ? latestFin.deduct_profit_yi / latestFin.profit_yi
                  : null;
                const fl = buildFinancialOneLiner({
                  financials: selected.financials,
                  annRoe: selected.ann_roe,
                  ncoToProfit,
                  deductRatio,
                  isFinancial: /银行|保险|证券|金融/.test(selected.sector || ''),
                });
                if (!fl) return null;
                return (
                  <div className={`fin-oneliner-box tone-${fl.tone}`}>
                    <div className="fin-oneliner-head">
                      <div className="fin-oneliner-title">
                        <span className="fin-oneliner-badge">一句话看懂财报</span>
                        <span className="mono muted-sm">{fl.periodLabel}</span>
                      </div>
                      {fl.tags.length > 0 && (
                        <div className="fin-oneliner-tags">
                          {fl.tags.map((tg) => (
                            <span key={tg.text} className={`fin-tag tone-${tg.tone}`}>{tg.text}</span>
                          ))}
                        </div>
                      )}
                    </div>
                    <p className="fin-oneliner-text">{fl.sentence}</p>
                  </div>
                );
              })()}

              {selected && currentReport && (() => {
                const mr = currentReport;
                return (
                  <section className="sheet-section curated-masters-strip">
                    <div className="sheet-sec-head masters-head-row">
                      <div>
                        <h3>圆桌初诊 · {mr.compositeScore}</h3>
                        <span className="muted-sm">{mr!==initial?'根据最新报价和历史样本估算分位变化，盈利和净资产暂按原值。':'基于 '+selected.date+' 档案。'}11 组大师视角定量代理推演（护城河与管理层等定性维度仍需人工核实）。</span>
                      </div>
                      <div className="style-switch-group">
                        {MASTER_STYLES.map((st) => (
                          <button
                            key={st.key}
                            type="button"
                            className={`style-switch-btn ${masterStyle === st.key ? 'active' : ''}`}
                            onClick={() => onChangeMasterStyle(st.key)}
                          >
                            {st.short}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="curated-masters-grid">
                      {mr.verdicts.map((v) => (
                        <div key={v.id} className="curated-master-pill">
                          <div className="diag-top">
                            <strong>{v.name}</strong>
                            <span className={`verdict-pill mini tone-${v.tone}`}>{v.badge} {v.score}</span>
                          </div>
                          <span className="muted-sm">{v.signals.join(' · ')} — {v.comment}</span>
                        </div>
                      ))}
                    </div>
                    <p className="sheet-verdict">
                      <strong>初诊依据 · </strong>{mr.actionPlan}
                    </p>
                  </section>
                );
              })()}

              {diag && (
                <section className="sheet-section">
                  <div className="sheet-sec-head">
                    <h3>四维白话体检 · {selected.date} 快照</h3>
                    <span className="muted-sm">仅供参考，不构成投资建议</span>
                  </div>
                  <div className="diag-ledger-4">
                    {[
                      ['贵不贵', diag.valuation_badge, diag.valuation_tone, diag.valuation_text],
                      ['赚不赚钱', diag.profit_badge, diag.profit_tone, diag.profit_text],
                      ['增不增长', diag.growth_badge, diag.growth_tone, diag.growth_text],
                      ['稳不稳', diag.safety_badge, diag.safety_tone, diag.safety_text],
                    ].map(([q, b, t, txt]) => (
                      <div key={q} className="diag-ledger-cell">
                        <div className="diag-top">
                          <strong>{q}</strong>
                          <span className={`signal-tag tone-${t}`}>{b}</span>
                        </div>
                        <p>{txt}</p>
                      </div>
                    ))}
                  </div>
                  <p className="sheet-verdict">
                    <strong>客观观察：</strong>{diag.action_hint || initial?.actionPlan}
                  </p>
                </section>
              )}

              <section className="kpi-ledger-6">
                <div>
                  <span>总市值</span>
                  <strong className="mono">{mcapText(selected)}</strong>
                </div>
                <div>
                  <span>{selected.pe_5y_pct !== null ? 'PE (5Y分位)' : '当前 PE'}</span>
                  <strong className="mono">
                    {fmtNum(selected.pe_ttm, 1)}
                    {selected.pe_5y_pct !== null && (
                      <small style={{ color: tempColor(selected.pe_5y_pct * 100) }}> ({(selected.pe_5y_pct * 100).toFixed(0)}%)</small>
                    )}
                  </strong>
                </div>
                <div>
                  <span>{selected.pb_5y_pct !== null ? 'PB (5Y分位)' : '5年价位'}</span>
                  <strong className="mono">
                    {selected.pb_5y_pct !== null ? (
                      <>
                        {fmtNum(selected.pb_mrq, 2)}
                        <small style={{ color: tempColor(selected.pb_5y_pct * 100) }}> ({(selected.pb_5y_pct * 100).toFixed(0)}%)</small>
                      </>
                    ) : selected.price_5y_pct !== null && selected.price_5y_pct !== undefined ? (
                      <span style={{ color: tempColor(selected.price_5y_pct * 100) }}>{(selected.price_5y_pct * 100).toFixed(0)}%</span>
                    ) : '—'}
                  </strong>
                </div>
                <div>
                  <span>{selected.pb_5y_pct !== null ? '5年价位' : 'PB-MRQ'}</span>
                  <strong className="mono">
                    {selected.pb_5y_pct !== null ? (
                      selected.price_5y_pct !== null && selected.price_5y_pct !== undefined ? (
                        <span style={{ color: tempColor(selected.price_5y_pct * 100) }}>{(selected.price_5y_pct * 100).toFixed(0)}%</span>
                      ) : fmtPct(selected.financials[0]?.debt_ratio, 1)
                    ) : fmtNum(selected.pb_mrq, 2)}
                  </strong>
                </div>
                <div>
                  <span>年化 ROE</span>
                  <strong className="mono">{fmtPct(selected.ann_roe, 1)}</strong>
                </div>
                <div>
                  <span>参考综合分</span>
                  <strong className="mono accent-ink">{selected.ref_score.toFixed(1)}</strong>
                </div>
              </section>

              <section className="sheet-section">
                <div className="sheet-sec-head">
                  <h3>{hasPeHistory ? '5 年 PE-TTM 估值通道' : `5 年股价位置通道（${pxSymbol(selected)}）`}</h3>
                  <span className="muted-sm">灰带为 20–80 分位区间</span>
                </div>
                <PeOrPriceChannelChart stock={selected} />
              </section>

              <section className="sheet-section">
                <div className="sheet-sec-head">
                  <h3>近 6 期营业收入与归母净利润</h3>
                  <span className="muted-sm">黑柱为营收 · 朱红柱为净利</span>
                </div>
                <RevenueProfitBarChart stock={selected} />
              </section>

              <section className="sheet-section">
                <div className="sheet-sec-head">
                  <h3>近 8 期核心财报明细</h3>
                  <span className="muted-sm">东方财富 F10（{selected.exch === 'HK' ? '港股' : 'A股'}口径）</span>
                </div>
                <div className="fin-glossary-line">
                  {FIN_GLOSSARY.map((it) => (
                    <span key={it.k}><strong>{it.k}：</strong>{it.v}</span>
                  ))}
                </div>
                <div className="table-scroll">
                  <table className="data-table compact">
                    <thead>
                      <tr>
                        <th>报告期</th>
                        <th className="num">营收(亿)</th>
                        <th className="num">营收YoY</th>
                        <th className="num">净利(亿)</th>
                        <th className="num">净利YoY</th>
                        <th className="num">ROE</th>
                        <th className="num">毛利率</th>
                        <th className="num">净利率</th>
                        <th className="num">负债率</th>
                        <th className="num">EPS</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selected.financials.map((f) => (
                        <tr key={f.report_date}>
                          <td className="mono"><strong>{f.period}</strong></td>
                          <td className="num mono">{fmtNum(f.revenue_yi, 1)}</td>
                          <td className={`num mono ${chgClass(f.revenue_yoy)}`}>{fmtPct(f.revenue_yoy, 1, true)}</td>
                          <td className="num mono">{fmtNum(f.profit_yi, 1)}</td>
                          <td className={`num mono ${chgClass(f.profit_yoy)}`}>{fmtPct(f.profit_yoy, 1, true)}</td>
                          <td className="num mono">{fmtPct(f.roe, 1)}</td>
                          <td className="num mono">{fmtPct(f.gross_margin, 1)}</td>
                          <td className="num mono">{fmtPct(f.net_margin, 1)}</td>
                          <td className="num mono">{fmtPct(f.debt_ratio, 1)}</td>
                          <td className="num mono">{fmtNum(f.eps, 2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          ) : (
            <div className="empty-box">请从左侧选择一家公司查看档案</div>
          )}
        </div>
      </div>

      {/* Collapsible Value Investing Guide & Unlisted Unicorns */}
      <section id="sec-value-guide" className="editorial-section">
        <div className="section-head">
          <div>
            <span className="eyebrow">VALUE INVESTING PRINCIPLES</span>
            <h2 className="section-title">价值投资四大原则与未上市独角兽观察</h2>
          </div>
          <button type="button" className="btn-soft" onClick={() => setGuideOpen((v) => !v)}>
            {guideOpen ? '收起 −' : '展开 +'}
          </button>
        </div>

        {guideOpen && (
          <div className="guide-flow">
            <p className="guide-lead">
              价值投资最核心的一句话：<strong>用合理或便宜的价格，买真正持续赚钱的好公司。</strong>
              <span className="muted-sm"> （当前 A 股温度 <span className="mono" style={{ color: toneColor(th.tone) }}>{th.temperature.toFixed(1)}° {th.regime}</span>）</span>
            </p>

            <div className="principles-ledger-4">
              {VALUE_PILLARS.map((p) => (
                <div key={p.num} className="principle-col">
                  <span className="index-num mono">{p.num}</span>
                  <h3>{p.title}</h3>
                  <p>{p.desc}</p>
                </div>
              ))}
            </div>

            <div className="traps-note">
              <strong>两大常见误区：</strong>
              <span>① 价值陷阱：只看 PE 低就买，忽视企业盈利长期萎缩。</span>
              <span>② 成长幻觉：故事动听但估值透支多年增长，缺乏安全边际。</span>
            </div>

            <div className="unicorns-block">
              <h3 className="ledger-subhead">未上市顶级独角兽观察清单</h3>
              <p className="section-sub">普通投资者无法直接买入未上市企业，可跟踪以下已上市代表公司：</p>
              <div className="unicorns-ledger-grid">
                {UNLISTED_UNICORNS.map((u) => (
                  <div key={u.name} className="unicorn-cell">
                    <div className="unicorn-top">
                      <strong>{u.name}</strong>
                      <span className="muted-sm">{u.area}</span>
                    </div>
                    <p className="muted-sm">{u.why}</p>
                    <p className="unicorn-proxy">{u.proxy}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
