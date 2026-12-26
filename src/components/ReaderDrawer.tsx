import React, { useEffect, useMemo, useState } from 'react';
import type { FullArticlePayload, MasterLibraryArticle, NewsItem, TopicMeta } from '../types';
import { fmtCompact, isSafeHttpUrl, kindLabel, platformLabel, todayDateKey } from '../format';
import { MASTERS_LIBRARY, libraryArticleToReaderData } from '../data/mastersLibrary';

interface Props {
  item: NewsItem | null;
  topics: TopicMeta[];
  isRead: boolean;
  isFav: boolean;
  note: string;
  preloadedFull?: FullArticlePayload | null;
  onClose: () => void;
  onToggleRead: (id: string) => void;
  onToggleFav: (id: string) => void;
  onChangeNote: (id: string, text: string) => void;
  onDeleteClip?: (id: string) => void;
}

/** Session-only lightweight cache: only stores articles the user actually opens */
const articleCache = new Map<string, FullArticlePayload | null>();

type ReadMode = 'zh' | 'bilingual' | 'en';
type FontScale = 'sm' | 'md' | 'lg';

function isWithinSevenDays(item: NewsItem): boolean {
  if (item.kind === 'video' || !item.has_full_article) return false;
  if (!item.full_expires_at) return true;
  return item.full_expires_at >= todayDateKey();
}

