// 标题缓存解析测试：真实缓存结构是 { record: { rows: { title: { val } } } }。
import test from 'node:test';
import assert from 'node:assert/strict';
import { projectionTitleOf } from '../session-title-cache.js';

test('projectionTitleOf 从 projection 缓存里取出标题', () => {
  assert.equal(projectionTitleOf({ record: { rows: { title: { ver: 1, seq: 20, val: '插件更新问题排查与修复' } } } }), '插件更新问题排查与修复');
  assert.equal(projectionTitleOf({ record: { rows: { title: { val: '  解压交接包并还原源码  ' } } } }), '解压交接包并还原源码');
});

test('projectionTitleOf 对缺失/畸形缓存返回空串', () => {
  assert.equal(projectionTitleOf(null), '');
  assert.equal(projectionTitleOf({}), '');
  assert.equal(projectionTitleOf({ record: { rows: {} } }), '');
  assert.equal(projectionTitleOf({ record: { rows: { title: { val: 42 } } } }), '');
  assert.equal(projectionTitleOf({ record: { rows: { title: { val: '   ' } } } }), '');
});

