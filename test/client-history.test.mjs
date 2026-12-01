// 会话隔离测试：用量面板只统计 DSH 会话。
// 豆包客户端与 DSH 共用 session store，它的聊天目录（%USERPROFILE%\Doubao\chats\…）
// 以及测试探针 profile 的会话都必须在这里被剔除，且不得触发 projection 冷读。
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
    __ModuleLoader__: {
      load(meta) { exports = meta.factory((name) => { if (name === 'react') return React; throw new Error(`unknown module ${name}`); }); },
    },
    addEventListener: noop,
    dispatchEvent: noop,
  };
  new Function('window', source)(window);
  assert.ok(exports, 'client.js 必须导出模块');
  return exports;
}

const sessions = [
  { sessionId: 'a', title: 'DSH 会话', cwd: 'D:\\deepseek\\project\\更新插件', updatedAt: 1_700_000_000_000 },
  { sessionId: 'b', title: '豆包会话', project: 'C:\\Users\\39681\\Doubao\\chats\\2026-11-30\\new-chat-3', updatedAt: 1_700_000_000_000 },
  { sessionId: 'c', title: '探针会话', cwd: 'C:\\Users\\39681\\.dsh\\profiles\\probe-ponytail-smoke-1', updatedAt: 1_700_000_000_000 },
  { sessionId: 'd', title: '另一个 DSH 会话', project: 'D:/deepseek/project/其他', updatedAt: 1_700_000_000_000 },
];

function makeRemote(projections) {
  return {
    session: {
      list: async () => ({ ok: true, value: { items: sessions } }),
      projections: async (args) => { projections.push(args.sessionId); return { ok: true, value: { kind: 'sequenced', value: null } }; },
    },
  };
}

test('非 DSH 会话被排除：豆包聊天目录与测试探针', async () => {
  const { loadHistory, isForeignProject } = loadClient();
  assert.equal(isForeignProject('C:\\Users\\39681\\Doubao\\chats\\2026-11-30\\new-chat-3'), true);
  assert.equal(isForeignProject('C:/Users/39681/Doubao/chats/2026-11-30/new-chat-3'), true);
  assert.equal(isForeignProject('C:\\Users\\39681\\.dsh\\profiles\\probe-ponytail-smoke-1'), true);
  assert.equal(isForeignProject('D:\\deepseek\\project\\更新插件'), false);

  const projections = [];
  const result = await loadHistory(makeRemote(projections), undefined, {});
  assert.deepEqual(result.rows.map((row) => row.sessionId), ['a', 'd']);
  assert.equal(result.catalogTotal, 2);
  assert.deepEqual(result.projects, ['D:\\deepseek\\project\\更新插件', 'D:/deepseek/project/其他']);
  assert.deepEqual(projections.sort(), ['a', 'd'], '被排除的会话不得触发 projection 冷读');
});
