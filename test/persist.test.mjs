import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createSessionModePersistence } from '../session-persist.js'

function tempFile() {
  const dir = mkdtempSync(path.join(tmpdir(), 'ponytail-persist-'))
  return path.join(dir, 'session-modes.json')
}

test('a recorded level survives a fresh instance (process restart)', () => {
  const filePath = tempFile()
  const first = createSessionModePersistence({ filePath })
  first.record('s-1', 'ultra')
  first.flush()

  const second = createSessionModePersistence({ filePath })
  assert.equal(second.restore().get('s-1'), 'ultra')
})

test('off is persisted like any other level', () => {
  const filePath = tempFile()
  const persistence = createSessionModePersistence({ filePath })
  persistence.record('s-2', 'off')
  persistence.flush()

  const reread = createSessionModePersistence({ filePath })
  assert.equal(reread.restore().get('s-2'), 'off')
})

test('clearing a session removes it from the file', () => {
  const filePath = tempFile()
  const persistence = createSessionModePersistence({ filePath })
  persistence.record('s-3', 'lite')
  persistence.clear('s-3')
  persistence.flush()

  assert.equal(createSessionModePersistence({ filePath }).restore().has('s-3'), false)
})

test('a corrupt file degrades to an empty state instead of breaking startup', () => {
  const filePath = tempFile()
  writeFileSync(filePath, '{ this is not json', 'utf8')
  const persistence = createSessionModePersistence({ filePath })
  assert.equal(persistence.restore().size, 0)
  assert.doesNotThrow(() => persistence.record('s-4', 'full'))
})

test('an invalid level is rejected and leaves the file untouched', () => {
  const filePath = tempFile()
  const persistence = createSessionModePersistence({ filePath })
  persistence.record('s-5', 'turbo')
  persistence.flush()

  const reread = createSessionModePersistence({ filePath })
  assert.equal(reread.restore().has('s-5'), false)
  const raw = existsSync(filePath) ? readFileSync(filePath, 'utf8') : ''
  assert.equal(raw.includes('turbo'), false)
})
