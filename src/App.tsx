import React, { useEffect, useState } from 'react';
import type { BookStatus, GlobalSnapshot, NewsItem, NewsSnapshot, UserState } from './types';
import { formatTimeShort, toneColor } from './format';
import { loadUserState, saveUserState } from './storage';
import { OverviewTab } from './components/OverviewTab';
import { NewsHubTab } from './components/NewsHubTab';
import { GlobalMarketsTab } from './components/GlobalMarketsTab';
import { BooksTab } from './components/BooksTab';
import { ToolsTab } from './components/ToolsTab';
import { AcademyTab } from './components/AcademyTab';
import { ReaderDrawer } from './components/ReaderDrawer';

export type TabKey = 'overview' | 'news' | 'markets' | 'books' | 'tools' | 'academy';

function parseHash(): TabKey {
  const h = window.location.hash.replace('#', '').toLowerCase();
  if (h === 'news' || h === 'markets' || h === 'books' || h === 'tools' || h === 'academy') return h;
  return 'overview';
}

const NAV_ITEMS: { key: TabKey; label: string; short: string }[] = [
  { key: 'overview', label: '今日速览', short: '速览' },
  { key: 'news', label: '消息降噪', short: '消息' },
  { key: 'markets', label: '全球与估值', short: '全球' },
  { key: 'books', label: '书单与频道', short: '书单' },
  { key: 'tools', label: '小白工具', short: '工具' },
  { key: 'academy', label: '入门词典', short: '入门' },
];

