import React, { useEffect, useState } from 'react';
import type { NewsItem, NewsPlatform, TopicMeta } from '../types';
import { isSafeHttpUrl, todayDateKey } from '../format';

interface Props {
  open: boolean;
  source?: NewsItem;
  topics: TopicMeta[];
  onClose: () => void;
  onSave: (item: NewsItem) => void;
}

interface FxTweetResponse {
  code?: number;
  tweet?: {
    url?: string;
    text?: string;
    article?: {
      title?: string;
      content?: { blocks?: { text?: string }[] };
      media_entities?: unknown[];
    };
    created_at?: string;
    likes?: number;
    retweets?: number;
    replies?: number;
    author?: {
      name?: string;
      screen_name?: string;
      avatar_url?: string;
    };
  };
}

type ClipPlatformKey = 'douyin' | 'taoguba' | 'xueqiu' | 'x' | 'blog';

const MAX_CLIP_CHARS = 60000;

const CLIP_PLATFORM_OPTIONS: {
  id: ClipPlatformKey;
  label: string;
  sourceName: string;
  tag: string;
  urlPlaceholder: string;
  authorPlaceholder: string;
}[] = [
  {
    id: 'douyin',
    label: '抖音（口播稿 / 笔记）',
    sourceName: '我的剪藏 · 抖音',
    tag: '抖音',
    urlPlaceholder: 'https://www.douyin.com/...（可选）',
    authorPlaceholder: '例如：某财经博主 / 口播账号',
  },
  {
    id: 'taoguba',
    label: '淘股吧（实战复盘）',
    sourceName: '我的剪藏 · 淘股吧',
    tag: '淘股吧',
    urlPlaceholder: 'https://www.taoguba.com.cn/...（可选）',
    authorPlaceholder: '例如：实战复盘作者ID',
  },
  {
    id: 'xueqiu',
    label: '雪球（深度长文）',
    sourceName: '我的剪藏 · 雪球',
    tag: '雪球',
    urlPlaceholder: 'https://xueqiu.com/...（可选）',
    authorPlaceholder: '例如：雪球专栏作者',
  },
  {
    id: 'x',
    label: 'X / Twitter',
    sourceName: '我的剪藏 · X',
    tag: 'X',
    urlPlaceholder: 'https://x.com/morganhousel/status/...',
    authorPlaceholder: '例如：@morganhousel',
  },
  {
    id: 'blog',
    label: '深度专栏 / 公众号',
    sourceName: '我的剪藏 · 深度专栏',
    tag: '专栏',
    urlPlaceholder: 'https://mp.weixin.qq.com/... 或专栏链接（可选）',
    authorPlaceholder: '例如：作者或公众号名称',
  },
];

function parseXUrl(raw: string): { handle: string; id: string } | null {
  const m = raw.trim().match(/(?:x\.com|twitter\.com)\/([A-Za-z0-9_]+)\/status\/(\d+)/i);
  if (!m) return null;
  return { handle: m[1], id: m[2] };
}

function normalizeParagraphs(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join('\n\n');
}

