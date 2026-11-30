import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveMode } from '../mode-inherit.js'

function fakeStore(seed = {}) {
  const overrides = new Map(Object.entries(seed))
  return {
    peek: key => overrides.get(key),
    modeFor: (key, fallback) => overrides.get(key) ?? fallback,
    set: (key, mode) => overrides.set(key, mode),
  }
}

/** chain: root → mid → leaf, mirroring dsh-scope's scopeChainOf. */
function chainFactory() {
  const root = {}
  const mid = {}
  const leaf = {}
  const parents = new Map([
    [mid, root],
    [leaf, mid],
  ])
  const chainOf = key => {
    const chain = []
    for (let cursor = key; cursor !== undefined; cursor = parents.get(cursor)) chain.push(cursor)
    return chain
  }
  const registry = {
    ids: new Map([
      [root, 's-root'],
      [mid, 's-mid'],
      [leaf, 's-leaf'],
    ]),
    types: new Map([[mid, 'subagent'], [leaf, 'explore']]),
    sessionIdOf: scope => registry.ids.get(scope),
    agentTypeOf: scope => registry.types.get(scope),
    sessionLineageOf: sessionId => (sessionId === undefined ? [] : [sessionId]),
  }
  return { root, mid, leaf, chainOf, registry }
}

test('a subagent with no override of its own inherits the nearest parent level', () => {
  const { leaf, chainOf, registry } = chainFactory()
  const store = fakeStore({ 's-root': 'ultra' })
  const mode = resolveMode({ store, registry, chainOf, scope: leaf, fallback: 'full' })
  assert.equal(mode, 'ultra')
})

test('the child’s own override wins over the parent', () => {
  const { leaf, chainOf, registry } = chainFactory()
  const store = fakeStore({ 's-root': 'ultra', 's-leaf': 'lite' })
    assert.equal(resolveMode({ store, registry, chainOf, scope: leaf, fallback: 'full' }), 'lite')
})

test('a parent level of off suppresses the child ruleset', () => {
  const { leaf, chainOf, registry } = chainFactory()
  const store = fakeStore({ 's-root': 'off' })
  assert.equal(resolveMode({ store, registry, chainOf, scope: leaf, fallback: 'full' }), 'off')
})

test('PONYTAIL_SUBAGENT_MATCHER skips a non-matching subagent', () => {
  const { leaf, chainOf, registry } = chainFactory()
  const store = fakeStore({ 's-root': 'full' })
  assert.equal(
    resolveMode({ store, registry, chainOf, scope: leaf, fallback: 'full', matcherPattern: '^general$' }),
    'off',
  )
  assert.equal(
    resolveMode({ store, registry, chainOf, scope: leaf, fallback: 'full', matcherPattern: 'explore|general' }),
    'full',
  )
})

test('no parent override falls back to the configured default', () => {
  const { leaf, chainOf, registry } = chainFactory()
  const store = fakeStore()
  assert.equal(resolveMode({ store, registry, chainOf, scope: leaf, fallback: 'lite' }), 'lite')
})

test('a pathological matcher fails open instead of hanging', () => {
  const { leaf, chainOf, registry } = chainFactory()
  const store = fakeStore({ 's-root': 'full' })
  const started = Date.now()
  const mode = resolveMode({ store, registry, chainOf, scope: leaf, fallback: 'full', matcherPattern: '(a+)+$' })
  assert.equal(mode, 'full')
  assert.ok(Date.now() - started < 100, 'matcher must not block the event loop')
})

/**
 * This host links no scope parent for a delegated child (measured `scopeChainOf`
 * length 1), so inheritance must come from the session lineage in `header.parentSession`.
 */
test('an unlinked child scope still inherits its parent level through the session lineage', () => {
  const scope = {}
  const parents = new Map([['s-child', 's-parent']])
  const registry = {
    sessionIdOf: key => (key === scope ? 's-child' : undefined),
    agentTypeOf: () => 'subagent',
    sessionLineageOf: sessionId => {
      const lineage = []
      for (let cursor = sessionId; cursor !== undefined; cursor = parents.get(cursor)) lineage.push(cursor)
      return lineage
    },
  }
  const store = fakeStore({ 's-parent': 'off' })
  assert.equal(resolveMode({ store, registry, chainOf: () => [scope], scope, fallback: 'full' }), 'off')
})

test('the child’s own override beats the inherited one in the session lineage', () => {
  const scope = {}
  const parents = new Map([['s-child', 's-parent'], ['s-parent', 's-root']])
  const registry = {
    sessionIdOf: key => (key === scope ? 's-child' : undefined),
    agentTypeOf: () => 'subagent',
    sessionLineageOf: sessionId => {
      const lineage = []
      for (let cursor = sessionId; cursor !== undefined; cursor = parents.get(cursor)) lineage.push(cursor)
      return lineage
    },
  }
  const store = fakeStore({ 's-root': 'ultra', 's-child': 'lite' })
  assert.equal(resolveMode({ store, registry, chainOf: () => [scope], scope, fallback: 'full' }), 'lite')
})

test('the matcher still gates an unlinked child, and applies to a lineage child', () => {
  const scope = {}
  const registry = {
    sessionIdOf: key => (key === scope ? 's-child' : undefined),
    agentTypeOf: () => 'explore',
    sessionLineageOf: sessionId => (sessionId === 's-child' ? ['s-child', 's-parent'] : []),
  }
  const store = fakeStore({ 's-parent': 'full' })
  assert.equal(
    resolveMode({ store, registry, chainOf: () => [scope], scope, fallback: 'full', matcherPattern: '^general$' }),
    'off',
  )
})
