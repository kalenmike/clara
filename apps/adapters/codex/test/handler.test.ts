import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { claraEventSchema, claraThreadMessageSchema, type ClaraEvent } from '@clara/api-contract'
import { capabilities, createApp } from '../src/handler.ts'
import type { CodexTurn } from '../src/protocol.ts'
import { PromptProvenance } from '../src/provenance.ts'
import { Runtime } from '../src/runtime.ts'
import { turnMessages } from '../src/transcript.ts'

let runtime: Runtime
let scratch: string
let app: ReturnType<typeof createApp>
let abort: AbortController

beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), 'clara-codex-test-'))
  const binary = join(scratch, 'codex')
  const fake = fileURLToPath(new URL('./app-server.mjs', import.meta.url))
  writeFileSync(binary, `#!${process.execPath}\nimport(${JSON.stringify(fake)})\n`)
  chmodSync(binary, 0o700)
  runtime = new Runtime(binary, '0.1.0')
  const probe = async () => ({ ok: true, latencyMs: 0, code: 'ready', version: '0.180.0' })
  app = createApp(
    runtime,
    {
      protocol: 1,
      adapter: { name: 'codex', version: '0.1.0' },
      harness: { kind: 'codex' },
      capabilities,
    },
    probe
  )
  abort = new AbortController()
})

afterEach(() => {
  abort.abort()
  runtime.close()
  rmSync(scratch, { recursive: true, force: true })
})

