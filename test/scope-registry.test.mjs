import test from 'node:test'
import assert from 'node:assert/strict'
import { createScopeRegistry } from '../scope-registry.js'

const scopeOf = ctx => ctx?.scopeKey

function agentOf({ scope, sessionId, preset, origin = 'subagent', parentSession }) {
  return {
    ctx: { scopeKey: scope },
    session: {
      id: sessionId,
      header: parentSession === undefined
        ? { meta: { agentPreset: preset, origin } }
        : { meta: { agentPreset: preset, origin }, parentSession },
    },
  }
}

test('records the delegating session from the child header and walks the lineage', () => {
  const registry = createScopeRegistry({ scopeOf })
  registry.bind(agentOf({ scope: {}, sessionId: 's-parent', origin: 'startup' }))
  registry.bind(agentOf({ scope: {}, sessionId: 's-child', parentSession: 's-parent' }))

  assert.deepEqual(registry.sessionLineageOf('s-child'), ['s-child', 's-parent'])
  assert.deepEqual(registry.sessionLineageOf('s-parent'), ['s-parent'])
  assert.deepEqual(registry.sessionLineageOf('s-unknown'), [])
  assert.deepEqual(registry.sessionLineageOf(undefined), [])
})

test('a lineage cycle cannot loop forever', () => {
  const registry = createScopeRegistry({ scopeOf })
  registry.bind(agentOf({ scope: {}, sessionId: 's-a', parentSession: 's-b' }))
  registry.bind(agentOf({ scope: {}, sessionId: 's-b', parentSession: 's-a' }))
  assert.deepEqual(registry.sessionLineageOf('s-a'), ['s-a', 's-b'])
})

test('binds a child scope to its session id and to the parent session', () => {
  const registry = createScopeRegistry({ scopeOf })
  const parentScope = {}
  const childScope = {}
  registry.bind(agentOf({ scope: parentScope, sessionId: 's-parent', origin: 'startup' }))
  registry.bind(agentOf({ scope: childScope, sessionId: 's-child' }))

  assert.equal(registry.sessionIdOf(parentScope), 's-parent')
  assert.equal(registry.sessionIdOf(childScope), 's-child')
  assert.equal(registry.scopeOfSession('s-child'), childScope)
  assert.equal(registry.scopeOfSession('s-missing'), undefined)
})

test('reports the agent preset as agent type for matcher filtering', () => {
  const registry = createScopeRegistry({ scopeOf })
  const scope = {}
  registry.bind(agentOf({ scope, sessionId: 's-1', preset: 'explore' }))
  assert.equal(registry.agentTypeOf(scope), 'explore')

  const bare = {}
  registry.bind(agentOf({ scope: bare, sessionId: 's-2', origin: 'subagent' }))
  assert.equal(registry.agentTypeOf(bare), 'subagent')
})

test('unknown scopes stay undefined and a missing scopeOf key is tolerated', () => {
  const registry = createScopeRegistry({ scopeOf })
  assert.equal(registry.sessionIdOf({}), undefined)
  assert.equal(registry.agentTypeOf({}), undefined)

  const noScope = { ctx: {}, session: { id: 's-x', header: {} } }
  assert.doesNotThrow(() => registry.bind(noScope))
  assert.equal(registry.scopeOfSession('s-x'), undefined)
})

test('forget drops every mapping for one scope', () => {
  const registry = createScopeRegistry({ scopeOf })
  const scope = {}
  registry.bind(agentOf({ scope, sessionId: 's-3' }))
  registry.forget(scope)
  assert.equal(registry.sessionIdOf(scope), undefined)
  assert.equal(registry.scopeOfSession('s-3'), undefined)
})
