import React, { useEffect, useState } from 'react';
import type { NewsItem, TopicMeta } from '../types';
import { todayDateKey } from '../format';

interface Props {
  open: boolean;
  topics: TopicMeta[];
  onClose: () => void;
  onSave: (item: NewsItem) => void;
}

interface FxTweetResponse {
  code?: number;
  tweet?: {
    url?: string;
    text?: string;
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

function parseXUrl(raw: string): { handle: string; id: string } | null {
  const m = raw.trim().match(/(?:x\.com|twitter\.com)\/([A-Za-z0-9_]+)\/status\/(\d+)/i);
  if (!m) return null;
  return { handle: m[1], id: m[2] };
}

export function ManualClipModal({ open, topics, onClose, onSave }: Props) {
  const [url, setUrl] = useState('');
  const [author, setAuthor] = useState('');
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [topic, setTopic] = useState<string>(topics[0]?.id || 'macro');
  const [likes, setLikes] = useState<number | undefined>();
  const [retweets, setRetweets] = useState<number | undefined>();
  const [replies, setReplies] = useState<number | undefined>();
  const [publishedAt, setPublishedAt] = useState<string>('');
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

  const resetAndClose = () => {
    setUrl('');
    setAuthor('');
    setTitle('');
    setSummary('');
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
      setFeedback({ tone: 'warn', text: '请输入有效的 x.com 或 twitter.com 推文链接（含 /status/数字ID）。' });
      return;
    }
    setFetching(true);
    setFeedback(null);
    try {
      const resp = await fetch(`https://api.fxtwitter.com/${parsed.handle}/status/${parsed.id}`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = (await resp.json()) as FxTweetResponse;
      const tw = data.tweet;
      if (!tw || !tw.text) throw new Error('未能解析推文正文');
      const authorLabel = tw.author?.name
        ? `${tw.author.name} (@${tw.author.screen_name || parsed.handle})`
        : `@${parsed.handle}`;
      const cleanText = tw.text.replace(/\s+/g, ' ').trim();
      setAuthor(authorLabel);
      setTitle(cleanText.length > 56 ? `${cleanText.slice(0, 56)}…` : cleanText);
      setSummary(tw.text.trim());
      setLikes(tw.likes);
      setRetweets(tw.retweets);
      setReplies(tw.replies);
      setPublishedAt(tw.created_at || new Date().toISOString());
      setFeedback({ tone: 'ok', text: '已自动抓取推文正文与互动数据，可直接核对主题后保存。' });
    } catch {
      setAuthor(`@${parsed.handle}`);
      setFeedback({
        tone: 'warn',
        text: '自动抓取暂不可用（可能是网络限制或推文受限），请直接手动填写标题和摘录。',
      });
    } finally {
      setFetching(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUrl = url.trim();
    const cleanSummary = summary.trim();
    const cleanTitle = title.trim() || cleanSummary.slice(0, 52);
    if (!cleanTitle && !cleanSummary) {
      setFeedback({ tone: 'warn', text: '请至少填写标题或正文摘录。' });
      return;
    }
    const iso = publishedAt && !Number.isNaN(Date.parse(publishedAt))
      ? new Date(publishedAt).toISOString()
      : new Date().toISOString();
    const pubDate = iso.slice(0, 10) || todayDateKey();
    const hasCjk = /[\u4e00-\u9fff]/.test(`${cleanTitle}${cleanSummary}`);
    const words = cleanSummary.length || cleanTitle.length;
    const item: NewsItem = {
      id: `clip-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      title: cleanTitle,
      title_zh: hasCjk ? cleanTitle : undefined,
      summary: cleanSummary || cleanTitle,
      summary_zh: hasCjk ? cleanSummary || cleanTitle : undefined,
      body_excerpt: cleanSummary || cleanTitle,
      body_excerpt_zh: hasCjk ? cleanSummary || cleanTitle : undefined,
      url: cleanUrl || 'https://x.com',
      author: author.trim() || '个人剪藏',
      source_name: '我的剪藏 · X',
      platform: 'x',
      kind: 'community',
      topic,
      tags: ['个人剪藏', 'X'],
      lang: hasCjk ? 'zh' : 'en',
      published_at: iso,
      published_date: pubDate,
      quality_score: 90,
      takeaways: cleanSummary ? [cleanSummary.slice(0, 140)] : [],
      takeaways_zh: hasCjk && cleanSummary ? [cleanSummary.slice(0, 140)] : undefined,
      engagement:
        likes || retweets || replies
          ? { likes, retweets, replies }
          : undefined,
      read_minutes: Math.max(1, Math.round(words / 280)),
    };
    onSave(item);
    resetAndClose();
  };

  return (
    <div className="modal-mask" onClick={resetAndClose} role="dialog" aria-modal="true" aria-label="剪藏 X 推文">
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-top">
          <div>
            <span className="editorial-eyebrow-dark">PERSONAL CLIP</span>
            <h2 className="modal-title">剪藏 X 推文到本地库</h2>
          </div>
          <button type="button" className="icon-btn" onClick={resetAndClose} aria-label="关闭弹窗">×</button>
        </div>
        <p className="card-sub">
          粘贴任意 <code>x.com</code> 或 <code>twitter.com</code> 状态链接，自动通过 FxTwitter 抓取正文与互动数；也支持手动录入，仅保存在当前浏览器。
        </p>

        <form className="modal-form" onSubmit={handleSubmit}>
          <label className="form-field">
            <span>推文链接</span>
            <div className="modal-url-row">
              <input
                type="url"
                className="input"
                placeholder="https://x.com/morganhousel/status/..."
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
              <button type="button" className="btn-gold" onClick={handleFetch} disabled={fetching}>
                {fetching ? '抓取中…' : '自动抓取'}
              </button>
            </div>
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
                placeholder="例如：@morganhousel"
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
              />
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
            <span>标题（留空则自动截取正文前段）</span>
            <input
              type="text"
              className="input"
              placeholder="一句简洁摘要标题…"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>

          <label className="form-field">
            <span>正文 / 摘录</span>
            <textarea
              className="input modal-textarea"
              rows={5}
              placeholder="自动抓取后会填充于此，也可直接粘贴推文全文或自己的要点…"
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
            />
          </label>

          <div className="modal-actions">
            <button type="button" className="btn-soft" onClick={resetAndClose}>取消</button>
            <button type="submit" className="btn-primary">保存到我的剪藏</button>
          </div>
        </form>
      </div>
    </div>
  );
}
