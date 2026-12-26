/**
 * Smart Money Concepts (SMC) — TypeScript port of LuxAlgo's Pine Script v5 indicator
 * Original source: https://github.com/RouZuoMong2003/SmartMoneyConcepts-LuxAlgo
 * Original author: LuxAlgo (licensed under CC BY-NC-SA 4.0)
 *
 * Adapted for browser canvas rendering inside KLineChart with Chinese labels & plain-Chinese summary.
 */

export interface SmcBar {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface SmcConfig {
  enabled: boolean;
  swingLength: number; // default 50
  internalLength: number; // default 5
  showSwingStructure: boolean; // default true
  showInternalStructure: boolean; // default false
  showSwingOB: boolean; // default true
  showInternalOB: boolean; // default false
  maxOBCount: number; // default 5
  showFVG: boolean; // default true
  showEQHL: boolean; // default false
  showZones: boolean; // default false
}

export const DEFAULT_SMC_CONFIG: SmcConfig = {
  enabled: true,
  swingLength: 50,
  internalLength: 5,
  showSwingStructure: true,
  showInternalStructure: false,
  showSwingOB: true,
  showInternalOB: false,
  maxOBCount: 5,
  showFVG: true,
  showEQHL: false,
  showZones: false,
};

export interface SmcStructure {
  fromIdx: number;
  toIdx: number;
  price: number;
  tag: 'BOS' | 'CHoCH';
  bias: 1 | -1; // 1 = bullish, -1 = bearish
  isInternal: boolean;
}

export interface SmcOrderBlock {
  barIdx: number;
  top: number;
  bottom: number;
  bias: 1 | -1;
  isInternal: boolean;
}

export interface SmcFvg {
  barIdx: number;
  top: number;
  bottom: number;
  bias: 1 | -1;
}

export interface SmcEqhl {
  fromIdx: number;
  toIdx: number;
  price: number;
  isHigh: boolean;
}

export interface SmcZones {
  top: number;
  bottom: number;
  premiumTop: number;
  premiumBottom: number;
  eqTop: number;
  eqBottom: number;
  discountTop: number;
  discountBottom: number;
  currentZone: 'premium' | 'equilibrium' | 'discount';
}

export interface SmcPlainSummary {
  swingBias: '看涨结构' | '看跌结构' | '震荡中性';
  swingBiasTone: 'high' | 'low' | 'mid';
  latestEvent: string;
  nearestBullOB: string | null;
  nearestBearOB: string | null;
  activeFvgCount: number;
  nearestFvg: string | null;
  zoneLabel: string;
  plainNotes: string[];
}

export interface SmcOutput {
  structures: SmcStructure[];
  orderBlocks: SmcOrderBlock[];
  fvgs: SmcFvg[];
  eqhls: SmcEqhl[];
  zones: SmcZones | null;
  plainSummary: SmcPlainSummary;
}

interface Pivot {
  currentLevel: number;
  lastLevel: number;
  crossed: boolean;
  barIndex: number;
}

function emptyPivot(): Pivot {
  return { currentLevel: NaN, lastLevel: NaN, crossed: false, barIndex: -1 };
}

function calcAtr(bars: SmcBar[], period = 200): number[] {
  const n = bars.length;
  const out = new Array<number>(n).fill(0);
  if (n === 0) return out;
  const tr = new Array<number>(n).fill(0);
  tr[0] = bars[0].high - bars[0].low;
  for (let i = 1; i < n; i++) {
    const h = bars[i].high;
    const l = bars[i].low;
    const pc = bars[i - 1].close;
    tr[i] = Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc));
  }
  const effP = Math.max(1, period);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    if (i < effP) {
      sum += tr[i];
      out[i] = sum / (i + 1);
    } else {
      out[i] = (out[i - 1] * (effP - 1) + tr[i]) / effP;
    }
  }
  return out;
}

