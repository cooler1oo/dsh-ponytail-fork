/* Ponytail native DSH client (rc3). Plain JS + React.createElement, no JSX, no bundler.
   Loaded by the host module loader; `react` comes from the host. Exports for the host:
   { apply, SettingsCard, StatusBand, Dashboard, loadHistory, isForeignProject }. */
window.__ModuleLoader__.load({ id: '@kb1slnlabs/dsh-ponytail', factory: (require) => {
const React = require('react');
const h = React.createElement;

/* ---------- constants (single source of truth) ---------- */

const MODES = ['lite', 'full', 'ultra', 'off'];
const PICKER_IDS = MODES.concat(['status', 'reset', 'help']);
const SKILLS = [
  { name: 'ponytail-review', label: 'ponytail-review', detail: '按最小代码原则做代码审查。' },
  { name: 'ponytail-audit', label: 'ponytail-audit', detail: '对全仓做分级质量审计。' },
  { name: 'ponytail-debt', label: 'ponytail-debt', detail: '把走捷径的注释整理成债务清单。' },
  { name: 'ponytail-gain', label: 'ponytail-gain', detail: '上游基准数据参考（与本会话无关）。' },
  { name: 'ponytail-help', label: 'ponytail-help', detail: '解释各档位含义与切换方式。' },
];
// `showBand` / `expandedBand` stay in the profile schema (older profiles may carry
// them), but this fork no longer renders a band, so the panel neither shows nor
// writes them. Reset still clears all four so no stale value lingers.
const OWNED_FIELDS = ['defaultMode', 'disabledSkills', 'showBand', 'expandedBand'];
const SETTINGS_ORDER = 30;
const DASHBOARD_ID = 'ponytail-dashboard';
const BAND_ORDER = 40;
const HISTORY_CONCURRENCY = 4;
const STATE_POLL_MS = 5000;

const MODE_COPY = {
  inherit: '继承——跟随 profile 默认值（未设置时使用上游 PONYTAIL_DEFAULT_MODE）。',
  lite: '轻量——只完成明确的请求，并用一行点出更简单的替代方案。',
  full: '标准——优先复用已有实现，用最小改动做到完整可用。',
  ultra: '激进——在标准档之上，对任何新增内容追加更严格的必要性论证。',
  off: '关闭——本会话不注入 Ponytail 指令。',
};

/* ---------- small shared helpers ---------- */

function classNames() {
  const out = [];
  for (let i = 0; i < arguments.length; i += 1) {
    const value = arguments[i];
    if (typeof value === 'string' && value) out.push(value);
  }
  return out.join(' ');
}

function isValidStats(value) {
  if (!value || typeof value !== 'object') return false;
  for (const key of ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'usageReports', 'turns']) {
    const count = value[key];
    if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) return false;
  }
  if (typeof value.activeMs !== 'number' || !Number.isFinite(value.activeMs) || value.activeMs < 0) return false;
  const open = value.openTurnStart;
  if (open !== null && !(typeof open === 'number' && Number.isFinite(open) && open >= 0)) return false;
  return true;
}

function formatCount(value) {
  // Host figures are numbers; a non-number is not measured, so it stays 不可用.
  return typeof value === 'number' && Number.isFinite(value) ? value.toLocaleString('zh-CN') : '不可用';
}

function formatDuration(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return '不可用';
  const n = Math.round(ms);
  if (n < 1000) return `${n} 毫秒`;
  const totalSeconds = Math.round(n / 1000);
  if (totalSeconds < 60) return `${totalSeconds} 秒`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) return `${minutes} 分 ${seconds} 秒`;
  const hours = Math.floor(minutes / 60);
  return `${hours} 小时 ${minutes % 60} 分`;
}

function normalizeTimestamp(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return null;
}

function normalizeDateKey(value) {
  const ms = normalizeTimestamp(value);
  if (ms === null) return '';
  const date = new Date(ms);
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function formatDayLabel(dateKey) {
  if (!dateKey) return '无更新日期';
  const parsed = Date.parse(`${dateKey}T00:00:00`);
  if (Number.isNaN(parsed)) return dateKey;
  return new Date(parsed).toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });
}

function sessionTitle(row) {
  const value = row && (row.title || row.name || row.label);
  if (typeof value === 'string' && value.trim()) return value.trim();
  return '（未命名会话）';
}

function sessionIdOf(row) {
  if (!row) return '';
  const value = row.sessionId || row.id;
  return typeof value === 'string' ? value : '';
}

function projectionValuesOf(row) {
  const values = row && row.projections && row.projections.values;
  return values && typeof values === 'object' ? values : null;
}

function parseProjectionResponse(result) {
  if (!result || result.ok !== true) return { status: 'error', message: resultError(result) };
  const value = result.value;
  if (value === null || value === undefined) return { status: 'no-projection' };
  if (typeof value.kind === 'string' && value.kind.indexOf('migration') >= 0) return { status: 'migration-required' };
  if (value.kind !== 'sequenced') return { status: 'unknown-kind', message: `未识别的 projection 类型：${String(value.kind)}` };
  const stats = value.values && value.values.ponytailStats;
  // 宿主的 title projection 与 stats 在同一个 values 包里返回；它是会话显示名
  // 的唯一可靠来源（session.list 的元数据里没有 title）。
  const title = value.values && typeof value.values.title === 'string' ? value.values.title.trim() : '';
  return { status: 'ok', stats, title };
}

function resultError(result) {
  if (result && result.error) {
    if (typeof result.error.message === 'string' && result.error.message) return result.error.message;
    if (typeof result.error === 'string') return result.error;
  }
  return '请求失败。';
}

function abortError() {
  const error = new Error('Aborted');
  error.name = 'AbortError';
  return error;
}

/* ---------- scoped CSS (host theme tokens, with preview fallbacks) ---------- */

