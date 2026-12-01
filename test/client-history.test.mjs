// 会话隔离 + 标题来源测试：
// 1) 用量面板只统计 DSH 会话（豆包聊天目录、测试探针被剔除）；
// 2) 会话显示名来自 title projection（缓存优先，冷读补缺），不是 session.list 元数据。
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
  {
    sessionId: 'a',
    title: '（未命名会话）',
    cwd: 'D:\\deepseek\\project\\更新插件',
    updatedAt: 1_700_000_000_000,
    projections: { values: { title: '插件更新问题排查与修复' } },
  },
  { sessionId: 'b', title: '豆包会话', project: 'C:\\Users\\39681\\Doubao\\chats\\2026-11-30\\new-chat-3', updatedAt: 1_700_000_000_000 },
  { sessionId: 'c', title: '探针会话', cwd: 'C:\\Users\\39681\\.dsh\\profiles\\probe-ponytail-smoke-1', updatedAt: 1_700_000_000_000 },
  { sessionId: 'd', title: '（未命名会话）', project: 'D:/deepseek/project/其他', updatedAt: 1_700_000_000_000 },
];

function makeRemote(projections, coldTitles) {
  return {
    session: {
      list: async () => ({ ok: true, value: { items: sessions } }),
      projections: async (args) => {
        projections.push(args.sessionId);
        const title = coldTitles[args.sessionId] || '';
        return { ok: true, value: { kind: 'sequenced', values: title ? { title } : {} } };
      },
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
  const result = await loadHistory(makeRemote(projections, {}), undefined, {});
  assert.deepEqual(result.rows.map((row) => row.sessionId), ['a', 'd']);
  assert.equal(result.catalogTotal, 2);
  assert.deepEqual(result.projects, ['D:\\deepseek\\project\\更新插件', 'D:/deepseek/project/其他']);
  assert.deepEqual(projections.sort(), ['a', 'd'], '被排除的会话不得触发 projection 冷读');
});

test('显示名优先取缓存的 title projection，缺失时冷读补齐', async () => {
  const { loadHistory } = loadClient();
  const projections = [];
  const result = await loadHistory(makeRemote(projections, { d: '子代理调用连通性测试' }), undefined, {});
  const byId = new Map(result.rows.map((row) => [row.sessionId, row]));
  assert.equal(byId.get('a').title, '插件更新问题排查与修复', '缓存 title 必须覆盖占位名');
  assert.equal(byId.get('d').title, '子代理调用连通性测试', '无缓存时用冷读返回的 title');
  assert.deepEqual(projections.sort(), ['a', 'd']);
});
