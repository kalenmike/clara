import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ClaraEvent } from '@clara/api-contract'
import type { PiConfig } from '../src/config.ts'
import { EventBus } from '@clara/adapter-runtime'
import { SessionIndex } from '../src/pi/indexer.ts'
import { PromptMap } from '../src/prompt-map.ts'
import { PiRuntime } from '../src/runtime.ts'
import { ThreadService } from '../src/threads.ts'

const fake = fileURLToPath(new URL('./fake-pi.mjs', import.meta.url))
const originalEnv = { ...process.env }

afterEach(() => {
  for (const key of ['FAKE_PI_UI', 'FAKE_PI_ERROR', 'FAKE_PI_LINK', 'FAKE_PI_PROMPT_LOG'])
    delete process.env[key]
  Object.assign(process.env, originalEnv)
})

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'clara-pi-runtime-'))
  const project = join(root, 'project')
  mkdirSync(project)
  const config: PiConfig = {
    piPath: fake,
    agentDir: join(root, 'agent'),
    sessionDir: join(root, 'sessions'),
    idleTimeoutMinutes: 1,
    maxProcesses: 2,
  }
  const events: ClaraEvent[] = []
  const bus = new EventBus()
  bus.subscribe((event) => events.push(event))
  const index = new SessionIndex(() => [join(root, 'sessions')])
  const threads = new ThreadService(
    config,
    index,
    new PromptMap(join(root, 'prompt-ids.json')),
    '0.1.0',
    (event) => bus.publish(event)
  )
  const runtime = new PiRuntime(config, fake, threads, bus)
  return { root, project, events, threads, runtime }
}

function idle(events: ClaraEvent[], threadID: string, timeoutMs = 5_000): Promise<void> {
  const existing = events.find(
    (event) => event.type === 'thread.idle' && event.data.threadID === threadID
  )
  if (existing) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const started = Date.now()
    const timer = setInterval(() => {
      const found = events.find(
        (event) => event.type === 'thread.idle' && event.data.threadID === threadID
      )
      if (found) {
        clearInterval(timer)
        resolve()
      } else if (Date.now() - started > timeoutMs) {
        clearInterval(timer)
        reject(new Error('timed out waiting for thread.idle'))
      }
    }, 20)
  })
}

