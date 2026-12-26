import { useState } from 'react';
import type { Chart } from 'klinecharts';

export type Settings = Record<string, { visible?: boolean; calcParams?: number[] }>;
export const settingsKey = 'mingjing.pro.indicators.v1';
export function readSettings(): Settings {
  try {
    const parsed = JSON.parse(localStorage.getItem(settingsKey) ?? '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Settings;
    return {};
  } catch {
    return {};
  }
}

export function ProIndicators({
  names,
  chart,
  settings,
  update,
  selected,
  select,
  remove,
}: {
  names: string[];
  chart?: Chart;
  settings: Settings;
  update: (s: Settings) => void;
  selected: string;
  select: (s: string) => void;
  remove: (s: string) => void;
}) {
  const [edit, setEdit] = useState('');
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  function change(name: string, patch: Settings[string]) {
    update({ ...settings, [name]: { ...settings[name], ...patch } });
  }
  return (
    <div className="pro-chips">
      {names.map((name) => {
        const hidden = settings[name]?.visible === false;
        return (
          <span key={name} className={selected === name ? 'active' : ''}>
            <button onClick={() => select(selected === name ? '' : name)} style={{ opacity: hidden ? 0.55 : 1 }}>
              {name}
            </button>
            <button title={(hidden ? '显示' : '隐藏') + name} onClick={() => change(name, { visible: hidden })}>
              <svg width="15" height="14" viewBox="0 0 20 16" stroke="currentColor" fill="none" strokeWidth="1.5">
                <path d="M1 8 Q10 -4 19 8 Q10 20 1 8Z" />
                <circle cx="10" cy="8" r="3" />
                {hidden && <path d="M2 1L18 15" />}
              </svg>
            </button>
            <button
              aria-label={name + '参数'}
              title={name + '参数'}
              onClick={() => {
                setDraft(
                  (settings[name]?.calcParams ?? chart?.getIndicators({ name })[0]?.calcParams ?? []).join(','),
                );
                setEdit(edit === name ? '' : name);
                setError('');
              }}
            >
              ⚙
            </button>
            <button aria-label={'删除' + name} title={'删除' + name} onClick={() => remove(name)}>
              ×
            </button>
          </span>
        );
      })}
      {edit && names.includes(edit) && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const params = draft.split(/[,，]/).map(Number);
            const len = chart?.getIndicators({ name: edit })[0]?.calcParams.length;
            const variable = ['MA', 'EMA', 'VOL', 'RSI', 'WR'].includes(edit);
            if (
              (variable ? params.length > 8 : len === undefined || params.length !== len) ||
              params.some((p, i) => !(p > 0 && p <= 5000 && (Number.isInteger(p) || (edit === 'BOLL' && i === 1))))
            ) {
              setError(
                variable
                  ? '请输入 1–8 个正整数'
                  : len !== undefined
                  ? '请核对 ' + len + ' 个参数'
                  : '暂无法核对该指标参数数量，请重试',
              );
              return;
            }
            change(edit, { calcParams: params });
            setEdit('');
          }}
        >
          <label>
            {edit} 参数{' '}
            <input
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setEdit('');
              }}
            />
          </label>
          <button>应用</button>
          <button type="button" onClick={() => setEdit('')}>
            取消
          </button>
          {error}
        </form>
      )}
    </div>
  );
}