function request(path: string, method = 'GET', body?: object) {
  return app.request(`/harness/v1${path}`, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
}

async function observe() {
  const response = await app.request('/harness/v1/events', { signal: abort.signal })
  expect(response.status).toBe(200)
  const events: ClaraEvent[] = []
  const reader = response.body!.getReader()
  void (async () => {
    const decoder = new TextDecoder()
    let buffer = ''
    for (;;) {
      const chunk = await reader.read()
      if (chunk.done) return
      buffer += decoder.decode(chunk.value, { stream: true })
      const frames = buffer.split('\n\n')
      buffer = frames.pop() ?? ''
      for (const frame of frames) {
        if (frame.startsWith('data: '))
          events.push(claraEventSchema.parse(JSON.parse(frame.slice(6))))
      }
    }
  })()
  return events
}

it('tags Guardian review history and preserves ordinary Codex transcripts', async () => {
  const guardian = await request('/threads/guardian/messages?order=asc')
  const { data: review } = await guardian.json()
  expect(review.map((message: unknown) => claraThreadMessageSchema.parse(message))).toMatchObject([
    {
      type: 'user',
      origin: { kind: 'automation', label: 'Codex' },
      metadata: { codexGuardian: true },
      text: 'Review request',
    },
    {
      type: 'assistant',
      agent: 'Guardian review',
      metadata: { codexGuardian: true },
      content: [{ type: 'text', text: expect.stringContaining('Reads a local file.') }],
    },
  ])

  const peer = await request('/threads/peer/messages?order=asc')
  const { data: ordinary } = await peer.json()
  expect(ordinary[0]).not.toHaveProperty('origin')
  expect(ordinary[0]).not.toHaveProperty('metadata')
  expect(ordinary[1]).toMatchObject({ agent: 'Codex' })
  expect(ordinary[1]).not.toHaveProperty('metadata')
})

it('streams a native turn, routes approval replies, and drains the queue in order', async () => {
  const events = await observe()
  const created = await request('/threads', 'POST', {
    location: { directory: process.cwd() },
    title: 'Codex test',
  })
  expect(created.status).toBe(200)
  expect(await created.json()).toMatchObject({ id: 'test-thread', title: 'Codex test' })
  const path = '/threads/test-thread'
  const first = await request(`${path}/prompt`, 'POST', { text: 'first' })
  expect(first.status).toBe(200)
  const firstID = (await first.json()).id
  await expect.poll(() => runtime.permissions().length).toBe(1)
  const second = await request(`${path}/prompt`, 'POST', { text: 'second', delivery: 'queue' })
  expect(second.status).toBe(200)
  const secondID = (await second.json()).id
  expect(await (await request(`${path}/inbox`)).json()).toMatchObject([{ id: secondID }])
  const firstApproval = runtime.permissions()[0]
  expect(
    await request('/threads/another/permissions/' + firstApproval.id + '/reply', 'POST', {
      decision: 'once',
    })
  ).toHaveProperty('status', 404)
  expect(
    await request(`${path}/permissions/${firstApproval.id}/reply`, 'POST', { decision: 'once' })
  ).toHaveProperty('status', 204)
  await expect.poll(() => runtime.permissions().length).toBe(1)
  const secondApproval = runtime.permissions()[0]
  expect(secondApproval.id).not.toBe(firstApproval.id)
  expect(
    await request(`${path}/permissions/${secondApproval.id}/reply`, 'POST', { decision: 'reject' })
  ).toHaveProperty('status', 204)
  await expect.poll(() => events.filter(({ type }) => type === 'thread.idle').length).toBe(2)
  expect(
    events.filter(({ type }) => type === 'thread.text.delta').map(({ data }) => data.delta)
  ).toEqual(['accept', 'decline'])
  const page = await (await request(`${path}/messages?order=asc`)).json()
  expect(
    page.data.map((message: unknown) => claraThreadMessageSchema.parse(message))
  ).toMatchObject([
    { id: firstID, type: 'user', text: 'first' },
    { type: 'assistant', content: [{ type: 'text', text: 'accept' }] },
    { id: secondID, type: 'user', text: 'second' },
    { type: 'assistant', content: [{ type: 'text', text: 'decline' }] },
  ])
})

it('clears approvals and marks the thread idle after an interrupt', async () => {
  const events = await observe()
  const path = '/threads/test-thread'
  await request('/threads', 'POST', { location: { directory: process.cwd() } })
  await request(`${path}/prompt`, 'POST', { text: 'first' })
  await expect.poll(() => runtime.permissions().length).toBe(1)
  expect(await (await request(`${path}/interrupt`, 'POST')).json()).toEqual({ interrupted: true })
  await expect
    .poll(() => events.some(({ type }) => type === 'thread.execution.interrupted'))
    .toBe(true)
  expect(runtime.permissions()).toEqual([])
  expect(runtime.active()).toEqual({})
})

it('preserves the origin and metadata of synthetic prompts in native history', async () => {
  const events = await observe()
  await request('/threads', 'POST', { location: { directory: process.cwd() } })
  const path = '/threads/test-thread'
  const result = await request(`${path}/synthetic`, 'POST', {
    text: 'Summarize the case',
    description: 'Case summary',
    origin: { kind: 'automation', label: 'Case manager' },
    metadata: { caseID: 'example' },
  })
  expect(result.status).toBe(200)
  const { id } = await result.json()
  await expect.poll(() => runtime.permissions().length).toBe(1)
  const permission = runtime.permissions()[0]
  await request(`${path}/permissions/${permission.id}/reply`, 'POST', { decision: 'reject' })
  await expect.poll(() => events.some(({ type }) => type === 'thread.idle')).toBe(true)
  const page = await (await request(`${path}/messages?type=synthetic`)).json()
  expect(page.data).toMatchObject([
    {
      id,
      type: 'synthetic',
      text: 'Summarize the case',
      description: 'Case summary',
      origin: { kind: 'automation', label: 'Case manager' },
      metadata: { caseID: 'example' },
    },
  ])
})

it('sends native Plan and Default modes on distinct turns and preserves the selected model', async () => {
  const events = await observe()
  const path = '/threads/test-thread'
  await request('/threads', 'POST', { location: { directory: process.cwd() }, mode: 'plan' })
  expect(await (await request(`${path}/modes`)).json()).toMatchObject({
    current: { kind: 'plan', planAvailable: true },
    options: [
      { id: 'plan', label: 'Plan' },
      { id: 'default', label: 'Act' },
    ],
  })
  expect((await request(`${path}/prompt`, 'POST', { text: 'Plan this change' })).status).toBe(200)
  await expect.poll(() => runtime.permissions()[0]?.resources).toEqual(['plan'])
  const approval = runtime.permissions()[0]
  expect(await (await request(`${path}/mode`, 'POST', { mode: 'act' })).json()).toMatchObject({
    kind: 'act',
    planAvailable: true,
  })
  const queued = await request(`${path}/prompt`, 'POST', { text: 'Apply the change' })
  expect(await queued.json()).toMatchObject({ delivery: 'queue' })
  await request(`${path}/permissions/${approval.id}/reply`, 'POST', { decision: 'reject' })
  await expect.poll(() => runtime.permissions()[0]?.resources).toEqual(['default'])
  await request(`${path}/interrupt`, 'POST')
  await expect
    .poll(() => events.some(({ type }) => type === 'thread.execution.interrupted'))
    .toBe(true)
  expect(await (await request(path)).json()).toMatchObject({ mode: { kind: 'act' } })
})

it.each([
  ['test-model', 'default', 'low'],
  ['fallback-model', undefined, 'medium'],
  ['test-model', 'medium', 'medium'],
])('starts %s with variant %s resolved to %s', async (id, variant, effort) => {
  const path = '/threads/test-thread'
  const created = await request('/threads', 'POST', {
    location: { directory: process.cwd() },
    model: { id, providerID: 'codex', variant },
    mode: 'plan',
  })
  expect(created.status).toBe(200)
  expect(await created.json()).toMatchObject({ model: { id, variant: effort } })
  expect((await request(`${path}/prompt`, 'POST', { text: 'Plan this change' })).status).toBe(200)
})

it('resolves Default after an explicit selection', async () => {
  const path = '/threads/test-thread'
  await request('/threads', 'POST', {
    location: { directory: process.cwd() },
    model: { id: 'test-model', providerID: 'codex', variant: 'high' },
  })
  expect(
    (
      await request(`${path}/model`, 'POST', {
        model: { id: 'test-model', providerID: 'codex', variant: 'default' },
      })
    ).status
  ).toBe(204)
  expect((await request(`${path}/prompt`, 'POST', { text: 'Use the default' })).status).toBe(200)
  expect(await (await request(path)).json()).toMatchObject({ model: { variant: 'low' } })
})

it('repairs an invalid native default on resume', async () => {
  const resumed = '/threads/legacy-default'
  expect((await request(`${resumed}/prompt`, 'POST', { text: 'Resume this thread' })).status).toBe(
    200
  )
  expect(await (await request(resumed)).json()).toMatchObject({ model: { variant: 'low' } })
})

it('reports native context and billing and follows Git into an observed linked worktree', async () => {
  const repo = join(scratch, 'repo')
  const worktree = join(scratch, 'review')
  mkdirSync(repo)
  const git = (args: string[]) => execFileSync('git', args, { cwd: repo, stdio: 'ignore' })
  git(['init', '--initial-branch=main'])
  git([
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.com',
    'commit',
    '--allow-empty',
    '-m',
    'initial',
  ])
  git(['worktree', 'add', '-b', 'review', worktree])
  writeFileSync(join(worktree, 'work.txt'), 'Pending change')
  const events = await observe()
  await request('/threads', 'POST', { location: { directory: repo } })
  const path = '/threads/test-thread'
  const result = await request(`${path}/prompt`, 'POST', { text: `fixture cwd: ${worktree}` })
  expect(result.status).toBe(200)
  await expect.poll(() => runtime.permissions().length).toBe(1)
  const permission = runtime.permissions()[0]
  await request(`${path}/permissions/${permission.id}/reply`, 'POST', { decision: 'once' })
  await expect.poll(() => events.some(({ type }) => type === 'thread.idle')).toBe(true)
  expect(events.find(({ type }) => type === 'thread.usage.updated')?.data).toMatchObject({
    contextUsage: { used: 100, limit: 4000 },
  })
  expect(events.find(({ type }) => type === 'thread.worktree.changed')?.data).toMatchObject({
    worktree: { directory: worktree },
  })
  const thread = await (await request(path)).json()
  expect(thread).toMatchObject({
    location: { directory: repo },
    worktree: { directory: worktree },
    contextUsage: { used: 100, limit: 4000 },
    tokens: { input: 60, output: 17, reasoning: 3, cache: { read: 20, write: 0 } },
    costReported: true,
    cost: 0.0125,
    estimatedCost: 0.015,
  })
  const context = await (await request(`${path}/context`)).json()
  expect(context).toMatchObject([
    { type: 'user', text: '' },
    { type: 'assistant', content: [{ type: 'tool', name: 'bash' }] },
  ])
  const vcs = await (
    await request('/vcs/summary?directory=' + encodeURIComponent(thread.worktree.directory))
  ).json()
  expect(vcs.data).toMatchObject({
    branch: { current: 'review' },
    dirty: true,
    changedFiles: 1,
    worktreeName: 'review',
  })
})

it('keeps a linked worktree through main-checkout commands and clears it when removed', async () => {
  const repo = join(scratch, 'repo')
  const one = join(scratch, 'one')
  const two = join(scratch, 'two')
  mkdirSync(repo)
  const git = (args: string[]) => execFileSync('git', args, { cwd: repo, stdio: 'ignore' })
  git(['init', '--initial-branch=main'])
  git([
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.com',
    'commit',
    '--allow-empty',
    '-m',
    'initial',
  ])
  git(['worktree', 'add', '-b', 'one', one])
  git(['worktree', 'add', '-b', 'two', two])
  const events = await observe()
  await request('/threads', 'POST', { location: { directory: repo } })
  const path = '/threads/test-thread'
  let idle = 0
  const prompt = async (text: string) => {
    const result = await request(`${path}/prompt`, 'POST', { text })
    expect(result.status).toBe(200)
    await expect.poll(() => runtime.permissions().length).toBe(1)
    const permission = runtime.permissions()[0]
    await request(`${path}/permissions/${permission.id}/reply`, 'POST', { decision: 'once' })
    idle += 1
    await expect.poll(() => events.filter(({ type }) => type === 'thread.idle').length).toBe(idle)
  }
  const changes = () =>
    events.filter(({ type }) => type === 'thread.worktree.changed').map(({ data }) => data.worktree)

  await prompt(`fixture cwd: ${one}`)
  expect(changes()).toEqual([{ directory: one }])
  expect(await (await request(path)).json()).toMatchObject({ worktree: { directory: one } })

  await prompt(`fixture cwd: ${repo}`)
  expect(changes()).toEqual([{ directory: one }])
  expect(await (await request(path)).json()).toMatchObject({ worktree: { directory: one } })

  await prompt(`fixture cwd: ${two}`)
  expect(changes()).toEqual([{ directory: one }, { directory: two }])
  expect(await (await request(path)).json()).toMatchObject({ worktree: { directory: two } })

  await prompt(`fixture cwd: ${repo}`)
  expect(changes()).toEqual([{ directory: one }, { directory: two }])

  git(['worktree', 'remove', '--force', two])
  await prompt(`fixture cwd: ${repo}`)
  expect(changes()).toEqual([{ directory: one }, { directory: two }, null])
  expect(await (await request(path)).json()).not.toHaveProperty('worktree')
})

it('streams a new reply after steering and keeps that reply ID when history loads', async () => {
  const events = await observe()
  const base = '/threads/test-thread'
  await request('/threads', 'POST', { location: { directory: process.cwd() } })
  const first = await request(`${base}/prompt`, 'POST', { text: 'First' })
  expect(first.status).toBe(200)
  await expect.poll(() => runtime.permissions().length).toBe(1)
  const followup = await request(`${base}/prompt`, 'POST', { text: 'Second', delivery: 'steer' })
  expect(followup.status).toBe(200)
  const { id: followupID } = await followup.json()
  await expect.poll(() => events.some(({ type }) => type === 'thread.idle')).toBe(true)
  const replies = events
    .filter(({ type }) => type === 'thread.step.started')
    .map(({ data }) => data.assistantMessageID)
  expect(replies).toEqual(['1', `1/reply/${followupID}`])
  expect(
    events
      .filter(({ type }) => type === 'thread.text.delta')
      .map(({ data }) => [data.assistantMessageID, data.delta])
  ).toEqual([
    [replies[0], 'Before steering'],
    [replies[1], 'After steering'],
  ])
  const { data } = await (await request(`${base}/messages?order=asc`)).json()
  expect(data.map((item: unknown) => claraThreadMessageSchema.parse(item))).toMatchObject([
    { type: 'user', text: 'First' },
    { id: replies[0], type: 'assistant' },
    { type: 'user', text: 'Second' },
    { id: replies[1], type: 'assistant' },
  ])
  expect(data.map((item: { time: { created: number } }) => item.time.created)).toEqual(
    [...data].map((item) => item.time.created).sort((a, b) => a - b)
  )
})

it('deletes a Codex thread and treats a missing thread as already deleted', async () => {
  const events = await observe()
  await request('/threads', 'POST', { location: { directory: process.cwd() } })
  expect((await request('/threads/test-thread', 'DELETE')).status).toBe(204)
  await expect
    .poll(() =>
      events.some(({ type, data }) => type === 'thread.deleted' && data.threadID === 'test-thread')
    )
    .toBe(true)
  // The fake reports the already-deleted thread as missing; deletion stays idempotent.
  expect((await request('/threads/test-thread', 'DELETE')).status).toBe(204)
  await expect.poll(() => events.filter(({ type }) => type === 'thread.deleted').length).toBe(2)
  expect(
    events
      .filter(({ type }) => type === 'thread.deleted')
      .every(({ data }) => data.threadID === 'test-thread')
  ).toBe(true)
})

it('refuses to delete a running Codex thread', async () => {
  const path = '/threads/test-thread'
  await request('/threads', 'POST', { location: { directory: process.cwd() } })
  expect((await request(`${path}/prompt`, 'POST', { text: 'still running' })).status).toBe(200)
  await expect.poll(() => runtime.permissions().length).toBe(1)
  const denied = await request(path, 'DELETE')
  expect(denied.status).toBe(409)
  expect(await denied.json()).toMatchObject({ error: { code: 'thread_busy' } })
  const permission = runtime.permissions()[0]
  await request(`${path}/permissions/${permission.id}/reply`, 'POST', { decision: 'reject' })
  await expect.poll(() => runtime.active()).toEqual({})
  expect((await request(path)).status).toBe(200)
})

it('keeps a failed Codex turn visible when it has no output items', async () => {
  const events = await observe()
  const path = '/threads/test-thread'
  await request('/threads', 'POST', { location: { directory: process.cwd() } })
  expect(
    (await request(`${path}/prompt`, 'POST', { text: 'fixture fail: provider unavailable' })).status
  ).toBe(200)
  await expect.poll(() => runtime.permissions().length).toBe(1)
  const permission = runtime.permissions()[0]
  await request(`${path}/permissions/${permission.id}/reply`, 'POST', { decision: 'reject' })
  await expect.poll(() => events.some(({ type }) => type === 'thread.idle')).toBe(true)
  expect(runtime.active()).toEqual({})
  const { data } = await (await request(`${path}/messages?order=asc`)).json()
  const messages = data.map((message: unknown) => claraThreadMessageSchema.parse(message))
  expect(messages).toMatchObject([
    { type: 'user', text: 'fixture fail: provider unavailable' },
    {
      id: '1',
      type: 'assistant',
      agent: 'Codex',
      model: { id: 'test-model', providerID: 'codex' },
      time: { completed: 12000 },
      content: [],
      finish: 'error',
      error: { type: 'codex_error', message: 'provider unavailable' },
    },
  ])
  const created = data.map((message: { time: { created: number } }) => message.time.created)
  expect(created).toEqual([...created].sort((a, b) => a - b))
  const latest = await (await request(`${path}/messages`)).json()
  expect(latest.data[0]).toMatchObject({
    id: '1',
    type: 'assistant',
    finish: 'error',
    error: { type: 'codex_error', message: 'provider unavailable' },
  })
})

it('marks an existing assistant message on a failed turn without adding a duplicate', () => {
  const turn: CodexTurn = {
    id: 'turn-1',
    status: 'failed',
    startedAt: 10,
    completedAt: 12,
    error: { message: 'provider unavailable' },
    items: [
      {
        type: 'userMessage',
        id: 'user-1',
        content: [{ type: 'text', text: 'Hello', text_elements: [] }],
      },
      { type: 'agentMessage', id: 'reply-1', text: 'Partial reply' },
    ],
  }
  const messages = turnMessages(
    turn,
    { id: 'test-model', providerID: 'codex' },
    0,
    new PromptProvenance()
  )
  expect(messages).toMatchObject([
    { id: 'user-1', type: 'user', text: 'Hello' },
    {
      id: 'turn-1',
      type: 'assistant',
      content: [{ type: 'text', text: 'Partial reply' }],
      finish: 'error',
      error: { type: 'codex_error', message: 'provider unavailable' },
    },
  ])
  expect(messages.filter(({ type }) => type === 'assistant')).toHaveLength(1)
})

it('lists a guide explicitly linked by Codex and opens it as an artifact', async () => {
  const events = await observe()
  const guide = join(scratch, 'Codex setup guide.md')
  writeFileSync(guide, '# Codex setup guide')
  utimesSync(guide, 1, 1)
  await request('/threads', 'POST', { location: { directory: scratch } })
  const thread = '/threads/test-thread'
  await request(`${thread}/prompt`, 'POST', { text: `fixture guide: ${guide}` })
  await expect.poll(() => runtime.permissions().length).toBe(1)
  const permission = runtime.permissions()[0]
  await request(`${thread}/permissions/${permission.id}/reply`, 'POST', { decision: 'once' })
  await expect.poll(() => events.some(({ type }) => type === 'thread.idle')).toBe(true)
  const {
    data: [artifact],
  } = await (await request(`${thread}/artifacts`)).json()
  expect(artifact).toMatchObject({ path: guide, mime: 'text/markdown' })
  expect(await (await request(`${thread}/artifacts/${artifact.id}`)).json()).toMatchObject({
    data: { encoding: 'utf8', content: '# Codex setup guide' },
  })
})

it('accepts an inline image that has no separate MIME type', async () => {
  await request('/threads', 'POST', { location: { directory: process.cwd() } })
  const path = '/threads/test-thread/prompt'
  const image = { uri: 'data:image/png;base64,AAAA', name: 'shot.png' }
  expect((await request(path, 'POST', { text: 'Look', files: [image] })).status).toBe(200)

  const archive = { uri: 'data:application/zip;base64,UEsAAA==', name: 'a.zip' }
  expect((await request(path, 'POST', { text: 'Look', files: [archive] })).status).toBe(400)
})

it('approves for the session on an always reply', async () => {
  const events = await observe()
  await request('/threads', 'POST', { location: { directory: process.cwd() } })
  const path = '/threads/test-thread'
  await request(`${path}/prompt`, 'POST', { text: 'first' })
  await expect.poll(() => runtime.permissions().length).toBe(1)
  const approval = runtime.permissions()[0]
  expect(
    await request(`${path}/permissions/${approval.id}/reply`, 'POST', { decision: 'always' })
  ).toHaveProperty('status', 204)
  await expect.poll(() => events.some(({ type }) => type === 'thread.idle')).toBe(true)
  // The fake app server echoes the native decision it received.
  expect(
    events.filter(({ type }) => type === 'thread.text.delta').map(({ data }) => data.delta)
  ).toEqual(['acceptForSession'])
})
