import { useEffect, useRef, useState, type RefObject } from 'react';
import type { Chart, Overlay, OverlayCreate, OverlayMode, Point } from 'klinecharts';
import type { SavedDrawing } from '../types';
import { positionSize } from '../services/proOverlays';

type Options = {
  chartRef: RefObject<Chart>;
  secid: string;
  saved: SavedDrawing[];
  replay: boolean;
  active: boolean;
  mode: OverlayMode;
  tool: string;
  clear: number;
  done: () => void;
  save: (secid: string, drawings: SavedDrawing[]) => void;
  deleteIndicator: () => boolean;
  indicator: string;
  selectIndicator: (name: string) => void;
  price?: number;
  name: string;
  notify: boolean;
};

function serialize(o: Overlay): SavedDrawing {
  const { id, name, points, lock, styles, extendData } = o;
  return structuredClone({ id, name, points, lock, styles, extendData: extendData as SavedDrawing['extendData'] });
}

const ALERTS_TRIGGERED_KEY = 'mingjing.alerts.triggered.v1';

function readTriggeredAlerts(): Set<string> {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(ALERTS_TRIGGERED_KEY) ?? '[]');
    return new Set(Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

function writeTriggeredAlerts(set: Set<string>) {
  try {
    sessionStorage.setItem(ALERTS_TRIGGERED_KEY, JSON.stringify([...set].slice(-200)));
  } catch {
    /* private mode or quota */
  }
}

export function useDrawings(opts: Options) {
  const latest = useRef(opts);
  latest.current = opts;
  const { chartRef, active, secid, tool, mode, replay, clear, price } = opts;
  const [selected, setSelected] = useState<SavedDrawing>();
  const [capital, setCapital] = useState(100000);
  const [risk, setRisk] = useState(1);
  const [toast, setToast] = useState('');
  const history = useRef({
    past: [] as SavedDrawing[][],
    current: [] as SavedDrawing[],
    future: [] as SavedDrawing[][],
  });
  const triggered = useRef<Set<string>>(readTriggeredAlerts());
  const prevPriceRef = useRef<{ secid: string; price: number } | null>(null);
  const pending = useRef<string>();
  const selectedOverlayId = selected?.id;
  const selectedIdRef = useRef<string | undefined>(selectedOverlayId);
  selectedIdRef.current = selectedOverlayId;

  function select(o?: Overlay | null) {
    if (!o || o.currentStep !== -1) return;
    latest.current.selectIndicator('');
    setSelected(serialize(o));
  }
  function persist(record = true) {
    const chart = chartRef.current;
    if (!chart) return;
    const h = history.current;
    const list = chart
      .getOverlays()
      .filter((o) => o.currentStep === -1)
      .map(serialize);
    if (JSON.stringify(h.current) === JSON.stringify(list)) return;
    if (record) {
      h.past = [...h.past.slice(-39), h.current];
      h.future = [];
    }
    h.current = list;
    // Always read latest secid & replay from ref to avoid stale-closure cross-symbol writes.
    if (!latest.current.replay) latest.current.save(latest.current.secid, list);
  }
  function patch(id: string, change: Partial<OverlayCreate>) {
    const chart = chartRef.current;
    if (!chart) return;
    chart.overrideOverlay({ id, ...change });
    const o = chart.getOverlays({ id })[0];
    if (o) select(o);
    persist();
  }
  function create(d: SavedDrawing) {
    const chart = chartRef.current;
    if (!chart) return '';
    return chart.createOverlay({
      ...structuredClone(d),
      mode: latest.current.mode,
      onDrawEnd: ({ overlay }) => {
        pending.current = undefined;
        if (overlay.name.endsWith('Position')) {
          const [a, , , end] = overlay.points;
          if (a && end) {
            const pxObj = chart.convertToPixel(a) as { x: number };
            const x = pxObj?.x ?? 0;
            const right = Math.min(x + 205, (chart.getSize('candle_pane', 'main')?.width ?? x + 205) - 10);
            const [pt] = chart.convertFromPixel([{ x: Math.max(x + 16, right) }]) as Partial<Point>[];
            if (pt) Object.assign(end, pt);
          }
        }
        if (overlay.name === 'priceAlert') {
          const targetVal = overlay.points[0]?.value;
          const curPx = latest.current.price;
          if (targetVal != null && Number.isFinite(targetVal) && curPx != null && Number.isFinite(curPx)) {
            const autoDir = targetVal < curPx ? 'down' : 'up';
            chart.overrideOverlay({
              id: overlay.id,
              extendData: { ...(overlay.extendData as SavedDrawing['extendData']), direction: autoDir },
            });
            const updated = chart.getOverlays({ id: overlay.id })[0];
            if (updated) {
              select(updated);
              persist();
              latest.current.done();
              return;
            }
          }
        }
        select(overlay);
        persist();
        latest.current.done();
      },
      onSelected: ({ overlay }) => select(overlay),
      onClick: ({ overlay }) => select(overlay),
      onDeselected: ({ overlay }) => setSelected((prev) => (prev?.id === overlay.id ? undefined : prev)),
      onPressedMoving: ({ overlay }) => select(overlay),
      onPressedMoveEnd: ({ overlay }) => {
        select(overlay);
        persist();
      },
      onRightClick: (e) => e.preventDefault?.(),
      onDoubleClick: ({ overlay }) => {
        if (!overlay.name.startsWith('note')) return;
        const text = window.prompt('标注文字', (overlay.extendData as SavedDrawing['extendData'])?.text ?? '');
        if (text?.trim()) patch(overlay.id, { extendData: { text: text.trim().slice(0, 80) } });
      },
    }) as string;
  }
  function restore(list: SavedDrawing[], reset = false) {
    pending.current = undefined;
    const chart = chartRef.current;
    if (!chart) return;
    chart.removeOverlay();
    setSelected(undefined);
    const safeList = Array.isArray(list) ? list : [];
    for (const d of safeList) if (d && Array.isArray(d.points) && d.points.length) create(d);
    if (reset) history.current = { past: [], current: chart.getOverlays().filter((o) => o.currentStep === -1).map(serialize), future: [] };
    else persist(false);
  }
  function undo(redo: boolean) {
    const h = history.current;
    const data = (redo ? h.future : h.past).pop();
    if (!data) return;
    (redo ? h.past : h.future).push(h.current);
    restore(data);
  }
  function remove(id?: string) {
    const chart = chartRef.current;
    if (!chart) return;
    chart.removeOverlay(id ? { id } : undefined);
    setSelected(undefined);
    persist();
  }
  useEffect(() => {
    prevPriceRef.current = null;
    setToast('');
    restore([], true);
  }, [secid, replay]);
  // Sync drawings across multiple panes viewing the same symbol so Pane B never clobbers Pane A.
  useEffect(() => {
    if (replay || pending.current) return;
    const chart = chartRef.current;
    if (!chart) return;
    const safeSaved = Array.isArray(opts.saved) ? opts.saved : [];
    if (JSON.stringify(history.current.current) !== JSON.stringify(safeSaved)) {
      restore(safeSaved, true);
    }
  }, [opts.saved, secid, replay]);
  useEffect(() => {
    if (!active || opts.indicator) setSelected(undefined);
  }, [active, opts.indicator]);
  useEffect(() => {
    if (!active || tool === 'cursor') return;
    setSelected(undefined);
    pending.current = create({
      name: tool,
      points: [],
      extendData: tool === 'priceAlert' ? { direction: 'up' } : {},
    });
    return () => {
      if (pending.current) chartRef.current?.removeOverlay({ id: pending.current });
      pending.current = undefined;
    };
  }, [active, tool, secid, replay]);
  useEffect(() => {
    chartRef.current?.overrideOverlay({ mode });
  }, [mode]);
  const lastClear = useRef(clear);
  useEffect(() => {
    if (clear !== lastClear.current && active) {
      remove();
      latest.current.done();
    }
    lastClear.current = clear;
  }, [clear, active]);
  const actionsRef = useRef({ undo, remove });
  actionsRef.current = { undo, remove };
  useEffect(() => {
    if (!active) return;
    function key(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        (e.target instanceof HTMLElement &&
          (e.target.isContentEditable || e.target.closest('input,textarea,select')))
      )
        return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        actionsRef.current.undo(e.shiftKey);
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        const curSel = selectedIdRef.current;
        if (curSel && !latest.current.indicator) actionsRef.current.remove(curSel);
        else if (!latest.current.deleteIndicator()) return;
        e.preventDefault();
      }
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [active]);
  // Capture Shift-drag before the chart starts panning.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const host = chart.getDom('candle_pane', 'main');
    if (!host) return;
    let start: Partial<Point> | undefined, id: string | undefined;
    function point(e: PointerEvent) {
      const r = host!.getBoundingClientRect();
      return (chart!.convertFromPixel([{ x: e.clientX - r.left, y: e.clientY - r.top }]) as Partial<Point>[])[0];
    }
    function down(e: PointerEvent) {
      if (!e.shiftKey || e.button !== 0 || latest.current.tool !== 'cursor') return;
      e.preventDefault();
      e.stopPropagation();
      host!.setPointerCapture(e.pointerId);
      start = point(e);
      id = create({ name: 'measure', points: [start, start] });
    }
    function move(e: PointerEvent) {
      if (!id || !start) return;
      e.stopPropagation();
      chart!.overrideOverlay({ id, points: [start, point(e)] });
    }
    function up(e: PointerEvent) {
      if (!id) return;
      move(e);
      const hit = chart!.getOverlays({ id })[0];
      if (hit) select(hit);
      persist();
      id = undefined;
    }
    host.addEventListener('pointerdown', down, true);
    host.addEventListener('pointermove', move, true);
    host.addEventListener('pointerup', up, true);
    host.addEventListener('pointercancel', up, true);
    return () => {
      host.removeEventListener('pointerdown', down, true);
      host.removeEventListener('pointermove', move, true);
      host.removeEventListener('pointerup', up, true);
      host.removeEventListener('pointercancel', up, true);
    };
  }, [secid, replay]);
  useEffect(() => {
    if (replay || price == null || !Number.isFinite(price)) return;
    const prev = prevPriceRef.current;
    prevPriceRef.current = { secid, price };
    // Only evaluate alerts on an actual cross relative to the previous price sample.
    if (!prev || prev.secid !== secid) return;
    const prevPx = prev.price;

    const messages: string[] = [];
    let dirty = false;
    const safeSaved = Array.isArray(opts.saved) ? opts.saved : [];
    for (const d of safeSaved) {
      const target = d.points?.[0]?.value;
      if (d.name !== 'priceAlert' || target == null || !Number.isFinite(target)) continue;
      const down = d.extendData?.direction === 'down';
      const key = [secid, d.id, target, down].join('/');
      if (down ? price > target : price < target) {
        if (triggered.current.delete(key)) dirty = true;
        continue;
      }
      const crossed = down ? prevPx > target && price <= target : prevPx < target && price >= target;
      if (!crossed || triggered.current.has(key)) continue;
      triggered.current.add(key);
      dirty = true;
      messages.push(opts.name + (down ? ' 下穿 ' : ' 上穿 ') + target + ' · 现价 ' + price);
    }
    if (dirty) writeTriggeredAlerts(triggered.current);
    if (messages.length) {
      const msg = messages.join(' / ');
      setToast(msg);
      if (opts.notify && 'Notification' in window && Notification.permission === 'granted') {
        try {
          new Notification('明镜 · 价格预警', { body: msg });
        } catch {
          /* mobile browsers may require a service worker */
        }
      }
    }
  }, [opts.saved, price, replay, secid, opts.name, opts.notify]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 7500);
    return () => clearTimeout(timer);
  }, [toast]);

  const style = selected?.styles?.line;
  const size = selected && positionSize(capital, risk, selected.points[0]?.value!, selected.points[2]?.value!);
  const toolbar = (
    <>
      {toast && (
        <button className="pro-alert-msg" role="status" onClick={() => setToast('')}>
          {toast} ×
        </button>
      )}
      {active && selected && selectedOverlayId && (
        <div className="pro-edit" aria-label="画线设置">
          <input
            type="color"
            title="颜色"
            value={style?.color ?? '#4085cc'}
            onChange={(e) => patch(selectedOverlayId, { styles: { line: { color: e.target.value } } })}
          />
          <select
            aria-label="线宽"
            value={style?.size ?? 1}
            onChange={(e) => patch(selectedOverlayId, { styles: { line: { size: +e.target.value } } })}
          >
            {[1, 2, 3, 4].map((n) => (
              <option key={n} value={n}>
                {n}px
              </option>
            ))}
          </select>
          <button
            onClick={() =>
              patch(selectedOverlayId, {
                styles: { line: { style: style?.style === 'dashed' ? 'solid' : 'dashed' } },
              })
            }
          >
            {style?.style === 'dashed' ? '虚线' : '实线'}
          </button>
          <button onClick={() => patch(selectedOverlayId, { lock: !selected.lock })}>
            {selected.lock ? '解锁' : '锁定'}
          </button>
          <button onClick={() => remove(selectedOverlayId)}>删除</button>
          {selected.name === 'priceAlert' && (
            <select
              aria-label="触发条件"
              value={selected.extendData?.direction ?? 'up'}
              onChange={(e) => patch(selectedOverlayId, { extendData: { direction: e.target.value } })}
            >
              <option value="up">上穿</option>
              <option value="down">下穿</option>
            </select>
          )}
          {selected.name.endsWith('Position') && (
            <>
              <label>
                资金 <input type="number" min="0" value={capital} onChange={(e) => setCapital(+e.target.value)} />
              </label>
              <label>
                风险%{' '}
                <input
                  type="number"
                  min="0"
                  max="100"
                  step=".1"
                  value={risk}
                  onChange={(e) => setRisk(+e.target.value)}
                />
              </label>
              <strong>
                {size ? '模拟 ' + size.shares + ' 股 · ' + size.percent.toFixed(1) + '%' : '请检查价格和风险'}
              </strong>
            </>
          )}
        </div>
      )}
    </>
  );
  return {
    toolbar,
    restoreSaved: () => {
      const data = latest.current.saved;
      if (JSON.stringify(history.current.current) !== JSON.stringify(data)) restore(data, true);
      else if (data.length && !chartRef.current!.getOverlays().length) restore(data, true);
    },
  };
}
