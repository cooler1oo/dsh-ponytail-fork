// session-title-cache.js — 从 session projection 缓存里读会话标题。
// 缓存结构：{ record: { rows: { title: { ver, seq, val } } } }，val 是标题字符串。

/** 缺行、非字符串或空白时返回空串（调用方回落到占位名）。 */
export function projectionTitleOf(record) {
  const row = record && record.record && record.record.rows ? record.record.rows.title : null
  const value = row && typeof row.val === 'string' ? row.val.trim() : ''
  return value || ''
}
