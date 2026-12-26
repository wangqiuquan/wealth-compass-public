import { useEffect, useState, type MutableRefObject } from 'react';
import type { IChartApi } from 'lightweight-charts';
import type { KlineBar } from '../services/eastmoney';
import { fetchMarketEvents, type MarketEvent } from '../services/marketDepth';

type Cluster = { x: number; items: MarketEvent[] };
export function ChartEvents({
  code,
  bars,
  scale,
  revision,
}: {
  code: string;
  bars: KlineBar[];
  scale: MutableRefObject<IChartApi | null>;
  revision: number;
}) {
  const [events, setEvents] = useState<MarketEvent[]>();
  const [marks, setMarks] = useState<Cluster[]>([]);
  const [plotWidth, setPlotWidth] = useState<number>(0);
  const [selected, select] = useState<Cluster>();
  useEffect(() => {
    let live = true;
    void fetchMarketEvents(code).then((r) => {
      if (live) setEvents(r);
    });
    return () => {
      live = false;
    };
  }, [code]);
  useEffect(() => {
    select(undefined);
    const chart = scale.current;
    if (!events || !chart || !bars.length || typeof bars[0].time !== 'string') {
      setMarks([]);
      return;
    }
    const dates = bars.map((b) => String(b.time));
    let i = 0;
    const aligned = events.flatMap((event) => {
      // Use the first bar on or after disclosure (including weekend releases).
      if (event.date < dates[0]) return [];
      while (i < dates.length && dates[i] < event.date) i++;
      return i < dates.length ? [{ time: dates[i], event }] : [];
    });
    const ts = chart.timeScale();
    function update() {
      if (chart !== scale.current) return;
      const clusters: Cluster[] = [];
      for (const { time, event } of aligned) {
        const x = ts.timeToCoordinate(time);
        if (x === null || x < 0 || x > ts.width()) continue;
        const prev = clusters[clusters.length - 1];
        if (prev && x - prev.x < 26) prev.items.push(event);
        else clusters.push({ x, items: [event] });
      }
      setPlotWidth(ts.width());
      setMarks(clusters);
      select(undefined);
    }
    update();
    ts.subscribeVisibleLogicalRangeChange(update);
    ts.subscribeSizeChange(update);
    return () => {
      if (chart === scale.current) {
        ts.unsubscribeVisibleLogicalRangeChange(update);
        ts.unsubscribeSizeChange(update);
      }
    };
  }, [events, bars, revision, scale]);
  return (
    <div className="chart-events">
      {marks.map((group, i) => {
        const kinds = [...new Set(group.items.map((e) => e.kind))].join('');
        return (
          <button
            key={i}
            className={'event-' + kinds}
            style={{ left: Math.max(14, plotWidth > 40 ? Math.min(group.x, plotWidth - 20) : group.x) }}
            aria-label={kinds + ' ' + group.items[0].date}
            onMouseEnter={() => select(group)}
            onFocus={() => select(group)}
            onClick={() => select(group)}
          >
            {kinds}
          </button>
        );
      })}
      {selected && (
        <div className="event-card">
          <button aria-label="关闭事件" onClick={() => select(undefined)}>
            ×
          </button>
          {selected.items.map((e, i) => (
            <div key={i}>
              <strong>
                {e.date}　{e.kind === 'E' ? '披露' : '除权'}
              </strong>
              　{e.detail}
            </div>
          ))}
        </div>
      )}
      {events?.length === 0 && <small>暂无财报与除权记录</small>}
    </div>
  );
}
