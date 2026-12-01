// 标题映射测试：会话名字来自 host 快照，映射只填空、不改其它字段。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const source = readFileSync(path.join(here, '..', 'client.js'), 'utf8');

function loadClient() {
  const noop = () => null;
  const React = { createElement: noop, useState: () => [null, noop], useRef: () => ({ current: null }), useMemo: () => null };
  let exports = null;
  const window = {
    __ModuleLoader__: { load(meta) { exports = meta.factory((name) => { if (name === 'react') return React; throw new Error(`unknown module ${name}`); }); } },
    addEventListener: noop,
    dispatchEvent: noop,
  };
  new Function('window', source)(window);
  return exports;
}

test('applyTitles 用 host 标题覆盖占位名，不改其它字段', () => {
  const { applyTitles } = loadClient();
  const rows = [
    { sessionId: 'session-a', title: '（未命名会话）', project: 'D:\\deepseek\\project\\更新插件' },
    { sessionId: 'session-b', title: '（未命名会话）', project: 'D:\\deepseek\\project\\doubao-connect' },
  ];
  applyTitles(rows, { 'session-a': ' 修复插件更新问题 ', 'session-b': '' });
  assert.equal(rows[0].title, '修复插件更新问题');
  assert.equal(rows[1].title, '（未命名会话）', '空标题不得被写成空串');
  assert.equal(rows[0].project, 'D:\\deepseek\\project\\更新插件');
});
