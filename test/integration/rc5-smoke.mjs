/**
 * rc.5 integration smoke for @kb1slnlabs/dsh-ponytail.
 *
 * Unit tests prove the resolution logic; this proves the plugin still mounts on
 * the real host and that the level it resolves reaches the assembled prompt.
 *
 * It copies the shipped `headless` template into a throwaway profile, installs
 * this package into it, boots one non-interactive task, reads the plugin's own
 * diagnostics (`PONYTAIL_TEST_LOG`), then removes the profile. Nothing touches
 * the user's desktop/headless/web profiles.
 *
 * Run: node test/integration/rc5-smoke.mjs
 *
 * @module test/integration/rc5-smoke
 */

import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const packageRoot = path.resolve(here, '..', '..')
const dshBin = process.env.DSH_BIN ?? 'dsh'
const dshHome = process.env.DSH_HOME ?? path.join(process.env.USERPROFILE ?? process.env.HOME ?? '', '.dsh')
const profileName = `probe-ponytail-smoke-${process.pid}`
const profileDir = path.join(dshHome, 'profiles', profileName)

const results = []

/**
 * Record one assertion.
 *
 * @param {string} name - assertion label.
 * @param {boolean} ok - outcome.
 * @param {string} [detail] - evidence for the report.
 */
function check(name, ok, detail = '') {
  results.push({ name, ok, detail })
}

/**
 * Run the dsh launcher synchronously.
 *
 * @param {string[]} args - launcher arguments.
 * @param {Record<string, string>} [env] - extra environment.
 * @returns {{ status: number | null, output: string }} outcome.
 */
function dsh(args, env = {}) {
  const result = spawnSync(dshBin, args, {
    cwd: packageRoot,
    encoding: 'utf8',
    shell: process.platform === 'win32',
    env: { ...process.env, ...env },
  })
  return { status: result.status, output: `${result.stdout ?? ''}${result.stderr ?? ''}` }
}

/**
 * Read the diagnostics the plugin wrote for this run.
 *
 * @param {string} logFile - diagnostics file.
 * @returns {Array<Record<string, any>>} parsed lines.
 */
function readLog(logFile) {
  if (!existsSync(logFile)) return []
  return readFileSync(logFile, 'utf8')
    .split(/\r?\n/)
    .filter(Boolean)
    .map(line => {
      try { return JSON.parse(line) } catch { return { event: 'unparsed', line } }
    })
}

try {
  cpSync(path.join(dshHome, 'profiles', 'headless'), profileDir, { recursive: true })
  const manifestPath = path.join(profileDir, 'package.json')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  manifest.dsh = manifest.dsh ?? { profile: { bundles: [] } }
  manifest.dsh.profile = manifest.dsh.profile ?? { bundles: [] }
  manifest.dependencies = { ...(manifest.dependencies ?? {}), '@kb1slnlabs/dsh-ponytail': `file:${packageRoot}` }
  manifest.dsh.profile.bundles = [...new Set([...(manifest.dsh.profile.bundles ?? []), '@kb1slnlabs/dsh-ponytail'])]
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
  const install = dsh(['plugin', '--profile', profileName, 'add', `file:${packageRoot}`])
  check('the package installs into the probe profile', install.status === 0, install.output.trim().split('\n').at(-1) ?? '')

  const logFile = path.join(profileDir, 'smoke.log')
  // A placeholder key keeps the boot hermetic: the run must reach assembly (that is
  // what this smoke observes) without any real provider round trip. The request is
  // rejected by the provider, and the diagnostics are already written by then.
  dsh(['--profile', profileName, 'reply with OK'], { PONYTAIL_TEST_LOG: logFile, DEEPSEEK_API_KEY: 'smoke-placeholder-key' })
  const lines = readLog(logFile)
  const assemble = lines.find(line => line.event === 'assemble')
  const created = lines.find(line => line.event === 'agent-created')

  check('assemble includes the ponytail section', assemble?.hasPonytail === true, `sections=${assemble?.sections ?? 'n/a'}`)
  check('the default level renders rules text', (assemble?.rulesChars ?? 0) > 500, `chars=${assemble?.rulesChars ?? 0}`)
  check('all six skills register', (assemble?.skills ?? []).length === 6, (assemble?.skills ?? []).join(','))
  check('the /ponytail command family registers', (created?.commands ?? []).length >= 6, (created?.commands ?? []).join(','))

  rmSync(logFile, { force: true })
  dsh(['--profile', profileName, 'reply with OK'], {
    PONYTAIL_TEST_LOG: logFile,
    PONYTAIL_DEFAULT_MODE: 'off',
    DEEPSEEK_API_KEY: 'smoke-placeholder-key',
  })
  const offAssemble = readLog(logFile).find(line => line.event === 'assemble')
  check('off renders no rules text', (offAssemble?.rulesChars ?? -1) === 0, `chars=${offAssemble?.rulesChars ?? 'n/a'}`)
} finally {
  rmSync(profileDir, { recursive: true, force: true })
  check('the disposable profile is removed', !existsSync(profileDir), profileDir)
}

for (const result of results) {
  console.log(`${result.ok ? 'PASS' : 'FAIL'} ${result.name}${result.detail ? ` — ${result.detail}` : ''}`)
}
const failed = results.filter(result => !result.ok).length
console.log(`\n${results.length - failed}/${results.length} assertions passed`)
process.exit(failed === 0 ? 0 : 1)