export default function App() {
  const [tab, setTab] = useState<TabKey>(parseHash);
  const [globalSnap, setGlobalSnap] = useState<GlobalSnapshot | null>(null);
  const [newsSnap, setNewsSnap] = useState<NewsSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [state, setState] = useState<UserState>(() => loadUserState());
  const [activeNews, setActiveNews] = useState<NewsItem | null>(null);

  useEffect(() => {
    const onHash = () => setTab(parseHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    saveUserState(state);
  }, [state]);

  useEffect(() => {
    let alive = true;
    Promise.all([
      fetch('./data/global-snapshot.json', { cache: 'no-cache' }).then((r) => {
        if (!r.ok) throw new Error(`全球数据加载失败 HTTP ${r.status}`);
        return r.json() as Promise<GlobalSnapshot>;
      }),
      fetch('./data/news-snapshot.json', { cache: 'no-cache' }).then((r) => {
        if (!r.ok) throw new Error(`资讯数据加载失败 HTTP ${r.status}`);
        return r.json() as Promise<NewsSnapshot>;
      }),
    ])
      .then(([g, n]) => {
        if (!alive) return;
        setGlobalSnap(g);
        setNewsSnap(n);
        setLoading(false);
      })
      .catch((e: unknown) => {
        if (!alive) return;
        setErr(e instanceof Error ? e.message : '数据读取失败');
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const switchTab = (next: TabKey) => {
    setTab(next);
    window.location.hash = next;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const toggleReadNews = (id: string) =>
    setState((s) => ({
      ...s,
      readNewsIds: s.readNewsIds.includes(id) ? s.readNewsIds.filter((x) => x !== id) : [...s.readNewsIds, id],
    }));

  const toggleFavNews = (id: string) =>
    setState((s) => ({
      ...s,
      favNewsIds: s.favNewsIds.includes(id) ? s.favNewsIds.filter((x) => x !== id) : [...s.favNewsIds, id],
    }));

  const updateNote = (id: string, text: string) =>
    setState((s) => ({ ...s, notesById: { ...s.notesById, [id]: text } }));

  const setBookStatus = (bookId: string, status: BookStatus) =>
    setState((s) => ({ ...s, bookStatus: { ...s.bookStatus, [bookId]: status } }));

  const toggleStep = (stepId: string) =>
    setState((s) => ({
      ...s,
      doneSteps: s.doneSteps.includes(stepId) ? s.doneSteps.filter((x) => x !== stepId) : [...s.doneSteps, stepId],
    }));

  const toggleFavStock = (code: string) =>
    setState((s) => ({
      ...s,
      favStocks: s.favStocks.includes(code) ? s.favStocks.filter((x) => x !== code) : [...s.favStocks, code],
    }));

  const ashareColor = globalSnap ? toneColor(globalSnap.thermometer.tone) : '#0f766e';

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <button type="button" className="brand-btn" onClick={() => switchTab('overview')}>
            <span className="brand-logo" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2.1">
                <circle cx="12" cy="12" r="9" />
                <polygon points="12,5 15,12 12,19 9,12" fill="currentColor" stroke="none" />
              </svg>
            </span>
            <span className="brand-copy">
              <strong>明镜理财</strong>
              <small>每天5分钟 · 看懂全球 · 屏蔽噪音</small>
            </span>
          </button>

          <nav className="nav-bar" aria-label="主导航">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.key}
                type="button"
                className={`nav-btn ${tab === item.key ? 'active' : ''}`}
                onClick={() => switchTab(item.key)}
              >
                <span className="nav-full">{item.label}</span>
                <span className="nav-short">{item.short}</span>
              </button>
            ))}
          </nav>

          {globalSnap && (
            <div className="status-chip">
              <span className="mono" style={{ color: ashareColor, fontWeight: 700 }}>
                A股 {globalSnap.thermometer.temperature.toFixed(0)}°
              </span>
              <span className="sep">·</span>
              <span className="mono" style={{ color: toneColor(globalSnap.us_sentiment.tone), fontWeight: 700 }}>
                美股 {globalSnap.us_sentiment.score.toFixed(0)}
              </span>
            </div>
          )}
        </div>
      </header>

      <main className="main-wrap">
        {loading && (
          <div className="state-box">
            <div className="spinner" />
            <p>正在加载全球市场与精选资讯...</p>
          </div>
        )}
        {err && !loading && (
          <div className="state-box error">
            <h2>数据暂时无法加载</h2>
            <p>{err}</p>
          </div>
        )}
        {!loading && !err && globalSnap && newsSnap && (
          <>
            {tab === 'overview' && (
              <OverviewTab
                globalSnap={globalSnap}
                newsSnap={newsSnap}
                onOpenNews={setActiveNews}
                onJump={switchTab}
              />
            )}
            {tab === 'news' && (
              <NewsHubTab
                newsSnap={newsSnap}
                state={state}
                onOpenNews={setActiveNews}
                onToggleRead={toggleReadNews}
                onToggleFav={toggleFavNews}
              />
            )}
            {tab === 'markets' && (
              <GlobalMarketsTab
                globalSnap={globalSnap}
                favStocks={new Set(state.favStocks)}
                onToggleFavStock={toggleFavStock}
              />
            )}
            {tab === 'books' && (
              <BooksTab bookStatus={state.bookStatus} onSetStatus={setBookStatus} />
            )}
            {tab === 'tools' && <ToolsTab globalSnap={globalSnap} />}
            {tab === 'academy' && (
              <AcademyTab
                doneSteps={new Set(state.doneSteps)}
                onToggleStep={toggleStep}
                onJump={switchTab}
              />
            )}
          </>
        )}
      </main>

      <footer className="site-footer">
        <div className="footer-inner">
          <div className="footer-line">
            <strong>数据来源：</strong>Yahoo Finance · CNN Fear &amp; Greed · 蛋卷基金 · 东方财富(A股/港股) · 新浪财经 · 腾讯行情 · YouTube 官方 RSS · 雪球社区(RSSHub) · 华尔街见闻 · 海外大师专栏
          </div>
          {globalSnap && newsSnap && (
            <div className="footer-line muted">
              全球快照：{formatTimeShort(globalSnap.meta.generated_at)}（{globalSnap.meta.global_asset_count} 项全球资产 / {globalSnap.meta.index_count} 指数 / {globalSnap.meta.stock_count} 家企业） · 资讯快照：{formatTimeShort(newsSnap.meta.generated_at)}（{newsSnap.stats.total_items} 条降噪精选，北京时间自动更新）
            </div>
          )}
          <div className="footer-disclaimer">
            免责与隐私声明：本站仅整理公开财经信息与提供财商科普工具，绝不荐股喊单、不承诺收益、不托管任何资金。所有书单进度、收藏、笔记与计算器数据仅保存在你自己的浏览器本地，不会上传服务器。
          </div>
        </div>
      </footer>

      <ReaderDrawer
        item={activeNews}
        topics={newsSnap?.topics || []}
        isRead={activeNews ? state.readNewsIds.includes(activeNews.id) : false}
        isFav={activeNews ? state.favNewsIds.includes(activeNews.id) : false}
        note={activeNews ? state.notesById[activeNews.id] || '' : ''}
        onClose={() => setActiveNews(null)}
        onToggleRead={toggleReadNews}
        onToggleFav={toggleFavNews}
        onChangeNote={updateNote}
      />
    </div>
  );
}
