/**
 * End-to-end simulation on the real host with a local mock provider.
 *
 * Three scenarios run the actual DeepSeek Harness loop (agent → tool call →
 * delegated subagent → follow-up) and assert on the system prompts the host
 * assembled for each agent. No provider tokens are spent: the mock answers every
 * request and records the bodies.
 *
 * S1 default level: a delegated child receives the same ruleset as its parent.
 * S2 off default: neither parent nor child receives rules text.
 * S3 spoken deactivation: "stop ponytail" turns the parent off, the delegated
 *    child inherits off, and the level lands in the durable state file.
 *
 * Run: node test/sim/scenarios.mjs
 *
 * @module test/sim/scenarios
 */

import { spawn, spawnSync } from 'node:child_process'
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const packageRoot = path.resolve(here, '..', '..')
/**
 * What to install into the disposable profile. Defaults to the working tree so the
 * suite can run mid-edit; set `SIM_PACKAGE` to a `.tgz` to validate the artifact
 * users actually receive (the pack `files` whitelist is the usual culprit there).
 */
const installSource = path.resolve(process.env.SIM_PACKAGE ?? packageRoot)
const dshBin = process.env.DSH_BIN ?? 'dsh'
const dshHome = process.env.DSH_HOME ?? path.join(process.env.USERPROFILE ?? process.env.HOME ?? '', '.dsh')
const PORT = Number(process.env.SIM_PORT ?? 18923)

/** Rules marker: the upstream ruleset always carries the word Ponytail. */
const RULES_MARKER = /ponytail/i

/** Prompt handed to the delegated child; its presence in `messages` identifies the child request. */
const CHILD_PROMPT = 'reply with OK'

const results = []

/**
 * Assert one expectation.
 *
 * @param {string} scenario - scenario id.
 * @param {string} name - assertion name.
 * @param {boolean} ok - outcome.
 * @param {string} [detail] - evidence.
 */
function check(scenario, name, ok, detail = '') {
  results.push({ scenario, name, ok, detail })
}

/**
 * Launch the mock provider for one run.
 *
 * @param {string} logFile - request log.
 * @param {string} scriptFile - reply script.
 * @returns {import('node:child_process').ChildProcess} the server.
 */
function startMock(port, logFile, scriptFile) {
  return spawn(process.execPath, [path.join(here, 'mock-llm.mjs'), String(port), logFile, scriptFile], {
    stdio: 'ignore',
  })
}

/** Wait until the mock provider reported listening (its readiness file exists). */
async function waitForMock(logFile, timeoutMs = 5000) {
  const ready = `${logFile}.ready`
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (existsSync(ready)) return true
    await new Promise(resolve => setTimeout(resolve, 50))
  }
  return false
}

/**
 * Install the package into a disposable profile copied from `headless`.
 *
 * @param {string} profileName - profile directory name.
 * @returns {string} the profile directory.
 */
function createProfile(profileName) {
  const dir = path.join(dshHome, 'profiles', profileName)
  cpSync(path.join(dshHome, 'profiles', 'headless'), dir, { recursive: true })
  const manifestPath = path.join(dir, 'package.json')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  manifest.dependencies = { ...(manifest.dependencies ?? {}), '@kb1slnlabs/dsh-ponytail': `file:${installSource}` }
  manifest.dsh.profile.bundles = [...new Set([...(manifest.dsh.profile.bundles ?? []), '@kb1slnlabs/dsh-ponytail'])]
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
  spawnSync(dshBin, ['plugin', '--profile', profileName, 'add', `file:${installSource}`], {
    cwd: packageRoot, encoding: 'utf8', shell: process.platform === 'win32',
  })
  return dir
}

/**
 * Run one task against the mock provider.
 *
 * @param {string} profileName - disposable profile.
 * @param {string} prompt - the task text.
 * @param {Record<string, string>} env - extra environment.
 */
function runTask(port, profileName, prompt, env) {
  spawnSync(dshBin, ['--profile', profileName, prompt], {
    cwd: packageRoot,
    encoding: 'utf8',
    shell: process.platform === 'win32',
    env: {
      ...process.env,
      DEEPSEEK_BASE_URL: `http://127.0.0.1:${port}/anthropic`,
      DEEPSEEK_API_KEY: 'mock-key',
      ...env,
    },
  })
}

/**
 * Read the recorded provider requests.
 *
 * @param {string} logFile - request log.
 * @returns {Array<Record<string, any>>} one entry per request.
 */
function readRequests(logFile) {
  if (!existsSync(logFile)) return []
  return readFileSync(logFile, 'utf8')
    .split(/\r?\n/)
    .filter(Boolean)
    .map(line => JSON.parse(line))
}

/** System text of one request, joined when the host sends block arrays. */
function systemText(request) {
  const system = request?.system
  if (typeof system === 'string') return system
  if (Array.isArray(system)) return system.map(block => block?.text ?? '').join('\n')
  return ''
}

/** Joined message text of one request — the reliable way to tell parent from child. */
function messagesText(request) {
  return (request?.messages ?? [])
    .map(message => (typeof message.content === 'string'
      ? message.content
      : (message.content ?? []).map(block => block?.text ?? '').join('')))
    .join('\n')
}

/**
 * The delegated child's request: it is the only one seeded with the subagent prompt.
 * The child keeps the parent's tool surface and an identical system length, so the
 * tool list and the system text cannot separate them.
 */