export function computeSmc(bars: SmcBar[], cfg: SmcConfig): SmcOutput {
  const n = bars.length;
  if (n < 15) {
    return {
      structures: [],
      orderBlocks: [],
      fvgs: [],
      eqhls: [],
      zones: null,
      plainSummary: {
        swingBias: '震荡中性',
        swingBiasTone: 'mid',
        latestEvent: 'K线样本不足，无法识别 SMC 结构。',
        nearestBullOB: null,
        nearestBearOB: null,
        activeFvgCount: 0,
        nearestFvg: null,
        zoneLabel: '数据不足',
        plainNotes: ['至少需要 20 根以上 K 线才能计算订单块与结构突破。'],
      },
    };
  }

  const atr = calcAtr(bars, 200);
  const parsedHighs = new Array<number>(n);
  const parsedLows = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const range = bars[i].high - bars[i].low;
    const isHighVol = atr[i] > 0 && range >= 2 * atr[i];
    parsedHighs[i] = isHighVol ? bars[i].low : bars[i].high;
    parsedLows[i] = isHighVol ? bars[i].high : bars[i].low;
  }

  // Use fixed configured lengths so replay bars never repaint as total bar count grows.
  const swingLen = Math.max(5, cfg.swingLength || 50);
  const internalLen = Math.max(3, Math.min(cfg.internalLength || 5, swingLen - 1));
  const eqhlLen = 3;

  const swingHigh = emptyPivot();
  const swingLow = emptyPivot();
  const internalHigh = emptyPivot();
  const internalLow = emptyPivot();
  const eqHigh = emptyPivot();
  const eqLow = emptyPivot();

  let swingLeg = 0;
  let internalLeg = 0;
  let eqLeg = 0;
  let swingBias: 1 | -1 | 0 = 0;
  let internalBias: 1 | -1 | 0 = 0;
  let trailingTop = bars[0].high;
  let trailingBot = bars[0].low;

  const structures: SmcStructure[] = [];
  const swingOBs: SmcOrderBlock[] = [];
  const internalOBs: SmcOrderBlock[] = [];
  const fvgs: SmcFvg[] = [];
  const eqhls: SmcEqhl[] = [];

  let cumAbsDeltaPct = 0;

  const storeOB = (pivot: Pivot, isInternal: boolean, bias: 1 | -1, curIdx: number) => {
    if (pivot.barIndex < 0 || pivot.barIndex >= curIdx) return;
    let parsedIdx = pivot.barIndex;
    if (bias === -1) {
      let maxV = -Infinity;
      for (let j = pivot.barIndex; j < curIdx; j++) {
        if (parsedHighs[j] > maxV) {
          maxV = parsedHighs[j];
          parsedIdx = j;
        }
      }
    } else {
      let minV = Infinity;
      for (let j = pivot.barIndex; j < curIdx; j++) {
        if (parsedLows[j] < minV) {
          minV = parsedLows[j];
          parsedIdx = j;
        }
      }
    }
    const list = isInternal ? internalOBs : swingOBs;
    const rawH = bars[parsedIdx].high;
    const rawL = bars[parsedIdx].low;
    list.unshift({
      barIdx: parsedIdx,
      top: Math.max(rawH, rawL),
      bottom: Math.min(rawH, rawL),
      bias,
      isInternal,
    });
    if (list.length > 60) list.pop();
  };

  for (let i = 0; i < n; i++) {
    const b = bars[i];
    if (b.high > trailingTop) trailingTop = b.high;
    if (b.low < trailingBot) trailingBot = b.low;

    // Helper for LuxAlgo leg(size) pivot update
    const updateLeg = (size: number, prevLeg: number): number => {
      if (i < size) return prevLeg;
      let maxH = -Infinity;
      let minL = Infinity;
      for (let k = i - size + 1; k <= i; k++) {
        if (bars[k].high > maxH) maxH = bars[k].high;
        if (bars[k].low < minL) minL = bars[k].low;
      }
      if (bars[i - size].high > maxH) return 0; // BEARISH_LEG
      if (bars[i - size].low < minL) return 1; // BULLISH_LEG
      return prevLeg;
    };

    // 1. Swing pivots
    const nextSwingLeg = updateLeg(swingLen, swingLeg);
    if (nextSwingLeg !== swingLeg && i >= swingLen) {
      const pIdx = i - swingLen;
      if (nextSwingLeg === 1) {
        swingLow.lastLevel = swingLow.currentLevel;
        swingLow.currentLevel = bars[pIdx].low;
        swingLow.crossed = false;
        swingLow.barIndex = pIdx;
        trailingBot = swingLow.currentLevel;
      } else {
        swingHigh.lastLevel = swingHigh.currentLevel;
        swingHigh.currentLevel = bars[pIdx].high;
        swingHigh.crossed = false;
        swingHigh.barIndex = pIdx;
        trailingTop = swingHigh.currentLevel;
      }
      swingLeg = nextSwingLeg;
    }

    // 2. Internal pivots
    const nextInternalLeg = updateLeg(internalLen, internalLeg);
    if (nextInternalLeg !== internalLeg && i >= internalLen) {
      const pIdx = i - internalLen;
      if (nextInternalLeg === 1) {
        internalLow.lastLevel = internalLow.currentLevel;
        internalLow.currentLevel = bars[pIdx].low;
        internalLow.crossed = false;
        internalLow.barIndex = pIdx;
      } else {
        internalHigh.lastLevel = internalHigh.currentLevel;
        internalHigh.currentLevel = bars[pIdx].high;
        internalHigh.crossed = false;
        internalHigh.barIndex = pIdx;
      }
      internalLeg = nextInternalLeg;
    }

    // 3. Equal Highs / Equal Lows (EQH / EQL)
    const nextEqLeg = updateLeg(eqhlLen, eqLeg);
    if (nextEqLeg !== eqLeg && i >= eqhlLen) {
      const pIdx = i - eqhlLen;
      const thresh = 0.1 * (atr[i] || 0);
      if (nextEqLeg === 1) {
        if (!Number.isNaN(eqLow.currentLevel) && thresh > 0 && Math.abs(eqLow.currentLevel - bars[pIdx].low) < thresh) {
          eqhls.push({ fromIdx: eqLow.barIndex, toIdx: pIdx, price: bars[pIdx].low, isHigh: false });
        }
        eqLow.lastLevel = eqLow.currentLevel;
        eqLow.currentLevel = bars[pIdx].low;
        eqLow.barIndex = pIdx;
      } else {
        if (!Number.isNaN(eqHigh.currentLevel) && thresh > 0 && Math.abs(eqHigh.currentLevel - bars[pIdx].high) < thresh) {
          eqhls.push({ fromIdx: eqHigh.barIndex, toIdx: pIdx, price: bars[pIdx].high, isHigh: true });
        }
        eqHigh.lastLevel = eqHigh.currentLevel;
        eqHigh.currentLevel = bars[pIdx].high;
        eqHigh.barIndex = pIdx;
      }
      eqLeg = nextEqLeg;
    }

    // 4. Structure breaks (Swing & Internal BOS / CHoCH)
    if (i > 0) {
      const prevClose = bars[i - 1].close;

      // Internal bullish break
      if (
        !Number.isNaN(internalHigh.currentLevel) &&
        !internalHigh.crossed &&
        internalHigh.currentLevel !== swingHigh.currentLevel &&
        prevClose <= internalHigh.currentLevel &&
        b.close > internalHigh.currentLevel
      ) {
        const tag: 'BOS' | 'CHoCH' = internalBias === -1 ? 'CHoCH' : 'BOS';
        internalHigh.crossed = true;
        internalBias = 1;
        structures.push({ fromIdx: internalHigh.barIndex, toIdx: i, price: internalHigh.currentLevel, tag, bias: 1, isInternal: true });
        storeOB(internalHigh, true, 1, i);
      }
      // Internal bearish break
      if (
        !Number.isNaN(internalLow.currentLevel) &&
        !internalLow.crossed &&
        internalLow.currentLevel !== swingLow.currentLevel &&
        prevClose >= internalLow.currentLevel &&
        b.close < internalLow.currentLevel
      ) {
        const tag: 'BOS' | 'CHoCH' = internalBias === 1 ? 'CHoCH' : 'BOS';
        internalLow.crossed = true;
        internalBias = -1;
        structures.push({ fromIdx: internalLow.barIndex, toIdx: i, price: internalLow.currentLevel, tag, bias: -1, isInternal: true });
        storeOB(internalLow, true, -1, i);
      }
      // Swing bullish break
      if (
        !Number.isNaN(swingHigh.currentLevel) &&
        !swingHigh.crossed &&
        prevClose <= swingHigh.currentLevel &&
        b.close > swingHigh.currentLevel
      ) {
        const tag: 'BOS' | 'CHoCH' = swingBias === -1 ? 'CHoCH' : 'BOS';
        swingHigh.crossed = true;
        swingBias = 1;
        structures.push({ fromIdx: swingHigh.barIndex, toIdx: i, price: swingHigh.currentLevel, tag, bias: 1, isInternal: false });
        storeOB(swingHigh, false, 1, i);
      }
      // Swing bearish break
      if (
        !Number.isNaN(swingLow.currentLevel) &&
        !swingLow.crossed &&
        prevClose >= swingLow.currentLevel &&
        b.close < swingLow.currentLevel
      ) {
        const tag: 'BOS' | 'CHoCH' = swingBias === 1 ? 'CHoCH' : 'BOS';
        swingLow.crossed = true;
        swingBias = -1;
        structures.push({ fromIdx: swingLow.barIndex, toIdx: i, price: swingLow.currentLevel, tag, bias: -1, isInternal: false });
        storeOB(swingLow, false, -1, i);
      }
    }

    // 5. Order Block mitigation
    for (let k = internalOBs.length - 1; k >= 0; k--) {
      const ob = internalOBs[k];
      if ((ob.bias === -1 && b.high > ob.top) || (ob.bias === 1 && b.low < ob.bottom)) {
        internalOBs.splice(k, 1);
      }
    }
    for (let k = swingOBs.length - 1; k >= 0; k--) {
      const ob = swingOBs[k];
      if ((ob.bias === -1 && b.high > ob.top) || (ob.bias === 1 && b.low < ob.bottom)) {
        swingOBs.splice(k, 1);
      }
    }

    // 6. Fair Value Gap mitigation & detection
    for (let k = fvgs.length - 1; k >= 0; k--) {
      const f = fvgs[k];
      if ((f.bias === 1 && b.low < f.bottom) || (f.bias === -1 && b.high > f.top)) {
        fvgs.splice(k, 1);
      }
    }
    if (i >= 2) {
      const last = bars[i - 1];
      const prev2 = bars[i - 2];
      const deltaPct = Math.abs(last.open) > 1e-6 ? (last.close - last.open) / Math.abs(last.open) : 0;
      cumAbsDeltaPct += Math.abs(deltaPct);
      const thresh = (cumAbsDeltaPct / i) * 1.4;
      if (b.low > prev2.high && last.close > prev2.high && deltaPct > thresh) {
        fvgs.unshift({ barIdx: i - 1, top: b.low, bottom: prev2.high, bias: 1 });
      } else if (b.high < prev2.low && last.close < prev2.low && -deltaPct > thresh) {
        fvgs.unshift({ barIdx: i - 1, top: prev2.low, bottom: b.high, bias: -1 });
      }
      if (fvgs.length > 25) fvgs.pop();
    }
  }

  const maxOB = Math.max(1, cfg.maxOBCount || 5);
  const activeOrderBlocks = [
    ...swingOBs.slice(0, maxOB),
    ...internalOBs.slice(0, maxOB),
  ];

  // Premium / Equilibrium / Discount Zones
  const span = trailingTop - trailingBot;
  const lastClose = bars[n - 1].close;
  const zones: SmcZones | null =
    span > 0
      ? {
          top: trailingTop,
          bottom: trailingBot,
          premiumTop: trailingTop,
          premiumBottom: trailingTop - span * 0.05,
          eqTop: trailingBot + span * 0.525,
          eqBottom: trailingBot + span * 0.475,
          discountTop: trailingBot + span * 0.05,
          discountBottom: trailingBot,
          currentZone:
            lastClose >= trailingBot + span * 0.65
              ? 'premium'
              : lastClose <= trailingBot + span * 0.35
              ? 'discount'
              : 'equilibrium',
        }
      : null;

  // Build plain-Chinese SMC summary
  const dec = lastClose < 20 ? 3 : 2;
  const swingStructs = structures.filter((s) => !s.isInternal);
  const lastEvt = swingStructs[swingStructs.length - 1] || structures[structures.length - 1];
  const latestEvent = lastEvt
    ? `${lastEvt.isInternal ? '内部' : '摆动'}${lastEvt.bias === 1 ? '看涨' : '看跌'} ${lastEvt.tag}（${lastEvt.tag === 'BOS' ? '结构突破' : '趋势转变'}）@ ${lastEvt.price.toFixed(dec)}`
    : '近期尚未触发明显结构突破';

  const bullOB = swingOBs.find((o) => o.bias === 1 && o.top <= lastClose * 1.02) || swingOBs.find((o) => o.bias === 1);
  const bearOB = swingOBs.find((o) => o.bias === -1 && o.bottom >= lastClose * 0.98) || swingOBs.find((o) => o.bias === -1);
  const distStr = (target: number) => {
    const pct = Math.abs(lastClose) > 1e-6 ? ((target - lastClose) / Math.abs(lastClose)) * 100 : 0;
    return `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%`;
  };
  const nearestBullOB = bullOB ? `${bullOB.bottom.toFixed(dec)} – ${bullOB.top.toFixed(dec)}（${distStr(bullOB.top)}）` : null;
  const nearestBearOB = bearOB ? `${bearOB.bottom.toFixed(dec)} – ${bearOB.top.toFixed(dec)}（${distStr(bearOB.bottom)}）` : null;
  const nearFvg = fvgs[0];
  const nearestFvg = nearFvg
    ? `${nearFvg.bias === 1 ? '看涨' : '看跌'}缺口 ${nearFvg.bottom.toFixed(dec)} – ${nearFvg.top.toFixed(dec)}`
    : null;

  const zoneLabel = zones
    ? zones.currentZone === 'premium'
      ? '溢价区（区间高位）'
      : zones.currentZone === 'discount'
      ? '折价区（区间低位）'
      : '均衡区（区间中部）'
    : '中性';

  const biasLabel: SmcPlainSummary['swingBias'] = swingBias === 1 ? '看涨结构' : swingBias === -1 ? '看跌结构' : '震荡中性';
  const biasTone: SmcPlainSummary['swingBiasTone'] = swingBias === 1 ? 'high' : swingBias === -1 ? 'low' : 'mid';

  const plainNotes: string[] = [];
  if (swingBias === 1) plainNotes.push('当前大级别摆动结构偏多（高点与低点倾向抬升），回调至下方看涨订单块附近值得重点观察企稳。');
  else if (swingBias === -1) plainNotes.push('当前大级别摆动结构偏空，反弹至上方看跌订单块附近容易遇到抛压，忌盲目急抄底。');
  else plainNotes.push('当前尚未形成清晰的摆动突破方向，建议结合基本面估值与区间高低点耐心等待。');

  if (zones?.currentZone === 'discount') plainNotes.push('现价位于近期摆动波段的折价区（偏低位置），赔率上相对更友好。');
  else if (zones?.currentZone === 'premium') plainNotes.push('现价位于近期摆动波段的溢价区（偏高位置），追高风险相对增加。');

  if (fvgs.length > 0) plainNotes.push(`当前仍有 ${fvgs.length} 个未回补 FVG 公允价值缺口，价格未来常有回测缺口修复失衡的倾向。`);

  return {
    structures: structures.slice(-36),
    orderBlocks: activeOrderBlocks,
    fvgs: fvgs.slice(0, 10),
    eqhls: eqhls.slice(-12),
    zones,
    plainSummary: {
      swingBias: biasLabel,
      swingBiasTone: biasTone,
      latestEvent,
      nearestBullOB,
      nearestBearOB,
      activeFvgCount: fvgs.length,
      nearestFvg,
      zoneLabel,
      plainNotes,
    },
  };
}
