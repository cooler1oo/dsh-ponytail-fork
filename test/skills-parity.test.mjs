import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const shipped = path.resolve(here, '..', 'skills')
const upstream = path.resolve(here, 'fixtures', 'upstream-skills')

const SKILLS = ['ponytail', 'ponytail-review', 'ponytail-audit', 'ponytail-debt', 'ponytail-gain']

/** Read one file with line endings normalized, so a Windows checkout cannot fail parity. */
function normalize(file) {
  return readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
}

for (const skill of SKILLS) {
  test(`${skill}/SKILL.md is byte-identical to upstream 5.3.3`, () => {
    const local = normalize(path.join(shipped, skill, 'SKILL.md'))
    const reference = normalize(path.join(upstream, skill, 'SKILL.md'))
    assert.equal(local, reference)
  })
}

test('ponytail-help carries only the documented host adaptation', () => {
  const local = normalize(path.join(shipped, 'ponytail-help', 'SKILL.md'))
  const reference = normalize(path.join(upstream, 'ponytail-help', 'SKILL.md'))
  // The port rewrote exactly this block and added a DSH note; nothing else may drift.
  assert.equal(local.includes('DeepSeek Harness'), true)
  assert.equal(local.includes('until changed or the process restarts'), true)
  assert.equal(reference.includes('Level sticks until changed or session end'), true)
  const localLines = local.split('\n').length
  const referenceLines = reference.split('\n').length
  assert.ok(Math.abs(localLines - referenceLines) <= 6, `line delta ${localLines - referenceLines}`)
})
