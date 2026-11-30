/**
 * Scope-to-session registry.
 *
 * The host's `AssembleContext` carries an opaque `ScopeKey` and nothing else, so a
 * prompt-section provider cannot name the session it is assembling for. This
 * registry closes that gap: every published agent binds its scope key once, and
 * the section provider resolves a scope to the session id the mode store keys on.
 *
 * Keys come from `scopeOf(agent.ctx)` (`@deepseek-ai/dsh-scope`); both maps are
 * object-keyed, so a disposed scope is collectable without an explicit sweep.
 *
 * @module scope-registry
 */

/** @typedef {import('@deepseek-ai/dsh-scope').ScopeKey} ScopeKey */

/**
 * Build a registry over one host's agents.
 *
 * @param {object} options - wiring.
 * @param {(ctx: object) => ScopeKey | undefined} options.scopeOf - reads an agent's scope key.
 * @returns {{ bind(agent: object): void, sessionIdOf(scope?: ScopeKey): string | undefined, agentTypeOf(scope?: ScopeKey): string | undefined, scopeOfSession(sessionId: string): ScopeKey | undefined, sessionLineageOf(sessionId?: string): string[], forget(scope?: ScopeKey): void }} the registry handle.
 */
export function createScopeRegistry({ scopeOf }) {
  if (typeof scopeOf !== 'function') throw new TypeError('createScopeRegistry: scopeOf must be a function')

  /** @type {WeakMap<ScopeKey, string>} */
  const sessionByScope = new WeakMap()
  /** @type {WeakMap<ScopeKey, string>} */
  const typeByScope = new WeakMap()
  /** @type {Map<string, string>} */
  const scopeBySession = new Map()
  /** @type {Map<string, string>} */
  const parentBySession = new Map()

  /**
   * Record one live agent's scope. Safe to call repeatedly.
   *
   * @param {{ ctx?: object, session?: { id?: string, header?: { meta?: { agentPreset?: string, origin?: string } } } }} agent - the published agent.
   */
  function bind(agent) {
    const scope = scopeOf(agent?.ctx)
    if (typeof scope !== 'object' || scope === null) return
    const sessionId = agent?.session?.id
    if (typeof sessionId === 'string' && sessionId !== '') {
      sessionByScope.set(scope, sessionId)
      scopeBySession.set(sessionId, scope)
    }
    const meta = agent?.session?.header?.meta
    const agentType = meta?.agentPreset ?? meta?.origin
    if (typeof agentType === 'string' && agentType !== '') typeByScope.set(scope, agentType)
    // A delegated child's scope is NOT linked into its parent's scope chain on this
    // host (measured: `scopeChainOf` returns length 1 for the child), so scope
    // ancestry alone cannot express delegation. The session header carries the
    // link explicitly; record it here and let level resolution walk the sessions.
    const parentSession = agent?.session?.header?.parentSession
    if (typeof sessionId === 'string' && sessionId !== '' && typeof parentSession === 'string' && parentSession !== '') {
      parentBySession.set(sessionId, parentSession)
    }
  }

  /**
   * @param {ScopeKey} [scope] - the assembly scope.
   * @returns {string | undefined} the session id owning that scope.
   */
  function sessionIdOf(scope) {
    return typeof scope === 'object' && scope !== null ? sessionByScope.get(scope) : undefined
  }

  /**
   * @param {ScopeKey} [scope] - the assembly scope.
   * @returns {string | undefined} the delegation preset (or `subagent`/`startup`).
   */
  function agentTypeOf(scope) {
    return typeof scope === 'object' && scope !== null ? typeByScope.get(scope) : undefined
  }

  /**
   * @param {string} sessionId - a live session id.
   * @returns {ScopeKey | undefined} its scope key.
   */
  function scopeOfSession(sessionId) {
    return scopeBySession.get(sessionId)
  }

  /**
   * The session lineage of one session: itself, then its delegating ancestors.
   * Walks `header.parentSession`, guarded against a cycle and bounded.
   *
   * @param {string | undefined} sessionId - a live session id.
   * @returns {string[]} nearest-first session ids, empty for an unknown session.
   */
  function sessionLineageOf(sessionId) {
    if (typeof sessionId !== 'string' || sessionId === '') return []
    if (!scopeBySession.has(sessionId)) return []
    const lineage = []
    const seen = new Set()
    for (let cursor = sessionId; cursor !== undefined && !seen.has(cursor); cursor = parentBySession.get(cursor)) {
      seen.add(cursor)
      lineage.push(cursor)
    }
    return lineage
  }

  /**
   * Drop one scope's mappings (agent disposal).
   *
   * @param {ScopeKey} [scope] - the scope to forget.
   */
  function forget(scope) {
    if (typeof scope !== 'object' || scope === null) return
    const sessionId = sessionByScope.get(scope)
    sessionByScope.delete(scope)
    typeByScope.delete(scope)
    if (sessionId !== undefined) {
      scopeBySession.delete(sessionId)
      parentBySession.delete(sessionId)
    }
  }

  return { bind, sessionIdOf, agentTypeOf, scopeOfSession, sessionLineageOf, forget }
}
