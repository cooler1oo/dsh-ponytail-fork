/**
 * Local Anthropic-compatible mock provider for end-to-end runs.
 *
 * The point is to exercise the real host loop (agent → tool call → subagent →
 * follow-up) without a paid provider. It records every request body, so the
 * simulation can assert on the *actual* system prompts the host assembled.
 *
 * Usage: node test/sim/mock-llm.mjs <port> <logFile> <scriptFile>
 * The script file is JSON: [{ "text": "..." } | { "toolUse": { name, input } }]
 *
 * @module test/sim/mock-llm
 */

import { appendFileSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { readFileSync } from 'node:fs'

const [port, logFile, scriptFile] = process.argv.slice(2)

/**
 * Load the reply script, tolerating a missing file (plain-text replies).
 *
 * @returns {Array<Record<string, unknown>>} replies in order.
 */
function loadScript() {
  try {
    return JSON.parse(readFileSync(scriptFile, 'utf8'))
  } catch {
    return []
  }
}

let replies = loadScript()
let counter = 0

/** Write one SSE frame. */
function frame(response, event, data) {
  response.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
}

const server = http.createServer((request, response) => {
  if (request.method === 'GET') {
    response.writeHead(404, { 'content-type': 'application/json' })
    response.end('{"error":"not found"}')
    return
  }
  let body = ''
  request.on('data', chunk => { body += chunk })
  request.on('end', () => {
    let payload = {}
    try { payload = JSON.parse(body) } catch {}
    const reply = replies[counter] ?? { text: 'MOCK: done' }
    counter += 1
    appendFileSync(logFile, `${JSON.stringify({
      index: counter - 1,
      system: payload.system,
      messages: payload.messages,
      tools: (payload.tools ?? []).map(tool => tool.name),
    })}\n`)

    response.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-store',
      connection: 'keep-alive',
    })
    const id = `msg_${counter}`
    response.write(`event: message_start\ndata: ${JSON.stringify({
      type: 'message_start',
      message: { id, type: 'message', role: 'assistant', model: 'mock', content: [], stop_reason: null, usage: { input_tokens: 10, output_tokens: 1 } },
    })}\n\n`)

    if (reply.toolUse) {
      response.write(`event: content_block_start\ndata: ${JSON.stringify({
        type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: `toolu_${counter}`, name: reply.toolUse.name, input: {} },
      })}\n\n`)
      response.write(`event: content_block_delta\ndata: ${JSON.stringify({
        type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(reply.toolUse.input ?? {}) },
      })}\n\n`)
      response.write(`event: content_block_stop\ndata: ${JSON.stringify({ type: 'content_block_stop', index: 0 })}\n\n`)
    } else {
      response.write(`event: content_block_start\ndata: ${JSON.stringify({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })}\n\n`)
      frame(response, 'content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: String(reply.text ?? 'MOCK') } })
      response.write(`event: content_block_stop\ndata: ${JSON.stringify({ type: 'content_block_stop', index: 0 })}\n\n`)
    }

    frame(response, 'message_delta', {
      type: 'message_delta',
      delta: { stop_reason: reply.toolUse ? 'tool_use' : 'end_turn', stop_sequence: null },
      usage: { output_tokens: 5 },
    })
    response.write('event: message_stop\ndata: {"type":"message_stop"}\n\n')
    response.end()
  })
})

server.listen(Number(port), '127.0.0.1', () => {
  // Readiness handshake: the harness waits for this file instead of sleeping.
  try { writeFileSync(`${logFile}.ready`, String(process.pid)) } catch {}
  console.log(`mock provider listening on ${port}`)
})
