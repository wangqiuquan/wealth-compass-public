import {version} from '../package.json';
import { useFeed } from './services/live';
import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import type { BookStatus, GlobalSnapshot, MasterStylePref, NewsItem, NewsSnapshot, SavedDrawing, SmcPrefs, ThsPulseSnapshot, UserState, WatchItem } from './types';
import { fetchThsPulse } from './services/fuyaoProxy';
import { chgClass, fmtPct, fmtPrice, formatTimeShort, toneColor } from './format';
import { loadUserState, markStreakToday, saveUserState } from './storage';
import { fetchLiveGlobalIndices, inferIsEtf, inferSecid } from './services/eastmoney';
import { OverviewTab } from './components/OverviewTab';
import { ErrorBoundary } from './components/ErrorBoundary';

const ChartTerminalTab = lazy(() =>
  import('./components/ChartTerminalTab').then((m) => ({ default: m.ChartTerminalTab })),
);
const ProChartTab = lazy(() => import('./components/ProChartTab'));
const NewsHubTab = lazy(() =>
  import('./components/NewsHubTab').then((m) => ({ default: m.NewsHubTab })),
);
const GlobalMarketsTab = lazy(() =>
  import('./components/GlobalMarketsTab').then((m) => ({ default: m.GlobalMarketsTab })),
);
const CompaniesTab = lazy(() =>
  import('./components/CompaniesTab').then((m) => ({ default: m.CompaniesTab })),
);
const FinancialReaderRoom = lazy(() =>
  import('./components/FinancialReaderRoom').then((m) => ({ default: m.FinancialReaderRoom })),
);
const BooksTab = lazy(() =>
  import('./components/BooksTab').then((m) => ({ default: m.BooksTab })),
);
const ToolsAcademyTab = lazy(() =>
  import('./components/ToolsAcademyTab').then((m) => ({ default: m.ToolsAcademyTab })),
);
const ReaderDrawer = lazy(() =>
  import('./components/ReaderDrawer').then((m) => ({ default: m.ReaderDrawer })),
);

export type TabKey = 'overview' | 'chart' | 'pro' | 'news' | 'markets' | 'stocks' | 'report' | 'books' | 'tools';

function parseHash(): { tab: TabKey; code?: string } {
  const raw = window.location.hash.replace('#', '');
  const [head, param] = raw.split('/');
  const h = head.toLowerCase();
  if (h === 'chart') return { tab: 'chart', code: param && /^\d{6}$/.test(param) ? param : undefined };
  if (h === 'pro') return { tab: 'pro', code: param && /^\d{6}$/.test(param) ? param : undefined };
  if (h === 'report') return { tab: 'report', code: param && /^\d{5,6}$/.test(param) ? param : undefined };
  if (h === 'news' || h === 'markets' || h === 'stocks' || h === 'books' || h === 'tools') return { tab: h };
  if (h === 'academy') return { tab: 'tools' };
  return { tab: 'overview' };
}

const NAV_ITEMS: { key: TabKey; label: string; short: string }[] = [
  { key: 'overview', label: '头版', short: '头版' },
  { key: 'chart', label: '看盘', short: '看盘' },
  { key: 'pro', label: '专业看盘', short: '专业' },
  { key: 'news', label: '全网精选', short: '精选' },
  { key: 'markets', label: '温度与行情', short: '行情' },
  { key: 'stocks', label: '公司与价值', short: '公司' },
  { key: 'report', label: '财报讲读', short: '财报' },
  { key: 'books', label: '书单与课程', short: '书单' },
  { key: 'tools', label: '工具与学院', short: '工具' },
];

const TICKER_SPEC: { id: string; label: string; isRate?: boolean }[] = [
  { id: 'sh_comp', label: '上证' },
  { id: 'csi300', label: '沪深300' },
  { id: 'sp500', label: '标普500' },
  { id: 'nasdaq', label: '纳斯达克' },
  { id: 'hstech', label: '恒生科技' },
  { id: 'gold', label: '黄金' },
  { id: 'us10y', label: '10Y美债', isRate: true },
  { id: 'vix', label: 'VIX' },
  { id: 'usdcny', label: 'USD/CNY' },
];

