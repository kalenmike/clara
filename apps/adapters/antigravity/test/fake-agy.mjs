#!/usr/bin/env node
// A stand-in for `agy` 1.6.4, built from recorded `agy acp` traffic. It keeps
// sessions in a file, because the adapter reads one conversation from several
// processes, and copies the behavior the adapter has to work around.
import { randomUUID } from 'node:crypto'
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const home = process.env.FAKE_AGY_HOME
const file = join(home, 'sessions.json')
const argv = process.argv.slice(2)
const read = () => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {})
const write = (sessions) => writeFileSync(file, JSON.stringify(sessions))
const print = (text) => process.stdout.write(`${text}\n`)

if (process.env.AGY_CLI_DISABLE_AUTO_UPDATE !== '1') {
  appendFileSync(join(home, 'updated'), `${argv.join(' ')}\n`)
}

if (argv[0] === '--version') {
  print('1.6.4')
  process.exit(0)
}
if (argv[0] === 'help') {
  print('Start the Agent Client Protocol (ACP) stdio server')
  process.exit(0)
}
if (argv[0] === 'usage') {
  print(
    JSON.stringify({
      command: {
        name: 'usage',
        data: {
          groups: [
            {
              name: 'Gemini Models',
              buckets: [
                {
                  id: 'gemini-weekly',
                  name: 'Weekly Limit Remaining',
                  window: 'weekly',
                  remaining_fraction: 0.75,
                  reset_time: '2027-01-01T01:38:38Z',
                },
              ],
            },
          ],
        },
      },
    })
  )
  process.exit(0)
}
if (argv[0] === 'conversations') {
  appendFileSync(join(home, 'cleaned'), `${argv.join(' ')}\n`)
  const sessions = read()
  delete sessions[argv.at(-1)]
  write(sessions)
  process.exit(0)
}

const MODELS = { 'gemini-helium': ['low', 'high'], 'gemini-4-hydrogen': ['low', 'high'] }
const defaults = () => ({ model: 'gemini-helium', thought_level: 'high', mode: 'default' })
const config = new Map()
/** A real process keeps listing conversations another process deleted. */
const seen = {}
const running = new Map()
const waiting = new Map()
let requests = 0

const send = (message) => print(JSON.stringify({ jsonrpc: '2.0', ...message }))
const update = (sessionId, value) =>
  send({ method: 'session/update', params: { sessionId, update: value } })
const text = (value) => ({ type: 'text', text: value })

function ask(method, params) {
  const id = String(++requests)
  send({ id, method, params })
  return new Promise((resolve) => waiting.set(id, resolve))
}

function configOptions(id) {
  const current = config.get(id)
  const select = (name, values) => ({
    id: name,
    type: 'select',
    currentValue: current[name],
    options: values.map((value) => ({ value, name: value })),
  })
  return [
    select('model', Object.keys(MODELS)),
    select('thought_level', ['low', 'high']),
    select('mode', ['default', 'accept-edits', 'auto', 'plan']),
  ]
}

function state(id) {
  const availableModels = Object.entries(MODELS).flatMap(([model, levels]) =>
    levels.map((level) => ({ modelId: `${model}-${level}`, name: model }))
  )
  return { sessionId: id, models: { availableModels }, configOptions: configOptions(id) }
}

function opened(id) {
  update(id, {
    sessionUpdate: 'available_commands_update',
    availableCommands: [
      { name: 'compact', description: 'Compact the conversation now' },
      { name: 'review-code', description: 'Review the change' },
    ],
  })
}

/** Send an update and keep it for replay, as the real server does. */
function record(id, value) {
  update(id, value)
  store(id, value)
}

function store(id, value) {
  const sessions = read()
  sessions[id].updates.push(value)
  sessions[id].updated += 1_000
  write(sessions)
}

const step = (id) => `step-${read()[id].updates.length + 1}`
const usage = {
  inputTokens: 100,
  outputTokens: 30,
  cachedReadTokens: 50,
  cachedWriteTokens: 0,
  thoughtTokens: 10,
  totalTokens: 180,
}

function used(id, calls) {
  const turnUsage = Object.fromEntries(
    Object.entries(usage).map(([key, value]) => [key, value * calls])
  )
  update(id, {
    sessionUpdate: 'usage_update',
    used: 180,
    size: 1048576,
    _meta: { antigravity: { turnUsage } },
  })
  return turnUsage
}

