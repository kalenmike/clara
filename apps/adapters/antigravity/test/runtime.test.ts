import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fixture } from './fixture.ts'

const closers: (() => Promise<void>)[] = []

afterEach(async () => {
  await Promise.all(closers.splice(0).map((close) => close()))
})

function setup(overrides?: Parameters<typeof fixture>[0]) {
  const base = fixture(overrides)
  const start = () => {
    const adapter = base.start()
    closers.push(adapter.close)
    return adapter
  }
  return { ...base, start, ...start() }
}

const textOf = (message: { type: string } | undefined) =>
  message?.type === 'assistant' && 'content' in message
    ? (message.content as { type: string; text?: string }[])
        .filter((part) => part.type === 'text')
        .map((part) => part.text)
        .join('')
    : undefined

describe('Antigravity runtime', () => {
  it('streams a turn and keeps the same message ids after a restart', async () => {
    const { project, events, threads, runtime, idle, types, start } = setup()
    const thread = await threads.create({ location: { directory: project } })
    const item = await runtime.prompt(thread.id, { text: 'hello' })
    await idle()

    expect(types()).toEqual(
      expect.arrayContaining([
        'thread.execution.started',
        'thread.inbox.delivered',
        'thread.step.started',
        'thread.text.delta',
        'thread.text.ended',
        'thread.step.ended',
        'thread.usage.updated',
        'thread.execution.succeeded',
      ])
    )
    const live = (await threads.messages(thread.id, { order: 'asc' })).data
    expect(live.map(({ id, type }) => ({ id, type }))).toEqual([
      { id: item.id, type: 'user' },
      { id: `agy-a-${item.id}`, type: 'assistant' },
    ])
    expect(textOf(live[1])).toBe('echo: hello')
    const step = events.find((event) => event.type === 'thread.step.started')
    expect(step?.data).toMatchObject({ assistantMessageID: live[1]?.id, agent: 'antigravity' })

    const replayed = (await start().threads.messages(thread.id, { order: 'asc' })).data
    expect(replayed.map(({ id, time }) => ({ id, created: time.created }))).toEqual(
      live.map(({ id, time }) => ({ id, created: time.created }))
    )
    expect(textOf(replayed[1])).toBe('echo: hello')
  })

  it('selects the model, level, and mode again after a session load resets them', async () => {
    const { project, threads, runtime, idle, lines, start } = setup()
    const thread = await threads.create({
      location: { directory: project },
      model: { id: 'gemini-helium', providerID: 'antigravity', variant: 'low' },
    })
    await runtime.prompt(thread.id, { text: 'one' })
    await idle()
    const next = start()
    await next.runtime.prompt(thread.id, { text: 'two' })
    await idle(2)
    const expected = { model: 'gemini-helium', thought_level: 'low', mode: 'auto' }
    expect(lines('prompts').map((line) => JSON.parse(line) as unknown)).toEqual([
      { words: 'one', ...expected },
      { words: 'two', ...expected },
    ])
  })

  it('refuses to run a prompt on a model Antigravity does not offer', async () => {
    const { project, threads, runtime, lines } = setup()
    const thread = await threads.create({
      location: { directory: project },
      model: { id: 'gone', providerID: 'antigravity' },
    })
    await expect(runtime.prompt(thread.id, { text: 'hello' })).rejects.toThrow(
      'does not offer gone'
    )
    expect(lines('prompts')).toEqual([])
    expect(runtime.activeThreads()).toEqual({})
  })

  it('asks for permission, remembers always, and gives commands the thread id', async () => {
    const { project, threads, runtime, idle, count } = setup()
    const thread = await threads.create({ location: { directory: project } })
    await runtime.prompt(thread.id, { text: 'run' })
    await vi.waitFor(() => expect(runtime.permissions(project)).toHaveLength(1))
    const [request] = runtime.permissions()
    expect(request).toMatchObject({
      action: 'bash',
      resources: ['printenv CLARA_THREAD_ID'],
      message: 'Print the thread',
      source: { type: 'tool' },
    })
    runtime.replyPermission(thread.id, request?.id ?? '', 'always')
    await idle()

    const reply = (await threads.messages(thread.id, { order: 'asc' })).data[1]
    expect(reply).toMatchObject({
      content: [
        {
          type: 'tool',
          name: 'bash',
          state: { status: 'completed', content: [{ text: thread.id }], metadata: { exit: 0 } },
        },
        { type: 'text' },
      ],
      // Two calls ran; the message describes the last one, the thread both.
      tokens: { input: 100, output: 20, reasoning: 10, cache: { read: 50 } },
    })
    expect((await threads.get(thread.id)).tokens).toMatchObject({ input: 200, reasoning: 20 })

    await runtime.prompt(thread.id, { text: 'run' })
    await idle(2)
    expect(count('permission.asked')).toBe(1)
  })

  it('reports a rejected tool as failed', async () => {
    const { project, threads, runtime, idle } = setup()
    const thread = await threads.create({ location: { directory: project } })
    await runtime.prompt(thread.id, { text: 'run' })
    await vi.waitFor(() => expect(runtime.permissions()).toHaveLength(1))
    runtime.replyPermission(thread.id, runtime.permissions()[0]?.id ?? '', 'reject')
    await idle()
    expect((await threads.messages(thread.id, { order: 'asc' })).data[1]).toMatchObject({
      content: [{ state: { status: 'error', error: { message: 'Denied' } } }, { type: 'text' }],
    })
  })

  it('answers a question with an option or with free text', async () => {
    const { project, threads, runtime, idle } = setup()
    const thread = await threads.create({ location: { directory: project } })
    for (const [answer, content] of [
      ['2', { q1: '2' }],
      ['water', { q1_other: 'water' }],
    ] as const) {
      await runtime.prompt(thread.id, { text: 'ask' })
      await vi.waitFor(() => expect(runtime.forms(thread.id)).toHaveLength(1))
      const [form] = runtime.forms(thread.id)
      expect(form?.fields).toEqual([
        {
          key: 'q1',
          title: 'tea or coffee?',
          type: 'string',
          options: [
            { value: '1', label: 'tea' },
            { value: '2', label: 'coffee' },
          ],
          custom: true,
        },
      ])
      runtime.replyForm(thread.id, form?.id ?? '', { q1: answer })
      await vi.waitFor(() => expect(runtime.activeThreads()).toEqual({}))
      const last = (await threads.messages(thread.id, { limit: 1 })).data[0]
      expect(JSON.parse(textOf(last) ?? '')).toEqual({ action: 'accept', content })
    }
    await idle(2)
  })

  it('steers a running turn and stays busy until the new prompt is answered', async () => {
    const { project, threads, runtime, idle, count } = setup()
    const thread = await threads.create({ location: { directory: project } })
    const first = await runtime.prompt(thread.id, { text: 'wait' })
    const second = await runtime.prompt(thread.id, { text: 'faster' })
    await idle()
    expect(count('thread.execution.started')).toBe(1)
    expect(count('thread.idle')).toBe(1)
    const messages = (await threads.messages(thread.id, { order: 'asc' })).data
    expect(messages.map((message) => message.id)).toEqual([
      first.id,
      second.id,
      `agy-a-${second.id}`,
    ])
  })

  it('runs queued prompts after the turn and lets one be cancelled', async () => {
    const { project, threads, runtime, idle, lines, types } = setup()
    const thread = await threads.create({ location: { directory: project } })
    await runtime.prompt(thread.id, { text: 'wait' })
    const dropped = await runtime.prompt(thread.id, { text: 'dropped', delivery: 'queue' })
    await runtime.prompt(thread.id, { text: 'second', delivery: 'queue' })
    await runtime.prompt(thread.id, { text: 'third', delivery: 'queue' })
    expect(runtime.inbox(thread.id)).toHaveLength(3)
    runtime.cancelInbox(thread.id, dropped.id)
    expect(runtime.interrupt(thread.id)).toEqual({ interrupted: true })
    await idle(3)
    expect(types()).toContain('thread.execution.interrupted')
    expect(lines('prompts').map((line) => (JSON.parse(line) as { words: string }).words)).toEqual([
      'wait',
      'second',
      'third',
    ])
  })

  it('reads a running thread from memory instead of loading it again', async () => {
    const { project, threads, runtime, idle } = setup()
    const thread = await threads.create({ location: { directory: project } })
    await runtime.prompt(thread.id, { text: 'wait' })
    expect((await threads.messages(thread.id, {})).data).toHaveLength(1)
    expect(runtime.activeThreads()).toEqual({ [thread.id]: { type: 'running' } })
    await expect(threads.fork(thread.id)).rejects.toThrow('Interrupt the run')
    runtime.interrupt(thread.id)
    await idle()
  })

  it('reports a running forked child thread in the active map', async () => {
    const { project, threads, runtime, idle } = setup()
    const parent = await threads.create({ location: { directory: project }, title: 'Work' })
    await runtime.prompt(parent.id, { text: 'one' })
    await idle()
    const child = await threads.fork(parent.id)
    expect(child.parentID).toBe(parent.id)

    await runtime.prompt(child.id, { text: 'wait' })
    expect(runtime.activeThreads()).toEqual({ [child.id]: { type: 'running' } })
    runtime.interrupt(child.id)
    await idle(2)
    expect(runtime.activeThreads()).toEqual({})
  })

  it('reports a failed prompt and a process that exits', async () => {
    const { project, events, threads, runtime, idle } = setup()
    const thread = await threads.create({ location: { directory: project } })
    await runtime.prompt(thread.id, { text: 'fail' })
    await idle()
    await runtime.prompt(thread.id, { text: 'crash' })
    await idle(2)
    const failures = events.flatMap((event) =>
      event.type === 'thread.execution.failed' ? [event.data.error.message] : []
    )
    expect(failures).toEqual([
      'Quota exceeded',
      expect.stringContaining('exited with code 3') as string,
    ])
    await runtime.prompt(thread.id, { text: 'hello' })
    await idle(3)
  })

  it('compacts without adding the command to the conversation', async () => {
    const { project, threads, runtime, idle, types, start } = setup()
    const thread = await threads.create({ location: { directory: project } })
    await runtime.prompt(thread.id, { text: 'hello' })
    await idle()
    await runtime.compact(thread.id, {})
    await idle(2)
    expect(types()).toContain('thread.compaction.ended')
    expect((await threads.messages(thread.id, { limit: 1 })).data[0]).toMatchObject({
      type: 'compaction',
      summary: 'Summary of the work',
    })
    const live = (await threads.messages(thread.id, {})).data
    const replayed = (await start().threads.messages(thread.id, {})).data
    expect(replayed.map(({ id, type }) => ({ id, type }))).toEqual(
      live.map(({ id, type }) => ({ id, type }))
    )
  })

  it('follows an agent that wakes itself after its prompt was answered', async () => {
    const { project, threads, runtime, idle, count } = setup()
    const thread = await threads.create({ location: { directory: project } })
    await runtime.prompt(thread.id, { text: 'wake' })
    await idle()
    await vi.waitFor(() => expect(count('thread.execution.started')).toBe(2))
    await idle(2)
    const messages = (await threads.messages(thread.id, { order: 'asc' })).data
    expect(messages).toHaveLength(2)
    expect(textOf(messages[1])).toBe('echo: wake and woke')
  }, 15_000)

  it('matches plan-mode prompts and forks at a finished reply', async () => {
    const { project, threads, runtime, idle, start } = setup()
    const thread = await threads.create({ location: { directory: project }, title: 'Work' })
    await runtime.setMode(thread.id, { mode: 'plan' })
    const first = await runtime.prompt(thread.id, { text: 'one' })
    await idle()
    const second = await runtime.prompt(thread.id, { text: 'two' })
    await idle(2)

    const next = start()
    const messages = (await next.threads.messages(thread.id, { order: 'asc' })).data
    expect(messages.map((message) => message.id)).toEqual([
      first.id,
      `agy-a-${first.id}`,
      second.id,
      `agy-a-${second.id}`,
    ])
    expect(messages[0]).toMatchObject({ text: 'one' })

    const forked = await next.threads.fork(thread.id, second.id)
    expect(forked).toMatchObject({
      parentID: thread.id,
      title: 'Work (fork)',
      mode: { kind: 'plan' },
    })
    expect((await next.threads.messages(forked.id, { order: 'asc' })).data).toHaveLength(2)
    await expect(next.threads.fork(thread.id, `agy-a-${second.id}`)).rejects.toThrow(
      'Fork from a reply'
    )
    await expect(next.threads.fork(thread.id, first.id)).rejects.toThrow('Fork from a reply')
  })

  it('creates and forks sessions with only the thread directory as a workspace', async () => {
    const { root, project, threads, runtime, catalog, idle } = setup()
    await catalog.models(project)
    const thread = await threads.create({ location: { directory: project } })
    await runtime.prompt(thread.id, { text: 'hello' })
    await idle()
    await threads.fork(thread.id)
    const sessions = Object.values(
      JSON.parse(readFileSync(join(root, 'sessions.json'), 'utf8')) as Record<
        string,
        { workspaces: string[] }
      >
    )
    expect(sessions).toHaveLength(3)
    for (const { workspaces } of sessions) expect(new Set(workspaces)).toEqual(new Set([project]))
  })

  it('stops listing a deleted conversation', async () => {
    const { project, threads, runtime, idle } = setup()
    const thread = await threads.create({ location: { directory: project } })
    await runtime.prompt(thread.id, { text: 'hello' })
    await idle()
    expect((await threads.list({})).data).toHaveLength(1)
    await threads.remove(thread.id)
    expect((await threads.list({})).data).toEqual([])
  })

  it('stores hashes of prompts, never their text', async () => {
    const { project, threads, runtime, idle, statePath } = setup()
    const thread = await threads.create({ location: { directory: project } })
    await runtime.prompt(thread.id, { text: 'a private sentence' })
    await idle()
    expect(readFileSync(statePath, 'utf8')).not.toContain('private')
  })
})