function readingMinutes(text: string): number {
  const han = text.match(/[\u4e00-\u9fff]/g)?.length ?? 0;
  const words = text.match(/[a-z0-9]+(?:['’-][a-z0-9]+)*/gi)?.length ?? 0;
  return Math.max(1, Math.ceil(han / 380 + words / 220));
}

export function ManualClipModal({ open, topics, onClose, onSave, source }: Props) {
  const [platform, setPlatform] = useState<ClipPlatformKey>(source ? 'x' : 'douyin');
  const [url, setUrl] = useState(source?.url ?? '');
  const [author, setAuthor] = useState(source?.author ?? '');
  const [title, setTitle] = useState(source?.title ?? '');
  const [body, setBody] = useState('');
  const [topic, setTopic] = useState<string>(source?.topic || topics[0]?.id || 'macro');
  const [likes, setLikes] = useState<number | undefined>();
  const [retweets, setRetweets] = useState<number | undefined>();
  const [replies, setReplies] = useState<number | undefined>();
  const [publishedAt, setPublishedAt] = useState<string>(source?.published_at ?? '');
  const [hasMedia, setHasMedia] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (open && topics.length && !topics.some((t) => t.id === topic)) {
      setTopic(topics[0].id);
    }
  }, [open, topics, topic]);

  if (!open) return null;

  const platformMeta =
    CLIP_PLATFORM_OPTIONS.find((p) => p.id === platform) || CLIP_PLATFORM_OPTIONS[0];
  const parsedX = parseXUrl(url);
  const links = [...new Set(url.match(/https?:\/\/(?:www\.)?(?:x|twitter)\.com\/\w+\/status\/\d+/gi) || [])];
  const charCount = body.length;
  const estMinutes = readingMinutes(body);

  const resetAndClose = () => {
    setPlatform(source ? 'x' : 'douyin');
    setTopic(source?.topic || topics[0]?.id || 'macro');
    setUrl('');
    setAuthor('');
    setTitle('');
    setBody('');
    setHasMedia(false);
    setLikes(undefined);
    setRetweets(undefined);
    setReplies(undefined);
    setPublishedAt('');
    setFeedback(null);
    onClose();
  };

  const handleFetch = async () => {
    const parsed = parseXUrl(url);
    if (!parsed) {
      setFeedback({
        tone: 'warn',
        text: '请输入有效的 x.com 或 twitter.com 推文链接（含 /status/数字ID）后再使用自动抓取；其他平台可直接粘贴正文。',
      });
      return;
    }
    setFetching(true);
    setFeedback(null);
    try {
      const resp = await fetch(`https://api.fxtwitter.com/${parsed.handle}/status/${parsed.id}`, {
        referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(12000),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = (await resp.json()) as FxTweetResponse;
      const tw = data.tweet;
      if (!tw) throw new Error('未能解析推文正文');
      const paragraphs = tw.article?.content?.blocks?.map(b => b.text?.trim()).filter(Boolean) || [];
      const content = normalizeParagraphs(paragraphs.join('\n\n') || tw.text || '');
      if (!content || (!paragraphs.length && (tw.article || content.includes('/i/article/')))) {
        setFeedback({ tone: 'warn', text: '只取得了导语，请打开原帖复制正文后保存。' });
        return;
      }
      if (content.length > MAX_CLIP_CHARS) {
        setFeedback({ tone: 'warn', text: '文章超过 60,000 字，请手动选取要保存的段落。' });
        return;
      }
      const authorLabel = tw.author?.name
        ? `${tw.author.name} (@${tw.author.screen_name || parsed.handle})`
        : `@${parsed.handle}`;
      const cleanText = content.replace(/\s+/g, ' ').trim();
      setPlatform('x');
      setUrl(`https://x.com/${parsed.handle}/status/${parsed.id}`);
      setAuthor(authorLabel);
      setTitle(tw.article?.title?.trim() || (cleanText.length > 56 ? `${cleanText.slice(0, 56)}…` : cleanText));
      setBody(content);
      setHasMedia(Boolean(tw.article?.media_entities?.length));
      setLikes(tw.likes);
      setRetweets(tw.retweets);
      setReplies(tw.replies);
      setPublishedAt(tw.created_at || new Date().toISOString());
      setFeedback({ tone: 'ok', text: paragraphs.length ? `已读取 X 长文的 ${paragraphs.length} 个文字段落，图表请查看原帖。` : '已读取推文，请核对后保存。' });
    } catch {
      setPlatform('x');
      setAuthor(`@${parsed.handle}`);
      setFeedback({
        tone: 'warn',
        text: '自动抓取暂不可用（可能是网络限制或推文受限），请直接手动填写标题并粘贴正文。',
      });
    } finally {
      setFetching(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const rawUrl = url.trim();
    if (links.length > 1 || (parsedX && !body.trim())) {
      setFeedback({ tone: 'warn', text: '请选择一条链接，读取或粘贴正文后再保存。' });
      return;
    }
    const normalizedBody = normalizeParagraphs(body);
    if (normalizedBody.length > MAX_CLIP_CHARS) {
      setFeedback({
        tone: 'warn',
        text: `正文长度超过上限 ${MAX_CLIP_CHARS.toLocaleString('en-US')} 字，请适当精简后再保存。`,
      });
      return;
    }
    const cleanTitle = title.trim() || normalizedBody.replace(/\n+/g, ' ').slice(0, 56);
    if (!cleanTitle && !normalizedBody) {
      setFeedback({ tone: 'warn', text: '请至少填写标题或粘贴正文内容。' });
      return;
    }

    const finalBody = normalizedBody || cleanTitle;
    const summaryText = finalBody.replace(/\n+/g, ' ').trim();
    const summaryPreview = summaryText.length > 220 ? `${summaryText.slice(0, 220)}…` : summaryText;
    const firstPara = finalBody.split(/\n{2,}/)[0] || summaryPreview;
    const takeaway = firstPara.length > 140 ? `${firstPara.slice(0, 140)}…` : firstPara;

    const iso = publishedAt && !Number.isNaN(Date.parse(publishedAt))
      ? new Date(publishedAt).toISOString()
      : new Date().toISOString();
    const pubDate = iso.slice(0, 10) || todayDateKey();
    const hasCjk = /[\u4e00-\u9fff]/.test(`${cleanTitle}${finalBody}`);
    const bodyChars = finalBody.replace(/\s+/g, '').length;
    const safeUrl = isSafeHttpUrl(rawUrl)
      ? rawUrl
      : platform === 'x'
        ? 'https://x.com'
        : '';

    const item: NewsItem = {
      id: `clip-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      title: cleanTitle,
      title_zh: hasCjk ? cleanTitle : undefined,
      summary: summaryPreview,
      summary_zh: hasCjk ? summaryPreview : undefined,
      body_excerpt: finalBody,
      body_excerpt_zh: hasCjk ? finalBody : undefined,
      url: safeUrl,
      author: author.trim() || `${platformMeta.tag}剪藏`,
      source_name: platformMeta.sourceName,
      platform: platform as NewsPlatform,
      kind: platform === 'x' && bodyChars < 500 ? 'community' : 'essay',
      topic,
      tags: ['个人剪藏', platformMeta.tag, '永久精读'],
      lang: hasCjk ? 'zh' : 'en',
      published_at: iso,
      published_date: pubDate,
      quality_score: 90,
      takeaways: takeaway ? [takeaway] : [],
      takeaways_zh: hasCjk && takeaway ? [takeaway] : undefined,
      engagement:
        likes || retweets || replies
          ? { likes, retweets, replies }
          : undefined,
      read_minutes: readingMinutes(finalBody),
      has_full_article: true,
      source_media: hasMedia,
      full_char_count: bodyChars,
    };
    onSave(item);
    resetAndClose();
  };

  return (
    <div
      className="modal-mask"
      onClick={resetAndClose}
      role="dialog"
      aria-modal="true"
      aria-label="剪藏全网好文"
    >
      <div className="modal-box is-clip-wide" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-top">
          <div>
            <span className="eyebrow accent-ink">PERSONAL CLIP</span>
            <h2 className="modal-title">剪藏全网好文（抖音 / 淘股吧 / 雪球 / X / 专栏）</h2>
          </div>
          <button type="button" className="icon-btn" onClick={resetAndClose} aria-label="关闭弹窗">×</button>
        </div>
        <p className="modal-sub">
          支持粘贴口播稿、复盘或专栏全文，最多 60,000 字。可从 X 链接读取文章段落。剪藏仅保存在当前浏览器，不随 7 天清理。
        </p>

        <form className="modal-form" onSubmit={handleSubmit}>
          <div className="modal-two-col modal-platform-row">
            <label className="form-field">
              <span>来源平台</span>
              <select
                className="input"
                value={platform}
                onChange={(e) => setPlatform(e.target.value as ClipPlatformKey)}
              >
                {CLIP_PLATFORM_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>{opt.label}</option>
                ))}
              </select>
            </label>
            <label className="form-field">
              <span>归类主题</span>
              <select className="input" value={topic} onChange={(e) => setTopic(e.target.value)}>
                {topics.map((t) => (
                  <option key={t.id} value={t.id}>{t.label}</option>
                ))}
              </select>
            </label>
          </div>

          <label className="form-field">
            <span>{platform === 'x' ? 'X 推文链接（支持一键抓取）' : '原文链接（可选；若粘贴 X 链接也可一键抓取）'}</span>
            <div className="modal-url-row">
              <input
                type="text"
                inputMode="url"
                className="input"
                placeholder={platformMeta.urlPlaceholder}
                value={url}
                disabled={fetching}
                onChange={(e) => setUrl(e.target.value)}
              />
              <button
                type="button"
                className="btn-soft"
                onClick={handleFetch}
                disabled={fetching || links.length > 1 || (!parsedX && platform !== 'x')}
                title={parsedX ? '通过 FxTwitter 自动抓取推文' : '粘贴 x.com / twitter.com 推文链接即可一键抓取'}
              >
                {fetching ? '抓取中…' : 'X 一键抓取'}
              </button>
            </div>
            {links.length > 1 && <div className="text-tabs">
              检测到多篇，请选择本次剪藏的文章
              {links.map(link => <button type="button" className="text-tab" key={link}
                onClick={() => setUrl(link)}>@{parseXUrl(link)?.handle} · {link.slice(-6)}</button>)}
            </div>}
          </label>

          {feedback && (
            <div className={`modal-feedback ${feedback.tone}`}>
              {feedback.text}
            </div>
          )}

          <div className="modal-two-col">
            <label className="form-field">
              <span>作者 / 账号</span>
              <input
                type="text"
                className="input"
                placeholder={platformMeta.authorPlaceholder}
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
              />
            </label>
            <label className="form-field">
              <span>标题（留空则自动截取正文前段）</span>
              <input
                type="text"
                className="input"
                placeholder="一句清晰标题，方便日后检索…"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
          </div>

          <label className="form-field">
            <span>正文 / 口播稿 / 复盘全文</span>
            <textarea
              className="input modal-textarea"
              rows={9}
              maxLength={MAX_CLIP_CHARS}
              placeholder="直接粘贴任意长度长文、抖音口播逐字稿或淘股吧复盘笔记，换行会自动排成舒适的精读段落…"
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
            <div className="modal-clip-hint">
              <span>自动按行拆分段落，存入个人剪藏后支持字号缩放与宽屏精读。</span>
              <span className="modal-char-count mono">
                {charCount.toLocaleString('en-US')} / {MAX_CLIP_CHARS.toLocaleString('en-US')} 字
                {charCount > 0 ? ` · 约 ${estMinutes} 分钟` : ''}
              </span>
            </div>
          </label>

          <div className="modal-actions">
            <button type="button" className="btn-soft" onClick={resetAndClose}>取消</button>
            <button type="submit" disabled={fetching} className="btn-ink">永久保存到我的剪藏</button>
          </div>
        </form>
      </div>
    </div>
  );
}