function useSnapshot<T extends GlobalSnapshot | NewsSnapshot>(kind:'global'|'news', retry:number) {
  const [snapshot,setSnapshot] = useState<T | null>(null);
  const [failed,setFailed] = useState(false);
  useFeed(kind+'/'+retry, 600, true, async current => {
    const controller = new AbortController();
    const timer = window.setTimeout(()=>controller.abort(),12000);
    try {
      const response = await fetch('./data/'+kind+'-snapshot.json',{cache:'no-cache',signal:controller.signal});
      if (!response.ok) throw new Error(String(response.status));
      const data = await response.json();
      const valid = kind === 'global'
        ? Array.isArray(data?.stocks) && Array.isArray(data?.global_assets) && Array.isArray(data?.indices)
          && data.thermometer && data.us_sentiment && data.treasury && data.breadth && data.erp
        : data?.stats && Array.isArray(data.items) && Array.isArray(data.topics);
      if (!valid || !data.meta?.latest_date || !data.meta.generated_at) throw new Error('快照不完整');
      if (current()) {
        setSnapshot(prev=>prev?.meta.generated_at===data.meta.generated_at ? prev : data);
        setFailed(false);
      }
    } catch {
      if (current()) setFailed(true);
      return false;
    } finally { clearTimeout(timer); }
  },false);
  return {snapshot,failed};
}

const emptyNews: NewsSnapshot = {
  meta:{generated_at:'',latest_date:'',version:'',new_this_run:0,translated_this_run:0},
  topics:[],items:[],stats:{total_items:0,today_picks:[],by_topic:{},by_platform:{},by_kind:{},source_health:{}}
};