describe('Pi runtime', () => {
  it('reports the worktree a command links to the thread', async () => {
    const { root, project, events, threads, runtime } = fixture()
    const worktree = join(realpathSync(root), 'fix')
    const git = (...args: string[]) => execFileSync('git', args, { cwd: project, stdio: 'pipe' })
    git('init', '-b', 'main')
    git('-c', 'user.name=T', '-c', 'user.email=t@e.co', 'commit', '--allow-empty', '-m', 'x')
    git('worktree', 'add', '-b', 'task/fix', worktree)
    process.env.FAKE_PI_LINK = join(project, '.git', 'worktrees', 'fix', 'clara-thread')
    const thread = await threads.create({ location: { directory: project } })
    await runtime.prompt(thread.id, { text: 'hello' })
    await idle(events, thread.id)

    const changes = events.filter((event) => event.type === 'thread.worktree.changed')
    expect(changes.map((event) => event.data)).toEqual([
      { threadID: thread.id, worktree: { directory: worktree } },
    ])
    expect((await threads.get(thread.id)).worktree).toEqual({ directory: worktree })
    await runtime.close()
  })

  it('streams a turn and reuses the inbox id in history', async () => {
    const { project, events, threads, runtime } = fixture()
    const thread = await threads.create({ location: { directory: project }, title: 'Run' })
    const item = await runtime.prompt(thread.id, { text: 'hello' })
    await idle(events, thread.id)

    const types = events.map((event) => event.type)
    expect(types).toContain('thread.execution.started')
    expect(types).toContain('thread.step.started')
    expect(types).toContain('thread.reasoning.delta')
    expect(types).toContain('thread.text.delta')
    expect(types).toContain('thread.step.ended')
    expect(types).toContain('thread.execution.succeeded')
    expect(types).toContain('thread.idle')
    // Usage is read from the session file after the turn goes idle.
    await vi.waitFor(
      () => expect(events.map((event) => event.type)).toContain('thread.usage.updated'),
      { timeout: 5_000 }
    )

    const step = events.find((event) => event.type === 'thread.step.started')
    if (step?.type !== 'thread.step.started') throw new Error('no step')
    expect(step.data.assistantMessageID).toMatch(/^pi-a-\d+$/)

    const messages = await threads.messages(thread.id, { order: 'asc' })
    expect(messages.data).toHaveLength(2)
    expect(messages.data[0]).toMatchObject({ id: item.id, type: 'user', text: 'hello' })
    expect(messages.data[1]).toMatchObject({ type: 'assistant', agent: 'pi' })
    expect(messages.data[1]?.id).toBe(step.data.assistantMessageID)

    await runtime.close()
  })

  it('sends pasted images to Pi as images', async () => {
    const { root, project, events, threads, runtime } = fixture()
    process.env.FAKE_PI_PROMPT_LOG = join(root, 'prompt.json')
    const thread = await threads.create({ location: { directory: project } })
    const text = Buffer.from('notes').toString('base64')
    await runtime.prompt(thread.id, {
      text: 'look',
      files: [
        { uri: 'data:image/png;base64,AAAA', name: 'shot.png' },
        { uri: `data:text/plain;base64,${text}`, name: 'a.txt' },
      ],
    })
    await idle(events, thread.id)

    expect(JSON.parse(readFileSync(join(root, 'prompt.json'), 'utf8'))).toMatchObject({
      message: 'look\n\n<file name="a.txt">\nnotes\n</file>',
      images: [{ type: 'image', data: 'AAAA', mimeType: 'image/png' }],
    })
    await runtime.close()
  })

  it('rejects an unreadable attachment without leaving the thread busy', async () => {
    const { project, events, threads, runtime } = fixture()
    const thread = await threads.create({ location: { directory: project } })
    await expect(
      runtime.prompt(thread.id, {
        text: 'look',
        files: [{ uri: 'data:application/zip;base64,UEsAAA==', name: 'a.zip' }],
      })
    ).rejects.toThrow(/cannot read a\.zip/)
    await runtime.prompt(thread.id, { text: 'hello' })
    await idle(events, thread.id)
    await runtime.close()
  })

  it('forks a thread before a message', async () => {
    const { project, events, threads, runtime } = fixture()
    const thread = await threads.create({ location: { directory: project }, title: 'Fork me' })
    await runtime.prompt(thread.id, { text: 'first' })
    await idle(events, thread.id)
    const messages = await threads.messages(thread.id, { order: 'asc' })
    const assistantID = messages.data.find((message) => message.type === 'assistant')?.id
    if (!assistantID) throw new Error('no assistant message')

    const forked = await runtime.fork(thread.id, assistantID)
    expect(forked.id).not.toBe(thread.id)
    expect(forked.parentID).toBe(thread.id)
    expect(forked.title).toBe('Fork me (fork)')

    const forkedMessages = await threads.messages(forked.id, { order: 'asc' })
    expect(forkedMessages.data.map((message) => message.type)).toEqual(['user'])
    expect(forkedMessages.data[0]).toMatchObject({ text: 'first' })
    await runtime.close()
  })

  it('reports a running forked child thread in the active map', async () => {
    const { project, events, threads, runtime } = fixture()
    const parent = await threads.create({ location: { directory: project } })
    await runtime.prompt(parent.id, { text: 'first' })
    await idle(events, parent.id)
    const messages = await threads.messages(parent.id, { order: 'asc' })
    const assistantID = messages.data.find((message) => message.type === 'assistant')?.id
    if (!assistantID) throw new Error('no assistant message')
    const child = await runtime.fork(parent.id, assistantID)
    expect(child.parentID).toBe(parent.id)

    process.env.FAKE_PI_UI = 'confirm'
    await runtime.prompt(child.id, { text: 'child work' })
    await vi.waitFor(
      () => {
        expect(runtime.permissions()).toEqual([
          expect.objectContaining({ threadID: child.id, action: 'extension' }),
        ])
      },
      { timeout: 5_000 }
    )
    expect(runtime.activeThreads()).toEqual({ [child.id]: { type: 'running' } })
    const [pending] = runtime.permissions()
    if (!pending) throw new Error('no pending permission')
    await runtime.replyPermission(child.id, pending.id, 'reject')
    await idle(events, child.id)
    expect(runtime.activeThreads()).toEqual({})
    await runtime.close()
  })

  it('runs a manual compaction without blocking the request', async () => {
    const { project, events, threads, runtime } = fixture()
    const thread = await threads.create({ location: { directory: project } })
    const item = await runtime.compact(thread.id, {})
    expect(item).toMatchObject({ type: 'compaction', threadID: thread.id })
    await idle(events, thread.id)
    expect(events.map((event) => event.type)).toContain('thread.compaction.started')
    expect(events.map((event) => event.type)).toContain('thread.compaction.ended')
    await runtime.close()
  })

  it('maps an extension confirm dialog to a permission request', async () => {
    process.env.FAKE_PI_UI = 'confirm'
    const { project, events, threads, runtime } = fixture()
    const thread = await threads.create({ location: { directory: project } })
    await runtime.prompt(thread.id, { text: 'run it' })

    const started = Date.now()
    while (runtime.permissions().length === 0 && Date.now() - started < 5_000) {
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    const pending = runtime.permissions()[0]
    expect(pending).toMatchObject({ threadID: thread.id, action: 'extension' })
    if (!pending) throw new Error('no pending permission')
    await runtime.replyPermission(thread.id, pending.id, 'once')
    await idle(events, thread.id)
    expect(events.map((event) => event.type)).toContain('permission.replied')
    await runtime.close()
  })

  it('skips a repeated confirm dialog after an always reply', async () => {
    process.env.FAKE_PI_UI = 'confirm'
    const { project, events, threads, runtime } = fixture()
    const thread = await threads.create({ location: { directory: project } })
    await runtime.prompt(thread.id, { text: 'run it' })

    const started = Date.now()
    while (runtime.permissions().length === 0 && Date.now() - started < 5_000) {
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    const pending = runtime.permissions()[0]
    if (!pending) throw new Error('no pending permission')
    await runtime.replyPermission(thread.id, pending.id, 'always')
    await idle(events, thread.id)

    events.length = 0
    await runtime.prompt(thread.id, { text: 'run it again' })
    await idle(events, thread.id)
    expect(events.map((event) => event.type)).not.toContain('permission.asked')
    expect(runtime.permissions()).toEqual([])
    await runtime.close()
  })

  it('reports a failed run when Pi ends the turn with an error', async () => {
    process.env.FAKE_PI_ERROR = '1'
    const { project, events, threads, runtime } = fixture()
    const thread = await threads.create({ location: { directory: project } })
    await runtime.prompt(thread.id, { text: 'fail' })
    await idle(events, thread.id)
    expect(events.map((event) => event.type)).toContain('thread.execution.failed')
    await runtime.close()
  })
})
