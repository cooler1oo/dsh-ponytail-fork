/**
 * Session-level persistence for the mode store.
 *
 * The in-memory store drops every override when the process exits, which is the
 * one deviation upstream does not have (its hooks re-read a durable session
 * record). Persisting the overrides closes it: a `/ponytail lite` or a spoken
 * "stop ponytail" survives a restart of the host.
 *
 * Deliberately small: one JSON file, atomic replace, unknown levels ignored, and
 * every read failure degrading to "no overrides" so a corrupt file can never
 * block startup.
 *
 * @module session-persist
 */

import fs from 'node:fs'
import path from 'node:path'

const RUNTIME_MODES = ['off', 'lite', 'full', 'ultra']

/**
 * Build one persistence handle.
 *
 * @param {object} options - wiring.
 * @param {string} options.filePath - absolute path of the state file.
 * @param {typeof import('node:fs')} [options.fileSystem] - injectable fs (tests).
 * @returns {{ record(sessionId: string, mode: string): void, clear(sessionId: string): void, restore(): Map<string, string>, flush(): void }} the handle.
 */
export function createSessionModePersistence({ filePath, fileSystem = fs }) {
  if (typeof filePath !== 'string' || filePath === '') throw new TypeError('createSessionModePersistence: filePath is required')

  /** @type {Map<string, string>} */
  const entries = new Map()
  let dirty = false

  /**
   * Read the durable map. A missing or unparseable file yields an empty map.
   *
   * @returns {Map<string, string>} one level per known session id.
   */
  function restore() {
    let raw
    try {
      raw = fileSystem.readFileSync(filePath, 'utf8')
    } catch {
      return new Map()
    }
    let parsed
    try {
      parsed = JSON.parse(raw)
    } catch {
      return new Map()
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return new Map()
    const modes = new Map()
    for (const [sessionId, mode] of Object.entries(parsed)) {
      if (typeof sessionId !== 'string' || sessionId === '') continue
      if (typeof mode !== 'string' || !RUNTIME_MODES.includes(mode)) continue
      modes.set(sessionId, mode)
    }
    return modes
  }

  /**
   * Record one session's level.
   *
   * @param {string} sessionId - live session id.
   * @param {string} mode - one of off|lite|full|ultra.
   */
  function record(sessionId, mode) {
    if (typeof sessionId !== 'string' || sessionId === '') return
    if (typeof mode !== 'string' || !RUNTIME_MODES.includes(mode)) return
    entries.set(sessionId, mode)
    dirty = true
  }

  /**
   * Drop one session's durable level.
   *
   * @param {string} sessionId - live session id.
   */
  function clear(sessionId) {
    if (!entries.has(sessionId)) return
    entries.delete(sessionId)
    dirty = true
  }

  /**
   * Write the current map with an atomic replace. Never throws: a read-only home
   * directory must not break the plugin.
   */
  function flush() {
    if (!dirty) return
    dirty = false
    try {
      fileSystem.mkdirSync(path.dirname(filePath), { recursive: true })
      const temporary = `${filePath}.${process.pid}.tmp`
      fileSystem.writeFileSync(temporary, `${JSON.stringify(Object.fromEntries(entries), null, 2)}\n`, 'utf8')
      fileSystem.renameSync(temporary, filePath)
    } catch {
      // Best effort: an unwritable home directory keeps this process in memory only.
    }
  }

  return { record, clear, restore, flush }
}