export default function App() {
  const [tab, setTab] = useState<TabKey>(() => parseHash().tab);
  const [chartTarget, setChartTarget] = useState<WatchItem | null>(() => {
    const parsed = parseHash();
    if ((parsed.tab === 'chart' || parsed.tab === 'pro') && parsed.code && /^\d{6}$/.test(parsed.code)) {
      const { exch, secid } = inferSecid(parsed.code);
      return { code: parsed.code, name: parsed.code, secid, exch, isEtf: inferIsEtf(parsed.code) };
    }
    return null;
  });
  const [reportTarget, setReportTarget] = useState<{ code: string; exch: 'SH' | 'SZ' | 'HK'; name?: string } | null>(() => {
    const parsed = parseHash();
    if (parsed.tab === 'report' && parsed.code) {
      if (/^\d{5}$/.test(parsed.code)) return { code: parsed.code, exch: 'HK', name: parsed.code };
      const { exch } = inferSecid(parsed.code);
      return { code: parsed.code, exch, name: parsed.code };
    }
    return null;
  });
  const [retry,setRetry] = useState(0);
  const {snapshot:market,failed:globalError} = useSnapshot<GlobalSnapshot>('global',retry);
  const {snapshot:newsSnap,failed:newsError} = useSnapshot<NewsSnapshot>('news',retry);
  const [indices,setIndices] = useState<Awaited<ReturnType<typeof fetchLiveGlobalIndices>>>({});
  const [indexRead,setIndexRead] = useState('');
  const [indexFailed,setIndexFailed] = useState(false);
  useFeed('world/'+retry,45,true,async current=>{
    try {
      const next = await fetchLiveGlobalIndices();
      if (!current()) return;
      const hasData = Object.keys(next).length > 0;
      setIndexFailed(!hasData);
      if (hasData) {
        setIndices(next);
        setIndexRead(new Date().toLocaleTimeString('zh-CN',{hour12:false,timeZone:'Asia/Shanghai'}));
      } else {
        return false;
      }
    } catch {
      if (current()) setIndexFailed(true);
      return false;
    }
  },false);
  const globalSnap = useMemo(()=>market && ({
    ...market,global_assets:market.global_assets.map(a=>{
      const patch=indices[a.id];
      if (!patch || (patch.date && patch.date < a.date)) return a;
      return {...a,price:patch.price,change_1d:patch.change_1d,date:patch.date||a.date,
        sparkline:[...(a.sparkline||[]).slice(0,-1),patch.price]};
    })
  }),[market,indices]);
  const [state, setState] = useState<UserState>(() => loadUserState());
  const watchlistRef = useRef<WatchItem[]>(state.chartWatchlist);
  watchlistRef.current = state.chartWatchlist;
  const [thsPulse, setThsPulse] = useState<ThsPulseSnapshot | null>(null);
  const [activeNews, setActiveNews] = useState<NewsItem | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetchThsPulse().then((data) => {
      if (alive && data) setThsPulse(data);
    });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const onHash = () => {
      const parsed = parseHash();
      setActiveNews(null);
      setTab(parsed.tab);
      if ((parsed.tab === 'chart' || parsed.tab === 'pro') && parsed.code) {
        const nextCode = parsed.code;
        setChartTarget((prev) => {
          if (prev && prev.code === nextCode) return prev;
          const matched = watchlistRef.current.find((w) => w.code === nextCode);
          if (matched) return matched;
          const { exch, secid } = inferSecid(nextCode);
          return { code: nextCode, name: nextCode, secid, exch, isEtf: inferIsEtf(nextCode) };
        });
      }
      if (parsed.tab === 'report' && parsed.code) {
        const nextCode = parsed.code;
        if (/^\d{5}$/.test(nextCode)) {
          setReportTarget({ code: nextCode, exch: 'HK', name: nextCode });
        } else {
          const { exch } = inferSecid(nextCode);
          setReportTarget({ code: nextCode, exch, name: nextCode });
        }
      }
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    const res = saveUserState(state) as { ok?: boolean; quotaExceeded?: boolean } | void;
    if (res && res.quotaExceeded) {
      setToast('本地存储空间已满，部分内容未能保存，请导出或清理旧剪藏');
    }
  }, [state]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(t);
  }, [toast]);

  const switchTab = (next: TabKey) => {
    setTab(next);
    window.location.hash = next;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const showToast = (msg: string) => setToast(msg);

  const openNews = (item: NewsItem) => {
    setActiveNews(item);
    setState((s) => ({
      ...s,
      streakDates: markStreakToday(s.streakDates),
    }));
  };

  const toggleReadNews = (id: string) =>
    setState((s) => {
      const exists = s.readNewsIds.includes(id);
      return {
        ...s,
        readNewsIds: exists ? s.readNewsIds.filter((x) => x !== id) : [...s.readNewsIds, id],
        streakDates: exists ? s.streakDates : markStreakToday(s.streakDates),
      };
    });

  const toggleFavNews = (id: string) =>
    setState((s) => ({
      ...s,
      favNewsIds: s.favNewsIds.includes(id) ? s.favNewsIds.filter((x) => x !== id) : [...s.favNewsIds, id],
    }));

  const updateNote = (id: string, text: string) =>
    setState((s) => ({ ...s, notesById: { ...s.notesById, [id]: text } }));

  const saveCustomClip = (item: NewsItem) => {
    setState((s) => ({
      ...s,
      customClips: [item, ...s.customClips],
      favNewsIds: s.favNewsIds.includes(item.id) ? s.favNewsIds : [...s.favNewsIds, item.id],
      streakDates: markStreakToday(s.streakDates),
    }));
    showToast(`已保存剪藏（${item.source_name.replace('我的剪藏 · ', '')}）· 本地永久可读`);
  };

  const deleteCustomClip = (id: string) => {
    setState((s) => ({
      ...s,
      customClips: s.customClips.filter((x) => x.id !== id),
      favNewsIds: s.favNewsIds.filter((x) => x !== id),
      readNewsIds: s.readNewsIds.filter((x) => x !== id),
    }));
    setActiveNews(null);
    showToast('已移除剪藏');
  };

  const setBookStatus = (bookId: string, status: BookStatus) =>
    setState((s) => ({
      ...s,
      bookStatus: { ...s.bookStatus, [bookId]: status },
      streakDates: status === 'none' ? s.streakDates : markStreakToday(s.streakDates),
    }));

  const toggleStep = (stepId: string) =>
    setState((s) => {
      const exists = s.doneSteps.includes(stepId);
      return {
        ...s,
        doneSteps: exists ? s.doneSteps.filter((x) => x !== stepId) : [...s.doneSteps, stepId],
        streakDates: exists ? s.streakDates : markStreakToday(s.streakDates),
      };
    });

  const toggleFavStock = (code: string) =>
    setState((s) => ({
      ...s,
      favStocks: s.favStocks.includes(code) ? s.favStocks.filter((x) => x !== code) : [...s.favStocks, code],
    }));

  const toggleWatch = (item: WatchItem) =>
    setState((s) => {
      const exists = s.chartWatchlist.some((w) => w.secid === item.secid);
      return {
        ...s,
        chartWatchlist: exists
          ? s.chartWatchlist.filter((w) => w.secid !== item.secid)
          : [item, ...s.chartWatchlist],
      };
    });

  const toggleChartDark = () =>
    setState((s) => ({ ...s, chartDark: !s.chartDark }));

  const openInChart = (item: WatchItem) => {
    setChartTarget(item);
    setTab('chart');
    window.location.hash = `chart/${item.code}`;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openInProChart = (item: WatchItem) => {
    setChartTarget(item);
    setTab('pro');
    window.location.hash = `pro/${item.code}`;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openInReport = (item: WatchItem) => {
    const isHk = /^\d{5}$/.test(item.code) || item.secid.startsWith('116.');
    setReportTarget({
      code: item.code,
      exch: isHk ? 'HK' : item.exch,
      name: item.name,
    });
    setTab('report');
    window.location.hash = `report/${item.code}`;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const toggleProDark = () => setState((s) => ({ ...s, proDark: !s.proDark }));

  const saveDrawings = (secid: string, drawings: SavedDrawing[]) =>
    setState((s) => ({
      ...s,
      proDrawings: { ...s.proDrawings, [secid]: drawings },
    }));

  const setCostLine = (secid: string, price: number | null) =>
    setState((s) => {
      const next = { ...s.proCostLines };
      if (price === null) delete next[secid];
      else next[secid] = price;
      return { ...s, proCostLines: next };
    });

  const updateSmcConfig = (next: SmcPrefs) =>
    setState((s) => ({ ...s, proSmcConfig: next }));

  const setMasterStyle = (pref: MasterStylePref) =>
    setState((s) => ({ ...s, masterStylePref: pref }));

  const tickerItems = useMemo(() => {
    if (!globalSnap) return [];
    const byId = new Map(globalSnap.global_assets.map((a) => [a.id, a]));
    return TICKER_SPEC.map((spec) => {
      const a = byId.get(spec.id);
      if (!a) return null;
      return {
        ...spec,
        price: spec.isRate ? `${a.price.toFixed(2)}%` : fmtPrice(a.price),
        chg: a.change_1d,
        status: indices[spec.id] && (!indices[spec.id].date || indices[spec.id].date! >= a.date)
          ? (indexFailed ? '上次读取 ' : '读取 ')+indexRead : '快照 '+a.date,
      };
    }).filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [globalSnap, indices, indexFailed, indexRead]);

  return (
    <div className="app-shell">
      {/* Warm Stone Editorial Market Tape */}
      {tickerItems.length > 0 && (
        <div className="ticker-tape" aria-label="全球核心行情条">
          <div className="ticker-inner">
            <span className="ticker-label mono">行情速递</span>
            <div className="ticker-track">
              {tickerItems.map((tk) => (
                <button
                  key={tk.id}
                  type="button"
                  className="ticker-item" title={tk.status}
                  onClick={() => switchTab('markets')}
                >
                  <span className="ticker-name">{tk.label}{tk.status.startsWith('快照') ? ' · 快照' : ''}</span>
                  <span className="ticker-price mono">{tk.price}</span>
                  <span className={`ticker-chg mono ${chgClass(tk.chg)}`}>
                    {fmtPct(tk.chg, 2, true)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Broadsheet Editorial Masthead */}
      <header className="masthead">
        <div className="masthead-top">
          <div className="masthead-meta-left mono">
            {globalSnap ? globalSnap.meta.latest_date.replace(/-/g, '.') : 'DAILY EDITION'}
            <span className="masthead-dot">/</span>
            计划日更三次
          </div>

          <button type="button" className="masthead-title-btn" onClick={() => switchTab('overview')}>
            <span className="masthead-title">明 镜</span>
            <span className="masthead-sub">全球市场与个人理财日报</span>
          </button>

          <div className="masthead-meta-right">
            {globalSnap && (
              <button
                type="button"
                className="masthead-thermo-link mono"
                onClick={() => switchTab('markets')}
              >
                <span style={{ color: toneColor(globalSnap.thermometer.tone) }}>
                  A股 {globalSnap.thermometer.temperature.toFixed(1)}°
                </span>
                <span className="masthead-dot">/</span>
                <span style={{ color: toneColor(globalSnap.us_sentiment.tone) }}>
                  美股 {globalSnap.us_sentiment.score.toFixed(0)}
                </span>
              </button>
            )}
          </div>
        </div>

        <nav className="masthead-nav" aria-label="主导航">
          <div className="masthead-nav-inner">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.key}
                type="button"
                className={`nav-link ${tab === item.key ? 'active' : ''}`}
                onClick={() => switchTab(item.key)}
              >
                <span className="nav-full">{item.label}</span>
                <span className="nav-short">{item.short}</span>
              </button>
            ))}
          </div>
        </nav>
      </header>

      <main className={`main-wrap ${tab === 'pro' ? 'is-wide' : ''}`}>
        {(globalError || newsError || indexFailed) && (
          <div className="feed-note" role="status">
            {[globalError && '全球快照',newsError && '资讯快照',indexFailed && '指数报价'].filter(Boolean).join('、')}
            更新失败，已有内容保留上次数据。
            <button className="btn-soft" onClick={()=>setRetry(v=>v+1)}>重新读取</button>
          </div>
        )}
        {((!globalSnap && !globalError && ['overview','markets','stocks'].includes(tab)) ||
          (tab==='news' && !newsSnap && !newsError)) && <div className="state-box">正在读取快照…</div>}
        {tab==='markets' && globalSnap && <div className="feed-note">市场快照 {formatTimeShort(globalSnap.meta.generated_at)}
          {indexRead && ' · 部分指数读取于 '+indexRead+'（北京）'} · 各市场按当地交易日更新</div>}
        <ErrorBoundary scope="tab" resetKey={tab}>
          <Suspense fallback={<div className="state-box">正在加载模块…</div>}>
            {tab === 'overview' && globalSnap && (
              <OverviewTab
                globalSnap={globalSnap}
                newsSnap={newsSnap ?? emptyNews}
                thsPulse={thsPulse}
                onOpenNews={openNews}
                onJump={switchTab}
                onOpenChart={openInChart}
                onOpenProChart={openInProChart}
                onToast={showToast}
              />
            )}
            {tab === 'chart' && (
              <ChartTerminalTab
                globalSnap={globalSnap}
                initialTarget={chartTarget}
                watchlist={state.chartWatchlist}
                darkMode={state.chartDark}
                costLines={state.proCostLines}
                masterStyle={state.masterStylePref}
                onToggleDark={toggleChartDark}
                onToggleWatch={toggleWatch}
                onSetCostLine={setCostLine}
                onChangeMasterStyle={setMasterStyle}
                onJump={switchTab}
                onOpenProChart={openInProChart}
                onOpenReport={openInReport}
                onToast={showToast}
              />
            )}
            {tab === 'pro' && (
              <ProChartTab
                globalSnap={globalSnap}
                initialTarget={chartTarget}
                watchlist={state.chartWatchlist}
                darkMode={state.proDark}
                drawingsBySecid={state.proDrawings}
                costLines={state.proCostLines}
                smcConfig={state.proSmcConfig}
                masterStyle={state.masterStylePref}
                onToggleDark={toggleProDark}
                onToggleWatch={toggleWatch}
                onSaveDrawings={saveDrawings}
                onSetCostLine={setCostLine}
                onUpdateSmcConfig={updateSmcConfig}
                onChangeMasterStyle={setMasterStyle}
                onOpenSimpleChart={openInChart}
                onToast={showToast}
              />
            )}
            {tab === 'news' && (newsSnap || newsError) && (
              <NewsHubTab
                newsSnap={newsSnap ?? emptyNews}
                state={state}
                onOpenNews={openNews}
                onToggleRead={toggleReadNews}
                onToggleFav={toggleFavNews}
                onSaveClip={saveCustomClip}
                onToast={showToast}
              />
            )}
            {tab === 'markets' && globalSnap && (
              <GlobalMarketsTab
                globalSnap={globalSnap}
                thsPulse={thsPulse}
                onJump={switchTab}
                onOpenChart={openInChart}
                onOpenProChart={openInProChart}
              />
            )}
            {tab === 'stocks' && globalSnap && (
              <CompaniesTab
                globalSnap={globalSnap}
                favStocks={new Set(state.favStocks)}
                masterStyle={state.masterStylePref}
                onChangeMasterStyle={setMasterStyle}
                onToggleFavStock={toggleFavStock}
                onOpenChart={openInChart}
                onOpenProChart={openInProChart}
                onOpenReport={openInReport}
              />
            )}
            {tab === 'report' && (
              <FinancialReaderRoom
                initialTarget={reportTarget}
                globalSnap={globalSnap}
                onOpenChart={openInChart}
                onOpenProChart={openInProChart}
                onOpenStocks={() => switchTab('stocks')}
                onSelectTarget={(next) => {
                  setReportTarget(next);
                  window.location.hash = `report/${next.code}`;
                }}
              />
            )}
            {tab === 'books' && (
              <BooksTab bookStatus={state.bookStatus} onSetStatus={setBookStatus} />
            )}
            {tab === 'tools' && (
              <ToolsAcademyTab
                globalSnap={globalSnap}
                doneSteps={new Set(state.doneSteps)}
                onToggleStep={toggleStep}
                onJump={switchTab}
              />
            )}
          </Suspense>
        </ErrorBoundary>
      </main>

      <footer className="site-footer">
        <div className="footer-inner">
          <div className="footer-brand-row">
            <span className="footer-mark">明 镜</span>
            <span className="footer-tagline">v{version} · 独立 · 客观 · 零广告</span>
          </div>
          <div className="footer-line">
            数据来源：Yahoo Finance · CNN Fear &amp; Greed · 蛋卷基金 · 东方财富(A股/港股/两融) · 新浪财经 · 腾讯行情 · Damodaran · HumbleDollar · Monevator · Behavioural Investment · YouTube · 雪球深度 · X · 华尔街见闻
          </div>
          {globalSnap && newsSnap && (
            <div className="footer-line muted mono">
              市场快照 {formatTimeShort(globalSnap.meta.generated_at)} · 资讯快照 {formatTimeShort(newsSnap.meta.generated_at)}（共 {newsSnap.stats.total_items} 条）
            </div>
          )}
          <div className="footer-disclaimer">
            免责声明：本站仅整理公开财经信息与提供财商工具，不构成投资建议、不喊单荐股、不托管资金。个人收藏、笔记、剪藏与书单进度仅存于当前浏览器本地。
          </div>
        </div>
      </footer>

      {activeNews && (
        <ErrorBoundary scope="drawer" resetKey={activeNews.id}>
          <Suspense fallback={null}>
            <ReaderDrawer
              item={activeNews}
              topics={newsSnap?.topics || []}
              isRead={state.readNewsIds.includes(activeNews.id)}
              isFav={state.favNewsIds.includes(activeNews.id)}
              note={state.notesById[activeNews.id] || ''}
              onClose={() => setActiveNews(null)}
              onToggleRead={toggleReadNews}
              onToggleFav={toggleFavNews}
              onChangeNote={updateNote}
              onDeleteClip={deleteCustomClip}
            />
          </Suspense>
        </ErrorBoundary>
      )}

      {toast && (
        <div className="toast-banner" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}