function findChild(requests, marker) {
  return requests.find(request => messagesText(request).includes(marker))
}

/** The parent agent's own request. */
function findParent(requests) {
  return requests.find(request => (request.tools ?? []).includes('subagent'))
}

/**
 * One scenario: fresh profile, fresh mock script, one task, assertions.
 *
 * @param {object} spec - scenario definition.
 * @param {string} spec.id - scenario id.
 * @param {string} spec.prompt - task text.
 * @param {string[]} spec.replies - reply kinds: 'subagent' | 'text'.
 * @param {Record<string, string>} [spec.env] - extra environment.
 * @param {(requests: Array<Record<string, any>>) => void} spec.assert - assertions.
 */
async function scenario(spec, slot) {
  const port = PORT + slot
  const profileName = `probe-sim-${spec.id}-${process.pid}`
  const workDir = path.join(tmpdir(), `dsh-sim-${spec.id}-${process.pid}`)
  cpSync(here, workDir, { recursive: true })
  const logFile = path.join(workDir, 'requests.jsonl')
  const scriptFile = path.join(workDir, 'script.json')
  writeFileSync(scriptFile, JSON.stringify(spec.replies.map(kind => (kind === 'subagent'
    ? { toolUse: { name: 'subagent', input: { description: 'delegated probe', prompt: CHILD_PROMPT } } }
    : { text: 'MOCK acknowledgement' }))), 'utf8')

  const server = startMock(port, logFile, scriptFile)
  let profileDir = ''
  try {
    if (!await waitForMock(logFile)) throw new Error(`mock provider did not start on port ${port}`)
    profileDir = createProfile(profileName)
    runTask(port, profileName, spec.prompt, spec.env ?? {})
    spec.assert(readRequests(logFile), profileDir)
  } catch (error) {
    check(spec.id, 'scenario completes without throwing', false, String(error))
  } finally {
    server.kill('SIGKILL')
    await new Promise(resolve => {
      const timer = setTimeout(resolve, 1000)
      server.once('exit', () => { clearTimeout(timer); resolve() })
    })
    rmSync(profileDir, { recursive: true, force: true })
    rmSync(workDir, { recursive: true, force: true })
    check(spec.id, 'disposable profile removed', profileDir === '' || !existsSync(profileDir), profileDir)
  }
}

const specs = []

specs.push({
  id: 'S1',
  prompt: 'delegate this to a subagent',
  replies: ['subagent', 'text', 'text'],
  async: false,
  assert(requests) {
    const parent = findParent(requests)
    const child = findChild(requests, CHILD_PROMPT)
    check('S1', 'parent request carries the ruleset', RULES_MARKER.test(systemText(parent)), `${systemText(parent).length} chars`)
    check('S1', 'a delegated child request exists', child !== undefined, `requests=${requests.length}`)
    check('S1', 'the child inherits the ruleset from the parent', child !== undefined && RULES_MARKER.test(systemText(child)), child ? `${systemText(child).length} chars` : 'no child')
  },
})

specs.push({
  id: 'S2',
  prompt: 'delegate this to a subagent',
  replies: ['subagent', 'text', 'text'],
  env: { PONYTAIL_DEFAULT_MODE: 'off' },
  assert(requests) {
    const parent = findParent(requests)
    const child = findChild(requests, CHILD_PROMPT)
    check('S2', 'off keeps the parent prompt free of rules', !RULES_MARKER.test(systemText(parent)), `${systemText(parent).length} chars`)
    check('S2', 'a delegated child request exists', child !== undefined, `requests=${requests.length}`)
    check('S2', 'off propagates to the delegated child', child !== undefined && !RULES_MARKER.test(systemText(child)), child ? `${systemText(child).length} chars` : 'no child')
  },
})

specs.push({
  id: 'S3',
  prompt: 'stop ponytail',
  replies: ['subagent', 'text', 'text'],
  assert(requests) {
    const parent = findParent(requests)
    const child = findChild(requests, CHILD_PROMPT)
    const stateFile = path.join(dshHome, 'ponytail', 'session-modes.json')
    const state = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : {}
    check('S3', 'the spoken stop turns the session off in durable state', Object.values(state).includes('off'), JSON.stringify(state))
    check('S3', 'a delegated child request exists', child !== undefined, `requests=${requests.length}`)
    check('S3', 'the delegated child inherits off', child !== undefined && !RULES_MARKER.test(systemText(child)), child ? `${systemText(child).length} chars` : 'no child')
    // Documented, not a defect: assembly runs before `agent/pre-step`, so the turn
    // that says "stop ponytail" still carries rules; the next step does not.
    check('S3', 'the trigger turn itself still carries rules (assembly precedes pre-step)', RULES_MARKER.test(systemText(parent)), `${systemText(parent).length} chars`)
  },
})

// Sequential on purpose: one host process at a time keeps the run reproducible and
// each scenario gets its own provider port, so a lingering socket cannot cross-talk.
for (const [slot, spec] of specs.entries()) await scenario(spec, slot)

for (const result of results) {
  console.log(`${result.ok ? 'PASS' : 'FAIL'} ${result.scenario} ${result.name}${result.detail ? ` — ${result.detail}` : ''}`)
}
const failed = results.filter(result => !result.ok).length
console.log(`\n${results.length - failed}/${results.length} assertions passed`)
process.exit(failed === 0 ? 0 : 1)
