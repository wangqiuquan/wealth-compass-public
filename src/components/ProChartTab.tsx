import { acceptsQuote, analysisStamp, hasOverlapDrift, mergeBars, preciseDaily, quoteDay, quoteStatus, useAutoRefresh, useFeed } from '../services/live';
import { useDrawings } from './useDrawings'
import { heikinAshi, registerProOverlays } from '../services/proOverlays'
import { ProIndicators, readSettings, settingsKey, type Settings } from './ProIndicators'
import type { OverlayMode, CandleType } from 'klinecharts'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  init,
  dispose,
  registerIndicator,
  type Chart,
  type KLineData,
  type Period,
  type DeepPartial,
  type Styles,
} from 'klinecharts';
import type { GlobalSnapshot, MasterStylePref, SavedDrawing, SmcPrefs, StockCashflowRow, StockDividendRow, StockFinancial, WatchItem } from '../types';
import { chgClass, fmtPct } from '../format';
import {
  fetchFullKline,
  fetchKline,
  fetchLiveQuote,
  fetchStockCashflow,
  fetchStockDividends,
  fetchStockFinancials,
  fetchZzshareValuationHistory,
  searchAShareAndEtf,
  type KlineBar,
  type LiveQuote,
  type SearchCandidate,
  type ValuationPoint,
} from '../services/eastmoney';
import {
  buildEtfMetrics,
  buildLiveStockAnalysis,
  buildTechnicalDiagnosis,
  matchIndexForEtf,
} from '../services/analysis';
import {
  MASTER_STYLES,
  buildDeepHealth,
  evaluateCostBasis,
  evaluateEtfMasters,
  evaluateStockMasters,
  type DeepHealthReport,
} from '../services/masters';
import { computeSmc, type SmcBar, type SmcOutput } from '../services/smc';

interface Props {
  globalSnap: GlobalSnapshot | null;
  initialTarget: WatchItem | null;
  watchlist: WatchItem[];
  darkMode: boolean;
  drawingsBySecid: Record<string, SavedDrawing[]>;
  costLines: Record<string, number>;
  smcConfig: SmcPrefs;
  masterStyle: MasterStylePref;
  onToggleDark: () => void;
  onToggleWatch: (item: WatchItem) => void;
  onSaveDrawings: (secid: string, drawings: SavedDrawing[]) => void;
  onSetCostLine: (secid: string, price: number | null) => void;
  onUpdateSmcConfig: (next: SmcPrefs) => void;
  onChangeMasterStyle: (pref: MasterStylePref) => void;
  onOpenSimpleChart: (item: WatchItem) => void;
  onToast: (msg: string) => void;
}

type LayoutMode = 1 | 2 | 4;
type ProTf = '5' | '15' | '60' | '101' | '102' | '103';
type LegendMode = 'always' | 'follow_cross' | 'none';

const LEGEND_KEY = 'mingjing.pro.legend.v1';
const LEGEND_CYCLE: LegendMode[] = ['always', 'follow_cross', 'none'];
const LEGEND_LABEL: Record<LegendMode, string> = {
  always: '文字:开',
  follow_cross: '文字:光标',
  none: '文字:隐',
};

function readLegendMode(): LegendMode {
  try {
    const raw = localStorage.getItem(LEGEND_KEY);
    if (raw === 'always' || raw === 'follow_cross' || raw === 'none') return raw;
  } catch {}
  return typeof window !== 'undefined' && window.innerWidth <= 768 ? 'follow_cross' : 'always';
}

interface PaneState {
  id: string;
  target: WatchItem;
  tf: ProTf;
  fqt: 0 | 1 | 2;
  mainInds: string[];
  subInds: string[];
  fullHistory?: boolean;
}

interface BarsMeta {
  first: string;
  last: string;
  count: number;
  isFull: boolean;
}

interface ReplayTrade {
  idx: number;
  date: string;
  side: 'buy' | 'sell';
  price: number;
  shares: number;
  amount: number;
  fee: number;
  pnl?: number;
  fraction?: 1 | 0.5;
  entryIdx?: number;
  entryPrice?: number;
  pnlPct?: number;
}

interface ReplaySimState {
  cash: number;
  shares: number;
  avgCost: number;
  openEntryIdx: number | null;
  benchStartPrice: number | null;
  benchStartIdx: number;
  peakEquity: number;
  maxDrawdown: number;
  rounds: number;
  wins: number;
  trades: ReplayTrade[];
}

interface ReplaySimOverlay {
  trades: ReplayTrade[];
  shares: number;
  avgCost: number;
  curIdx: number;
}

const REPLAY_INIT_CASH = 100000;
const REPLAY_FEE_RATE = 0.0003;

function makeEmptySim(startIdx: number, startPrice: number | null): ReplaySimState {
  const validStart = startPrice !== null && Number.isFinite(startPrice) && startPrice > 0 ? startPrice : null;
  return {
    cash: REPLAY_INIT_CASH,
    shares: 0,
    avgCost: 0,
    openEntryIdx: null,
    benchStartPrice: validStart,
    benchStartIdx: startIdx,
    peakEquity: REPLAY_INIT_CASH,
    maxDrawdown: 0,
    rounds: 0,
    wins: 0,
    trades: [],
  };
}

function isDailyOrAbove(tf: ProTf): tf is '101' | '102' | '103' {
  return tf === '101' || tf === '102' || tf === '103';
}