async function prompt(id, params) {
  const words = params.prompt[0].text
  const turn = running.get(id)
  if (turn) {
    // Steering answers the running prompt at once and moves the turn here.
    store(id, { sessionUpdate: 'user_message_chunk', content: text(words) })
    turn.finish({ stopReason: 'end_turn' })
    running.delete(id)
  } else {
    if (words === '/compact') {
      store(id, { sessionUpdate: 'user_message_chunk', content: text(words) })
      update(id, { sessionUpdate: 'agent_message_chunk', content: text('Summary of the work') })
      return { stopReason: 'end_turn' }
    }
    if (config.get(id).mode === 'plan') {
      store(id, { sessionUpdate: 'user_message_chunk', content: text('/plan') })
      store(id, { sessionUpdate: 'user_message_chunk', content: text(` ${words}`) })
    } else {
      store(id, { sessionUpdate: 'user_message_chunk', content: text(words) })
    }
  }
  appendFileSync(join(home, 'prompts'), `${JSON.stringify({ words, ...config.get(id) })}\n`)

  if (words === 'fail') throw new Error('Quota exceeded')
  if (words === 'crash') process.exit(3)
  if (words === 'wait') {
    return new Promise((finish) => running.set(id, { finish }))
  }
  if (words === 'run') {
    const call = {
      toolCallId: `call-${randomUUID()}`,
      name: 'run_command',
      kind: 'execute',
      title: 'printenv',
      rawInput: { CommandLine: 'printenv CLARA_THREAD_ID', toolSummary: 'Print the thread' },
    }
    update(id, { sessionUpdate: 'tool_call', ...call, status: 'in_progress' })
    const { outcome } = await ask('session/request_permission', {
      sessionId: id,
      toolCall: { ...call, status: 'pending' },
      options: [
        { optionId: 'allow', name: 'Allow', kind: 'allow_once' },
        { optionId: 'deny', name: 'Deny', kind: 'reject_once' },
      ],
    })
    const allowed = outcome.optionId === 'allow'
    const result = {
      ...call,
      status: allowed ? 'completed' : 'failed',
      rawOutput: { exit_code: allowed ? 0 : -1 },
      content: [
        { type: 'content', content: text(allowed ? process.env.CLARA_THREAD_ID : 'Denied') },
      ],
    }
    update(id, { sessionUpdate: 'tool_call_update', ...result })
    store(id, { sessionUpdate: 'tool_call', ...result })
    used(id, 1)
  }
  if (words === 'ask') {
    const answer = await ask('elicitation/create', {
      sessionId: id,
      mode: 'form',
      message: 'The agent has a question.',
      requestedSchema: {
        type: 'object',
        properties: {
          q1: {
            type: 'string',
            title: 'tea or coffee?',
            oneOf: [
              { const: '1', title: 'tea' },
              { const: '2', title: 'coffee' },
            ],
          },
          q1_other: { type: 'string', title: 'Other' },
        },
      },
    })
    record(id, {
      sessionUpdate: 'agent_message_chunk',
      content: text(JSON.stringify(answer)),
      messageId: step(id),
    })
    return { stopReason: 'end_turn' }
  }
  const messageId = step(id)
  record(id, { sessionUpdate: 'agent_message_chunk', content: text('echo: '), messageId })
  record(id, { sessionUpdate: 'agent_message_chunk', content: text(words), messageId })
  const total = used(id, words === 'run' ? 2 : 1)
  if (words === 'wake') {
    // Background work that finishes later wakes the agent without a prompt.
    setTimeout(
      () =>
        record(id, {
          sessionUpdate: 'agent_message_chunk',
          content: text(' and woke'),
          messageId: step(id),
        }),
      50
    )
  }
  return { stopReason: 'end_turn', usage: total }
}

async function handle(method, params) {
  const id = params.sessionId
  switch (method) {
    case 'initialize':
      return { protocolVersion: 1, agentInfo: { name: 'Antigravity ACP Server', version: '1.6.4' } }
    case 'session/new': {
      if (process.env.FAKE_AGY_SIGNED_OUT) {
        throw Object.assign(new Error('Authentication required'), { code: -32000 })
      }
      const created = randomUUID()
      const sessions = read()
      sessions[created] = {
        cwd: params.cwd,
        // The real server keeps its own directory as a workspace, for good.
        workspaces: [params.cwd, process.cwd()],
        updated: 1_800_000_000_000,
        updates: [],
      }
      write(sessions)
      config.set(created, defaults())
      queueMicrotask(() => opened(created))
      return state(created)
    }
    case 'session/load': {
      const session = read()[id]
      if (!session) throw Object.assign(new Error(`Session not found: ${id}`), { code: -32002 })
      if (running.has(id)) throw new Error('loading a running session cancels its prompt')
      for (const value of session.updates) update(id, value)
      config.set(id, defaults())
      queueMicrotask(() => opened(id))
      return state(id)
    }
    case 'session/list':
      return {
        sessions: Object.entries(Object.assign(seen, read()))
          .filter(([, session]) => session.updates.length > 0)
          .map(([sessionId, session]) => ({
            sessionId,
            cwd: session.cwd,
            title: 'Native title',
            updatedAt: new Date(session.updated).toISOString(),
          })),
      }
    case 'session/fork': {
      const sessions = read()
      const parent = sessions[id]
      const messageId = params._meta?.jetbrains?.air?.fork?.messageId
      const last = parent.updates.findLastIndex((value) => value.messageId === messageId)
      const created = randomUUID()
      sessions[created] = {
        ...parent,
        workspaces: [params.cwd, process.cwd()],
        updates: messageId ? parent.updates.slice(0, last + 1) : parent.updates,
      }
      write(sessions)
      config.set(created, { ...defaults(), ...config.get(id) })
      return state(created)
    }
    case 'session/close':
      return {}
    case 'session/set_config_option':
      config.get(id)[params.configId] = params.value
      return { configOptions: configOptions(id) }
    case 'session/prompt':
      return prompt(id, params)
    default:
      throw Object.assign(new Error(`Unknown method ${method}`), { code: -32601 })
  }
}

let buffer = ''
process.stdin.on('data', (chunk) => {
  buffer += chunk
  const lines = buffer.split('\n')
  buffer = lines.pop()
  for (const line of lines) {
    const message = JSON.parse(line)
    if (!message.method) {
      waiting.get(message.id)?.(message.result)
      waiting.delete(message.id)
    } else if (message.method === 'session/cancel') {
      running.get(message.params.sessionId)?.finish({ stopReason: 'cancelled' })
      running.delete(message.params.sessionId)
    } else {
      handle(message.method, message.params).then(
        (result) => send({ id: message.id, result }),
        (error) =>
          send({ id: message.id, error: { code: error.code ?? -32603, message: error.message } })
      )
    }
  }
})
process.stdin.on('end', () => process.exit(0))
