import test from 'node:test'
import assert from 'node:assert/strict'
import { createSectionText } from '../section-text.js'

function fixture({ overrides = {}, fallback = 'full', matcher, instructions = mode => `RULES:${mode}` } = {}) {
  const root = {}
  const child = {}
  const parents = new Map([[child, root]])
  const chainOf = key => {
    const chain = []
    for (let cursor = key; cursor !== undefined; cursor = parents.get(cursor)) chain.push(cursor)
    return chain
  }
  const store = {
    overrides: new Map(Object.entries(overrides)),
    peek(key) { return this.overrides.get(key) },
    modeFor(key, fb) { return this.overrides.get(key) ?? fb },
    set(key, mode) { this.overrides.set(key, mode) },
  }
  const registry = {
    ids: new Map([[root, 's-root'], [child, 's-child']]),
    types: new Map([[child, 'subagent']]),
    sessionIdOf: scope => registry.ids.get(scope),
    agentTypeOf: scope => registry.types.get(scope),
    sessionLineageOf: sessionId => (sessionId === undefined ? [] : [sessionId]),
  }
  const text = createSectionText({
    store,
    registry,
    chainOf,
    fallback: () => fallback,
    matcherPattern: () => matcher,
    instructions,
  })
  return { root, child, store, text }
}

test('a child assembly renders the parent’s level', () => {
  const { child, text } = fixture({ overrides: { 's-root': 'ultra' } })
  assert.equal(text({ scope: child }), 'RULES:ultra')
})

test('off renders an empty string, so the host drops the section', () => {
  const { child, text } = fixture({ overrides: { 's-root': 'off' } })
  assert.equal(text({ scope: child }), '')
})

test('without an override the configured default is used', () => {
  const { child, text } = fixture({ fallback: 'lite' })
  assert.equal(text({ scope: child }), 'RULES:lite')
})

test('an absent assembly scope still resolves against the default', () => {
  const { text } = fixture({ fallback: 'full' })
  assert.equal(text({ scope: undefined }), 'RULES:full')
})

test('a non-matching subagent matcher suppresses the ruleset', () => {
  const { child, text } = fixture({ overrides: { 's-root': 'full' }, matcher: '^general$' })
  assert.equal(text({ scope: child }), '')
})

test('the rendered text never throws when the chain helper is absent', () => {
  const { root, text } = fixture()
  assert.equal(typeof text({ scope: root }), 'string')
})
