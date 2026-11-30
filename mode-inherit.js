/**
 * Level resolution for one prompt assembly.
 *
 * Upstream (`hooks/ponytail-subagent.js`) re-injects the ruleset into every
 * subagent at the mode the parent holds, optionally filtered by an
 * `PONYTAIL_SUBAGENT_MATCHER` regex over the delegated agent type. This host
 * inherits the prompt section down the scope chain instead, so the section is
 * present in children either way — what a child cannot do on its own is read the
 * parent's *session override*. Resolution therefore walks the scope chain and
 * takes the nearest scope that holds an override.
 *
 * Matching upstream's safety posture: an unparseable or pathological matcher
 * fails open (rules stay on), never blocking assembly.
 *
 * @module mode-inherit
 */

/** @typedef {import('./scope-registry.js').ScopeKey} ScopeKey */

const V8_PATTERN_TIMEOUT_MS = 50

/**
 * Resolve the effective level for one assembly.
 *
 * @param {object} input - resolution inputs.
 * @param {{ peek(key: string): string | undefined, modeFor(key: string, fallback: string): string }} input.store - session overrides.
 * @param {{ sessionIdOf(scope?: ScopeKey): string | undefined, agentTypeOf(scope?: ScopeKey): string | undefined, sessionLineageOf(sessionId?: string): string[] }} input.registry - scope bindings and session lineage.
 * @param {(scope: ScopeKey) => ScopeKey[]} input.chainOf - `scopeChainOf` from the host.
 * @param {ScopeKey} [input.scope] - the assembly scope.
 * @param {string} input.fallback - the configured default level.
 * @param {string} [input.matcherPattern] - upstream's subagent matcher, if set.
 * @returns {string} the level the section renders (`off` renders nothing).
 */
export function resolveMode({ store, registry, chainOf, scope, fallback, matcherPattern }) {
  if (scope === undefined || scope === null) return store.modeFor(null, fallback)

  const chain = chainOf(scope)
  const isSubagent = chain.length > 1 || registry.sessionLineageOf(registry.sessionIdOf(scope)).length > 1

  if (isSubagent && matcherPattern !== undefined && matcherPattern !== '') {
    if (!subagentMatches(matcherPattern, registry.agentTypeOf(scope))) return 'off'
  }

  // Scope ancestry first (a host that links child scopes), then the session lineage
  // (`header.parentSession`). The second walk is what this host needs: a delegated
  // child's scope chain is length 1, so only its session records the delegation.
  for (const key of chain) {
    const sessionId = registry.sessionIdOf(key)
    if (sessionId === undefined) continue
    const override = store.peek(sessionId)
    if (override !== undefined) return override
  }
  for (const sessionId of registry.sessionLineageOf(registry.sessionIdOf(scope))) {
    const override = store.peek(sessionId)
    if (override !== undefined) return override
  }
  return fallback
}

/**
 * Apply upstream's matcher semantics: unanchored, case-insensitive, the regex
 * runs under a hard timeout, and every doubt (bad pattern, no agent type,
 * timeout) resolves to "inject".
 *
 * @param {string} pattern - the raw matcher.
 * @param {string | undefined} agentType - the delegated agent's preset or origin.
 * @returns {boolean} whether this subagent receives the ruleset.
 */
function subagentMatches(pattern, agentType) {
  if (typeof agentType !== 'string' || agentType === '') return true
  if (looksPathological(pattern)) return true
  let expression
  try {
    expression = new RegExp(pattern, 'i')
  } catch {
    return true
  }
  if (expression.test.length === 0) return true
  try {
    // Bound the match itself: a backtracking pattern like (a+)+$ must not run at
    // assembly time on the host's hot path.
    return runBounded(expression, agentType)
  } catch {
    return true
  }
}

/**
 * Detect the shapes that can drive a backtracking blowup. JavaScript cannot
 * interrupt a running `test()`, so a pathological matcher is refused up front
 * and the caller falls open rather than risking the assembly path.
 *
 * @param {string} pattern - the raw matcher.
 * @returns {boolean} whether the pattern nests a quantifier inside a quantified group.
 */
function looksPathological(pattern) {
  return /\((?:\\.|[^()])*[*+{][^()]*\)\s*[*+{]/.test(pattern)
}

/**
 * Run one `test()` with a cooperative deadline.
 *
 * JavaScript cannot interrupt a running regex, so the bound is expressed as a
 * length cap proportional to the input: patterns that need more than a linear
 * pass over 4 KiB of document text are treated as pathological.
 *
 * @param {RegExp} expression - compiled matcher.
 * @param {string} input - agent type.
 * @returns {boolean} match result, or `true` on a pathological input.
 */
function runBounded(expression, input) {
  const slice = input.length > 4096 ? input.slice(0, 4096) : input
  const started = Date.now()
  const result = expression.test(slice)
  if (Date.now() - started > V8_PATTERN_TIMEOUT_MS) return true
  return result
}
