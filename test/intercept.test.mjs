import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createScopeRegistry } from '../scope-registry.js'
import { createSectionText } from '../section-text.js'

const require = createRequire(import.meta.url)
const { isDeactivationCommand } = require('../hooks/ponytail-config.js')

function fakeStore(seed = {}) {
  const overrides = new Map(Object.entries(seed))
  return {
    peek: key => overrides.get(key),
    modeFor: (key, fallback) => overrides.get(key) ?? fallback,
    set: (key, mode) => overrides.set(key, mode),
    clear: key => overrides.delete(key),
    has: key => overrides.has(key),
  }
}

function sessionFixture({ mode = null } = {}) {
  const scope = {}
  const scopeOf = ctx => ctx?.scopeKey
  const registry = createScopeRegistry({ scopeOf })
  registry.bind({ ctx: { scopeKey: scope }, session: { id: 's-1', header: { meta: { origin: 'startup' } } } })
  const store = fakeStore(mode === null ? {} : { 's-1': mode })
  const chainOf = key => [key]
  const text = createSectionText({
    store,
    registry,
    chainOf,
    fallback: () => 'full',
    matcherPattern: () => undefined,
    instructions: value => `RULES:${value}`,
  })
  return { scope, store, text }
}

test('upstream deactivation phrases match a whole human message only', () => {
  assert.equal(isDeactivationCommand('stop ponytail'), true)
  assert.equal(isDeactivationCommand(' Normal Mode. '), true)
  assert.equal(isDeactivationCommand('Normal   Mode'), false)
  assert.equal(isDeactivationCommand('stop ponytail please'), false)
  assert.equal(isDeactivationCommand('/ponytail off'), false)
})

test('a deactivation write from the pre-step path reaches the section', () => {
  const { store, text, scope } = sessionFixture()
  assert.equal(text({ scope }), 'RULES:full')

  store.set('s-1', 'off')
  assert.equal(text({ scope }), '')
})

test('a session override set by /ponytail reaches the section', () => {
  const { store, text, scope } = sessionFixture()
  store.set('s-1', 'ultra')
  assert.equal(text({ scope }), 'RULES:ultra')
})

test('an unbound scope falls back instead of throwing', () => {
  const { text } = sessionFixture()
  assert.equal(text({ scope: {} }), 'RULES:full')
})