function buildClipFullPayload(item: NewsItem): FullArticlePayload | null {
  const raw = (item.body_excerpt_zh || item.body_excerpt || item.summary_zh || item.summary || '').trim();
  if (!raw) return null;
  const paragraphs = raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split(/\n+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  if (paragraphs.length === 0) return null;

  const isZh = item.lang === 'zh' || /[\u4e00-\u9fff]/.test(raw);
  return {
    id: item.id,
    url: item.url,
    lang: isZh ? 'zh' : 'en',
    published_date: item.published_date,
    expires_date: '2099-12-31',
    source_name: item.source_name,
    title: item.title,
    title_zh: item.title_zh,
    paragraphs,
    paragraphs_zh: isZh ? paragraphs : undefined,
    char_count: raw.replace(/\s+/g, '').length,
    is_truncated: false,
  };
}

function findMasterArticle(id: string): MasterLibraryArticle | null {
  if (!id.startsWith('lib-')) return null;
  const rawId = id.slice(4);
  return MASTERS_LIBRARY.find((a) => a.id === rawId) || null;
}

export function ReaderDrawer({
  item,
  topics,
  isRead,
  isFav,
  note,
  preloadedFull,
  onClose,
  onToggleRead,
  onToggleFav,
  onChangeNote,
  onDeleteClip,
}: Props) {
  const [showOrig, setShowOrig] = useState(false);
  const [readMode, setReadMode] = useState<ReadMode>('zh');
  const [fontSize, setFontSize] = useState<FontScale>('md');
  const [wideMode, setWideMode] = useState(false);
  const [showTakeaways, setShowTakeaways] = useState(true);
  const [fullArticle, setFullArticle] = useState<FullArticlePayload | null>(null);
  const [loadingFull, setLoadingFull] = useState(false);
  const [fullExpiredOrMissing, setFullExpiredOrMissing] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const isLibrary = Boolean(item?.id.startsWith('lib-'));
  const isClip = Boolean(item?.id.startsWith('clip-'));

  const masterMeta = useMemo(
    () => (item ? findMasterArticle(item.id) : null),
    [item],
  );

  useEffect(() => {
    setShowOrig(false);
    setReadMode('zh');
    setShowTakeaways(true);
  }, [item?.id]);

  // Zero-network resolution for permanent Masters Library & local personal clips;
  // On-demand fetch for 7-day rolling articles.
  useEffect(() => {
    if (!item) {
      setFullArticle(null);
      setLoadingFull(false);
      setFullExpiredOrMissing(false);
      setFetchError(null);
      return;
    }

    // 1. Permanent Masters Library (zero network, never expires)
    if (item.id.startsWith('lib-')) {
      const resolved =
        preloadedFull && preloadedFull.id === item.id
          ? preloadedFull
          : masterMeta
            ? libraryArticleToReaderData(masterMeta).full
            : null;
      setFullArticle(resolved);
      setLoadingFull(false);
      setFullExpiredOrMissing(!resolved);
      setFetchError(null);
      return;
    }

    // 2. Local personal clips (zero network, split body_excerpt into readable paragraphs)
    if (item.id.startsWith('clip-')) {
      const clipPayload = buildClipFullPayload(item);
      setFullArticle(clipPayload);
      setLoadingFull(false);
      setFullExpiredOrMissing(false);
      setFetchError(null);
      return;
    }

    // 3. Videos stay external link cards
    if (item.kind === 'video') {
      setFullArticle(null);
      setLoadingFull(false);
      setFullExpiredOrMissing(false);
      setFetchError(null);
      return;
    }

    // 4. Rolling 7-day articles
    if (!isWithinSevenDays(item)) {
      setFullArticle(null);
      setLoadingFull(false);
      setFullExpiredOrMissing(true);
      setFetchError(null);
      return;
    }

    if (articleCache.has(item.id)) {
      const cached = articleCache.get(item.id) ?? null;
      setFullArticle(cached);
      setLoadingFull(false);
      setFullExpiredOrMissing(!cached);
      setFetchError(null);
      return;
    }

    let alive = true;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 12000);
    setLoadingFull(true);
    setFullArticle(null);
    setFullExpiredOrMissing(false);
    setFetchError(null);

    fetch(`./data/articles/${encodeURIComponent(item.id)}.json`, { cache: 'no-cache', signal: controller.signal })
      .then((r) => {
        if (r.status === 404) {
          articleCache.set(item.id, null);
          return null;
        }
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<FullArticlePayload>;
      })
      .then((payload) => {
        if (!alive) return;
        if (payload === null) {
          setFullArticle(null);
          setFullExpiredOrMissing(true);
          setLoadingFull(false);
          return;
        }
        const ok = Array.isArray(payload?.paragraphs) && payload.paragraphs.length > 0;
        if (ok) {
          articleCache.set(item.id, payload);
        }
        setFullArticle(ok ? payload : null);
        setFullExpiredOrMissing(!ok);
        setLoadingFull(false);
      })
      .catch((err) => {
        if (!alive) return;
        const msg = err?.name === 'AbortError' ? '请求超时，请检查网络后重试' : '全文加载失败（网络波动或服务繁忙），可点击重试';
        setFullArticle(null);
        setFullExpiredOrMissing(false);
        setFetchError(msg);
        setLoadingFull(false);
      })
      .finally(() => {
        window.clearTimeout(timer);
      });

    return () => {
      alive = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [item, preloadedFull, masterMeta, retryCount]);

  useEffect(() => {
    if (!item) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [item, onClose]);

  if (!item) return null;
  const topic = topics.find((t) => t.id === item.topic);
  const tks = item.takeaways_zh && item.takeaways_zh.length > 0 ? item.takeaways_zh : item.takeaways;
  const body = item.body_excerpt_zh || item.summary_zh || item.body_excerpt || item.summary;
  const hasEn = Boolean(item.lang === 'en' && (item.title_zh || item.summary_zh) &&
    (!item.editorial_note || item.source_char_count));
  const hasExternalUrl = isSafeHttpUrl(item.url);
  const hasFullEnBilingual = Boolean(
    !isLibrary &&
      !isClip &&
      fullArticle &&
      fullArticle.lang === 'en' &&
      fullArticle.paragraphs_zh &&
      fullArticle.paragraphs_zh.length === fullArticle.paragraphs.length,
  );
  const eng = item.engagement;
  const riskNote = masterMeta?.risk_note;

  // Avoid repeating the risk_note text inside the paragraph stream since we render a dedicated banner
  const displayPairs = fullArticle
    ? fullArticle.paragraphs
        .map((enPara, idx) => ({
          enPara,
          zhPara: fullArticle.paragraphs_zh?.[idx],
          idx,
        }))
        .filter(({ enPara }) => !(riskNote && enPara.startsWith('【风险与边界提示】')))
    : [];

  return (
    <div className="drawer-mask" onClick={onClose} role="dialog" aria-modal="true" aria-label="精读抽屉">
      <div className={`drawer-box ${wideMode ? 'is-wide' : ''}`} onClick={(e) => e.stopPropagation()}>
        <div className="drawer-top">
          <div className="story-eyebrow-row">
            <span className="accent-ink">
              {isClip
                ? `个人剪藏 · ${platformLabel(item.platform)}`
                : platformLabel(item.platform)}
            </span>
            {topic && (
              <>
                <span className="sep">/</span>
                <span>{topic.label}</span>
              </>
            )}
            <span className="sep">/</span>
            <span>{kindLabel(item.kind)}</span>
            {fullArticle && (
              <>
                <span className="sep">/</span>
                <span className="full-tag">
                  {isLibrary ? '常驻精读' : isClip ? '本地永久' : '站内全文'}
                </span>
              </>
            )}
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭">×</button>
        </div>

        {item.thumbnail && (
          <div className="drawer-thumb-wrap">
            <img src={item.thumbnail} alt={item.title_zh || item.title} className="drawer-thumb" />
          </div>
        )}

        <h2 className="drawer-title">{item.title_zh || item.title}</h2>
        {(readMode !== 'zh' || showOrig) && hasEn && <p className="orig-sub">{item.title}</p>}
        <div className="drawer-meta mono">
          <span>{item.author}</span>
          <span>·</span>
          <span>{masterMeta ? masterMeta.era : item.published_date}</span>
          <span>·</span>
          <span>质量 {item.quality_score}</span>
          {item.read_minutes ? <span>· 约 {item.read_minutes} 分钟</span> : null}
          {eng?.points ? <span>· {fmtCompact(eng.points)} 分</span> : null}
          {eng?.likes ? <span>· {fmtCompact(eng.likes)} 赞</span> : null}
        </div>

        {/* Primary Action Bar */}
        <div className="drawer-btns">
          {hasExternalUrl && !isLibrary && (
            <a className="btn-ink" href={item.url} target="_blank" rel="noopener noreferrer">
              {item.kind === 'video' ? '前往 YouTube 观看 →' : '阅读原文 →'}
            </a>
          )}
          <button type="button" className={`btn-soft ${isRead ? 'is-ok' : ''}`} onClick={() => onToggleRead(item.id)}>
            {isRead ? '已读' : '标为已读'}
          </button>
          <button type="button" className={`btn-soft ${isFav ? 'is-ok' : ''}`} onClick={() => onToggleFav(item.id)}>
            {isFav ? '已收藏' : '收藏'}
          </button>
          {!fullArticle && hasEn && (
            <button type="button" className={`btn-soft ${showOrig ? 'is-ok' : ''}`} onClick={() => setShowOrig((v) => !v)}>
              {showOrig ? '收起原文' : '英文对照'}
            </button>
          )}
          {isClip && onDeleteClip && (
            <button type="button" className="btn-soft btn-danger-soft" onClick={() => onDeleteClip(item.id)}>
              删除剪藏
            </button>
          )}
        </div>

        {/* Reader Controls Bar (shown when full text or permanent/clip reading is active) */}
        {fullArticle && (
          <div className="reader-toolbar-sub">
            {hasFullEnBilingual && (
              <div className="reader-seg" role="group" aria-label="阅读模式">
                {([
                  ['zh', '中文精读'],
                  ['bilingual', '逐段双语'],
                  ['en', '英文原文'],
                ] as const).map(([mode, lbl]) => (
                  <button
                    key={mode}
                    type="button"
                    className={readMode === mode ? 'active' : ''}
                    onClick={() => setReadMode(mode)}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            )}
            <div className="reader-ctrl-right">
              <div className="reader-seg mono" role="group" aria-label="字号">
                {([
                  ['sm', 'A-'],
                  ['md', 'A'],
                  ['lg', 'A+'],
                ] as const).map(([fs, lbl]) => (
                  <button
                    key={fs}
                    type="button"
                    className={fontSize === fs ? 'active' : ''}
                    onClick={() => setFontSize(fs)}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className={`btn-soft reader-wide-btn ${wideMode ? 'is-ok' : ''}`}
                onClick={() => setWideMode((v) => !v)}
              >
                {wideMode ? '标准宽' : '宽屏'}
              </button>
            </div>
          </div>
        )}

        {/* TTL Notice or Permanent Notice or Expired Banner */}
        {fullArticle && isLibrary && (
          <div className="reader-ttl-bar is-permanent mono">
            常驻大师文库 · 永久保存，不随 7 天清理
          </div>
        )}
        {fullArticle && isClip && !isLibrary && (
          <div className="reader-ttl-bar is-permanent mono">
            个人本地剪藏 · 永久保存于当前浏览器，不随 7 天清理（{fullArticle.char_count.toLocaleString('en-US')} 字）
          </div>
        )}
        {fullArticle && item.source_media && <div className="reader-ttl-bar">已提取文字段落，图表请对照原文查看。</div>}
        {fullArticle && !isLibrary && !isClip && (
          <div className="reader-ttl-bar mono">
            站内全文精读 · 缓存有效至 <strong>{fullArticle.expires_date}</strong>（发布满 7 天自动清理以节省空间，届时可点击上方跳转源站）
          </div>
        )}
        {!loadingFull && fetchError && !isLibrary && !isClip && item.kind !== 'video' && (
          <div className="reader-expired-box" role="alert">
            <div>
              <strong>站内全文暂时无法加载</strong>
              <p>{fetchError}（不会将该错误永久缓存，可随时重试）。</p>
            </div>
            <button type="button" className="btn-ink" onClick={() => setRetryCount((n) => n + 1)}>
              重试加载
            </button>
          </div>
        )}
        {!loadingFull && !fetchError && fullExpiredOrMissing && !isLibrary && !isClip && item.kind !== 'video' && (
          <div className="reader-expired-box">
            <div>
              <strong>{item.platform === 'x' && item.kind === 'essay' ? 'X 长文 · 原文导读' : '站内全文已过 7 天保存期（或暂未收录全文）'}</strong>
              <p>为控制站点体积与内存，明镜仅在站内保留最近 7 天的全文及逐段译文；下方仍保留核心要点与摘录，如需阅读完整原文请跳转源站。</p>
            </div>
            {hasExternalUrl && (
              <a className="btn-ink" href={item.url} target="_blank" rel="noopener noreferrer">
                前往原文阅读 →
              </a>
            )}
          </div>
        )}

        {/* Core Takeaways (collapsible when full article is loaded) */}
        {tks.length > 0 && (
          <div className="drawer-section accent-rule">
            <div className="reader-sec-toggle">
              <strong>核心要点{item.takeaways_zh?.length && !isLibrary && !isClip ? '（中文译文）' : ''}</strong>
              {fullArticle && (
                <button
                  type="button"
                  className="text-action-btn"
                  onClick={() => setShowTakeaways((v) => !v)}
                >
                  {showTakeaways ? '收起' : '展开'}
                </button>
              )}
            </div>
            {showTakeaways && (
              <ul>
                {tks.map((t, i) => <li key={i}>{t}</li>)}
              </ul>
            )}
          </div>
        )}

        {/* Full Article Body (permanent library / local clip / within 7 days) OR Fallback Excerpt */}
        {loadingFull ? (
          <div className="drawer-section">
            <p className="muted-sm mono">正在加载站内全文与逐段译文…</p>
          </div>
        ) : fullArticle ? (
          <article className={`drawer-section reader-article-body fs-${fontSize}`}>
            {riskNote && (
              <div className="reader-risk-banner" role="note">
                <span className="reader-risk-badge">冷静风控提示</span>
                <p>{riskNote}</p>
              </div>
            )}

            <div className="reader-body-head">
              <strong>
                {isLibrary
                  ? '常驻全文精读'
                  : isClip
                    ? '剪藏正文全文'
                    : readMode === 'en'
                      ? '英文全文'
                      : readMode === 'bilingual'
                        ? '逐段中英双语全文'
                        : fullArticle.lang === 'en'
                          ? '全文中文译文'
                          : '正文全文'}
              </strong>
              <span className="mono muted-sm">{displayPairs.length} 段</span>
            </div>

            {displayPairs.map(({ enPara, zhPara, idx }) => {
              const text = readMode === 'en' || !zhPara ? enPara : zhPara;

              if (isLibrary && readMode === 'zh') {
                const headingMatch = text.match(/^【([^】]+)】$/);
                if (headingMatch) {
                  return (
                    <h4 key={idx} className="reader-lib-heading">
                      {headingMatch[1]}
                    </h4>
                  );
                }
                if (text.startsWith('“') && text.endsWith('”') && text.length <= 160) {
                  return (
                    <blockquote key={idx} className="reader-lib-quote">
                      {text}
                    </blockquote>
                  );
                }
              }

              if (readMode === 'en' || !zhPara) {
                return (
                  <p
                    key={idx}
                    className={
                      fullArticle.lang === 'en' && readMode === 'en'
                        ? 'reader-para reader-para-en-only'
                        : 'reader-para'
                    }
                  >
                    {enPara}
                  </p>
                );
              }
              if (readMode === 'bilingual') {
                return (
                  <div key={idx} className="reader-bilingual-pair">
                    <p className="reader-para">{zhPara}</p>
                    <p className="reader-para-en">{enPara}</p>
                  </div>
                );
              }
              return (
                <p key={idx} className="reader-para">
                  {zhPara}
                </p>
              );
            })}

            {fullArticle.is_truncated && hasExternalUrl && (
              <div className="reader-trunc-note">
                本文篇幅较长，站内已收录前段核心全文。
                <a href={item.url} target="_blank" rel="noopener noreferrer">前往原文站点阅读完整版及配图 →</a>
              </div>
            )}
          </article>
        ) : (
          <>
            <div className="drawer-section">
              <strong>{item.editorial_note ? '明镜导读' : item.lang === 'en' && (item.body_excerpt_zh || item.summary_zh) ? '内容摘录（中文译文）' : '内容摘录'}</strong>
              <p>{body}</p>
            </div>
            {showOrig && hasEn && (
              <div className="drawer-section tinted">
                <strong>英文原文对照</strong>
                <p style={{ fontWeight: 600, marginBottom: 4 }}>{item.title}</p>
                <p>{item.body_excerpt || item.summary}</p>
              </div>
            )}
          </>
        )}

        <div className="drawer-section">
          <label htmlFor="wc-note"><strong>阅读笔记</strong>（仅存于当前浏览器本地）</label>
          <textarea
            id="wc-note"
            rows={4}
            placeholder="记下启发、待核实问题或提醒自己的原则…"
            value={note}
            onChange={(e) => onChangeNote(item.id, e.target.value)}
          />
        </div>
      </div>
    </div>
  );
}