function fmtMoney(v: number): string {
  return `¥${v.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const PRO_TFS: { key: ProTf; label: string; period: Period; limit: number }[] = [
  { key: '5', label: '5分', period: { type: 'minute', span: 5 }, limit: 240 },
  { key: '15', label: '15分', period: { type: 'minute', span: 15 }, limit: 240 },
  { key: '60', label: '60分', period: { type: 'minute', span: 60 }, limit: 240 },
  { key: '101', label: '日K', period: { type: 'day', span: 1 }, limit: 420 },
  { key: '102', label: '周K', period: { type: 'week', span: 1 }, limit: 260 },
  { key: '103', label: '月K', period: { type: 'month', span: 1 }, limit: 180 },
];

const MAIN_INDICATORS = ['MA', 'EMA', 'BOLL', 'SAR', 'BBI'];
const SUB_INDICATORS = ['VOL', 'MACD', 'RSI', 'KDJ', 'WR', 'OBV', 'CCI', 'DMI', 'MTM'];

const DRAW_TOOLS: { key: string; label: string; title: string }[] = [
  { key: 'cursor', label: '指针', title: '浏览/十字光标' },
  { key: 'longPosition', label: '多头', title: '多头仓位' },
  { key: 'shortPosition', label: '空头', title: '空头仓位' },
  { key: 'measure', label: '测量', title: '区间测量 · Shift + 拖拽' },
  { key: 'noteText', label: '文字', title: '文字标注 · 双击编辑' },
  { key: 'noteArrow', label: '箭头', title: '箭头标记 · 双击编辑' },
  { key: 'priceAlert', label: '预警', title: '价格预警 · 点击设置，拖动调整' },
  { key: 'horizontalStraightLine', label: '横线', title: '水平支撑/压力线' },
  { key: 'horizontalRayLine', label: '横射', title: '水平射线' },
  { key: 'straightLine', label: '直线', title: '趋势直线' },
  { key: 'segment', label: '线段', title: '趋势线段' },
  { key: 'rayLine', label: '射线', title: '趋势射线' },
  { key: 'parallelStraightLine', label: '通道', title: '平行通道' },
  { key: 'priceChannelLine', label: '价格带', title: '价格通道' },
  { key: 'fibonacciLine', label: '斐波', title: '斐波那契回撤' },
  { key: 'priceLine', label: '价签', title: '价格标注线' },
  { key: 'rect', label: '矩形', title: '矩形区间标记' },
];

const DEFAULT_PANES_POOL: WatchItem[] = [
  { code: '600519', name: '贵州茅台', secid: '1.600519', exch: 'SH', isEtf: false },
  { code: '510300', name: '沪深300ETF华泰柏瑞', secid: '1.510300', exch: 'SH', isEtf: true },
  { code: '300750', name: '宁德时代', secid: '0.300750', exch: 'SZ', isEtf: false },
  { code: '510880', name: '红利ETF', secid: '1.510880', exch: 'SH', isEtf: true },
];

function klineBarToTimestamp(b: KlineBar): number {
  if (typeof b.time === 'number') {
    // Numeric bar times encode a Beijing wall clock on the UTC axis used by the basic chart.
    return (b.time - 8 * 3600) * 1000;
  }
  const m = String(b.time).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return Date.now();
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0);
}

function getThemeStyles(dark: boolean, legendMode: LegendMode = 'always'): DeepPartial<Styles> {
  const up = dark ? '#E05248' : '#B83227';
  const down = dark ? '#2E9D76' : '#1B6B4F';
  const grid = dark ? '#1E232B' : '#EAE5DC';
  const text = dark ? '#A9B0BC' : '#4A4640';
  const axisLine = dark ? '#2A303A' : '#DCD5C8';
  const cross = dark ? '#6B7280' : '#8C2D19';
  return {
    grid: {
      show: true,
      horizontal: { show: true, size: 1, color: grid },
      vertical: { show: true, size: 1, color: grid },
    },
    candle: {
      bar: {
        upColor: up,
        downColor: down,
        noChangeColor: text,
        upBorderColor: up,
        downBorderColor: down,
        noChangeBorderColor: text,
        upWickColor: up,
        downWickColor: down,
        noChangeWickColor: text,
      },
      priceMark: {
        high: { show: true, color: text, textSize: 10 },
        low: { show: true, color: text, textSize: 10 },
        last: {
          show: true,
          upColor: up,
          downColor: down,
          noChangeColor: text,
          text: { show: true, size: 11, color: '#FFFFFF' },
        },
      },
      tooltip: {
        showRule: legendMode,
        title: { color: text, size: 11 },
        legend: { color: text, size: 11 },
      },
    },
    indicator: {
      tooltip: {
        showRule: legendMode,
        title: { color: text, size: 11 },
        legend: { color: text, size: 11 },
      },
    },
    xAxis: {
      axisLine: { color: axisLine },
      tickLine: { color: axisLine },
      tickText: { color: text, size: 11 },
    },
    yAxis: {
      axisLine: { color: axisLine },
      tickLine: { color: axisLine },
      tickText: { color: text, size: 11 },
    },
    separator: { color: axisLine, size: 1 },
    crosshair: {
      horizontal: {
        line: { color: cross, size: 1 },
        text: { backgroundColor: dark ? '#2C323D' : '#141413', color: '#FAF8F4', size: 11 },
      },
      vertical: {
        line: { color: cross, size: 1 },
        text: { backgroundColor: dark ? '#2C323D' : '#141413', color: '#FAF8F4', size: 11 },
      },
    },
  };
}

/* Global registry guard for our custom LuxAlgo SMC indicator + personal cost line */
interface SmcExtendData {
  smc: SmcOutput | null;
  cfg: SmcPrefs;
  dark: boolean;
  costPrice: number | null;
  decimals: number;
  replaySim?: ReplaySimOverlay | null;
}

let smcRegistered = false;
function ensureSmcIndicatorRegistered() {
  if (smcRegistered) return;
  smcRegistered = true;
  registerIndicator<unknown, number, SmcExtendData>({
    name: 'SMC',
    shortName: 'SMC',
    figures: [],
    calc: (dataList) => dataList.map(() => ({})),
    draw: ({ ctx, chart, indicator, bounding, xAxis, yAxis }) => {
      const ext = indicator.extendData;
      if (!ext) return false;
      const { smc, cfg, dark, costPrice, decimals, replaySim } = ext;
      const dataList = chart.getDataList();
      if (!dataList.length) return false;

      ctx.save();
      ctx.beginPath();
      ctx.rect(bounding.left, bounding.top, bounding.width, bounding.height);
      ctx.clip();

      const rightEdge = bounding.left + bounding.width;

      // 1. Personal cost-basis reference line
      if (costPrice !== null && Number.isFinite(costPrice) && costPrice > 0) {
        const yCost = yAxis.convertToPixel(costPrice);
        if (yCost >= bounding.top - 12 && yCost <= bounding.top + bounding.height + 12) {
          const lastPx = dataList[dataList.length - 1]?.close ?? costPrice;
          const pnlPct = (lastPx / costPrice - 1) * 100;
          const lineColor = dark ? '#E6C98A' : '#8C2D19';
          ctx.strokeStyle = lineColor;
          ctx.lineWidth = 1.2;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.moveTo(bounding.left, yCost);
          ctx.lineTo(rightEdge, yCost);
          ctx.stroke();
          ctx.setLineDash([]);

          const lbl = `成本 ${costPrice.toFixed(decimals)} (${pnlPct >= 0 ? '+' : ''}${pnlPct.toFixed(1)}%)`;
          ctx.font = 'bold 11px ui-monospace, monospace';
          const tw = ctx.measureText(lbl).width + 10;
          const bx = bounding.left + 8;
          const by = Math.max(bounding.top + 4, yCost - 18);
          ctx.fillStyle = dark ? 'rgba(230,201,138,0.92)' : 'rgba(140,45,25,0.92)';
          ctx.fillRect(bx, by, tw, 16);
          ctx.fillStyle = dark ? '#141619' : '#FAF8F4';
          ctx.fillText(lbl, bx + 5, by + 12);
        }
      }

      // 1b. Replay simulation overlays (always rendered even when SMC is disabled)
      if (replaySim) {
        const upHex = dark ? '#E05248' : '#B83227';
        const downHex = dark ? '#2E9D76' : '#1B6B4F';
        const costHex = dark ? '#E6C98A' : '#8C2D19';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';

        // A. Closed-trade dashed connector lines (buy entry -> sell exit)
        for (const tr of replaySim.trades) {
          if (
            tr.side !== 'sell' ||
            tr.entryIdx === undefined ||
            tr.entryPrice === undefined ||
            tr.idx < 0 ||
            tr.idx >= dataList.length ||
            tr.entryIdx < 0 ||
            tr.entryIdx >= dataList.length
          ) {
            continue;
          }
          const x1 = xAxis.convertToPixel(tr.entryIdx);
          const y1 = yAxis.convertToPixel(tr.entryPrice);
          const x2 = xAxis.convertToPixel(tr.idx);
          const y2 = yAxis.convertToPixel(tr.price);
          if (Math.max(x1, x2) < bounding.left - 20 || Math.min(x1, x2) > rightEdge + 20) continue;
          const isProfit = (tr.pnl ?? 0) >= 0;
          ctx.strokeStyle = isProfit ? upHex : downHex;
          ctx.lineWidth = 1.4;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // B. Dynamic holding cost line with live floating PnL
        if (replaySim.shares > 1e-8 && replaySim.avgCost > 0) {
          const yCost = yAxis.convertToPixel(replaySim.avgCost);
          if (yCost >= bounding.top - 24 && yCost <= bounding.top + bounding.height + 24) {
            const lastPx = dataList[dataList.length - 1]?.close ?? replaySim.avgCost;
            const pnlPct = (lastPx / replaySim.avgCost - 1) * 100;
            const floatPnl = (lastPx - replaySim.avgCost) * replaySim.shares;
            ctx.strokeStyle = costHex;
            ctx.lineWidth = 1.5;
            ctx.setLineDash([6, 4]);
            ctx.beginPath();
            ctx.moveTo(bounding.left, yCost);
            ctx.lineTo(rightEdge, yCost);
            ctx.stroke();
            ctx.setLineDash([]);

            const lbl = `持仓成本 ${replaySim.avgCost.toFixed(decimals)} · ${pnlPct >= 0 ? '浮盈 +' : '浮亏 '}${pnlPct.toFixed(1)}% (${floatPnl >= 0 ? '+' : ''}¥${Math.round(floatPnl)})`;
            ctx.font = 'bold 10.5px ui-monospace, monospace';
            const tw = ctx.measureText(lbl).width + 12;
            const bx = Math.max(bounding.left + 4, rightEdge - tw - 6);
            const by = Math.max(bounding.top + 4, Math.min(bounding.top + bounding.height - 22, yCost - 22));
            ctx.fillStyle = dark ? 'rgba(230,201,138,0.96)' : 'rgba(140,45,25,0.95)';
            ctx.fillRect(bx, by, tw, 18);
            ctx.fillStyle = dark ? '#141619' : '#FAF8F4';
            ctx.fillText(lbl, bx + 6, by + 9.5);
          }
        }

        // C. Buy (B) & Sell (S) execution markers (oldest-first so stacking stays predictable)
        const stackMap = new Map<string, number>();
        const orderedTrades = [...replaySim.trades].reverse();
        for (const tr of orderedTrades) {
          if (tr.idx < 0 || tr.idx >= dataList.length) continue;
          const x = xAxis.convertToPixel(tr.idx);
          if (x < bounding.left - 30 || x > rightEdge + 30) continue;
          const bar = dataList[tr.idx];
          if (!bar) continue;
          const sKey = `${tr.idx}:${tr.side}`;
          const stack = stackMap.get(sKey) ?? 0;
          stackMap.set(sKey, stack + 1);
          const offset = stack * 20;

          ctx.font = 'bold 10px ui-monospace, monospace';
          if (tr.side === 'buy') {
            const rawY = yAxis.convertToPixel(bar.low);
            const tipY = Math.max(bounding.top + 18, Math.min(bounding.top + bounding.height - 24 - offset, rawY + 4 + offset));
            const label = `B ${tr.price.toFixed(decimals)}`;
            const tw = ctx.measureText(label).width + 10;
            const bx = Math.max(bounding.left + 2, Math.min(rightEdge - tw - 2, x - tw / 2));
            const by = tipY + 4;

            ctx.fillStyle = upHex;
            ctx.beginPath();
            ctx.moveTo(x, tipY);
            ctx.lineTo(x - 4, by);
            ctx.lineTo(x + 4, by);
            ctx.closePath();
            ctx.fill();
            ctx.fillRect(bx, by, tw, 16);
            ctx.fillStyle = '#FFFFFF';
            ctx.fillText(label, bx + 5, by + 8.5);
          } else {
            const rawY = yAxis.convertToPixel(bar.high);
            const tipY = Math.min(bounding.top + bounding.height - 18, Math.max(bounding.top + 24 + offset, rawY - 4 - offset));
            const pctStr =
              tr.pnlPct !== undefined
                ? ` ${tr.pnlPct >= 0 ? '+' : ''}${(tr.pnlPct * 100).toFixed(1)}%`
                : '';
            const label = `S${pctStr}`;
            const tw = ctx.measureText(label).width + 10;
            const bx = Math.max(bounding.left + 2, Math.min(rightEdge - tw - 2, x - tw / 2));
            const by = tipY - 20;

            ctx.fillStyle = downHex;
            ctx.beginPath();
            ctx.moveTo(x, tipY);
            ctx.lineTo(x - 4, tipY - 4);
            ctx.lineTo(x + 4, tipY - 4);
            ctx.closePath();
            ctx.fill();
            ctx.fillRect(bx, by, tw, 16);
            ctx.fillStyle = '#FFFFFF';
            ctx.fillText(label, bx + 5, by + 8.5);
          }
        }
      }

      if (!smc || !cfg.enabled) {
        ctx.restore();
        return false;
      }

      const bullColor = dark ? '#26A69A' : '#1B6B4F';
      const bearColor = dark ? '#EF5350' : '#B83227';
      const bullFill = dark ? 'rgba(38, 166, 154, 0.16)' : 'rgba(27, 107, 79, 0.12)';
      const bearFill = dark ? 'rgba(239, 83, 80, 0.16)' : 'rgba(184, 50, 39, 0.12)';
      const bullObFill = dark ? 'rgba(49, 121, 245, 0.18)' : 'rgba(29, 78, 104, 0.13)';
      const bearObFill = dark ? 'rgba(247, 124, 128, 0.18)' : 'rgba(140, 45, 25, 0.13)';

      // 2. Premium / Equilibrium / Discount Zones
      if (cfg.showZones && smc.zones) {
        const drawBand = (topP: number, botP: number, fill: string, text: string, tColor: string) => {
          const y1 = yAxis.convertToPixel(topP);
          const y2 = yAxis.convertToPixel(botP);
          const yTop = Math.min(y1, y2);
          const h = Math.max(4, Math.abs(y2 - y1));
          ctx.fillStyle = fill;
          ctx.fillRect(bounding.left, yTop, bounding.width, h);
          ctx.font = '10px sans-serif';
          ctx.fillStyle = tColor;
          ctx.fillText(text, rightEdge - 48, yTop + 11);
        };
        drawBand(smc.zones.premiumTop, smc.zones.premiumBottom, 'rgba(224,82,72,0.12)', '溢价区', bearColor);
        drawBand(smc.zones.eqTop, smc.zones.eqBottom, 'rgba(148,163,184,0.10)', '均衡区', dark ? '#9CA3AF' : '#767168');
        drawBand(smc.zones.discountTop, smc.zones.discountBottom, 'rgba(46,157,118,0.12)', '折价区', bullColor);
      }

      // 3. Fair Value Gaps (FVG)
      if (cfg.showFVG) {
        for (const f of smc.fvgs) {
          const x1 = xAxis.convertToPixel(f.barIdx);
          const yTop = yAxis.convertToPixel(f.top);
          const yBot = yAxis.convertToPixel(f.bottom);
          const y = Math.min(yTop, yBot);
          const h = Math.max(2, Math.abs(yBot - yTop));
          if (x1 > rightEdge) continue;
          ctx.fillStyle = f.bias === 1 ? bullFill : bearFill;
          ctx.fillRect(Math.max(bounding.left, x1), y, rightEdge - Math.max(bounding.left, x1), h);
          if (h >= 10) {
            ctx.font = '9px ui-monospace, monospace';
            ctx.fillStyle = f.bias === 1 ? bullColor : bearColor;
            ctx.fillText(f.bias === 1 ? 'FVG+' : 'FVG-', rightEdge - 30, y + h / 2 + 3);
          }
        }
      }

      // 4. Order Blocks (OB)
      for (const ob of smc.orderBlocks) {
        if (ob.isInternal && !cfg.showInternalOB) continue;
        if (!ob.isInternal && !cfg.showSwingOB) continue;
        const x1 = xAxis.convertToPixel(ob.barIdx);
        if (x1 > rightEdge) continue;
        const yTop = yAxis.convertToPixel(ob.top);
        const yBot = yAxis.convertToPixel(ob.bottom);
        const y = Math.min(yTop, yBot);
        const h = Math.max(3, Math.abs(yBot - yTop));
        const xStart = Math.max(bounding.left, x1);
        ctx.fillStyle = ob.bias === 1 ? bullObFill : bearObFill;
        ctx.fillRect(xStart, y, rightEdge - xStart, h);
        ctx.strokeStyle = ob.bias === 1 ? (dark ? 'rgba(97,175,239,0.55)' : 'rgba(29,78,104,0.45)') : (dark ? 'rgba(247,124,128,0.55)' : 'rgba(140,45,25,0.45)');
        ctx.lineWidth = ob.isInternal ? 0.8 : 1.1;
        ctx.strokeRect(xStart, y, rightEdge - xStart, h);
        ctx.font = '9.5px sans-serif';
        ctx.fillStyle = ob.bias === 1 ? (dark ? '#79B8FF' : '#1D4E68') : bearColor;
        const lbl = ob.isInternal ? (ob.bias === 1 ? '内多OB' : '内空OB') : (ob.bias === 1 ? '看涨OB' : '看跌OB');
        ctx.fillText(lbl, xStart + 4, y + Math.min(h - 2, 11));
      }

      // 5. BOS / CHoCH Structure Lines
      for (const s of smc.structures) {
        if (s.isInternal && !cfg.showInternalStructure) continue;
        if (!s.isInternal && !cfg.showSwingStructure) continue;
        const x1 = xAxis.convertToPixel(s.fromIdx);
        const x2 = xAxis.convertToPixel(s.toIdx);
        const y = yAxis.convertToPixel(s.price);
        if (x2 < bounding.left || x1 > rightEdge) continue;
        const col = s.bias === 1 ? bullColor : bearColor;
        ctx.strokeStyle = col;
        ctx.lineWidth = s.isInternal ? 1 : 1.3;
        ctx.setLineDash(s.isInternal ? [3, 3] : []);
        ctx.beginPath();
        ctx.moveTo(x1, y);
        ctx.lineTo(x2, y);
        ctx.stroke();
        ctx.setLineDash([]);

        const midX = (Math.max(bounding.left, x1) + Math.min(rightEdge, x2)) / 2;
        const label = s.tag === 'BOS' ? (s.isInternal ? '内BOS' : 'BOS') : (s.isInternal ? '内CHoCH' : 'CHoCH');
        ctx.font = `bold ${s.isInternal ? 9 : 10}px ui-monospace, monospace`;
        const tw = ctx.measureText(label).width;
        ctx.fillStyle = col;
        ctx.fillText(label, midX - tw / 2, s.bias === 1 ? y - 4 : y + 11);
      }

      // 6. EQH / EQL
      if (cfg.showEQHL) {
        for (const eq of smc.eqhls) {
          const x1 = xAxis.convertToPixel(eq.fromIdx);
          const x2 = xAxis.convertToPixel(eq.toIdx);
          const y = yAxis.convertToPixel(eq.price);
          if (x2 < bounding.left || x1 > rightEdge) continue;
          const col = eq.isHigh ? bearColor : bullColor;
          ctx.strokeStyle = col;
          ctx.lineWidth = 1;
          ctx.setLineDash([2, 2]);
          ctx.beginPath();
          ctx.moveTo(x1, y);
          ctx.lineTo(x2, y);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.font = '9px sans-serif';
          ctx.fillStyle = col;
          ctx.fillText(eq.isHigh ? '等高点' : '等低点', (x1 + x2) / 2 - 12, eq.isHigh ? y - 3 : y + 10);
        }
      }

      ctx.restore();
      return false;
    },
  });
}

/* ==========================================================================
   Individual Pro Chart Pane Component
   ========================================================================== */

type Form = CandleType | 'ha'
interface Workspace {
  charts: React.MutableRefObject<Map<string, Chart>>
  mode: OverlayMode
  form: Form
  axis: string
  legendMode: LegendMode
  onCycleLegend: () => void
  settings: Settings
  indicator: string
  selectIndicator: (name:string)=>void
  deleteIndicator: ()=>boolean
  notify: boolean
}
interface PaneProps {
  workspace: Workspace;
  pane: PaneState;
  isActive: boolean;
  dark: boolean;
  smcConfig: SmcPrefs;
  activeDrawTool: string;
  drawResetSignal: number;
  refreshTick: number;
  autoRefresh: boolean;
  savedDrawings: SavedDrawing[];
  costPrice: number | null;
  replayActive?: boolean;
  replayLoading?: boolean;
  replayError?: string | null;
  replayData?: KLineData[] | null;
  replayIdx?: number;
  replayResetSeq?: number;
  replayBlindMask?: boolean;
  replayDecimals?: number;
  replayBarInfo?: { close: number; pct: number; label: string } | null;
  replaySimOverlay?: ReplaySimOverlay | null;
  onFocus: () => void;
  onChangeTf: (tf: ProTf) => void;
  onChangeSubInds: (next: string[]) => void;
  onQuoteUpdate: (paneId: string, q: LiveQuote | null) => void;
  onSmcUpdate: (paneId: string, smc: SmcOutput | null) => void;
  onBarsMetaUpdate: (paneId: string, meta: BarsMeta | null) => void;
  onDrawToolUsed: () => void;
  onPersistDrawings: (secid: string, list: SavedDrawing[]) => void;
}

function ProChartPane({
  workspace,
  pane,
  isActive,
  dark,
  smcConfig,
  activeDrawTool,
  drawResetSignal,
  refreshTick,
  autoRefresh,
  savedDrawings,
  costPrice,
  replayActive = false,
  replayLoading = false,
  replayError = null,
  replayData = null,
  replayIdx = 0,
  replayResetSeq = 0,
  replayBlindMask = false,
  replayDecimals,
  replayBarInfo = null,
  replaySimOverlay = null,
  onFocus,
  onChangeTf,
  onChangeSubInds,
  onQuoteUpdate,
  onSmcUpdate,
  onBarsMetaUpdate,
  onDrawToolUsed,
  onPersistDrawings,
}: PaneProps) {
  const {form,axis,charts,settings,legendMode,onCycleLegend} = workspace
  const ha = form==='ha'
  const raw = useRef<KLineData[]>([])
  const prevHa = useRef(ha)
  const latestPane = useRef(pane)
  latestPane.current = pane
  const hostRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<Chart | null>(null);
  const smcRef = useRef<SmcOutput | null>(null);
  const smcCfgRef = useRef(smcConfig);
  const darkRef = useRef(dark);
  const legendModeRef = useRef(legendMode);
  const costRef = useRef(costPrice);
  const replaySimRef = useRef<ReplaySimOverlay | null>(replaySimOverlay);
  const decRef = useRef(pane.target.isEtf ? 3 : 2);
  const defaultFormatDateRef = useRef<ReturnType<Chart['getFormatter']>['formatDate'] | null>(null);
  const replayPushRef = useRef<((data: KLineData) => void) | null>(null);
  const prevReplayIdxRef = useRef<number>(-1);
  const prevReplayResetRef = useRef<number>(-1);
  const resizeRafRef = useRef<number | null>(null);
  const [subStackMode, setSubStackMode] = useState(false);
  const [latestQuote, setQuote] = useState<LiveQuote | null>(null);
  const quote = latestQuote?.secid === pane.target.secid ? latestQuote : null;
  const [barsMeta, setBarsMeta] = useState<BarsMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  smcCfgRef.current = smcConfig;
  darkRef.current = dark;
  legendModeRef.current = legendMode;
  costRef.current = replayActive ? null : costPrice;
  replaySimRef.current = replayActive ? replaySimOverlay : null;

  const pushSmcOverlay = useCallback((chart: Chart) => {
    const ext: SmcExtendData = {
      smc: smcRef.current,
      cfg: smcCfgRef.current,
      dark: darkRef.current,
      costPrice: costRef.current,
      decimals: decRef.current,
      replaySim: replaySimRef.current,
    };
    const existing = chart.getIndicators({ name: 'SMC' });
    if (existing.length > 0) {
      chart.overrideIndicator({ name: 'SMC', paneId: 'candle_pane', extendData: ext });
    } else {
      chart.createIndicator({ name: 'SMC', paneId: 'candle_pane', extendData: ext }, true);
    }
  }, []);

  // Init KLineChart instance once per pane
  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    ensureSmcIndicatorRegistered();
    registerProOverlays();

    const chart = init(el, {
      locale: 'zh-CN',
      timezone: 'Asia/Shanghai',
      styles: getThemeStyles(darkRef.current, legendModeRef.current),
    });
    if (!chart) return;
    chartRef.current = chart;
    charts.current.set(pane.id,chart)
    defaultFormatDateRef.current = chart.getFormatter().formatDate;

    const ro = new ResizeObserver(() => {
      chart.resize();
    });
    ro.observe(el);

    return () => {
      if (resizeRafRef.current !== null) {
        cancelAnimationFrame(resizeRafRef.current);
        resizeRafRef.current = null;
      }
      charts.current.delete(pane.id)
      ro.disconnect();
      dispose(el);
      chartRef.current = null;
      replayPushRef.current = null;
    };
  }, []);

  const drawings = useDrawings({
    ...workspace, chartRef, active:isActive, tool:activeDrawTool, clear:drawResetSignal, replay:replayActive,
    secid:pane.target.secid, saved:savedDrawings, done:onDrawToolUsed, save:onPersistDrawings,
    price:quote?.code===pane.target.code ? quote.price : undefined, name:quote?.name||pane.target.name
  })
  useEffect(()=>{
    const chart=chartRef.current;
    if (!chart) return;
    chart.setStyles({candle:{type:form==='ha'?'candle_solid':form}})
    chart.overrideYAxis({paneId:'candle_pane',name:axis})
  },[axis,form,dark,loading,replayActive])

  // Update date formatter when blind test mask toggles
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    if (replayActive && replayBlindMask) {
      chart.setFormatter({
        formatDate: ({ type }) => (type === 'xAxis' ? '盲测' : '日期已隐藏'),
      });
    } else if (defaultFormatDateRef.current) {
      chart.setFormatter({
        formatDate: defaultFormatDateRef.current,
      });
    }
  }, [replayActive, replayBlindMask]);

  // Update theme and legend visibility dynamically
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.setStyles(getThemeStyles(dark, legendMode));
    pushSmcOverlay(chart);
  }, [dark, legendMode, pushSmcOverlay]);

  // Refresh replay simulation markers / cost line immediately when trades or position change
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !replayActive) return;
    pushSmcOverlay(chart);
  }, [replayActive, replaySimOverlay, pushSmcOverlay]);

  const livePush = useRef<((bar: KLineData) => void) | null>(null);
  const [quoteFailed, setQuoteFailed] = useState(false);
  const [history, setHistory] = useState<KlineBar[]>([]);
  const historyRef = useRef<KlineBar[]>(history);
  historyRef.current = history;
  const seriesKey = [pane.target.secid,pane.tf,pane.fqt,pane.fullHistory,replayActive].join('/');
  const loaded = useRef('');
  const rendered = useRef('');
  useEffect(() => {
    setQuote(null);
    setQuoteFailed(false);
    onQuoteUpdate(pane.id,null);
  },[pane.target.secid]);

  useFeed([pane.target.secid,refreshTick,replayActive].join('/'),5,autoRefresh && !replayActive,async current=>{
    if (replayActive) return;
    try {
      const q = await fetchLiveQuote(pane.target.secid,pane.target.isEtf);
      if (!current()) return;
      setQuote(prev=>acceptsQuote(prev,q)?q:prev);
      setQuoteFailed(false);
      onQuoteUpdate(pane.id,q);
    } catch { if (current()) setQuoteFailed(true); return false; }
  });

  useEffect(()=>{
    loaded.current = '';
    rendered.current = '';
    livePush.current = null;
    setHistory([]);
    setLoading(true);
    if (replayActive) return;
    setErr(null);
    setBarsMeta(null);
    onBarsMetaUpdate(pane.id,null);
    raw.current = [];
    smcRef.current = null;
    onSmcUpdate(pane.id,null);
    prevReplayIdxRef.current = prevReplayResetRef.current = -1;
    replayPushRef.current = null;
  },[seriesKey]);

  useFeed(seriesKey+'/'+refreshTick,15,autoRefresh && !replayActive,async (current, signal)=>{
    if (replayActive) return;
    const first = loaded.current !== seriesKey;
    const spec = PRO_TFS.find(t=>t.key===pane.tf)!;
    const full = Boolean(pane.fullHistory && isDailyOrAbove(pane.tf));
    try {
      const rows = first && full
        ? await fetchFullKline(pane.target.secid,Number(pane.tf) as 101|102|103,pane.fqt,signal)
        : await fetchKline(pane.target.secid,Number(pane.tf),pane.fqt,first?spec.limit:12);
      if (!current()) return;
      if (!rows.length) throw new Error('未返回 K 线');
      if (!first && hasOverlapDrift(historyRef.current, rows)) {
        const refreshed = full
          ? await fetchFullKline(pane.target.secid,Number(pane.tf) as 101|102|103,pane.fqt,signal)
          : await fetchKline(pane.target.secid,Number(pane.tf),pane.fqt,spec.limit);
        if (!current()) return;
        loaded.current = seriesKey;
        rendered.current = '';
        setHistory(refreshed);
        setErr(null);
        return;
      }
      loaded.current = seriesKey;
      setHistory(prev=>first ? rows : mergeBars(prev,rows));
      setErr(null);
    } catch(e) {
      if ((e as { name?: string })?.name === 'AbortError' || signal.aborted) return;
      if (current()) {
        setErr(first ? '历史行情暂缺，请稍后重试' : '图表更新失败，保留上次数据');
        setLoading(false);
      }
      return false;
    }
  });

  const quoteOnly = Boolean(err && !history.length && !pane.fullHistory && !replayActive);
  const marketBars = useMemo(()=>quoteOnly ? quoteDay(quote,pane.tf,pane.fqt)
    : preciseDaily(history,quote,pane.tf,pane.fqt), [history,quote,quoteOnly,pane.tf,pane.fqt]);
  useEffect(()=>{
    const chart = chartRef.current;
    if (replayActive || !chart || !marketBars.length || (!quoteOnly && loaded.current !== seriesKey)) return;
    const bars = marketBars;
    const meta: BarsMeta = {
      first: bars[0].label.slice(0,7), last: bars[bars.length-1].label.slice(0,7),
      count: bars.length, isFull: Boolean(pane.fullHistory && isDailyOrAbove(pane.tf))
    };
    setBarsMeta(meta);
    onBarsMetaUpdate(pane.id,meta);
    const dec = quote?.decimals ?? (pane.target.isEtf ? 3 : 2);
    decRef.current = dec;
    const data = bars.map(b=>({
      timestamp:klineBarToTimestamp(b),open:b.open,high:b.high,low:b.low,
      close:b.close,volume:b.volume,turnover:b.amount
    }));
    const display = ha ? heikinAshi(data) : data;
    const previous = raw.current;
    raw.current = data;
    const smc = computeSmc(data,smcCfgRef.current);
    smcRef.current = smc;
    onSmcUpdate(pane.id,smc);
    const key = seriesKey+'/'+ha+'/'+dec+'/'+quoteOnly;
    // The library accepts a replacement at the latest timestamp, then strictly newer bars.
    if (rendered.current === key && livePush.current && previous.length &&
        data[previous.length-1]?.timestamp === previous[previous.length-1].timestamp) {
      for (const bar of display.slice(previous.length-1)) livePush.current(bar);
    } else {
      rendered.current = key;
      livePush.current = null;
      chart.setDataLoader({
        getBars: ({type,callback}) => callback(type==='init' ? display : [],false),
        subscribeBar: ({callback}) => { livePush.current = callback; },
        unsubscribeBar: () => { livePush.current = null; },
      });
      chart.setSymbol({ticker:pane.target.code,pricePrecision:dec,volumePrecision:0});
      chart.setPeriod(PRO_TFS.find(t=>t.key===pane.tf)!.period);
      drawings.restoreSaved();
      syncIndicators(chart,latestPane.current.mainInds,latestPane.current.subInds);
    }
    pushSmcOverlay(chart);
    setLoading(false);
  },[marketBars,seriesKey,ha,quote?.decimals]);

  // Bar Replay effect: strictly zero future data via slice + subscribeBar smooth append
  useEffect(() => {
    if (!replayActive) return;
    if (!replayData || !replayData.length) {
      setLoading(Boolean(replayLoading));
      setErr(replayError ?? null);
      return;
    }
    const chart = chartRef.current;
    if (!chart) return;
    const safeIdx = Math.max(0, Math.min(replayData.length - 1, replayIdx));
    const tfSpec = PRO_TFS.find((t) => t.key === pane.tf) || PRO_TFS[3];
    const dec = replayDecimals ?? quote?.decimals ?? (pane.target.isEtf ? 3 : 2);
    decRef.current = dec;

    const prevIdx = prevReplayIdxRef.current;
    const prevReset = prevReplayResetRef.current;
    const needFullReload =
      prevHa.current !== ha || prevReset !== replayResetSeq ||
      prevIdx < 0 ||
      safeIdx < prevIdx ||
      safeIdx - prevIdx > 25 ||
      !replayPushRef.current;

    const slice = replayData.slice(0, safeIdx + 1);
    prevHa.current=ha
    raw.current=slice
    const smcOut = computeSmc(slice, smcCfgRef.current);
    smcRef.current = smcOut;
    onSmcUpdate(pane.id, smcOut);

    if (needFullReload) {
      replayPushRef.current = null;
      chart.setDataLoader({
        getBars: ({ type, callback }) => {
          if (type === 'init') callback(ha?heikinAshi(slice):slice, false);
          else callback([], false);
        },
        subscribeBar: ({ callback }) => {
          replayPushRef.current = callback;
        },
        unsubscribeBar: () => {
          replayPushRef.current = null;
        },
      });
      chart.setSymbol({
        ticker: replayBlindMask ? 'BLIND' : pane.target.code,
        pricePrecision: dec,
        volumePrecision: 0,
      });
      chart.setPeriod(tfSpec.period);
      chart.removeOverlay();
      syncIndicators(chart, pane.mainInds, pane.subInds);
      pushSmcOverlay(chart);
      setLoading(false);
      setErr(null);
    } else if (safeIdx > prevIdx && replayPushRef.current) {
      const next = slice.slice(prevIdx+1)
      const visible=chart.getDataList()
      for (const bar of ha?heikinAshi(next,visible[visible.length-1]):next) replayPushRef.current(bar)
      pushSmcOverlay(chart);
    }

    prevReplayIdxRef.current = safeIdx;
    prevReplayResetRef.current = replayResetSeq;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replayActive, replayLoading, replayError, replayData, replayIdx, replayResetSeq, replayBlindMask, pane.tf, pane.target.code, pane.target.isEtf, replayDecimals, ha]);

  // Sync main & sub indicators with compact sub-pane heights
  const syncIndicators = (chart: Chart, mainInds: string[], subInds: string[]) => {
    const cur = chart.getIndicators();
    const wantMain = new Set([...mainInds, 'SMC']);
    const wantSub = new Set(subInds);
    let changed = false;
    for (const ind of cur) {
      if (ind.paneId === 'candle_pane' && !wantMain.has(ind.name)) {
        chart.removeIndicator({ paneId: 'candle_pane', name: ind.name });
        changed = true;
      }
      if (ind.paneId !== 'candle_pane' && !wantSub.has(ind.name)) {
        chart.removeIndicator({ paneId: ind.paneId, name: ind.name });
        changed = true;
      }
    }
    for (const name of mainInds) {
      if (!chart.getIndicators({ paneId: 'candle_pane', name }).length) {
        chart.createIndicator({ name, paneId: 'candle_pane' }, true);
        changed = true;
      }
    }
    const compactH = typeof window !== 'undefined' && window.innerWidth <= 768 ? 92 : 112;
    for (const name of subInds) {
      const existing = chart.getIndicators({ name });
      if (!existing.length) {
        const subPaneId = chart.createIndicator(name, false);
        if (subPaneId) {
          chart.setPaneOptions({ id: subPaneId, height: compactH, minHeight: 56, dragEnabled: true });
        }
        changed = true;
      }
    }
    if (changed) {
      if (resizeRafRef.current !== null) cancelAnimationFrame(resizeRafRef.current);
      resizeRafRef.current = requestAnimationFrame(() => {
        resizeRafRef.current = null;
        if (chartRef.current === chart) chart.resize();
      });
    }
  };

  const handleSubChipClick = (ind: string) => {
    onFocus();
    const cur = pane.subInds;
    if (subStackMode) {
      const next = cur.includes(ind) ? cur.filter((x) => x !== ind) : [...cur, ind].slice(-3);
      onChangeSubInds(next);
      return;
    }
    if (cur.includes(ind)) {
      onChangeSubInds(cur.filter((x) => x !== ind));
    } else if (cur.length === 0) {
      onChangeSubInds([ind]);
    } else {
      const next = [...cur];
      next[next.length - 1] = ind;
      onChangeSubInds(next);
    }
  };

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    syncIndicators(chart, pane.mainInds, pane.subInds);
    pushSmcOverlay(chart);
    for (const name of [...pane.mainInds,...pane.subInds]) {
      if(settings[name]) chart.overrideIndicator({name,...settings[name]})
    }
  }, [pane.mainInds, pane.subInds, pushSmcOverlay, settings, loading]);

  // Recompute SMC when config changes
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const data = raw.current;
    if (data.length >= 15) {
      const smcOut = computeSmc(data, smcConfig);
      smcRef.current = smcOut;
      onSmcUpdate(pane.id, smcOut);
    }
    pushSmcOverlay(chart);
  }, [smcConfig, costPrice, pane.id, onSmcUpdate, pushSmcOverlay]);

  const dec = (replayActive ? replayDecimals : undefined) ?? quote?.decimals ?? (pane.target.isEtf ? 3 : 2);
  const name = replayActive && replayBlindMask ? '神秘盲测标的' : quote?.name || pane.target.name;
  const codeText = replayActive && replayBlindMask ? '••••••' : pane.target.code;

  return (
    <div className={`pro-pane ${isActive ? 'is-active' : ''}`} onMouseDown={onFocus}>
      <div className="pro-pane-head">
        <div className="pro-pane-title">
          <strong>{name}</strong>{ha && <b title="平均 K 线 · 报价与模拟成交仍使用真实价格">HA</b>}
          <span className="mono muted-sm">{codeText}</span>
          {replayActive && replayBarInfo ? (
            <span className={`mono pro-pane-px ${chgClass(replayBarInfo.pct)}`}>
              {replayBarInfo.close.toFixed(dec)} ({fmtPct(replayBarInfo.pct, 2, true)})
              {!replayBlindMask && <span className="pro-replay-date-chip"> · {replayBarInfo.label}</span>}
            </span>
          ) : !replayActive && quote ? (
            <span className={`mono pro-pane-px ${chgClass(quote.changePct)}`}>
              {quote.price.toFixed(dec)} ({fmtPct(quote.changePct, 2, true)})
            </span>
          ) : null}
          {!replayActive && <span className="pro-src-tag mono" title={quote?.source === 'tencent' ? '腾讯财经' : '东方财富'}>
            {quoteStatus(quote,autoRefresh,quoteFailed)}
          </span>}
          {!replayActive && barsMeta?.isFull && (
            <span className="pro-full-badge mono">
              {barsMeta.first.slice(0, 4)}~{barsMeta.last.slice(0, 4)} · {barsMeta.count}根
            </span>
          )}
          {replayActive && (
            <span className={`pro-replay-mode-badge mono ${replayBlindMask ? 'is-blind' : ''}`}>
              {replayBlindMask ? '盲测隐藏中' : '回放模式'}
            </span>
          )}
        </div>
        <div className="pro-pane-tfs">
          {(replayActive ? PRO_TFS.filter((t) => isDailyOrAbove(t.key)) : PRO_TFS).map((t) => (
            <button
              key={t.key}
              type="button"
              className={`pro-mini-tf ${pane.tf === t.key ? 'active' : ''}`}
              onClick={(e) => {
                e.stopPropagation();
                onFocus();
                onChangeTf(t.key);
              }}
            >
              {t.label}
            </button>
          ))}
          <button
            type="button"
            className={`pro-legend-toggle ${legendMode !== 'always' ? 'is-compact' : ''}`}
            title="切换图上文字显示：展开 / 仅随光标显示 / 全部收起"
            onClick={(e) => {
              e.stopPropagation();
              onCycleLegend();
            }}
          >
            {LEGEND_LABEL[legendMode]}
          </button>
        </div>
      </div>

      <div className="pro-canvas-box">
        {loading && <div className="pro-canvas-mask mono">{pane.fullHistory ? '正在拉取全量历史 K 线…' : '加载 K 线中…'}</div>}
        {err && !loading && <div className={marketBars.length && !replayActive ? 'pro-feed-warning' : 'pro-canvas-mask err'}>{quoteOnly && marketBars.length ? '历史暂缺，仅显示报价对应交易日' : err}</div>}
        {drawings.toolbar}
        <div ref={hostRef} className="pro-canvas-host" />
      </div>

      <div className="pro-sub-strip" role="group" aria-label="副图指标快捷切换">
        <span className="pro-sub-lbl">副图</span>
        <button
          type="button"
          className={`pro-sub-chip ${pane.subInds.length === 0 ? 'active' : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            onFocus();
            onChangeSubInds([]);
          }}
        >
          无
        </button>
        {SUB_INDICATORS.map((ind) => (
          <button
            key={ind}
            type="button"
            className={`pro-sub-chip mono ${pane.subInds.includes(ind) ? 'active' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              handleSubChipClick(ind);
            }}
          >
            {ind}
          </button>
        ))}
        <button
          type="button"
          className={`pro-sub-chip is-stack ${subStackMode ? 'active' : ''}`}
          title="开启后点击可叠加多个副图（最多 3 个）；关闭时一键替换当前副图"
          onClick={(e) => {
            e.stopPropagation();
            setSubStackMode((v) => !v);
          }}
        >
          {subStackMode ? '叠加中' : '+叠加'}
        </button>
      </div>
    </div>
  );
}

/* ==========================================================================
   Main Pro Terminal Tab (8th Entry)
   ========================================================================== */

export default function ProChartTab({
  globalSnap,
  initialTarget,
  watchlist,
  darkMode,
  drawingsBySecid,
  costLines,
  smcConfig,
  masterStyle,
  onToggleDark,
  onToggleWatch,
  onSaveDrawings,
  onSetCostLine,
  onUpdateSmcConfig,
  onChangeMasterStyle,
  onOpenSimpleChart,
  onToast,
}: Props) {
  const [layout, setLayout] = useState<LayoutMode>(1);
  const [panes, setPanes] = useState<PaneState[]>(() => {
    let prefs: Pick<PaneState,'mainInds'|'subInds'>[]=[]
    try {prefs=JSON.parse(localStorage.getItem('mingjing.pro.panes')??'[]')??[]}catch{}
    const isMobileInit = typeof window !== 'undefined' && window.innerWidth <= 768;
    const defaultSubs = isMobileInit ? ['VOL'] : ['VOL', 'MACD'];
    const first = initialTarget || watchlist[0] || DEFAULT_PANES_POOL[0];
    return [first, DEFAULT_PANES_POOL[1], DEFAULT_PANES_POOL[2], DEFAULT_PANES_POOL[3]].map((t, i) => ({
      id: `p${i}`,
      target: i === 0 ? first : (watchlist[i] || t),
      tf: '101',
      fqt: 1,
      mainInds: prefs[i]?.mainInds?.filter(n=>MAIN_INDICATORS.includes(n))??['MA'],
      subInds: prefs[i]?.subInds?.filter(n=>SUB_INDICATORS.includes(n))??defaultSubs,
    }));
  });
  useEffect(()=>{
    try {localStorage.setItem('mingjing.pro.panes',JSON.stringify(panes.map(({mainInds,subInds})=>({mainInds,subInds}))))}catch{}
  },[panes])
  const [activeId, setActiveId] = useState('p0');
  const [activeDrawTool, setActiveDrawTool] = useState('cursor');
  const [drawResetSignal, setDrawResetSignal] = useState(0);
  const [refreshTick, setRefreshTick] = useState(0);
  const [autoRefresh, toggleAuto] = useAutoRefresh();
  const [fullscreen, setFullscreen] = useState(false);
  const terminalRef=useRef<HTMLDivElement>(null)
  const charts=useRef(new Map<string,Chart>())
  const [form,setForm]=useState<Form>('candle_solid')
  const [axis,setAxis]=useState('normal')
  const [mode,setMode]=useState<OverlayMode>('normal')
  const [legendMode, setLegendMode] = useState<LegendMode>(readLegendMode);
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);
  const [mobileDrawOpen, setMobileDrawOpen] = useState(false);
  const [settings,setSettings]=useState(readSettings)
  const [indicator,selectIndicator]=useState('')
  const [notify,setNotify]=useState(false)
  const [pure,setPure]=useState(false)
  const [sideOpen, setSideOpen] = useState(() => typeof window === 'undefined' || window.innerWidth > 1080);

  const cycleLegendMode = useCallback(() => {
    setLegendMode((prev) => {
      const next = LEGEND_CYCLE[(LEGEND_CYCLE.indexOf(prev) + 1) % LEGEND_CYCLE.length];
      try { localStorage.setItem(LEGEND_KEY, next); } catch {}
      return next;
    });
  }, []);
  const [sideTab, setSideTab] = useState<'smc' | 'masters' | 'watch' | 'replay'>('smc');
  const [smcMenuOpen, setSmcMenuOpen] = useState(false);
  const [indMenuOpen, setIndMenuOpen] = useState(false);
  const [costMenuOpen, setCostMenuOpen] = useState(false);
  const [costInput, setCostInput] = useState('');

  const [quotesMap, setQuotesMap] = useState<Record<string, LiveQuote | null>>({});
  const [smcMap, setSmcMap] = useState<Record<string, SmcOutput | null>>({});
  const [barsMetaMap, setBarsMetaMap] = useState<Record<string, BarsMeta | null>>({});

  // Bar Replay & Blind Test Training state
  const fullReplayBarsRef = useRef<KlineBar[]>([]);
  const [replayOpen, setReplayOpen] = useState(false);
  const [replayLoading, setReplayLoading] = useState(false);
  const [replayError, setReplayError] = useState<string | null>(null);
  const [replayKdata, setReplayKdata] = useState<KLineData[] | null>(null);
  const [replayTotal, setReplayTotal] = useState(0);
  const [replayIdx, setReplayIdx] = useState(0);
  const [replayStartIdx, setReplayStartIdx] = useState(0);
  const [replayResetSeq, setReplayResetSeq] = useState(0);
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [replaySpeed, setReplaySpeed] = useState<1 | 2 | 5>(1);
  const [replayDateInput, setReplayDateInput] = useState('');
  const [blindActive, setBlindActive] = useState(false);
  const [blindRevealed, setBlindRevealed] = useState(false);
  const [replaySim, setReplaySim] = useState<ReplaySimState>(() => makeEmptySim(0, null));
  const [simWarn, setSimWarn] = useState<string | null>(null);
  const prevFqtBeforeReplayRef = useRef<0 | 1 | 2>(1);
  const prevEquityIdxRef = useRef<number>(-1);
  const blindStartDateRef = useRef<string | null>(null);
  const blindStartRatioRef = useRef<number | null>(null);

  // Cached fundamental/master bundle per secid for right-rail "大师会诊" tab
  interface MasterBundle {
    dailyBars: KlineBar[];
    weeklyBars: KlineBar[];
    financials: StockFinancial[];
    cashflow: StockCashflowRow[];
    dividends: StockDividendRow[];
    valHistory: ValuationPoint[];
  }

  const [activeBundle, setActiveBundle] = useState<MasterBundle | null>(null);
  const [loadingMaster, setLoadingMaster] = useState(false);

  // Search box
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchCandidate[]>([]);
  const [dropOpen, setDropOpen] = useState(false);
  const searchRef = useRef<HTMLDivElement | null>(null);

  const activePane = panes.find((p) => p.id === activeId) || panes[0];
  const activeQuote = quotesMap[activePane.id] || null;
  const activeSmc = smcMap[activePane.id] || null;
  const activeCost = costLines[activePane.target.secid] ?? null;
  const activeMeta = barsMetaMap[activePane.id] || null;
  const replayBlindMask = replayOpen && blindActive && !blindRevealed;
  const replayTf: '101' | '102' | '103' = isDailyOrAbove(activePane.tf) ? activePane.tf : '101';
  const replayDecimals = activeQuote?.decimals ?? (activePane.target.isEtf ? 3 : 2);

  // Ensure full history is loaded whenever Bar Replay mode is active (or symbol/tf/fqt changes inside replay)
  useEffect(() => {
    if (!replayOpen) return;
    let alive = true;
    const ctrl = new AbortController();
    setReplayPlaying(false);
    setReplayLoading(true);
    fullReplayBarsRef.current = [];
    setReplayKdata([]);
    setReplayTotal(0);
    setReplayIdx(0);
    setReplayStartIdx(0);
    prevEquityIdxRef.current = -1;
    setReplaySim(makeEmptySim(0, null));
    setReplayError(null);
    setSimWarn(null);

    if (!isDailyOrAbove(activePane.tf)) {
      setPanes((prev) =>
        prev.map((x) => (x.id === activePane.id ? { ...x, tf: '101' } : x)),
      );
      return;
    }

    fetchFullKline(activePane.target.secid, Number(replayTf) as 101 | 102 | 103, activePane.fqt, ctrl.signal)
      .then((bars) => {
        if (!alive) return;
        if (!bars.length) {
          setReplayError('未获取到足够的历史 K 线数据，请重试或切换周期。');
          setReplayLoading(false);
          return;
        }
        fullReplayBarsRef.current = bars;
        const kdata: KLineData[] = bars.map((b) => ({
          timestamp: klineBarToTimestamp(b),
          open: b.open,
          high: b.high,
          low: b.low,
          close: b.close,
          volume: b.volume,
          turnover: b.amount,
        }));
        setReplayKdata(kdata);
        setReplayTotal(bars.length);

        // Preserve blind random start across fqt switches instead of resetting to defaultStart
        let startIdx = bars.length > 320 ? bars.length - 250 : Math.max(0, Math.floor(bars.length * 0.5));
        if (blindActive) {
          if (blindStartDateRef.current) {
            const byDate = bars.findIndex((b) => String(b.time).slice(0, 10) >= blindStartDateRef.current!);
            if (byDate >= 0) startIdx = byDate;
          } else if (blindStartRatioRef.current !== null) {
            startIdx = Math.max(0, Math.min(bars.length - 1, Math.floor(bars.length * blindStartRatioRef.current)));
          }
        }
        const targetBar = bars[startIdx];
        prevEquityIdxRef.current = startIdx;
        setReplayStartIdx(startIdx);
        setReplayIdx(startIdx);
        setReplayDateInput(String(targetBar?.time || '').slice(0, 10));
        setReplaySim(makeEmptySim(startIdx, targetBar?.close ?? null));
        setReplayResetSeq((v) => v + 1);
        setReplayLoading(false);
      })
      .catch((e: unknown) => {
        if (!alive || ctrl.signal.aborted || (e as { name?: string })?.name === 'AbortError') return;
        setReplayError(e instanceof Error ? e.message : '全量历史 K 线拉取失败');
        setReplayLoading(false);
      });

    return () => {
      alive = false;
      ctrl.abort();
    };
  }, [replayOpen, activePane.id, activePane.target.secid, activePane.tf, activePane.fqt, replayTf]);

  // Update simulation equity peak & max drawdown across EVERY intermediate bar (never skip on +5 / slider jumps)
  useEffect(() => {
    if (!replayOpen || !replayTotal) return;
    const bars = fullReplayBarsRef.current;
    const bar = bars[replayIdx];
    if (!bar) return;
    const curPrice = bar.close;
    if (curPrice <= 0) {
      setSimWarn('当前回放 K 线复权价 ≤ 0，建议切换「后复权」后再模拟交易。');
      prevEquityIdxRef.current = replayIdx;
      return;
    }
    setSimWarn(null);
    const fromIdx = prevEquityIdxRef.current >= 0 && prevEquityIdxRef.current < replayIdx
      ? prevEquityIdxRef.current + 1
      : replayIdx;
    prevEquityIdxRef.current = replayIdx;
    setReplaySim((prev) => {
      let peak = prev.peakEquity;
      let mdd = prev.maxDrawdown;
      for (let i = fromIdx; i <= replayIdx; i++) {
        const b = bars[i];
        if (!b || b.close <= 0) continue;
        const equity = prev.cash + prev.shares * b.close;
        if (equity > peak) peak = equity;
        const dd = peak > 0 ? equity / peak - 1 : 0;
        if (dd < mdd) mdd = dd;
      }
      if (peak === prev.peakEquity && mdd === prev.maxDrawdown) return prev;
      return { ...prev, peakEquity: peak, maxDrawdown: mdd };
    });
  }, [replayIdx, replayOpen, replayTotal]);

  // Auto-reveal blind test when reaching the final bar
  useEffect(() => {
    if (replayOpen && blindActive && !blindRevealed && replayTotal > 0 && replayIdx >= replayTotal - 1) {
      setBlindRevealed(true);
      setReplayPlaying(false);
      if (window.location.hash === '#pro/blind') {
        window.location.hash = `pro/${activePane.target.code}`;
      }
      onToast(`已播放至末尾，盲测自动揭晓：${activeQuote?.name || activePane.target.name}（${activePane.target.code}）`);
    }
  }, [replayOpen, blindActive, blindRevealed, replayIdx, replayTotal, activeQuote?.name, activePane.target.name, activePane.target.code, onToast]);

  // Replay playback timer
  useEffect(() => {
    if (!replayOpen || !replayPlaying || replayTotal === 0) return;
    const delayMs = replaySpeed === 1 ? 900 : replaySpeed === 2 ? 450 : 180;
    const t = window.setInterval(() => {
      setReplayIdx((prev) => {
        if (prev >= replayTotal - 1) {
          setReplayPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, delayMs);
    return () => window.clearInterval(t);
  }, [replayOpen, replayPlaying, replaySpeed, replayTotal]);

  // Space / ArrowRight keyboard shortcuts during Bar Replay (ignore focused form controls)
  useEffect(() => {
    if (!replayOpen || replayLoading || replayTotal === 0) return;
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement;
      if (el) {
        const tag = el.tagName.toUpperCase();
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (el as HTMLElement).isContentEditable) {
          return;
        }
      }
      if (e.code === 'Space') {
        e.preventDefault();
        setReplayPlaying((v) => {
          if (!v && replayIdx >= replayTotal - 1) return false;
          return !v;
        });
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setReplayPlaying(false);
        setReplayIdx((prev) => Math.min(replayTotal - 1, prev + 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [replayOpen, replayLoading, replayTotal, replayIdx]);

  const jumpReplayToIndex = (targetIdx: number, opts?: { blind?: boolean; keepReveal?: boolean; msg?: string }) => {
    const bars = fullReplayBarsRef.current;
    if (!bars.length) return;
    const clamped = Math.max(0, Math.min(bars.length - 1, targetIdx));
    prevEquityIdxRef.current = clamped;
    setReplayPlaying(false);
    setReplayStartIdx(clamped);
    setReplayIdx(clamped);
    setReplayDateInput(String(bars[clamped]?.time || '').slice(0, 10));
    setReplaySim(makeEmptySim(clamped, bars[clamped]?.close ?? null));
    setSimWarn(bars[clamped]?.close <= 0 ? '当前起点复权价 ≤ 0，建议切换「后复权」后再模拟交易。' : null);
    if (opts?.blind === true) {
      blindStartDateRef.current = String(bars[clamped]?.time || '').slice(0, 10) || null;
      blindStartRatioRef.current = bars.length > 0 ? clamped / bars.length : null;
      setBlindActive(true);
      setBlindRevealed(false);
      setCostMenuOpen(false);
      window.location.hash = 'pro/blind';
    } else if (opts?.blind === false) {
      blindStartDateRef.current = null;
      blindStartRatioRef.current = null;
      setBlindActive(false);
      setBlindRevealed(false);
      if (window.location.hash === '#pro/blind') {
        window.location.hash = `pro/${activePane.target.code}`;
      }
    }
    setReplayResetSeq((v) => v + 1);
    if (opts?.msg) onToast(opts.msg);
  };

  const jumpReplayByYears = (years: number) => {
    const bars = fullReplayBarsRef.current;
    if (!bars.length) return;
    const lastDateStr = String(bars[bars.length - 1].time).slice(0, 10);
    const m = lastDateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return;
    const cut = `${Number(m[1]) - years}-${m[2]}-${m[3]}`;
    const found = bars.findIndex((b) => String(b.time).slice(0, 10) >= cut);
    if (found <= 0) {
      jumpReplayToIndex(Math.min(bars.length - 1, Math.min(60, Math.floor(bars.length * 0.2))), {
        blind: false,
        msg: `该标的历史不足 ${years} 年，已跳转至较早起点`,
      });
      return;
    }
    jumpReplayToIndex(found, { blind: false, msg: `已跳转至约 ${years} 年前（${String(bars[found].time).slice(0, 10)}）` });
  };

  const jumpReplayByDate = (dateStr: string) => {
    const bars = fullReplayBarsRef.current;
    if (!bars.length || !dateStr) return;
    const found = bars.findIndex((b) => String(b.time).slice(0, 10) >= dateStr);
    const idx = found >= 0 ? found : bars.length - 1;
    jumpReplayToIndex(idx, { blind: false });
  };

  const startBlindRandom = () => {
    const bars = fullReplayBarsRef.current;
    if (!bars.length) return;
    const minIdx = 180;
    const maxIdx = bars.length - 121;
    if (maxIdx <= minIdx) {
      const fallback = Math.max(0, Math.min(bars.length - 2, Math.floor(bars.length * 0.5)));
      jumpReplayToIndex(fallback, {
        blind: true,
        msg: `该标的历史共 ${bars.length} 根（不足 301 根），已随机定位中段进入盲测`,
      });
      return;
    }
    const rand = minIdx + Math.floor(Math.random() * (maxIdx - minIdx + 1));
    jumpReplayToIndex(rand, {
      blind: true,
      msg: '盲测随机起点已就绪：标的名称、代码与真实年份已遮罩隐藏！',
    });
  };

  const handleSimBuy = (fraction: 1 | 0.5) => {
    const bar = fullReplayBarsRef.current[replayIdx];
    if (!bar) return;
    if (!Number.isFinite(bar.close) || bar.close <= 0) {
      const msg = '早期前复权价 ≤ 0，无法按负价模拟成交，请切换「不复权」或「后复权」再交易！';
      setSimWarn(msg);
      onToast(msg);
      return;
    }
    setReplaySim((prev) => {
      const spend = prev.cash * fraction;
      if (spend < 1) return prev;
      const qty = spend / (bar.close * (1 + REPLAY_FEE_RATE));
      const fee = qty * bar.close * REPLAY_FEE_RATE;
      const totalShares = prev.shares + qty;
      const totalCost = prev.shares * prev.avgCost + spend;
      const nextAvgCost = totalShares > 0 ? totalCost / totalShares : 0;
      const trade: ReplayTrade = {
        idx: replayIdx,
        date: String(bar.time).slice(0, 10),
        side: 'buy',
        price: bar.close,
        shares: qty,
        amount: spend,
        fee,
        fraction,
      };
      return {
        ...prev,
        cash: Math.max(0, prev.cash - spend),
        shares: totalShares,
        avgCost: nextAvgCost,
        openEntryIdx: prev.shares <= 1e-8 ? replayIdx : (prev.openEntryIdx ?? replayIdx),
        trades: [trade, ...prev.trades],
      };
    });
  };

  const handleSimSell = (fraction: 1 | 0.5) => {
    const bar = fullReplayBarsRef.current[replayIdx];
    if (!bar) return;
    if (!Number.isFinite(bar.close) || bar.close <= 0) {
      const msg = '早期前复权价 ≤ 0，无法按负价模拟成交，请切换「不复权」或「后复权」再交易！';
      setSimWarn(msg);
      onToast(msg);
      return;
    }
    setReplaySim((prev) => {
      if (prev.shares <= 1e-8) return prev;
      const sellQty = fraction === 1 ? prev.shares : prev.shares * 0.5;
      const gross = sellQty * bar.close;
      const fee = gross * REPLAY_FEE_RATE;
      const net = gross - fee;
      const pnl = net - sellQty * prev.avgCost;
      const pnlPct = prev.avgCost > 0 ? bar.close / prev.avgCost - 1 : 0;
      const remain = fraction === 1 ? 0 : prev.shares - sellQty;
      const trade: ReplayTrade = {
        idx: replayIdx,
        date: String(bar.time).slice(0, 10),
        side: 'sell',
        price: bar.close,
        shares: sellQty,
        amount: net,
        fee,
        pnl,
        pnlPct,
        fraction,
        entryIdx: prev.openEntryIdx ?? undefined,
        entryPrice: prev.avgCost > 0 ? prev.avgCost : undefined,
      };
      return {
        ...prev,
        cash: prev.cash + net,
        shares: remain < 1e-8 ? 0 : remain,
        avgCost: remain < 1e-8 ? 0 : prev.avgCost,
        openEntryIdx: remain < 1e-8 ? null : prev.openEntryIdx,
        rounds: prev.rounds + 1,
        wins: prev.wins + (pnl > 0 ? 1 : 0),
        trades: [trade, ...prev.trades],
      };
    });
  };

  const replayCurBar = replayOpen && replayTotal > 0 ? fullReplayBarsRef.current[replayIdx] || null : null;
  const replayStartBar = replayOpen && replayTotal > 0 ? fullReplayBarsRef.current[replayStartIdx] || null : null;
  const replayBarInfo = replayCurBar
    ? { close: replayCurBar.close, pct: replayCurBar.pctChg, label: String(replayCurBar.time).slice(0, 10) }
    : null;
  const replayEquity = useMemo(() => {
    if (!replayCurBar || replayCurBar.close <= 0) return replaySim.cash;
    return replaySim.cash + replaySim.shares * replayCurBar.close;
  }, [replaySim.cash, replaySim.shares, replayCurBar]);
  const replayReturnPct = replayEquity / REPLAY_INIT_CASH - 1;
  const replayBenchPct =
    replayCurBar && replayCurBar.close > 0 && replaySim.benchStartPrice && replaySim.benchStartPrice > 0
      ? replayCurBar.close / replaySim.benchStartPrice - 1
      : null;
  const replayWinRate = replaySim.rounds > 0 ? replaySim.wins / replaySim.rounds : null;
  const replayEnded = replayOpen && replayTotal > 0 && replayIdx >= replayTotal - 1;
  const showReplaySummary = replayOpen && replayTotal > 0 && (replayEnded || (blindActive && blindRevealed));
  const replayReviewText = useMemo(() => {
    if (!showReplaySummary) return '';
    const diff = replayBenchPct !== null ? replayReturnPct - replayBenchPct : null;
    const ddTxt = `最大回撤 ${fmtPct(replaySim.maxDrawdown, 1)}`;
    const wrTxt = replaySim.rounds > 0 ? `，共平仓 ${replaySim.rounds} 回合（胜率 ${((replaySim.wins / replaySim.rounds) * 100).toFixed(0)}%）` : '，期间未完成平仓回合';
    if (diff === null) {
      return `本轮模拟收益 ${fmtPct(replayReturnPct, 2, true)}，${ddTxt}${wrTxt}。`;
    }
    if (diff > 0.03) {
      return `跑赢同期买入持有基准 ${(diff * 100).toFixed(1)} 个百分点！${ddTxt}${wrTxt}，节奏把握优于死拿。`;
    }
    if (diff < -0.03) {
      return `跑输同期买入持有基准 ${Math.abs(diff * 100).toFixed(1)} 个百分点。${ddTxt}${wrTxt}，可复盘买卖点是否过早止盈或追高止损。`;
    }
    return `与同期买入持有基准基本持平（差值 ${(diff * 100).toFixed(1)}%）。${ddTxt}${wrTxt}，重点看回撤控制是否更从容。`;
  }, [showReplaySummary, replayReturnPct, replayBenchPct, replaySim.maxDrawdown, replaySim.rounds, replaySim.wins]);

  const replayPosVal = replayCurBar && replayCurBar.close > 0 ? replaySim.shares * replayCurBar.close : 0;
  const replayFloatPnl =
    replaySim.shares > 1e-8 && replaySim.avgCost > 0 && replayCurBar && replayCurBar.close > 0
      ? (replayCurBar.close - replaySim.avgCost) * replaySim.shares
      : 0;
  const replayFloatPct =
    replaySim.shares > 1e-8 && replaySim.avgCost > 0 && replayCurBar && replayCurBar.close > 0
      ? replayCurBar.close / replaySim.avgCost - 1
      : null;
  const replayPosPct =
    replaySim.shares > 1e-8 && replayCurBar && replayCurBar.close > 0
      ? Math.min(100, (replayPosVal / Math.max(1, replayEquity)) * 100)
      : 0;

  const revealBlindTest = () => {
    setBlindRevealed(true);
    setReplayPlaying(false);
    if (window.location.hash === '#pro/blind') {
      window.location.hash = `pro/${activePane.target.code}`;
    }
  };

  const toggleReplayMode = () => {
    if (replayOpen) {
      setReplayPlaying(false);
      setReplayOpen(false);
      setBlindActive(false);
      setBlindRevealed(false);
      blindStartDateRef.current = null;
      blindStartRatioRef.current = null;
      setSimWarn(null);
      setReplayKdata(null);
      setSideTab('smc');
      if (window.location.hash === '#pro/blind') {
        window.location.hash = `pro/${activePane.target.code}`;
      }
      // Restore prior fqt setting when exiting replay
      updateActivePane({ fqt: prevFqtBeforeReplayRef.current });
      return;
    }
    if (activeId === 'p0') setLayout(1);
    prevFqtBeforeReplayRef.current = activePane.fqt;
    setReplayOpen(true);
    setBlindActive(false);
    setBlindRevealed(false);
    setSmcMenuOpen(false);
    setIndMenuOpen(false);
    setCostMenuOpen(false);
    setPure(false);
    setSideTab('replay');
    setSideOpen(true);
    // Default replay simulation to 后复权 (fqt=2) for continuous positive dividend-adjusted returns.
    const patch: Partial<PaneState> = { fqt: 2 };
    if (!isDailyOrAbove(activePane.tf)) {
      patch.tf = '101';
    }
    updateActivePane(patch);
    onToast('已进入回放练习（右侧已展开「回测演练」，默认后复权口径）');
  };

  const toggleActiveFullHistory = () => {
    if (!isDailyOrAbove(activePane.tf)) {
      updateActivePane({ tf: '101', fullHistory: true });
      onToast('已切换至日K并拉取上市至今全量历史');
      return;
    }
    updateActivePane({ fullHistory: !activePane.fullHistory });
  };

  const showAnalysis = sideOpen && sideTab === 'masters' && !replayOpen;
  useEffect(()=>{ setActiveBundle(null); setLoadingMaster(true); },[activePane.target.secid,showAnalysis]);
  useFeed([activePane.target.secid,refreshTick,showAnalysis].join('/'),
    600, autoRefresh && showAnalysis, async current => {
    if (!showAnalysis) return;
    const t = activePane.target;
    const hasCuratedVal =
      !t.isEtf &&
      globalSnap?.stocks.some(
        (s) => s.code === t.code && s.val_series.filter((p) => p.pe !== null && p.pe > 0 && p.pe < 200).length >= 20,
      );

    await Promise.all([
      fetchKline(t.secid, 101, 1, 420).catch(() => []),
      fetchKline(t.secid, 102, 1, 265).catch(() => []),
      t.isEtf ? Promise.resolve([]) : fetchStockFinancials(t.code, t.exch).catch(() => []),
      t.isEtf ? Promise.resolve([]) : fetchStockCashflow(t.code, t.exch),
      t.isEtf ? Promise.resolve([]) : fetchStockDividends(t.code, t.exch),
      !t.isEtf && !hasCuratedVal ? fetchZzshareValuationHistory(t.code, t.exch) : Promise.resolve([]),
    ]).then(([dBars, wBars, fin, cf, dv, vh]) => {
      if (!current()) return;
      const bundle: MasterBundle = {
        dailyBars: dBars as KlineBar[],
        weeklyBars: wBars as KlineBar[],
        financials: fin as StockFinancial[],
        cashflow: cf as StockCashflowRow[],
        dividends: dv as StockDividendRow[],
        valHistory: vh as ValuationPoint[],
      };

      setActiveBundle(bundle);
      setLoadingMaster(false);
    });
  }, false);

  const activeMasterBundle = useMemo(() => {
    if (!showAnalysis || !globalSnap || !activeQuote || !activeBundle || activeQuote.secid !== activePane.target.secid) return null;
    const t = activePane.target;
    const daily = preciseDaily(activeBundle.dailyBars,activeQuote,'101',1);
    const tech = buildTechnicalDiagnosis(daily, activeQuote);
    if (t.isEtf) {
      const idx = matchIndexForEtf(t.code, activeQuote.name || t.name, globalSnap?.indices ?? []);
      const em = buildEtfMetrics(activeQuote, activeBundle.weeklyBars, daily, activeQuote.navInfo ?? null, idx);
      const report = evaluateEtfMasters({
        quote: activeQuote,
        etfMetrics: em,
        matchedIndex: idx,
        techDiag: tech,
        thermometerTemp: globalSnap?.thermometer.temperature,
        cn10y: globalSnap?.treasury?.cn10y,
        stylePref: masterStyle,
      });
      return { report, deep: null as DeepHealthReport | null, costEval: null };
    }
    const curatedMatch = globalSnap?.stocks.find((s) => s.code === t.code) ?? null;
    const live = buildLiveStockAnalysis(activeQuote, activeBundle.financials, activeBundle.weeklyBars, curatedMatch, activeBundle.valHistory);
    const deep = buildDeepHealth({
      quote: activeQuote,
      financials: activeBundle.financials,
      cashflow: activeBundle.cashflow,
      dividends: activeBundle.dividends,
      peBands: live.peBands,
      pbBands: live.pbBands,
      priceBands: live.priceBands,
      pe5yPct: live.pe5yPct,
      pb5yPct: live.pb5yPct,
      cn10y: globalSnap?.treasury?.cn10y,
      sectorHint: curatedMatch?.sector || activeQuote.sector,
    });
    const report = evaluateStockMasters({
      quote: activeQuote,
      financials: activeBundle.financials,
      deep,
      annRoe: live.annRoe,
      pe5yPct: live.pe5yPct,
      pb5yPct: live.pb5yPct,
      price5yPct: live.price5yPct,
      techDiag: tech,
      thermometerTemp: globalSnap?.thermometer.temperature,
      stylePref: masterStyle,
    });
    const costEval =
      activeCost && activeCost > 0
        ? evaluateCostBasis({
            costPrice: activeCost,
            currentPrice: activeQuote.price,
            anchors: deep.priceAnchors,
            sup60: tech.sup60,
            res60: tech.res60,
            decimals: activeQuote.decimals,
          })
        : null;
    return { report, deep, costEval };
  }, [showAnalysis, activeQuote, activeBundle, activePane.target, globalSnap, masterStyle, activeCost]);

  // Sync external initial target without clobbering a freshly selected Chinese name when hash echoes back code-only.
  useEffect(() => {
    if (!initialTarget) return;
    setPanes((prev) =>
      prev.map((p) => {
        if (p.id !== activeId) return p;
        if (p.target.secid === initialTarget.secid) {
          if (p.target.name !== p.target.code && initialTarget.name === initialTarget.code) return p;
        }
        return { ...p, target: initialTarget };
      }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTarget?.secid]);


  useEffect(()=>{
    const change=()=>setFullscreen(document.fullscreenElement===terminalRef.current)
    document.addEventListener('fullscreenchange',change)
    return ()=>document.removeEventListener('fullscreenchange',change)
  },[])
  useEffect(()=>{
    if(!fullscreen){setPure(false);return}
    const old=document.body.style.overflow
    document.body.style.overflow='hidden'
    return ()=>{document.body.style.overflow=old}
  },[fullscreen])
  useEffect(()=>{
    const id=requestAnimationFrame(()=>charts.current.forEach(c=>c.resize()))
    return ()=>cancelAnimationFrame(id)
  },[fullscreen,pure,sideOpen,replayOpen,layout,mobileToolsOpen,mobileDrawOpen])
  const toggleFullscreen=()=>{
    if(fullscreen){
      if(document.fullscreenElement) void document.exitFullscreen()
      setFullscreen(false)
    } else {
      if(window.innerWidth<=1080)setSideOpen(false)
      if(window.innerWidth<=768){setMobileToolsOpen(false);setMobileDrawOpen(false)}
      setFullscreen(true)
      terminalRef.current?.requestFullscreen?.().catch(()=>setFullscreen(true))
    }
  }
  useEffect(()=>{selectIndicator('')},[activeId])
  useEffect(()=>{try{localStorage.setItem(settingsKey,JSON.stringify(settings))}catch{}},[settings])
  // Esc exits fullscreen / closes popovers
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if(document.fullscreenElement===terminalRef.current)void document.exitFullscreen()
        setActiveDrawTool('cursor')
        setFullscreen(false);
        setSmcMenuOpen(false);
        setIndMenuOpen(false);
        setCostMenuOpen(false);
        setDropOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Outside click closes search dropdown
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setDropOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  // Debounced search
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setHits([]);
      return;
    }
    let alive = true;
    const t = window.setTimeout(() => {
      searchAShareAndEtf(q).then((res) => {
        if (!alive) return;
        setHits(res);
        setDropOpen(true);
      });
    }, 220);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [query]);

  const updateActivePane = (patch: Partial<PaneState>) => {
    setPanes((prev) => prev.map((p) => (p.id === activeId ? { ...p, ...patch } : p)));
  };

  const toggleMainInd = (name: string) => {
    const has = activePane.mainInds.includes(name);
    updateActivePane({
      mainInds: has ? activePane.mainInds.filter((x) => x !== name) : [...activePane.mainInds, name],
    });
  };

  const toggleSubInd = (name: string) => {
    const has = activePane.subInds.includes(name);
    updateActivePane({
      subInds: has ? activePane.subInds.filter((x) => x !== name) : [...activePane.subInds, name].slice(-3),
    });
  };

  const selectSymbolForActivePane = (item: WatchItem) => {
    setBlindActive(false);
    setBlindRevealed(false);
    updateActivePane({ target: item });
    setQuery('');
    setHits([]);
    setDropOpen(false);
    window.location.hash = `pro/${item.code}`;
  };

  const visiblePanes = replayOpen ? [activePane] : panes.slice(0, layout);
  const handleQuoteUpdate = useCallback((paneId: string, q: LiveQuote | null) => {
    setQuotesMap(prev => q && !acceptsQuote(prev[paneId] ?? null,q) ? prev : { ...prev, [paneId]: q });
  }, []);
  const handleSmcUpdate = useCallback((paneId: string, smc: SmcOutput | null) => {
    setSmcMap((prev) => ({ ...prev, [paneId]: smc }));
  }, []);
  const handleBarsMetaUpdate = useCallback((paneId: string, meta: BarsMeta | null) => {
    setBarsMetaMap((prev) => ({ ...prev, [paneId]: meta }));
  }, []);

  const names=[...activePane.mainInds,...activePane.subInds]
  const removeIndicator=(name:string)=>{
    if(!names.includes(name))return false
    if(MAIN_INDICATORS.includes(name))toggleMainInd(name)
    else toggleSubInd(name)
    selectIndicator('')
    return true
  }
  const isWatched = watchlist.some((w) => w.secid === activePane.target.secid);

  return (
    <div ref={terminalRef} className={`pro-terminal ${pure?"is-pure":""} ${darkMode ? 'is-dark' : 'is-light'} ${fullscreen ? 'is-fullscreen' : ''}`}>
      {/* Top Workspace Control Bar */}
      <header className="pro-topbar">
        <div className="pro-top-left">
          <div className="pro-search-wrap" ref={searchRef}>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (hits[0]) selectSymbolForActivePane(hits[0]);
              }}
            >
              <input
                type="search"
                className="pro-search-input"
                placeholder="搜 A 股 / ETF…"
                value={query}
                onFocus={() => { if (hits.length) setDropOpen(true); }}
                onChange={(e) => setQuery(e.target.value)}
              />
            </form>
            {dropOpen && query.trim() && (
              <div className="search-dropdown">
                {hits.length === 0 && <div className="search-empty muted-sm">未找到匹配标的</div>}
                {hits.map((h) => (
                  <button
                    key={h.secid}
                    type="button"
                    className="search-option"
                    onClick={() => selectSymbolForActivePane({ code: h.code, name: h.name, secid: h.secid, exch: h.exch, isEtf: h.isEtf })}
                  >
                    <span className="search-opt-name">
                      <strong>{h.name}</strong>
                      <span className="mono muted-sm">{h.code}</span>
                    </span>
                    <span className={`search-type ${h.isEtf ? 'is-etf' : ''}`}>{h.typeLabel}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <select
            className="pro-btn mono pro-mobile-secondary"
            value={activePane.fqt}
            onChange={(e) => updateActivePane({ fqt: Number(e.target.value) as 0 | 1 | 2 })}
            aria-label="复权"
          >
            <option value={1}>前复权</option>
            <option value={0}>不复权</option>
            <option value={2}>后复权</option>
          </select>

          {/* Indicator Picker Popover */}
          <div className="pro-pop-wrap">
            <button
              type="button"
              className={`pro-btn ${indMenuOpen ? 'active' : ''}`}
              onClick={() => { setIndMenuOpen((v) => !v); setSmcMenuOpen(false); setCostMenuOpen(false); }}
            >
              指标 ({activePane.mainInds.length + activePane.subInds.length})
            </button>
            {indMenuOpen && (
              <div className="pro-popover">
                <div className="pro-pop-title">主图叠加</div>
                <div className="pro-pop-grid">
                  {MAIN_INDICATORS.map((ind) => (
                    <button
                      key={ind}
                      type="button"
                      className={`pro-chip mono ${activePane.mainInds.includes(ind) ? 'active' : ''}`}
                      onClick={() => toggleMainInd(ind)}
                    >
                      {ind}
                    </button>
                  ))}
                </div>
                <div className="pro-pop-title" style={{ marginTop: 10 }}>副图指标（最多 3 个）</div>
                <div className="pro-pop-grid">
                  {SUB_INDICATORS.map((ind) => (
                    <button
                      key={ind}
                      type="button"
                      className={`pro-chip mono ${activePane.subInds.includes(ind) ? 'active' : ''}`}
                      onClick={() => toggleSubInd(ind)}
                    >
                      {ind}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* SMC Smart Money Concepts Toggle & Config */}
          <div className="pro-pop-wrap">
            <button
              type="button"
              className={`pro-btn ${smcConfig.enabled ? 'is-gold' : ''}`}
              onClick={() => { setSmcMenuOpen((v) => !v); setIndMenuOpen(false); setCostMenuOpen(false); }}
            >
              SMC 聪明钱 {smcConfig.enabled ? '●' : '○'}
            </button>
            {smcMenuOpen && (
              <div className="pro-popover wide">
                <label className="pro-check-row strong">
                  <input
                    type="checkbox"
                    checked={smcConfig.enabled}
                    onChange={(e) => onUpdateSmcConfig({ ...smcConfig, enabled: e.target.checked })}
                  />
                  <span>启用 SMC 聪明钱指标（LuxAlgo 中文版）</span>
                </label>
                <div className="pro-pop-checks">
                  {([
                    ['showSwingStructure', '摆动结构 (BOS / CHoCH)'],
                    ['showSwingOB', '摆动订单块 (OB)'],
                    ['showFVG', '公允价值缺口 (FVG)'],
                    ['showInternalStructure', '内部结构 (BOS / CHoCH)'],
                    ['showInternalOB', '内部订单块'],
                    ['showEQHL', '等高/等低点 (EQH/EQL)'],
                    ['showZones', '溢价 / 均衡 / 折价区'],
                  ] as const).map(([k, lbl]) => (
                    <label key={k} className="pro-check-row">
                      <input
                        type="checkbox"
                        checked={Boolean(smcConfig[k])}
                        disabled={!smcConfig.enabled}
                        onChange={(e) => onUpdateSmcConfig({ ...smcConfig, [k]: e.target.checked })}
                      />
                      <span>{lbl}</span>
                    </label>
                  ))}
                </div>
                <div className="pro-pop-row">
                  <span>摆动周期</span>
                  <div className="pro-pop-grid">
                    {[20, 35, 50].map((len) => (
                      <button
                        key={len}
                        type="button"
                        className={`pro-chip mono ${smcConfig.swingLength === len ? 'active' : ''}`}
                        onClick={() => onUpdateSmcConfig({ ...smcConfig, swingLength: len })}
                      >
                        {len}
                      </button>
                    ))}
                  </div>
                </div>
                <p className="pro-pop-credit">
                  移植自 LuxAlgo Smart Money Concepts（CC BY-NC-SA 4.0）
                </p>
              </div>
            )}
          </div>

          {/* Personal Cost Line Popover (disabled while blind test hides target identity) */}
          <div className="pro-pop-wrap pro-mobile-secondary">
            <button
              type="button"
              className={`pro-btn ${activeCost !== null && !replayBlindMask ? 'active' : ''}`}
              disabled={replayBlindMask}
              title={replayBlindMask ? '盲测期间已禁用成本线以免泄露标的' : '设置个人持仓成本参考线'}
              onClick={() => {
                if (replayBlindMask) return;
                setCostInput(activeCost !== null ? String(activeCost) : '');
                setCostMenuOpen((v) => !v);
                setSmcMenuOpen(false);
                setIndMenuOpen(false);
              }}
            >
              {replayBlindMask ? '成本线(隐)' : `成本线${activeCost !== null ? ` ¥${activeCost}` : ''}`}
            </button>
            {costMenuOpen && !replayBlindMask && (
              <div className="pro-popover">
                <div className="pro-pop-title">{activePane.target.name} · 个人持仓成本线</div>
                <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                  <input
                    type="number"
                    step="0.001"
                    className="pro-search-input"
                    style={{ width: 120 }}
                    placeholder="输入成本价"
                    value={costInput}
                    onChange={(e) => setCostInput(e.target.value)}
                  />
                  <button
                    type="button"
                    className="pro-btn is-gold"
                    onClick={() => {
                      const val = Number(costInput);
                      if (Number.isFinite(val) && val > 0) {
                        onSetCostLine(activePane.target.secid, val);
                        onToast(`已标注成本线 ¥${val}`);
                      }
                      setCostMenuOpen(false);
                    }}
                  >
                    保存
                  </button>
                </div>
                {activeCost !== null && (
                  <button
                    type="button"
                    className="pro-chip"
                    style={{ marginTop: 8, width: '100%' }}
                    onClick={() => {
                      onSetCostLine(activePane.target.secid, null);
                      setCostMenuOpen(false);
                      onToast('已清除成本线');
                    }}
                  >
                    清除成本线
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="pro-top-right">
          {/* Mobile-only compact drawer toggles */}
          <button
            type="button"
            className={`pro-btn pro-mobile-only ${mobileDrawOpen || activeDrawTool !== 'cursor' ? 'active' : ''}`}
            onClick={() => setMobileDrawOpen((v) => !v)}
          >
            画线
          </button>
          <button
            type="button"
            className={`pro-btn pro-mobile-only ${mobileToolsOpen ? 'active' : ''}`}
            onClick={() => setMobileToolsOpen((v) => !v)}
          >
            工具
          </button>

          {/* Layout 1 / 2 / 4 */}
          {!replayOpen && (
            <div className="pro-seg pro-mobile-secondary">
              {([1, 2, 4] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  className={`pro-seg-btn mono ${layout === m ? 'active' : ''}`}
                  onClick={() => {setLayout(m);if(!panes.slice(0,m).includes(activePane))setActiveId("p0")}}
                  title={`${m} 图分屏`}
                >
                  {m === 1 ? '单图' : m === 2 ? '双图' : '四图'}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            className={`pro-btn pro-full-btn pro-mobile-secondary ${activePane.fullHistory ? 'is-gold' : ''}`}
            onClick={toggleActiveFullHistory}
            disabled={replayOpen}
            title="为当前窗格拉取上市至今全部历史 K 线（支持日K/周K/月K）"
          >
            {activePane.fullHistory ? '全历史已开' : '全部历史'}
          </button>
          {!replayOpen && activeMeta?.isFull && (
            <span className="pro-meta-chip mono pro-mobile-secondary">
              {activeMeta.first.slice(0, 4)}~{activeMeta.last.slice(0, 4)} · {activeMeta.count}根
            </span>
          )}
          <button
            type="button"
            className={`pro-btn pro-replay-btn ${replayOpen ? 'is-gold' : ''}`}
            onClick={toggleReplayMode}
            title="进入沉浸式全历史 K 线回放与盲测训练营"
          >
            {replayOpen ? '退出回放' : '回放练习'}
          </button>

          {!replayOpen && (
            <>
              <button
                type="button"
                className={`pro-btn pro-mobile-secondary ${autoRefresh ? 'is-gold' : ''}`}
                onClick={toggleAuto}
                title="盘中报价每 5 秒、图表每 15 秒刷新"
              >
                {autoRefresh ? '自动刷新中' : '恢复自动刷新'}
              </button>
              <button
                type="button"
                className="pro-btn pro-mobile-secondary"
                onClick={() => {
                  setRefreshTick((v) => v + 1);
                }}
              >
                刷新
              </button>
            </>
          )}
          <button
            type="button"
            className="pro-btn pro-mobile-secondary"
            onClick={() => onToggleWatch(activePane.target)}
            disabled={replayBlindMask}
          >
            {replayBlindMask ? '盲测中' : isWatched ? '已自选' : '加自选'}
          </button>
          <button type="button" className="pro-btn pro-mobile-secondary" onClick={onToggleDark}>
            {darkMode ? '浅色' : '深色'}
          </button>
          {fullscreen && <button className="pro-btn" onClick={()=>setPure(v=>!v)}>{pure?'恢复工具':'纯图模式'}</button>}
          <button type="button" className="pro-btn pro-mobile-secondary" onClick={() => {setPure(false);setSideOpen(pure?true:!sideOpen)}}>
            {sideOpen && !pure ? '隐侧栏' : '显侧栏'}
          </button>
          <button type="button" className="pro-btn" onClick={toggleFullscreen}>
            {fullscreen ? '退出全屏' : '全屏'}
          </button>
        </div>
      </header>

      <div className={`pro-extras ${mobileToolsOpen ? 'is-mobile-open' : ''}`}>
        <select className="pro-mobile-only" aria-label="复权" value={activePane.fqt} onChange={(e) => updateActivePane({ fqt: Number(e.target.value) as 0 | 1 | 2 })}>
          <option value={1}>前复权</option><option value={0}>不复权</option><option value={2}>后复权</option>
        </select>
        <select aria-label="坐标轴" value={axis} onChange={e=>setAxis(e.target.value)}>
          <option value="normal">线性</option><option value="logarithm">对数 Log</option><option value="percentage">百分比 %</option>
        </select>
        <select aria-label="K线形态" value={form} onChange={e=>setForm(e.target.value as Form)}>
          <option value="candle_solid">实心蜡烛</option><option value="candle_stroke">空心蜡烛</option>
          <option value="ohlc">美国线 OHLC</option><option value="ha">平均 K 线 HA</option>
        </select>
        <button type="button" className="pro-btn pro-mobile-only" onClick={onToggleDark}>{darkMode ? '浅色' : '深色'}</button>
        <button type="button" className="pro-btn pro-mobile-only" onClick={() => setRefreshTick((v) => v + 1)}>刷新</button>
        <button type="button" className="pro-btn pro-mobile-only" onClick={toggleActiveFullHistory} disabled={replayOpen}>
          {activePane.fullHistory ? '全历史已开' : '全部历史'}
        </button>
        <button type="button" className="pro-btn pro-mobile-only" onClick={() => {setPure(false);setSideOpen(pure?true:!sideOpen)}}>
          {sideOpen && !pure ? '隐侧栏' : '显侧栏'}
        </button>
        <button type="button" className="pro-btn pro-mobile-only" onClick={() => onToggleWatch(activePane.target)} disabled={replayBlindMask}>
          {replayBlindMask ? '盲测中' : isWatched ? '已自选' : '加自选'}
        </button>
        <button className="pro-btn" onClick={()=>{
          const chart=charts.current.get(activeId)
          if(!chart)return
          const a=document.createElement('a')
          a.href=chart.getConvertPictureUrl(true,'png',darkMode?'#0F1216':'#FAF8F4')
          a.download=replayBlindMask?'盲测.png':[activePane.target.code,activeQuote?.name||activePane.target.name,activePane.tf,new Date().toISOString().slice(0,10)].join('_')+'.png'
          a.click()
        }}>导出 PNG</button>
        {!replayOpen && 'Notification' in window && <button className="pro-btn" onClick={async()=>{
          if(notify){setNotify(false);return}
          const ok=await Notification.requestPermission()==='granted'
          setNotify(ok)
          if(!ok)onToast('未获通知权限，保留站内提醒')
        }}>{notify?'关闭系统通知':'系统通知'}</button>}
        <ProIndicators key={activeId} names={names} chart={charts.current.get(activeId)} settings={settings} update={setSettings}
          selected={indicator} select={selectIndicator} remove={removeIndicator}/>
      </div>
      {/* Slim 1-Row TradingView-Style Bar Replay Transport Strip */}
      {replayOpen && (
        <section className="pro-replay-transport" aria-label="K线回放播放控制条">
          <span className={`pro-replay-mode-badge mono ${replayBlindMask ? 'is-blind' : ''}`}>
            {replayBlindMask ? '盲测' : '回放'}
          </span>

          {!replayBlindMask && (
            <label className="pro-replay-date-lbl mono" title="选择回放起点日期">
              <span>起点</span>
              <input
                type="date"
                className="pro-replay-date-input mono"
                value={replayDateInput}
                disabled={replayLoading || !replayTotal}
                onChange={(e) => {
                  setReplayDateInput(e.target.value);
                  if (e.target.value) jumpReplayByDate(e.target.value);
                }}
              />
            </label>
          )}

          <button
            type="button"
            className={`pro-replay-chip is-blind-btn ${replayBlindMask ? 'active' : ''}`}
            disabled={replayLoading || !replayTotal}
            onClick={startBlindRandom}
            title="随机抽取历史中段（至少留 180 根前序 + 120 根后续），遮罩名称/代码/年份盲测"
          >
            盲测随机起点
          </button>

          <button
            type="button"
            className={`pro-replay-btn-main ${replayPlaying ? 'is-playing' : ''}`}
            disabled={replayLoading || !replayTotal || replayEnded}
            onClick={() => setReplayPlaying((v) => !v)}
            title="快捷键：空格键 Space"
          >
            {replayPlaying ? '⏸ 暂停' : '▶ 播放'}
          </button>

          <button
            type="button"
            className="pro-replay-chip mono"
            disabled={replayLoading || !replayTotal || replayEnded}
            onClick={() => {
              setReplayPlaying(false);
              setReplayIdx((p) => Math.min(replayTotal - 1, p + 1));
            }}
            title="快捷键：右方向键 →"
          >
            +1根
          </button>
          <button
            type="button"
            className="pro-replay-chip mono"
            disabled={replayLoading || !replayTotal || replayEnded}
            onClick={() => {
              setReplayPlaying(false);
              setReplayIdx((p) => Math.min(replayTotal - 1, p + 5));
            }}
          >
            +5根
          </button>

          <div className="pro-replay-speeds" role="group" aria-label="播放倍速">
            {([1, 2, 5] as const).map((sp) => (
              <button
                key={sp}
                type="button"
                className={`pro-replay-speed-btn mono ${replaySpeed === sp ? 'active' : ''}`}
                onClick={() => setReplaySpeed(sp)}
              >
                {sp}x
              </button>
            ))}
          </div>

          <div className="pro-replay-slider-wrap">
            <input
              type="range"
              className="pro-replay-slider"
              min={replaySim.trades.length ? replayIdx : replayBlindMask ? replayStartIdx : 0}
              title="交易后仅可向前播放，回退请先重置模拟"
              max={Math.max(0, replayTotal - 1)}
              value={Math.min(replayIdx, Math.max(0, replayTotal - 1))}
              disabled={replayLoading || replayTotal <= 1}
              onChange={(e) => {
                const next = Number(e.target.value);
                if ((replaySim.trades.length && next < replayIdx) || (replayBlindMask && next < replayStartIdx)) return;
                setReplayPlaying(false);
                if (next < replayIdx) {
                  jumpReplayToIndex(next, { keepReveal: true });
                  return;
                }
                setReplayIdx(next);
                if (!replayBlindMask && fullReplayBarsRef.current[next]) {
                  setReplayDateInput(String(fullReplayBarsRef.current[next].time).slice(0, 10));
                }
              }}
            />
            <span className="pro-replay-pos mono">
              {replayLoading
                ? '加载中…'
                : replayError
                ? '加载失败'
                : replayBlindMask
                ? `${replayIdx - replayStartIdx + 1}步`
                : `${replayIdx + 1}/${replayTotal}${replayCurBar ? ` · ${String(replayCurBar.time).slice(0, 10)}` : ''}`}
            </span>
          </div>

          <button
            type="button"
            className="pro-replay-chip is-exit"
            onClick={toggleReplayMode}
          >
            退出回放
          </button>
        </section>
      )}

      {/* Main Pro Body: Left Drawing Rail + Center Chart Grid + Right SMC/Watchlist Panel */}
      <div className={`pro-body ${sideOpen && !pure ? 'with-side' : ''}`}>
        {/* Left Drawing Toolbar */}
        <aside className={`pro-draw-rail ${mobileDrawOpen || activeDrawTool !== 'cursor' ? 'is-mobile-open' : ''}`} aria-label="画线工具栏">
          <button className={`draw-btn ${mode!=='normal'?'active':''}`} title="磁铁吸附 · 关 / 弱 / 强" onClick={()=>setMode(mode==='normal'?'weak_magnet':mode==='weak_magnet'?'strong_magnet':'normal')}>
            {mode==='normal'?'磁关':mode==='weak_magnet'?'弱磁':'强磁'}
          </button>
          {DRAW_TOOLS.map((t) => (
            <button
              key={t.key}
              type="button"
              className={`draw-btn ${activeDrawTool === t.key ? 'active' : ''}`}
              title={t.title}
              onClick={() => setActiveDrawTool(t.key)}
            >
              {t.label}
            </button>
          ))}
          <button
            type="button"
            className="draw-btn is-danger"
            title="清除当前标的画线"
            onClick={() => {
              setDrawResetSignal((v) => v + 1);
              onToast('已清除当前标的画线');
            }}
          >
            清空
          </button>
        </aside>

        {/* Center Multi-Chart Grid */}
        <div className={`pro-grid layout-${replayOpen ? 1 : layout}`}>
          {visiblePanes.map((p) => (
            <ProChartPane
              key={p.id}
              workspace={{charts,form,axis,mode,legendMode,onCycleLegend:cycleLegendMode,settings,indicator,selectIndicator,deleteIndicator:()=>removeIndicator(indicator),notify}}
              pane={p}
              isActive={p.id === activeId}
              dark={darkMode}
              smcConfig={smcConfig}
              activeDrawTool={activeDrawTool}
              drawResetSignal={drawResetSignal}
              refreshTick={refreshTick}
              autoRefresh={autoRefresh}
              savedDrawings={drawingsBySecid[p.target.secid] || []}
              costPrice={costLines[p.target.secid] ?? null}
              replayActive={replayOpen && p.id === activePane.id}
              replayLoading={replayOpen && p.id === activePane.id ? replayLoading : false}
              replayError={replayOpen && p.id === activePane.id ? replayError : null}
              replayData={replayOpen && p.id === activePane.id ? replayKdata : null}
              replayIdx={replayOpen && p.id === activePane.id ? replayIdx : 0}
              replayResetSeq={replayOpen && p.id === activePane.id ? replayResetSeq : 0}
              replayBlindMask={replayOpen && p.id === activePane.id && replayBlindMask}
              replayDecimals={replayDecimals}
              replayBarInfo={replayOpen && p.id === activePane.id ? replayBarInfo : null}
              replaySimOverlay={
                replayOpen && p.id === activePane.id
                  ? { trades: replaySim.trades, shares: replaySim.shares, avgCost: replaySim.avgCost, curIdx: replayIdx }
                  : null
              }
              onFocus={() => setActiveId(p.id)}
              onChangeSubInds={(next) =>
                setPanes((prev) => prev.map((x) => (x.id === p.id ? { ...x, subInds: next } : x)))
              }
              onChangeTf={(tf) =>
                setPanes((prev) =>
                  prev.map((x) =>
                    x.id === p.id
                      ? {
                          ...x,
                          tf,
                          fullHistory: isDailyOrAbove(tf) ? x.fullHistory : false,
                        }
                      : x,
                  ),
                )
              }
              onQuoteUpdate={handleQuoteUpdate}
              onSmcUpdate={handleSmcUpdate}
              onBarsMetaUpdate={handleBarsMetaUpdate}
              onDrawToolUsed={() => setActiveDrawTool('cursor')}
              onPersistDrawings={onSaveDrawings}
            />
          ))}
        </div>

        {/* Right Panel: Replay Practice / SMC Plain Interpretation / Masters / Watchlist */}
        {sideOpen && !pure && (
          <aside className="pro-side-panel pro-side">
            <div className="pro-side-tabs">
              {replayOpen && (
                <button type="button" className={sideTab === 'replay' ? 'active' : ''} onClick={() => setSideTab('replay')}>
                  回测演练
                </button>
              )}
              <button type="button" className={sideTab === 'smc' ? 'active' : ''} onClick={() => setSideTab('smc')}>
                SMC 解读
              </button>
              <button type="button" className={sideTab === 'masters' ? 'active' : ''} onClick={() => setSideTab('masters')}>
                大师会诊
              </button>
              <button type="button" className={sideTab === 'watch' ? 'active' : ''} onClick={() => setSideTab('watch')}>
                自选 ({watchlist.length})
              </button>
            </div>

            {replayBlindMask && sideTab !== 'smc' && sideTab !== 'replay' ? (
              <div className="pro-smc-panel pro-blind-shield">
                <strong>盲测信息保护已开启</strong>
                <p className="muted-sm">
                  为避免泄露真实标的、历史基本面或未来走势，盲测期间已屏蔽「大师会诊」与「自选列表」。
                </p>
                <p className="muted-sm">
                  可切回「回测演练」继续下单或「SMC 解读」查看仅基于当前可见 K 线实时计算的技术结构。
                </p>
                <button
                  type="button"
                  className="pro-btn is-gold"
                  onClick={revealBlindTest}
                >
                  揭晓盲测答案
                </button>
              </div>
            ) : sideTab === 'replay' && replayOpen ? (
              <div className="pro-smc-panel pro-replay-side">
                <div className="pro-smc-head">
                  <strong>{replayBlindMask ? '神秘盲测标的' : activeQuote?.name || activePane.target.name}</strong>
                  <span className="mono muted-sm">{replayBlindMask ? '••••••' : activePane.target.code}</span>
                </div>

                <div className="pro-replay-side-meta mono muted-sm">
                  {replayLoading
                    ? '正在加载上市至今全量历史 K 线…'
                    : replayError
                    ? replayError
                    : replayBlindMask
                    ? `已盲测 ${Math.max(0, replayIdx - replayStartIdx)} 步 · 起点与年份已遮罩`
                    : `${String(fullReplayBarsRef.current[0]?.time || '').slice(0, 7)} ~ ${String(fullReplayBarsRef.current[replayTotal - 1]?.time || '').slice(0, 7)} · 共 ${replayTotal} 根`}
                </div>

                {/* Quick Start Jumps */}
                <div className="pro-replay-side-jumps">
                  {([1, 3, 5, 10] as const).map((y) => (
                    <button
                      key={y}
                      type="button"
                      className="pro-replay-chip"
                      disabled={replayLoading || !replayTotal}
                      onClick={() => jumpReplayByYears(y)}
                    >
                      {y}年前
                    </button>
                  ))}
                  <button
                    type="button"
                    className={`pro-replay-chip is-blind-btn ${replayBlindMask ? 'active' : ''}`}
                    disabled={replayLoading || !replayTotal}
                    onClick={startBlindRandom}
                  >
                    盲测
                  </button>
                </div>

                {/* Blind Test Reveal Section */}
                {replayBlindMask && (
                  <div className="pro-replay-side-blind">
                    <span>零未来盲测进行中，名称、代码与年份已隐藏。</span>
                    <button
                      type="button"
                      className="pro-replay-chip is-reveal-btn"
                      onClick={revealBlindTest}
                    >
                      揭晓盲测
                    </button>
                  </div>
                )}

                {/* Order Execution Buttons */}
                <div className="pro-replay-side-orders">
                  <button
                    type="button"
                    className="pro-sim-btn is-buy"
                    disabled={replayLoading || !replayTotal || replaySim.cash < 1}
                    onClick={() => handleSimBuy(1)}
                  >
                    全仓买
                  </button>
                  <button
                    type="button"
                    className="pro-sim-btn is-buy"
                    disabled={replayLoading || !replayTotal || replaySim.cash < 1}
                    onClick={() => handleSimBuy(0.5)}
                  >
                    半仓买
                  </button>
                  <button
                    type="button"
                    className="pro-sim-btn is-sell"
                    disabled={replayLoading || !replayTotal || replaySim.shares <= 1e-8}
                    onClick={() => handleSimSell(0.5)}
                  >
                    卖一半
                  </button>
                  <button
                    type="button"
                    className="pro-sim-btn is-sell"
                    disabled={replayLoading || !replayTotal || replaySim.shares <= 1e-8}
                    onClick={() => handleSimSell(1)}
                  >
                    清仓卖
                  </button>
                </div>

                <div className="pro-replay-side-reset-row mono">
                  <span className="muted-sm">
                    {replaySim.shares > 1e-8 ? `仓位 ${replayPosPct.toFixed(0)}%` : '当前空仓'}
                    {' · '}
                    {activePane.fqt === 2 ? '后复权' : activePane.fqt === 0 ? '不复权' : '前复权'}
                  </span>
                  <button
                    type="button"
                    className="pro-replay-chip"
                    disabled={replayLoading || !replayTotal}
                    onClick={() => {
                      setReplaySim(makeEmptySim(replayIdx, replayCurBar?.close ?? null));
                      setReplayStartIdx(replayIdx);
                      onToast('模拟账户已重置为 ¥100,000');
                    }}
                  >
                    重置模拟
                  </button>
                </div>

                {simWarn && <div className="pro-sim-warn">{simWarn}</div>}

                {/* Account Scorecard */}
                <div className="pro-replay-side-stats mono">
                  <div className="pro-sim-stat">
                    <span>总权益</span>
                    <strong>{fmtMoney(replayEquity)}</strong>
                  </div>
                  <div className="pro-sim-stat">
                    <span>总收益</span>
                    <strong className={chgClass(replayReturnPct)}>{fmtPct(replayReturnPct, 2, true)}</strong>
                  </div>
                  <div className="pro-sim-stat">
                    <span>买入持有基准</span>
                    <strong className={replayBenchPct !== null ? chgClass(replayBenchPct) : ''}>
                      {replayBenchPct !== null ? fmtPct(replayBenchPct, 2, true) : '—'}
                    </strong>
                  </div>
                  <div className="pro-sim-stat">
                    <span>最大回撤</span>
                    <strong className="down">{fmtPct(replaySim.maxDrawdown, 2)}</strong>
                  </div>
                  <div className="pro-sim-stat">
                    <span>胜率 / 回合</span>
                    <strong>
                      {replayWinRate !== null ? `${(replayWinRate * 100).toFixed(0)}%` : '—'} / {replaySim.rounds}
                    </strong>
                  </div>
                  <div className="pro-sim-stat">
                    <span>可用现金</span>
                    <strong>{fmtMoney(replaySim.cash)}</strong>
                  </div>
                  <div className="pro-sim-stat">
                    <span>持仓均价</span>
                    <strong>{replaySim.shares > 1e-8 && replaySim.avgCost > 0 ? replaySim.avgCost.toFixed(replayDecimals) : '—'}</strong>
                  </div>
                  <div className="pro-sim-stat">
                    <span>浮盈亏</span>
                    <strong className={replayFloatPct !== null ? chgClass(replayFloatPct) : ''}>
                      {replayFloatPct !== null
                        ? `${replayFloatPnl >= 0 ? '+' : ''}${Math.round(replayFloatPnl)} (${fmtPct(replayFloatPct, 1, true)})`
                        : '—'}
                    </strong>
                  </div>
                </div>

                <p className="pro-sim-fee mono">
                  单边手续费 0.03%（不含印花税/T+1/100股整手约束{form === 'ha' ? ' · HA 标记成交取真实收盘价' : ''}）
                </p>

                {showReplaySummary && (
                  <div className="pro-replay-summary">
                    <strong>
                      复盘揭晓：{activeQuote?.name || activePane.target.name}（{activePane.target.code}）
                    </strong>
                    <span className="mono">
                      区间：{replayStartBar ? String(replayStartBar.time).slice(0, 10) : '—'} ~ {replayCurBar ? String(replayCurBar.time).slice(0, 10) : '—'}
                    </span>
                    <p>{replayReviewText}</p>
                  </div>
                )}

                {/* Scrollable Trade Execution Log */}
                <div className="pro-replay-side-trades">
                  <div className="pro-replay-side-trades-head">
                    <strong>成交流水</strong>
                    <span className="mono muted-sm">{replaySim.trades.length} 笔</span>
                  </div>
                  {replaySim.trades.length === 0 ? (
                    <div className="muted-sm">暂无成交记录，推进 K 线后点击上方按钮演练。</div>
                  ) : (
                    <div className="pro-replay-trade-list mono">
                      {replaySim.trades.map((tr, i) => (
                        <div key={`${tr.idx}-${tr.side}-${i}`} className={`pro-replay-trade-row ${tr.side === 'buy' ? 'is-buy' : 'is-sell'}`}>
                          <span className="pro-trade-side">{tr.side === 'buy' ? '买' : '卖'}</span>
                          <span className="pro-trade-px">{tr.price.toFixed(replayDecimals)}</span>
                          <span className="pro-trade-date muted-sm">
                            {replayBlindMask ? `第${tr.idx - replayStartIdx + 1}步` : tr.date.slice(2)}
                          </span>
                          <span className={`pro-trade-pnl ${tr.pnl !== undefined ? chgClass(tr.pnl) : ''}`}>
                            {tr.pnl !== undefined
                              ? `${tr.pnl >= 0 ? '+' : ''}${tr.pnl.toFixed(0)}${tr.pnlPct !== undefined ? ` (${tr.pnlPct >= 0 ? '+' : ''}${(tr.pnlPct * 100).toFixed(1)}%)` : ''}`
                              : `¥${Math.round(tr.amount)}`}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : sideTab === 'masters' ? (
              <div className="pro-smc-panel pro-masters-panel">
                <div className="pro-smc-head">
                  <strong>{activeQuote?.name || activePane.target.name}</strong>
                  <span className="mono muted-sm">{activePane.target.code}</span>
                </div>

                <div className="pro-style-row">
                  {MASTER_STYLES.map((st) => (
                    <button
                      key={st.key}
                      type="button"
                      className={`pro-chip ${masterStyle === st.key ? 'active' : ''}`}
                      onClick={() => onChangeMasterStyle(st.key)}
                    >
                      {st.short}
                    </button>
                  ))}
                </div>

                {loadingMaster && <div className="muted-sm">正在抓取 F10 财报、现金流与分红…</div>}
                {!loadingMaster && activeMasterBundle ? (
                  <>
                    <div className={`pro-smc-bias tone-${activeMasterBundle.report.verdictTone}`}>
                      <span>综合 {activeMasterBundle.report.compositeScore} 分</span>
                      <strong>{activeMasterBundle.report.verdictLabel}</strong>
                    </div>

                    {activeMasterBundle.report.dcaMultiple && (
                      <div className="pro-smc-kv">
                        <span>定投节奏</span>
                        <strong className="mono">{activeMasterBundle.report.dcaMultiple}</strong>
                      </div>
                    )}

                    {activeMasterBundle.deep && (activeMasterBundle.deep.dangerCount > 0 || activeMasterBundle.deep.warnCount > 0) && (
                      <div className={`pro-flag-strip ${activeMasterBundle.deep.dangerCount > 0 ? 'is-danger' : 'is-warn'}`}>
                        财务排雷：红牌 {activeMasterBundle.deep.dangerCount} · 提醒 {activeMasterBundle.deep.warnCount}
                      </div>
                    )}

                    {activeMasterBundle.costEval && (
                      <div className="pro-cost-mini mono">
                        成本 ¥{activeMasterBundle.costEval.costPrice.toFixed(activeQuote?.decimals ?? 2)} · 盈亏{' '}
                        <span className={chgClass(activeMasterBundle.costEval.pnlPct)}>
                          {fmtPct(activeMasterBundle.costEval.pnlPct, 1, true)}
                        </span>
                        {activeMasterBundle.costEval.marginVsFairPct !== null && (
                          <> · 距中枢 {activeMasterBundle.costEval.marginVsFairPct >= 0 ? '折价' : '溢价'}{Math.abs(activeMasterBundle.costEval.marginVsFairPct * 100).toFixed(0)}%</>
                        )}
                      </div>
                    )}

                    <p className="muted-sm">{analysisStamp(activeQuote,activeBundle?.financials[0]?.report_date,activeBundle?.dailyBars.slice(-1)[0]?.label)}</p><p className="pro-master-plan">{activeMasterBundle.report.actionPlan} · 覆盖 {activeMasterBundle.report.evidence.coverage}% · 规则推演</p>

                    <div className="pro-master-list">
                      {activeMasterBundle.report.verdicts.map((v) => (
                        <div key={v.id} className="pro-master-row">
                          <div className="pro-master-row-top">
                            <strong>{v.name}</strong>
                            <span className={`verdict-pill mini tone-${v.tone}`}>
                              {v.badge} {v.score}
                            </span>
                          </div>
                          <p>{v.comment}</p>
                        </div>
                      ))}
                    </div>

                    <button
                      type="button"
                      className="pro-jump-btn"
                      onClick={() => onOpenSimpleChart(activePane.target)}
                    >
                      去「看盘」看完整杜邦/分红/财报 →
                    </button>
                  </>
                ) : !loadingMaster ? (
                  <div className="muted-sm">等待报价加载完成后生成实时会诊。</div>
                ) : null}
              </div>
            ) : sideTab === 'smc' ? (
              <div className="pro-smc-panel">
                <div className="pro-smc-head">
                  <strong>{replayBlindMask ? '神秘盲测标的' : activeQuote?.name || activePane.target.name}</strong>
                  <span className="mono muted-sm">{replayBlindMask ? '••••••' : activePane.target.code}</span>
                </div>

                {activeSmc ? (
                  <>
                    <div className={`pro-smc-bias tone-${activeSmc.plainSummary.swingBiasTone}`}>
                      <span>大级别结构</span>
                      <strong>{activeSmc.plainSummary.swingBias}</strong>
                    </div>

                    <div className="pro-smc-kv">
                      <span>最新事件</span>
                      <strong>{activeSmc.plainSummary.latestEvent}</strong>
                    </div>
                    <div className="pro-smc-kv">
                      <span>当前区间</span>
                      <strong>{activeSmc.plainSummary.zoneLabel}</strong>
                    </div>
                    <div className="pro-smc-kv">
                      <span>下方看涨 OB</span>
                      <strong className="mono">{activeSmc.plainSummary.nearestBullOB || '暂无未失效'}</strong>
                    </div>
                    <div className="pro-smc-kv">
                      <span>上方看跌 OB</span>
                      <strong className="mono">{activeSmc.plainSummary.nearestBearOB || '暂无未失效'}</strong>
                    </div>
                    <div className="pro-smc-kv">
                      <span>未回补 FVG</span>
                      <strong className="mono">
                        {activeSmc.plainSummary.activeFvgCount} 个
                        {activeSmc.plainSummary.nearestFvg ? ` · ${activeSmc.plainSummary.nearestFvg}` : ''}
                      </strong>
                    </div>

                    <ul className="pro-smc-notes">
                      {activeSmc.plainSummary.plainNotes.map((n, i) => (
                        <li key={i}>{n}</li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <div className="muted-sm">正在分析 SMC 聪明钱结构…</div>
                )}

                <div className="pro-smc-gloss">
                  <strong>SMC 速懂词典</strong>
                  <p><b>BOS</b>：顺势突破前高/前低，延续原趋势。</p>
                  <p><b>CHoCH</b>：反向跌破/突破关键位，警惕趋势反转。</p>
                  <p><b>OB 订单块</b>：机构大资金启动前的最后一根反向 K 线区。</p>
                  <p><b>FVG 缺口</b>：急涨急跌留下的价格真空区，常被回测。</p>
                </div>

                {!replayBlindMask && (
                  <button
                    type="button"
                    className="pro-jump-btn"
                    onClick={() => onOpenSimpleChart(activePane.target)}
                  >
                    去「看盘」看完整财报与体检 →
                  </button>
                )}
              </div>
            ) : (
              <div className="pro-watch-list">
                {watchlist.map((w) => (
                  <button
                    key={w.secid}
                    type="button"
                    className={`watch-row ${activePane.target.secid === w.secid ? 'active' : ''}`}
                    onClick={() => selectSymbolForActivePane(w)}
                  >
                    <span className="watch-row-name">
                      <strong>{w.name}</strong>
                      <small className="mono muted-sm">{w.code}</small>
                    </span>
                    <span className={`search-type ${w.isEtf ? 'is-etf' : ''}`}>{w.isEtf ? 'ETF' : w.exch}</span>
                  </button>
                ))}
              </div>
            )}
          </aside>
        )}
      </div>

      <footer className="pro-footer mono">
        <span>引擎：KLineChart v10（Apache 2.0）+ SMC 聪明钱（移植自 LuxAlgo，CC BY-NC-SA 4.0）</span>
        <span>数据源：腾讯财经实时主源 + 东方财富备源（纯浏览器直连 · 仅供学习参考，不构成投资建议）</span>
      </footer>
    </div>
  );
}