const STYLE = [
  '.ponytail-panel{box-sizing:border-box;padding:20px 24px;max-width:100%;font-size:14px;line-height:1.5;color:var(--dsw-alias-label-primary,#e8e8ea)}',
  // 侧边栏高度受限：整块面板自己滚动，底部内容不会被裁掉也拖不动。
  '.ponytail-dashboard{height:100%;max-height:100vh;overflow-y:auto;overflow-x:hidden;min-height:0;padding-bottom:32px}',
  '.ponytail-link{background:none;border:0;padding:0;font:inherit;color:var(--dsw-alias-brand-primary,#4c8dff);cursor:pointer;text-align:left}',
  '.ponytail-link:hover{text-decoration:underline}',
  '@media (max-width:480px){.ponytail-panel{padding:32px 16px}}',
  '.ponytail-h{margin:0;font-size:18px;font-weight:600;letter-spacing:.01em}',
  '.ponytail-sub{margin:6px 0 0;font-size:14px;color:var(--dsw-alias-label-secondary,#a5a5ad);max-width:70ch}',
  '.ponytail-note{margin:12px 0 0;font-size:13px;color:var(--dsw-alias-label-secondary,#a5a5ad);max-width:70ch}',
  '.ponytail-sectitle{margin:28px 0 0;font-size:14px;font-weight:600}',
  '.ponytail-fieldset{border:0;margin:20px 0 0;padding:0}',
  '.ponytail-legend{font-size:14px;font-weight:600;padding:0}',
  '.ponytail-row{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin:12px 0}',
  '.ponytail-label{font-size:14px}',
  '.ponytail-select,.ponytail-button,.ponytail-input{font:inherit;color:inherit;background:var(--dsw-alias-bg-layer-2,#1f1f24);border:1px solid var(--dsw-alias-border-l4,#3a3a42);border-radius:8px;padding:8px 12px}',
  '.ponytail-select{min-width:160px;max-width:100%}',
  '.ponytail-button{cursor:pointer;background:var(--dsw-alias-bg-layer-3,#26262c)}',
  // Native hover token, with a transparent fallback if the host does not define it.
  '.ponytail-button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(127,130,135,.14))}',
  '.ponytail-button:disabled{opacity:.5;cursor:not-allowed}',
  '.ponytail-check{display:flex;flex-wrap:wrap;align-items:flex-start;gap:10px;margin:10px 0}',
  '.ponytail-check input{margin-top:3px;accent-color:var(--dsw-alias-brand-primary,#4c8dff)}',
  '.ponytail-hint{margin:6px 0 0;font-size:13px;color:var(--dsw-alias-label-secondary,#a5a5ad);max-width:70ch}',
  '.ponytail-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:20px}',
  '.ponytail-status,.ponytail-alert{margin:14px 0 0;font-size:13px;max-width:70ch}',
  // Error text keeps the host primary foreground (inherited) — role="alert" plus the
  // "Error: " prefix carry the semantics, so no semantic error token or new colour.
  '.ponytail-alert{color:inherit;font-weight:500}',
  '.ponytail-details{margin-top:20px}',
  '.ponytail-details summary{cursor:pointer;font-size:14px}',
  '.ponytail-details p,.ponytail-details li{font-size:13px;line-height:1.6;color:var(--dsw-alias-label-secondary,#a5a5ad)}',
  '.ponytail-modehelp{margin:0 0 0;padding-left:18px}',
  '.ponytail-panel :focus-visible,.ponytail-band-wrap :focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#4c8dff);outline-offset:2px}',
  /* status band */
  '.ponytail-band-wrap{display:flex;flex-direction:column;align-items:center;width:fit-content;max-width:100%;margin:0 auto;color:var(--dsw-alias-label-primary,#e8e8ea)}',
  '.ponytail-band{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:10px 12px;border:1px solid var(--dsw-alias-border-l4,#3a3a42);border-radius:10px;background:var(--dsw-alias-bg-layer-3,#26262c);color:var(--dsw-alias-label-primary,#e8e8ea);font-size:14px}',
  // 隐藏后的收放入口：居中一个极小的 Ponytail 胶囊，点一下恢复整条状态条。
  '.ponytail-band-collapsed{display:flex;justify-content:center;width:100%}',
  '.ponytail-band-open{padding:2px 10px;font-size:12px;line-height:1.6;border-radius:999px;color:var(--dsw-alias-label-secondary,#a5a5ad)}',
  '.ponytail-band-label{font-weight:600}',
  '.ponytail-band-item{display:flex;flex-wrap:wrap;align-items:center;gap:6px;color:var(--dsw-alias-label-secondary,#a5a5ad)}',
  '.ponytail-band-value{color:var(--dsw-alias-label-primary,#e8e8ea)}',
  '.ponytail-band-details{display:grid;gap:10px;margin-top:10px;padding-top:10px;border-top:1px solid var(--dsw-alias-border-l4,#3a3a42)}',
  // Inside the grid, the stacked-flow margins are handled by the gap.
  '.ponytail-band-details .ponytail-actions,.ponytail-band-details .ponytail-hint{margin-top:0}',
  '.ponytail-band-metrics{display:flex;flex-wrap:wrap;gap:8px 18px}',
  '.ponytail-band-error{margin:8px 0 0;font-size:13px;color:inherit;font-weight:500}',
  /* 紧凑状态条：居中、宽度贴合内容、单行、更小的字号与内边距 */
  '.ponytail-band-compact .ponytail-band{padding:3px 10px;gap:8px;font-size:12px;border-radius:999px;line-height:1.3;width:fit-content;max-width:100%}',
  '.ponytail-band-compact .ponytail-band-label{font-size:12px}',
  '.ponytail-band-compact .ponytail-band-item{gap:4px}',
  '.ponytail-band-compact .ponytail-band-details{gap:8px;margin-top:8px;padding:8px 10px;border:1px solid var(--dsw-alias-border-l4,#3a3a42);border-radius:10px;background:var(--dsw-alias-bg-layer-2,#1f1f24);font-size:12px;width:100%;box-sizing:border-box}',
  '.ponytail-band-compact .ponytail-band-error{margin:6px 0 0;font-size:12px}',
  '.ponytail-select-sm{min-width:84px;padding:2px 6px;font-size:12px;border-radius:6px}',
  '.ponytail-button-sm{padding:2px 8px;font-size:12px;border-radius:6px}',
  /* dashboard */
  '.ponytail-filtergrid{display:flex;flex-wrap:wrap;gap:14px;margin-top:20px}',
  '.ponytail-filter{display:flex;flex-direction:column;gap:6px;min-width:200px;max-width:100%}',
  '.ponytail-tablewrap{overflow-x:auto;margin-top:18px;border:1px solid var(--dsw-alias-border-l4,#3a3a42);border-radius:10px;background:var(--dsw-alias-bg-layer-3,#26262c)}',
  '.ponytail-table{width:100%;min-width:0;table-layout:auto;border-collapse:collapse;font-size:14px}',
  '.ponytail-table th,.ponytail-table td{text-align:left;padding:10px 12px;border-bottom:1px solid var(--dsw-alias-border-l4,#3a3a42);white-space:normal;word-break:break-word}',
  // 数字列不折行、等宽数字；标题列给足宽度，避免“（未命名会话）”竖排挤成一列。
  '.ponytail-num{white-space:nowrap;font-variant-numeric:tabular-nums}',
  '.ponytail-titlecell{display:inline-block;min-width:180px;max-width:100%}',
  '.ponytail-path{word-break:break-all;min-width:140px;display:inline-block}',
  '.ponytail-table tbody tr:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,130,135,.12))}',
  '.ponytail-table th{font-weight:600;color:var(--dsw-alias-label-secondary,#a5a5ad)}',
  '.ponytail-id{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;white-space:nowrap}',
  '.ponytail-summary{display:flex;flex-wrap:wrap;gap:8px 22px;margin-top:16px;font-size:14px}',
  '.ponytail-muted{color:var(--dsw-alias-label-secondary,#a5a5ad)}',
].join('');

/* ---------- 界面文案（中文，随宿主 locale 注册） ---------- */

const COPY = {
  title: 'Ponytail',
  settingsIntro: 'Ponytail 的 profile 默认值：最小代码规则集与它的审查类技能。',
  boundary: '这里是 profile 默认值。用 /ponytail lite|full|ultra|off 设置的会话级覆盖，会在该会话内一直优先，直到被重置或进程重启。profile 未设置任何值时，改用上游的 PONYTAIL_DEFAULT_MODE 环境变量。',
  defaultMode: '默认档位',
  skillsTitle: '可选技能',
  skillsHint: '勾选只决定该技能及其一次性命令是否注册，不会真的运行技能。',
  save: '保存 profile 默认值',
  saving: '保存中…',
  reset: '重置本面板默认值',
  discard: '放弃改动',
  discardHint: '重新载入当前 profile 值，不保存。',
  resetHint: '重置只清空 Ponytail 自己的四个 profile 字段（默认档位、禁用技能、状态条显示与展开）。会话级覆盖不受影响。',
  help: '这些设置之间如何生效',
  helpBody: '会话级覆盖（/ponytail）优先于下面所有层级；其次是这里设置的 profile 默认值；profile 为空时，使用上游 PONYTAIL_DEFAULT_MODE 环境变量。在这里重置会清空 profile 值，让这条链条重新生效。',
  refused: '宿主拒绝了这次写入（该 profile 可能处于只读状态）。',
  saved: 'profile 默认值已保存。',
  resetDone: 'profile 默认值已重置。',
  readOnly: '该 profile 为只读，无法在此保存设置。',
  notReady: '设置暂时不可用。',
  skillsEnabled: '已启用',
  skillsDisabled: '已在 profile 中禁用',
};

function makeT(locale) {
  if (locale && typeof locale.bind === 'function') {
    const bound = locale.bind('ponytail');
    if (typeof bound === 'function') return (key) => bound(key) || COPY[key] || key;
  }
  return (key) => COPY[key] || key;
}

/* ---------- SettingsCard ---------- */

function useScopeSnapshot(scope) {
  const getSnapshot = React.useCallback(() => scope.getSnapshot(), [scope]);
  const subscribe = React.useCallback((listener) => scope.subscribe(listener), [scope]);
  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

function SettingsCard({ scope }) {
  const snapshot = useScopeSnapshot(scope);
  const value = (snapshot && snapshot.value) || {};
  const writable = !!(snapshot && snapshot.writable);
  const ready = !!snapshot && snapshot.status === 'ready';

  const [draft, setDraft] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState('');
  const [failed, setFailed] = React.useState(false);
  // Write guard: a second click while a mutate is in flight must not start another.
  const busyRef = React.useRef(false);

  const disabledSkills = Array.isArray(value.disabledSkills) ? value.disabledSkills : [];
  const current = {
    defaultMode: MODES.concat(['inherit']).includes(value.defaultMode) ? value.defaultMode : 'inherit',
    enabledSkills: SKILLS.filter((skill) => !disabledSkills.includes(skill.name)).map((skill) => skill.name),
    showBand: value.showBand !== false,
    expandedBand: value.expandedBand === true,
  };
  const form = draft || current;

  const dirty = !!draft
    && (draft.defaultMode !== current.defaultMode
      || draft.showBand !== current.showBand
      || draft.expandedBand !== current.expandedBand
      || draft.enabledSkills.length !== current.enabledSkills.length
      || SKILLS.some((skill) => draft.enabledSkills.includes(skill.name) !== current.enabledSkills.includes(skill.name)));

  const disabled = busy || !writable || !ready;

  function patch(next) {
    // The draft keeps the revision it was opened at, so a later save cannot silently
    // write over a newer snapshot.
    setDraft(Object.assign({}, form, next, { _revision: draft ? draft._revision : snapshot.revision }));
    setMessage('');
    setFailed(false);
  }

  function discardDraft() {
    // State change only: the unsaved draft and its stale revision are dropped so the
    // panel falls back to the current snapshot. Nothing is written to the host.
    if (!draft || busy) return;
    setDraft(null);
    setMessage('');
    setFailed(false);
  }

  async function commit(isReset) {
    if (disabled || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setMessage('');
    setFailed(false);
    const ops = isReset
      ? OWNED_FIELDS.map((path) => ({ op: 'unset', path: [path] }))
      : [
          { op: 'set', path: ['defaultMode'], value: form.defaultMode },
          {
            op: 'set',
            path: ['disabledSkills'],
            value: SKILLS.filter((skill) => !form.enabledSkills.includes(skill.name)).map((skill) => skill.name),
          },
          { op: 'set', path: ['showBand'], value: form.showBand },
          { op: 'set', path: ['expandedBand'], value: form.expandedBand },
        ];
    try {
      // A reset has no typed input to protect, so it writes against the newest
      // snapshot; a save keeps the revision the draft was built against and a
      // stale write is refused, not silently merged.
      const result = await scope.mutate(ops, isReset ? snapshot.revision : form._revision);
      if (result === false) throw new Error('refused');
      setDraft(null);
      setMessage(isReset ? COPY.resetDone : COPY.saved);
    } catch (error) {
      // Draft preserved exactly as typed so nothing the operator entered is lost.
      setFailed(true);
      setMessage(error && error.message === 'refused' ? COPY.refused : `${COPY.refused} ${error && error.message ? error.message : ''}`.trim());
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return h('section', { className: 'ponytail-panel ponytail-settings' },
    h('h2', { className: 'ponytail-h' }, COPY.title),
    h('p', { className: 'ponytail-sub' }, COPY.settingsIntro),
    h('p', { className: 'ponytail-note' }, COPY.boundary),
    !ready ? h('p', { className: 'ponytail-status', role: 'status' }, COPY.notReady) : null,
    ready && !writable ? h('p', { className: 'ponytail-status', role: 'status' }, COPY.readOnly) : null,

    h('div', { className: 'ponytail-row' },
      h('label', { className: 'ponytail-label', htmlFor: 'ponytail-default-mode' }, COPY.defaultMode),
      h('select', {
        id: 'ponytail-default-mode',
        className: 'ponytail-select',
        value: form.defaultMode,
        disabled,
        'aria-describedby': 'ponytail-default-mode-help',
        onChange: (event) => patch({ defaultMode: event.target.value }),
      }, MODES.concat(['inherit']).map((mode) => h('option', { key: mode, value: mode }, mode))),
    ),
    h('p', { className: 'ponytail-hint', id: 'ponytail-default-mode-help' }, MODE_COPY[form.defaultMode]),

    h('fieldset', { className: 'ponytail-fieldset' },
      h('legend', { className: 'ponytail-legend' }, COPY.skillsTitle),
      SKILLS.map((skill) => {
        const checked = form.enabledSkills.includes(skill.name);
        return h('label', { key: skill.name, className: 'ponytail-check' },
          h('input', {
            type: 'checkbox',
            checked,
            disabled,
            onChange: () => patch({
              enabledSkills: checked
                ? form.enabledSkills.filter((name) => name !== skill.name)
                : form.enabledSkills.concat([skill.name]),
            }),
          }),
          h('span', null,
            h('span', null, skill.label),
            h('span', { className: 'ponytail-muted', style: { display: 'block' } }, skill.detail),
          ),
        );
      }),
      h('p', { className: 'ponytail-hint' }, COPY.skillsHint),
    ),

    h('fieldset', { className: 'ponytail-fieldset' },
      h('legend', { className: 'ponytail-legend' }, '会话状态条（输入框上方）'),
      h('label', { className: 'ponytail-check' },
        h('input', { type: 'checkbox', checked: form.showBand, disabled, onChange: () => patch({ showBand: !form.showBand }) }),
        h('span', null, '显示状态条'),
      ),
      h('label', { className: 'ponytail-check' },
        h('input', { type: 'checkbox', checked: form.expandedBand, disabled, onChange: () => patch({ expandedBand: !form.expandedBand }) }),
        h('span', null, '默认展开详情'),
      ),
    ),

    h('div', { className: 'ponytail-actions' },
      h('button', { type: 'button', className: 'ponytail-button', disabled: disabled || !dirty, onClick: () => void commit(false) }, busy ? COPY.saving : COPY.save),
      h('button', { type: 'button', className: 'ponytail-button', disabled, 'aria-describedby': 'ponytail-reset-hint', onClick: () => void commit(true) }, COPY.reset),
      h('button', { type: 'button', className: 'ponytail-button', disabled: !draft || busy, 'aria-describedby': 'ponytail-discard-hint', onClick: discardDraft }, COPY.discard),
    ),
    h('p', { className: 'ponytail-hint', id: 'ponytail-reset-hint' }, COPY.resetHint),
    h('p', { className: 'ponytail-hint', id: 'ponytail-discard-hint' }, COPY.discardHint),
    message ? h('p', { role: failed ? 'alert' : 'status', className: failed ? 'ponytail-alert' : 'ponytail-status' }, `${failed && message.indexOf('错误：') !== 0 ? '错误：' : ''}${message}`) : null,

    h('details', { className: 'ponytail-details' },
      h('summary', null, COPY.help),
      h('p', null, COPY.helpBody),
      h('ul', { className: 'ponytail-modehelp' }, MODES.concat(['inherit']).map((mode) => h('li', { key: mode }, MODE_COPY[mode]))),
    ),
  );
}

/* ---------- 紧凑状态条（保留，但更小且中文） ---------- */

function isValidState(value) {
  if (!value || typeof value !== 'object') return false;
  if (!MODES.includes(value.mode)) return false;
  if (value.defaultMode !== undefined && !MODES.concat(['inherit']).includes(value.defaultMode)) return false;
  if (value.source !== undefined && typeof value.source !== 'string') return false;
  if (value.showBand !== undefined && typeof value.showBand !== 'boolean') return false;
  if (value.expandedBand !== undefined && typeof value.expandedBand !== 'boolean') return false;
  if (value.disabledSkills !== undefined && !Array.isArray(value.disabledSkills)) return false;
  if (value.lastTest !== undefined && value.lastTest !== null && !isValidLastTest(value.lastTest)) return false;
  return true;
}

function isValidLastTest(value) {
  if (!value || typeof value !== 'object') return false;
  if (typeof value.runner !== 'string' || !value.runner) return false;
  if (value.status === 'interrupted') return value.exitCode === null;
  if (value.status === 'exit') {
    return typeof value.exitCode === 'number' && Number.isSafeInteger(value.exitCode) && value.exitCode >= 0;
  }
  return false;
}

function lastTestText(lastTest) {
  if (!isValidLastTest(lastTest)) return '本进程尚未记录';
  if (lastTest.status === 'exit') return `${lastTest.runner}：退出码 ${lastTest.exitCode}`;
  return `${lastTest.runner}：已中断`;
}

function usePonytailState(connection, sessionId) {
  const [state, setState] = React.useState(null);
  const [error, setError] = React.useState('');

  const refresh = React.useCallback(async (signal) => {
    if (!connection || !sessionId) return;
    const controller = signal ? null : new AbortController();
    const activeSignal = signal || controller.signal;
    try {
      const result = await connection.rpc.call('/api', 'ponytail/state', { sessionId }, activeSignal);
      if (activeSignal.aborted) return;
      if (result && result.ok === true && isValidState(result.value)) {
        setState(result.value);
        setError('');
      } else if (result && result.ok === true) {
        setError('状态响应无法识别。');
      } else {
        setError(resultError(result));
      }
    } catch (caught) {
      if (caught && caught.name === 'AbortError') return;
      setError(caught && caught.message ? caught.message : '无法读取 Ponytail 状态。');
    }
  }, [connection, sessionId]);

  const requestRef = React.useRef(refresh);
  requestRef.current = refresh;

  React.useEffect(() => {
    setState(null);
    setError('');
    let mounted = true;
    const inFlight = new Map();

    const run = () => {
      if (!mounted) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      if (inFlight.size > 0) return;
      const controller = new AbortController();
      inFlight.set(sessionId, controller);
      Promise.resolve()
        .then(() => requestRef.current(controller.signal))
        .catch(() => {})
        .then(() => { inFlight.delete(sessionId); });
    };

    run();
    const onStateChange = (event) => {
      if (!event || !event.detail || event.detail === sessionId) run();
    };
    window.addEventListener('ponytail-state-change', onStateChange);
    const timer = setInterval(run, STATE_POLL_MS);
    return () => {
      mounted = false;
      clearInterval(timer);
      window.removeEventListener('ponytail-state-change', onStateChange);
      for (const controller of inFlight.values()) controller.abort();
    };
  }, [sessionId, connection]);

  return { state, error, refresh };
}

function useScopePrefs(scope) {
  const getSnapshot = React.useCallback(() => scope.getSnapshot(), [scope]);
  const subscribe = React.useCallback((listener) => scope.subscribe(listener), [scope]);
  const snapshot = React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return {
    snapshot,
    prefs: {
      showBand: !snapshot || !snapshot.value ? null : snapshot.value.showBand !== false,
      expandedBand: !snapshot || !snapshot.value ? null : snapshot.value.expandedBand === true,
    },
  };
}

function mutatePrefs(scope, field, value) {
  const snapshot = scope.getSnapshot();
  return Promise.resolve()
    .then(() => scope.mutate([{ op: 'set', path: [field], value }], snapshot.revision))
    .then((result) => {
      if (result === false) throw new Error('宿主拒绝了这次写入。');
      return result;
    });
}

function StatusBand({ sessionId, connection, remote, layout, scope, useProjection }) {
  const stats = useProjection('ponytailStats');
  const { state, error } = usePonytailState(connection, sessionId);
  const { prefs, snapshot: prefsSnapshot } = useScopePrefs(scope);

  const showBand = typeof prefs.showBand === 'boolean' ? prefs.showBand : (state && typeof state.showBand === 'boolean' ? state.showBand : true);
  const expanded = typeof prefs.expandedBand === 'boolean' ? prefs.expandedBand : (state && typeof state.expandedBand === 'boolean' ? state.expandedBand : false);
  const [prefError, setPrefError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const prefBusyRef = React.useRef(false);
  const [notice, setNotice] = React.useState('');

  const mode = state && MODES.includes(state.mode) ? state.mode : '';
  const skillsKnown = !!state && Array.isArray(state.disabledSkills);
  const disabledSkills = skillsKnown ? state.disabledSkills : [];
  const hasStats = isValidStats(stats);
  const hasUsage = hasStats && stats.usageReports > 0;
  const totalTokens = hasUsage ? stats.inputTokens + stats.outputTokens : null;

  async function changeMode(event) {
    const next = event.target.value;
    if (!MODES.includes(next) || !remote || !remote.commands || !sessionId) return;
    setPrefError('');
    setBusy(true);
    setNotice('');
    try {
      const result = await remote.commands.execute(sessionId, `/ponytail ${next}`, []);
      if (!result || !result.ok) throw new Error(resultError(result));
      window.dispatchEvent(new CustomEvent('ponytail-state-change', { detail: sessionId }));
    } catch (caught) {
      setPrefError(caught && caught.message ? caught.message : '切换档位失败。');
    } finally {
      setBusy(false);
    }
  }

  function savePref(field, value, failureMessage) {
    if (prefBusyRef.current) return;
    prefBusyRef.current = true;
    setBusy(true);
    setPrefError('');
    mutatePrefs(scope, field, value).catch((caught) => {
      setPrefError(caught && caught.message ? caught.message : failureMessage);
    }).finally(() => {
      prefBusyRef.current = false;
      setBusy(false);
    });
  }

  function toggleExpanded() {
    savePref('expandedBand', !expanded, '无法保存展开状态。');
  }

  function hideBand() {
    savePref('showBand', false, '无法隐藏状态条；可在 设置 → Ponytail 里重新打开。');
  }

  async function runSkill(command) {
    if (!remote || !remote.commands || !sessionId) return;
    setPrefError('');
    setBusy(true);
    setNotice('');
    try {
      const result = await remote.commands.execute(sessionId, command, []);
      if (!result || !result.ok) throw new Error(resultError(result));
    } catch (caught) {
      setPrefError(caught && caught.message ? caught.message : `无法启动 ${command}。`);
    } finally {
      setBusy(false);
    }
  }

  function copySummary() {
    const lines = [
      'Ponytail',
      `档位：${mode || '不可用'}`,
      state && state.source ? `来源：${state.source}` : '',
      state && state.defaultMode ? `profile 默认：${state.defaultMode}` : '',
      `Token：输入 ${formatCount(hasUsage ? stats.inputTokens : null)}，输出 ${formatCount(hasUsage ? stats.outputTokens : null)}`,
      `缓存读 ${formatCount(hasUsage ? stats.cacheReadTokens : null)}，缓存写 ${formatCount(hasUsage ? stats.cacheWriteTokens : null)}`,
      `回合数：${formatCount(hasStats ? stats.turns : null)}`,
      `活跃时长：${formatDuration(hasStats ? stats.activeMs : null)}`,
      `最近测试命令：${lastTestText(state && state.lastTest)}`,
    ].filter(Boolean);
    const text = lines.join('\n');
    if (!navigator.clipboard || !navigator.clipboard.writeText) {
      setPrefError('当前环境不可用剪贴板，摘要未复制。');
      return;
    }
    navigator.clipboard.writeText(text).then(
      () => setNotice('摘要已复制。'),
      (caught) => setPrefError(`复制失败：${caught && caught.message ? caught.message : '剪贴板不可用'}`),
    );
  }

  const skillDisabled = busy || !remote || !sessionId;
  const prefsDisabled = busy || !prefsSnapshot || !prefsSnapshot.writable || prefsSnapshot.status !== 'ready';

  // 隐藏后不留空档：在输入框上方居中留一个极小胶囊按钮，点一下即可恢复整条状态条。
  if (!showBand) {
    return h('div', { className: 'ponytail-band-collapsed' },
      h('button', {
        type: 'button',
        className: 'ponytail-button ponytail-button-sm ponytail-band-open',
        disabled: prefsDisabled,
        title: '显示 Ponytail 状态条',
        onClick: () => savePref('showBand', true, '无法显示状态条；可在 设置 → Ponytail 里重新打开。'),
      }, 'Ponytail'));
  }

  return h('div', { className: 'ponytail-band-wrap ponytail-band-compact' },
    h('div', { className: 'ponytail-band' },
      h('span', { className: 'ponytail-band-label' }, 'Ponytail'),
      h('select', {
        id: 'ponytail-band-mode',
        className: 'ponytail-select ponytail-select-sm',
        value: mode,
        disabled: skillDisabled,
        'aria-label': 'Ponytail 档位',
        onChange: (event) => void changeMode(event),
      }, h('option', { value: '' }, state ? '不可用' : '读取中…'),
        MODES.map((value) => h('option', { key: value, value: value }, value === 'lite' ? '轻量' : value === 'full' ? '标准' : value === 'ultra' ? '激进' : '关闭'))),
      h('span', { className: 'ponytail-band-item' }, 'Token ', h('span', { className: 'ponytail-band-value' }, totalTokens === null ? '无用量' : formatCount(totalTokens))),
      h('span', { className: 'ponytail-band-item' }, '活跃 ', h('span', { className: 'ponytail-band-value' }, formatDuration(hasStats ? stats.activeMs : null))),
      h('button', { type: 'button', className: 'ponytail-button ponytail-button-sm', disabled: prefsDisabled, onClick: toggleExpanded, 'aria-expanded': expanded ? 'true' : 'false' }, expanded ? '收起' : '详情'),
      h('button', { type: 'button', className: 'ponytail-button ponytail-button-sm', disabled: prefsDisabled, onClick: hideBand }, '隐藏'),
    ),
    error ? h('p', { className: 'ponytail-band-error', role: 'alert' }, `错误：${error} 已保留已知值。`) : null,
    prefError ? h('p', { className: 'ponytail-band-error', role: 'alert' }, `错误：${prefError}`) : null,
    notice ? h('p', { className: 'ponytail-status', role: 'status' }, notice) : null,
    expanded ? h('div', { className: 'ponytail-band-details' },
      h('div', { className: 'ponytail-band-metrics' },
        h('span', { className: 'ponytail-band-item' }, '输入 ', h('span', { className: 'ponytail-band-value' }, formatCount(hasUsage ? stats.inputTokens : null))),
        h('span', { className: 'ponytail-band-item' }, '输出 ', h('span', { className: 'ponytail-band-value' }, formatCount(hasUsage ? stats.outputTokens : null))),
        h('span', { className: 'ponytail-band-item' }, '缓存读 ', h('span', { className: 'ponytail-band-value' }, formatCount(hasUsage ? stats.cacheReadTokens : null))),
        h('span', { className: 'ponytail-band-item' }, '缓存写 ', h('span', { className: 'ponytail-band-value' }, formatCount(hasUsage ? stats.cacheWriteTokens : null))),
        h('span', { className: 'ponytail-band-item' }, '回合数 ', h('span', { className: 'ponytail-band-value' }, formatCount(hasStats ? stats.turns : null))),
        h('span', { className: 'ponytail-band-item' }, '最近测试命令 ', h('span', { className: 'ponytail-band-value' }, lastTestText(state && state.lastTest))),
      ),
      h('p', { className: 'ponytail-hint' }, '记录到的命令退出码只代表那一条命令。'),
      state ? h('div', { className: 'ponytail-band-metrics' },
        h('span', { className: 'ponytail-band-item' }, '来源 ', h('span', { className: 'ponytail-band-value' }, state.source || '不可用')),
        h('span', { className: 'ponytail-band-item' }, 'profile 默认 ', h('span', { className: 'ponytail-band-value' }, state.defaultMode || '不可用')),
      ) : null,
      h('div', { className: 'ponytail-actions' },
        h('button', { type: 'button', className: 'ponytail-button ponytail-button-sm', onClick: copySummary }, '复制摘要'),
        h('button', {
          type: 'button', className: 'ponytail-button ponytail-button-sm', disabled: skillDisabled || !skillsKnown || disabledSkills.includes('ponytail-review'),
          'aria-describedby': 'ponytail-skill-hint', onClick: () => void runSkill('/ponytail-review'),
        }, '审查'),
        h('button', {
          type: 'button', className: 'ponytail-button ponytail-button-sm', disabled: skillDisabled || !skillsKnown || disabledSkills.includes('ponytail-audit'),
          'aria-describedby': 'ponytail-skill-hint', onClick: () => void runSkill('/ponytail-audit'),
        }, '审计'),
      ),
      h('p', { className: 'ponytail-hint', id: 'ponytail-skill-hint' }, '审查与审计会真正发起模型工作；在会话状态未知或对应技能在 profile 中被禁用时保持不可点。'),
    ) : null,
  );
}

/* ---------- history loading (exported, testable) ---------- */

// A filter cutoff is either a finite epoch-ms number or null (= All). Anything else
// falls back to null — a malformed filter never silently narrows or widens the read.
function normalizeUpdatedSince(value) {
  if (value === undefined || value === null) return null;
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

// The project key shared by metadata rows and the dropdown: project, else cwd.
function projectKeyOf(row) {
  return row.project || row.cwd || '';
}

// 用量面板只统计 DSH 自己的会话。豆包客户端与 DSH 共用同一个 session store，
// 它的聊天目录（%USERPROFILE%\Doubao\chats\…）会混进列表；测试探针 profile 同理。
// 这些行在读取 projection 之前就被剔除，既不进目录总数，也不发冷读请求。
const FOREIGN_PROJECT_MARKERS = [
  /\\Doubao\\chats\\/i,
  /\\.dsh\\profiles\\probe/i,
];

function isForeignProject(key) {
  if (typeof key !== 'string' || !key) return false;
  const normalized = key.replace(/[\u002f]+/g, '\\');
  return FOREIGN_PROJECT_MARKERS.some((pattern) => pattern.test(normalized));
}

async function loadHistory(remote, signal, options) {
  if (!remote || !remote.session || typeof remote.session.list !== 'function') {
    throw new Error('loadHistory needs remote.session.list');
  }
  const opts = options || {};
  const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;
  // updatedSince / project bound WHICH sessions get a projection read. Defaults keep
  // the old behaviour exactly: null = All dates, 'all' = every project.
  const updatedSince = normalizeUpdatedSince(opts.updatedSince);
  const selectedProject = typeof opts.project === 'string' ? opts.project : 'all';

  const listResult = await remote.session.list({}, signal);
  if (!listResult || listResult.ok !== true) throw new Error(resultError(listResult));
  // A successful list whose items are missing or not an array is a broken contract —
  // it must fail readably, never masquerade as an empty history.
  if (!listResult.value || typeof listResult.value !== 'object' || !Array.isArray(listResult.value.items)) {
    throw new Error('会话列表响应无法识别：期望一个带 items 数组的对象。');
  }
  const items = listResult.value.items;

  // Cached projections ride on the list items; keep them so a warm cache is not
  // thrown away and re-fetched. A null or non-object item normalizes to {} at the
  // mapping start — it becomes an no-session-id row below, never a property read crash.
  const allRows = items.map((raw) => {
    const item = raw && typeof raw === 'object' ? raw : {};
    const cachedProjections = projectionValuesOf(item);
    // 已缓存的 title projection 优先；没有才是元数据里的占位名。
    const cachedTitle = cachedProjections && typeof cachedProjections.title === 'string' ? cachedProjections.title.trim() : '';
    return {
    sessionId: sessionIdOf(item),
    title: cachedTitle || sessionTitle(item),
    projectionTitle: cachedTitle,
    cwd: typeof item.cwd === 'string' ? item.cwd : '',
    project: typeof item.project === 'string' ? item.project : '',
    updatedAtMs: normalizeTimestamp(item.updatedAt !== undefined ? item.updatedAt : item.updated_at),
    dateKey: normalizeDateKey(item.updatedAt !== undefined ? item.updatedAt : item.updated_at),
    projections: cachedProjections,
    stats: null,
    status: 'pending',
    statusMessage: '',
    };
  });

  // 先隔离：非 DSH 会话（豆包客户端聊天目录、测试探针 profile）在这里直接丢弃。
  const dshRows = allRows.filter((row) => !isForeignProject(projectKeyOf(row)));

  // The catalog is the whole profile's DSH sessions: every metadata row and every
  // project it names. It is computed from metadata only — cheap — so the filter
  // dropdowns stay stable while a narrower selection is being read.
  const catalogTotal = dshRows.length;
  const projects = [];
  const seenProjects = new Set();
  for (const row of dshRows) {
    const key = projectKeyOf(row);
    if (key && !seenProjects.has(key)) {
      seenProjects.add(key);
      projects.push(key);
    }
  }

  // Filtering happens on metadata, BEFORE any remote.session.projections request: an
  // out-of-window or undated row, and a row from another project, is never read cold.
  // An undated row is excluded by any date window and included when updatedSince is null.
  const rows = dshRows.filter((row) => {
    if (updatedSince !== null && !(row.updatedAtMs !== null && row.updatedAtMs >= updatedSince)) return false;
    if (selectedProject !== 'all' && projectKeyOf(row) !== selectedProject) return false;
    return true;
  });

  const pending = [];
  // failed counts rows this client cannot report usage for — an unresolved identity
  // or a cold read that did not land usable usage. Cached successes are `available`,
  // never failures, so this is never derived from "everything not still pending".
  let failed = 0;
  for (const row of rows) {
    if (!row.sessionId) {
      // An unresolved row with no id is a failure, never counted as available.
      row.status = 'no-session-id';
      failed += 1;
      continue;
    }
    const cached = row.projections;
    // 标题和用量来自同一份 projection；缓存里缺标题时即便用量可用也要冷读一次，
    // 否则列表会一直显示占位名。
    if (cached && isValidStats(cached.ponytailStats) && row.projectionTitle) {
      if (cached.ponytailStats.usageReports > 0) {
        // A valid cached report with at least one usage record needs no cold read.
        row.stats = cached.ponytailStats;
        row.status = 'available';
        continue;
      }
      row.status = 'no-usage';
      failed += 1;
      continue;
    }
    pending.push(row);
  }
  const report = () => {
    if (onProgress && !(signal && signal.aborted)) {
      // total is the SELECTED count — only selected rows enter the cache/cold pipeline.
      onProgress({ total: rows.length, available: rows.filter((row) => row.status === 'available').length, failed, catalogTotal, projectCount: projects.length });
    }
  };
  report();

  let cursor = 0;
  const workers = [];
  for (let w = 0; w < HISTORY_CONCURRENCY; w += 1) {
    workers.push((async () => {
      while (cursor < pending.length) {
        if (signal && signal.aborted) return;
        const row = pending[cursor];
        cursor += 1;
        try {
          const parsed = parseProjectionResponse(await remote.session.projections({ sessionId: row.sessionId }, signal));
          if (parsed.title) row.title = parsed.title;
          if (parsed.status === 'ok' && isValidStats(parsed.stats)) {
            if (parsed.stats.usageReports > 0) {
              // Usage the provider actually reported — including a genuine zero-token
              // report, which is measured data (usageReports >= 1).
              row.stats = parsed.stats;
              row.status = 'available';
            } else {
              // A valid stats shape with zero usage reports was never measured: it is
              // explicitly unavailable, never an invented measured zero.
              row.status = 'no-usage';
              failed += 1;
            }
          } else if (parsed.status === 'ok') {
            // A projection that answers with stats this client cannot trust stays
            // explicitly unavailable — no invented zero.
            row.status = 'no-stats';
            row.statusMessage = '';
            failed += 1;
          } else {
            row.status = parsed.status;
            row.statusMessage = parsed.message || '';
            failed += 1;
          }
        } catch (caught) {
          if (caught && caught.name === 'AbortError') return;
          row.status = 'error';
          row.statusMessage = caught && caught.message ? caught.message : '无法读取该会话的用量。';
          failed += 1;
        }
        report();
      }
    })());
  }
  await Promise.all(workers);

  // An abort is an abort: a partial walk is never reported as success.
  if (signal && signal.aborted) throw abortError();

  const available = rows.filter((row) => row.status === 'available').length;
  // available is always the actual status count, never total-minus-failures.
  // total is the selected (filtered) count; catalogTotal/projects describe the whole
  // profile metadata and are what the filter controls offer across any selection.
  return { rows, total: rows.length, available, failed, catalogTotal, projects };
}

/* ---------- Dashboard ---------- */

const RANGE_OPTIONS = [
  { id: '7d', label: '最近 7 天' },
  { id: '30d', label: '最近 30 天' },
  { id: 'all', label: '全部' },
];

// Product copy for a history row's usage state — the internal status codes are never
// shown to the operator as-is.
function usageStatusLabel(row) {
  if (row.status === 'available') return '可用';
  if (!row.sessionId) return '缺少会话标识';
  switch (row.status) {
    case 'no-usage':
      return '无用量记录';
    case 'no-projection':
    case 'no-stats':
      return '用量不可用';
    case 'migration-required':
      return '需 DSH 迁移';
    case 'error':
      return row.statusMessage ? `读取失败：${row.statusMessage}` : '读取失败';
    default:
      // unknown-kind and anything unexpected still reads as a sentence, not a code.
      return row.statusMessage ? `用量不可用：${row.statusMessage}` : '用量不可用';
  }
}

function aggregate(rows) {
  const totals = { inputTokens: 0, outputTokens: 0, activeMs: 0, turns: 0 };
  let counted = 0;
  for (const row of rows) {
    if (!isValidStats(row.stats)) continue;
    counted += 1;
    totals.inputTokens += row.stats.inputTokens;
    totals.outputTokens += row.stats.outputTokens;
    totals.activeMs += row.stats.activeMs;
    totals.turns += row.stats.turns;
  }
  return { totals, counted };
}

function usageTable(caption, headers, rows) {
  const heading = h('tr', null, headers.map((name, i) => h('th', {key:i, scope:'col'}, name)));
  const body = rows.length ? rows.map((cells, i) => h('tr', {key:i}, cells.map((cell, j) => h('td', {key:j}, cell))))
    : h('tr', null, h('td', {colSpan:headers.length}, '当前筛选下没有会话。'));
  const table = h('table', {className:'ponytail-table'}, h('caption', null, caption), h('thead', null, heading), h('tbody', null, body));
  return h('div', {className:'ponytail-tablewrap', tabIndex:0, role:'region', 'aria-label':caption}, table);
}

// Range id → window length in ms (null = All, which also admits undated rows).
function rangeWindowMs(range) {
  if (range === '7d') return 7 * 86400000;
  if (range === '30d') return 30 * 86400000;
  return null;
}

// session.list 只给元数据；用户给会话起的名字在 host 的 sessions 快照里。
// 纯函数：标题映射只填空，不覆盖已有值，也不改动其它字段。
function applyTitles(rows, titles) {
  if (!Array.isArray(rows) || !titles || typeof titles !== 'object') return rows;
  for (const row of rows) {
    const title = titles[row.sessionId];
    if (typeof title === 'string' && title.trim()) row.title = title.trim();
  }
  return rows;
}

function Dashboard({ remote, connection, openSession }) {
  const [history, setHistory] = React.useState(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState('');
  const [progress, setProgress] = React.useState(null);
  const [range, setRange] = React.useState('30d');
  const [project, setProject] = React.useState('all');
  const [refreshNonce, setRefreshNonce] = React.useState(0);
  // The project catalog is kept across filter changes and while a narrower read runs,
  // so the dropdown never loses an option just because the current selection omits it.
  const [catalogProjects, setCatalogProjects] = React.useState([]);
  // Every started read is tracked: only the newest may write state, and each effect
  // cleanup aborts its own in-flight controller.
  const requestSeqRef = React.useRef(0);
  async function runRead(request) {
    const controller = new AbortController();
    request.controller = controller;
    setLoading(true); setError(''); setProgress(null);
    // Only the current request may write history/progress/error/loading. A slow aborted
    // read can neither overwrite the newer results nor clear the newer loading flag.
    const current = () => request.active && request.seq === requestSeqRef.current && !controller.signal.aborted;
    try {
      const windowMs = rangeWindowMs(request.range);
      const result = await loadHistory(remote, controller.signal, {
        updatedSince: windowMs === null ? null : Date.now() - windowMs,
        project: request.project,
        onProgress: (p) => { if (current()) setProgress(p); },
      });
      // session.list 只给元数据；用户给会话起的名字在 host 的 sessions 快照里。
      // 标题读取失败不影响用量读取，只是回落到元数据里的标题/占位。
      if (connection && connection.rpc && typeof connection.rpc.call === 'function') {
        try {
          const titles = await connection.rpc.call('/api', 'ponytail/titles', {
            sessionIds: result.rows.map((row) => row.sessionId).filter((id) => typeof id === 'string' && id),
          }, controller.signal);
          if (titles && titles.ok === true && titles.value && typeof titles.value.titles === 'object') {
            applyTitles(result.rows, titles.value.titles);
          }
        } catch (caught) {
          if (caught && caught.name === 'AbortError') return;
        }
      }
      if (current()) {
        setHistory(result);
        setCatalogProjects(result.projects);
      }
    } catch (caught) {
      if (current()) setError(caught.message || '历史读取失败，请再点一次刷新。');
    } finally {
      if (current()) { request.active = false; setLoading(false); }
    }
  }
  React.useEffect(() => {
    requestSeqRef.current += 1;
    const request = { active: true, seq: requestSeqRef.current, range, project, controller: null };
    void runRead(request);
    // A filter change or unmount aborts the previous read before the new one starts.
    return () => { request.active = false; if (request.controller) request.controller.abort(); };
  }, [remote, range, project, refreshNonce]);
  // Rows are exactly what the selected filter read back — no post-load filtering.
  const rows = history ? history.rows : [];
  const summary = aggregate(rows);
  const days = new Map();
  for (const row of rows) {
    const key = row.dateKey || '';
    if (!days.has(key)) days.set(key, []);
    days.get(key).push(row);
  }
  const dailyRows = [...days].sort(([a],[b]) => b.localeCompare(a)).map(([day, sessions]) => {
    const group = aggregate(sessions);
    const count = key => group.counted ? formatCount(group.totals[key]) : '不可用';
    return [formatDayLabel(day), h('span', {className:'ponytail-num'}, sessions.length), h('span', {className:'ponytail-num'}, `${group.counted}/${sessions.length}`), h('span', {className:'ponytail-num'}, count('inputTokens')), h('span', {className:'ponytail-num'}, count('outputTokens')), h('span', {className:'ponytail-num'}, group.counted ? formatDuration(group.totals.activeMs) : '不可用'), h('span', {className:'ponytail-num'}, count('turns'))];
  });
  async function open(id) {
    try {await openSession(id);} catch(caught) {setError(caught.message || '打开会话失败，请重试。');}
  }
  const sessionRows = rows.map(row => [
    h('span', {className:'ponytail-titlecell'},
      h('button', {
        type: 'button',
        className: 'ponytail-link',
        disabled: !row.sessionId || typeof openSession !== 'function',
        title: '打开这个会话',
        onClick: () => void open(row.sessionId),
      }, row.title)),
    h('span', {className:'ponytail-id'}, row.sessionId || '—'),
    h('span', {className:'ponytail-num'}, row.updatedAtMs === null ? '无更新日期' : new Date(row.updatedAtMs).toLocaleString('zh-CN')),
    h('span', {className:'ponytail-path'}, row.project || row.cwd || '未标注'),
    // Usage cells follow the same gate as loadHistory: stats is only set when usage
    // was actually reported, so a never-measured session stays Unavailable.
    h('span', {className:'ponytail-num'}, row.stats ? formatCount(row.stats.inputTokens) : '不可用'),
    h('span', {className:'ponytail-num'}, row.stats ? formatCount(row.stats.outputTokens) : '不可用'),
    h('span', {className:'ponytail-num'}, row.stats ? formatCount(row.stats.turns) : '不可用'),
    usageStatusLabel(row),
  ]);
  const rangeOptions = RANGE_OPTIONS.map(option => h('option', {key:option.id, value:option.id}, option.label));
  const projectOptions = [h('option', {key:'all', value:'all'}, '全部项目'), ...catalogProjects.map(value => h('option', {key:value, value}, value))];
  const filters = h('div', {className:'ponytail-filtergrid'},
    h('label', {className:'ponytail-filter'}, '会话最后更新日期', h('select', {className:'ponytail-select', value:range, onChange:e => setRange(e.target.value)}, rangeOptions)),
    h('label', {className:'ponytail-filter'}, '项目', h('select', {className:'ponytail-select', value:project, disabled:catalogProjects.length === 0, onChange:e => setProject(e.target.value)}, projectOptions)));
  const summaryText = summary.counted ? `输入 ${formatCount(summary.totals.inputTokens)} · 输出 ${formatCount(summary.totals.outputTokens)} · 回合耗时 ${formatDuration(summary.totals.activeMs)} · 回合数 ${formatCount(summary.totals.turns)}` : '当前筛选下没有可用用量。';
  // Distinct copy: an empty profile vs a non-empty profile whose filter matched nothing.
  const emptyCopy = history && history.catalogTotal === 0
    ? '没有返回任何已保存的会话。先用一下 DSH，再回来刷新即可看到上报的用量。'
    : '当前筛选没有匹配会话。放宽日期范围或换一个项目试试。';
  return h('section', {className:'ponytail-panel ponytail-dashboard'},
    h('h2', {className:'ponytail-h'}, 'Ponytail'),
    h('p', {className:'ponytail-sub'}, '按会话最后更新时间分组的整会话用量上报。'),
    filters,
    h('div', {className:'ponytail-actions'}, h('button', {type:'button', className:'ponytail-button', disabled:loading, onClick:() => setRefreshNonce(nonce => nonce + 1)}, loading ? '读取中…' : '刷新')),
    // While a read runs the previous selection's numbers stay hidden — stale totals are
    // never shown as current.
    loading ? h('p', {role:'status', className:'ponytail-status'}, progress ? `正在读取历史：已解析 ${progress.available + progress.failed} / ${progress.total} 个选中会话（共 ${progress.catalogTotal} 个会话）。` : '正在读取会话历史…') : null,
    error ? h('p', {role:'alert', className:'ponytail-alert'}, error) : null,
    !loading && history ? h('div', null,
      h('p', {className:'ponytail-summary'}, summaryText),
      // Coverage is about the selected sessions and the profile catalog only — it never
      // claims all-profile usage totals (unselected sessions were not read).
      h('p', {className:'ponytail-note'}, `覆盖：${history.total} 个选中会话中有 ${summary.counted} 个带用量上报（本次筛选读到 ${history.available} / ${history.total}；共 ${history.catalogTotal} 个会话）。`),
      history.total === 0 ? h('p', {className:'ponytail-note'}, emptyCopy) : null,
      usageTable('按会话最后更新日期', ['日期','会话数','有用量','输入','输出','回合耗时','回合数'], dailyRows),
      usageTable('会话', ['标题','会话 ID','更新时间','项目','输入','输出','回合数','用量状态'], sessionRows),
      h('p', {className:'ponytail-note'}, '日期筛选按会话最后一次更新的时间选取；时间窗口在读取开始时确定，没有更新日期的会话只会在“全部”下出现。只读取选中的会话——数字覆盖整会话，回合耗时包含工具调用与审批等待。缺失用量保持为不可用。已保存会话没有历史测试状态；唯一的测试证据是本进程最近记录过的测试命令。成本与节省不做估算。')
    ) : null
  );
}

/* ---------- apply: registration of all four surfaces ---------- */

function apply(ctx) {
  ctx.inject(['locale', 'slots'], (client) => {
    const t = makeT(client.locale);
    client.effect(() => {
      if (client.locale && typeof client.locale.register === 'function') client.locale.register('ponytail', { zh: COPY });
    }, 'ponytail: locale');

    client.effect(() => {
      const style = document.createElement('style');
      style.textContent = STYLE;
      document.head.append(style);
      return () => style.remove();
    }, 'ponytail: styles');

    // 1. Profile settings tab (host-owned persistence through the config-form API).
    client.inject(['configForms', 'slots'], (services) => {
      const scope = services.configForms.get('ponytail');
      if (!scope || typeof scope.getSnapshot !== 'function' || typeof scope.mutate !== 'function') return;
      services.slots.inject('settings.plugins.tab', () => services.slots.register({
        name: 'settings.plugins.tab',
        id: 'ponytail',
        key: 'ponytail',
        order: SETTINGS_ORDER,
        label: () => t('title'),
        inject: () => ({ scope }),
      }, SettingsCard));
    });

    // 2. Native mode picker on the bare /ponytail command (no model call to change a mode).
    // remote.commands is a separate injected subservice — injecting only `remote`
    // leaves ctx['remote.commands'] unresolvable (Cordis: cannot get property without inject).
    client.inject(['commandUi', 'remote', 'remote.commands'], (menu) => {
      if (typeof menu.commandUi.decorate !== 'function' || !menu.remote.commands || typeof menu.remote.commands.execute !== 'function') return;
      menu.commandUi.decorate({
        name: 'ponytail',
        available: () => true,
        ui: {
          kind: 'popupSelect',
          options: async () => MODES.map((mode) => ({ id: mode, label: mode === 'lite' ? '轻量' : mode === 'full' ? '标准' : mode === 'ultra' ? '激进' : '关闭', detail: MODE_COPY[mode] }))
            .concat([
              { id: 'status', label: '当前状态', detail: '显示本会话当前的 Ponytail 档位。' },
              { id: 'reset', label: '重置会话档位', detail: '让本会话回到 profile 默认值。' },
              { id: 'help', label: '说明', detail: '解释各档位、默认值与环境变量回退关系。' },
            ]),
          onSelect: async (option, session) => {
            if (!PICKER_IDS.includes(option.id)) throw new Error('未知的 Ponytail 操作');
            const result = await menu.remote.commands.execute(session.sessionId, `/ponytail ${option.id}`, []);
            if (!result || !result.ok) throw new Error(resultError(result));
            window.dispatchEvent(new CustomEvent('ponytail-state-change', { detail: session.sessionId }));
          },
        },
      });
    });

    // 3. 紧凑状态条（输入框上方），可在设置页或条上“隐藏”关闭。
    client.inject(['slots', 'connection', 'remote', 'remote.commands', 'layout', 'configForms'], (services) => {
      const scope = services.configForms.get('ponytail');
      if (!scope || typeof scope.getSnapshot !== 'function' || typeof scope.mutate !== 'function') return;
      services.slots.inject('conversation.input.dock', () => services.slots.register({
        name: 'conversation.input.dock',
        id: 'ponytail-band',
        key: 'ponytail-band',
        order: BAND_ORDER,
        label: () => t('title'),
        inject: (sessionId) => ({ sessionId, connection: services.connection, remote: services.remote, layout: services.layout, scope }),
      }, StatusBand));
    });

    // 4. Dashboard sidebar row + keyed panel.
    client.inject(['slots', 'remote', 'remote.session', 'layout', 'uiWorkspace', 'connection'], (services) => {
      services.slots.inject('sidebar.panellist', () => services.slots.register({
        name: 'sidebar.panellist',
        id: DASHBOARD_ID,
        key: DASHBOARD_ID,
        order: 50,
        label: () => t('title'),
        inject: () => ({ remote: services.remote, connection: services.connection, openSession: async (id) => {
          // Await the native open before closing the panel: Dashboard's try/catch must
          // see a rejection instead of a discarded promise.
          if (services.uiWorkspace && typeof services.uiWorkspace.openSession === 'function') await services.uiWorkspace.openSession(id);
          if (services.layout && typeof services.layout.selectPanel === 'function') services.layout.selectPanel(null);
        } }),
      }, (props) => h('span', null, t('title'))));

      services.slots.inject('main', () => services.slots.register({
        name: 'main',
        id: DASHBOARD_ID,
        key: DASHBOARD_ID,
        order: 50,
        label: () => t('title'),
        inject: () => ({ remote: services.remote, connection: services.connection, openSession: async (id) => {
          if (services.uiWorkspace && typeof services.uiWorkspace.openSession === 'function') await services.uiWorkspace.openSession(id);
          if (services.layout && typeof services.layout.selectPanel === 'function') services.layout.selectPanel(null);
        } }),
      }, Dashboard));
    });
  });
}

return { apply, SettingsCard, StatusBand, Dashboard, loadHistory, isForeignProject, applyTitles };
} });










