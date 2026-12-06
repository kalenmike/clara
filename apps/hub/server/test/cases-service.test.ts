import { afterEach, describe, expect, it } from 'vitest'
import { caseIDFor } from '../src/cases/store.ts'
import {
  createCasesHarness,
  modeSelectedEvent,
  threadCreatedEvent,
  threadEvent,
  type CasesHarness,
} from './support/cases-harness.ts'

const open: CasesHarness[] = []

function setup(options: Parameters<typeof createCasesHarness>[0] = {}): CasesHarness {
  const context = createCasesHarness(options)
  open.push(context)
  context.service.start()
  return context
}

afterEach(() => {
  for (const context of open.splice(0)) context.close()
})

const model = { id: 'model-a', providerID: 'provider-a' }

async function createPrimary(
  context: CasesHarness,
  id = 'thread-1',
  options: { title?: string; model?: boolean; mode?: 'plan' | 'act' | 'custom' } = {}
): Promise<string> {
  const thread = context.fake.addThread(id, {
    ...(options.title ? { title: options.title } : {}),
    ...(options.model === false ? {} : { model }),
    ...(options.mode
      ? { mode: { kind: options.mode, label: options.mode, planAvailable: true } }
      : {}),
  })
  context.events.emit(context.harnessID, threadCreatedEvent(context, thread))
  await context.service.flush()
  return caseIDFor(context.harnessID, id)
}

async function activate(context: CasesHarness, id = 'thread-1'): Promise<string> {
  const caseID = await createPrimary(context, id)
  context.fake.addUser(id, 'Ship the feature')
  context.events.emit(context.harnessID, threadEvent('thread.idle', id))
  await context.service.flush()
  return caseID
}

describe('Case drafts and activation', () => {
  it('creates a draft, updates the title, and activates at the user-turn threshold', async () => {
    const context = setup({ cases: { userTurnThreshold: 3 } })
    const caseID = await createPrimary(context, 'thread-1')

    let detail = context.service.get(caseID)
    expect(detail?.case).toMatchObject({
      status: 'draft',
      stage: 'created',
      title: 'Untitled case',
    })
    expect(detail?.threads).toMatchObject([{ role: 'root', threadID: 'thread-1' }])

    context.events.emit(
      context.harnessID,
      threadEvent('thread.renamed', 'thread-1', { title: 'Build auth' })
    )
    await context.service.flush()
    expect(context.service.get(caseID)?.case.title).toBe('Build auth')

    context.fake.addUser('thread-1', 'first')
    context.fake.addUser('thread-1', 'second')
    context.events.emit(context.harnessID, threadEvent('thread.idle', 'thread-1'))
    await context.service.flush()
    expect(context.service.get(caseID)?.case.status).toBe('draft')

    context.fake.addUser('thread-1', 'third')
    context.events.emit(context.harnessID, threadEvent('thread.idle', 'thread-1'))
    await context.service.flush()

    detail = context.service.get(caseID)
    expect(detail?.case.status).toBe('active')
    expect(detail?.case.stage).toBe('tracking')
    expect(detail?.revisions.map((revision) => revision.kind)).toEqual(['intent'])
  })

  it('activates on Plan to Act even below the turn threshold', async () => {
    const context = setup({ cases: { userTurnThreshold: 10 } })
    const caseID = await createPrimary(context, 'thread-1', { mode: 'plan' })
    expect(context.service.get(caseID)?.case.status).toBe('draft')

    context.events.emit(context.harnessID, modeSelectedEvent('thread-1', 'act'))
    await context.service.flush()

    expect(context.service.get(caseID)?.case.status).toBe('active')
  })

  it('does not promote an already-act thread on another act selection', async () => {
    const context = setup({ cases: { userTurnThreshold: 10 } })
    const caseID = await createPrimary(context, 'thread-1', { mode: 'act' })

    context.events.emit(context.harnessID, modeSelectedEvent('thread-1', 'act'))
    await context.service.flush()

    expect(context.service.get(caseID)?.case.status).toBe('draft')
  })

  it('skips a fork even when the event carries no parent', async () => {
    const context = setup({ cases: { userTurnThreshold: 1 } })
    const fork = context.fake.addThread('fork-1', {
      model,
      fork: { threadID: 'thread-1', boundary: { type: 'before', messageID: 'm1' } },
    })
    context.events.emit(context.harnessID, threadCreatedEvent(context, fork))
    await context.service.flush()

    expect(context.service.get(caseIDFor(context.harnessID, 'fork-1'))).toBeUndefined()
  })

  it('does not create Cases while the feature is disabled', async () => {
    const context = setup({ cases: { enabled: false } })
    const thread = context.fake.addThread('thread-1', { model })
    context.events.emit(context.harnessID, threadCreatedEvent(context, thread))
    await context.service.flush()

    expect(context.service.get(caseIDFor(context.harnessID, 'thread-1'))).toBeUndefined()
  })

  it('starts tracking when the feature is enabled without a service restart', async () => {
    const context = setup({ cases: { enabled: false } })
    context.settings.updateCases({ enabled: true })

    const thread = context.fake.addThread('thread-1', { model })
    context.events.emit(context.harnessID, threadCreatedEvent(context, thread))
    await context.service.flush()

    expect(context.service.get(caseIDFor(context.harnessID, 'thread-1'))?.case.status).toBe('draft')
  })

  it('does no Case work while the hub access gate is closed', async () => {
    const context = setup({ cases: { enabled: true }, canAccess: () => false })
    const thread = context.fake.addThread('thread-1', { model })
    context.events.emit(context.harnessID, threadCreatedEvent(context, thread))
    await context.service.flush()

    expect(context.service.get(caseIDFor(context.harnessID, 'thread-1'))).toBeUndefined()
  })
})

describe('Case deterministic tracking', () => {
  it('updates the primary plan and completion, and rewrites the plan snapshot', async () => {
    const context = setup({ cases: { userTurnThreshold: 1 } })
    const caseID = await createPrimary(context, 'thread-1')
    context.fake.addUser('thread-1', 'Ship it')
    context.fake.addTodo('thread-1', [
      { content: 'Ship hub', status: 'completed' },
      { content: 'Ship web', status: 'pending' },
      { content: 'Dropped', status: 'cancelled' },
    ])
    context.events.emit(context.harnessID, threadEvent('thread.idle', 'thread-1'))
    await context.service.flush()

    let detail = context.service.get(caseID)
    expect(detail?.case.completion).toEqual({ completed: 1, total: 2, rate: 0.5 })
    expect(detail?.threads.find((thread) => thread.role === 'root')?.todos).toEqual([
      { content: 'Ship hub', status: 'completed' },
      { content: 'Ship web', status: 'pending' },
      { content: 'Dropped', status: 'cancelled' },
    ])

    context.fake.addTodo('thread-1', [
      { content: 'Ship hub', status: 'completed' },
      { content: 'Ship web', status: 'completed' },
    ])
    context.events.emit(context.harnessID, threadEvent('thread.idle', 'thread-1'))
    await context.service.flush()

    detail = context.service.get(caseID)
    expect(detail?.case.completion).toEqual({ completed: 2, total: 2, rate: 1 })
    expect(detail?.revisions.some((revision) => revision.kind === 'current')).toBe(true)
  })

  it('links a subthread with its own plan and keeps Case status on subthread archive', async () => {
    const context = setup({ cases: { userTurnThreshold: 1 } })
    const caseID = await activate(context, 'thread-1')

    const child = context.fake.addThread('child-1', { parentID: 'thread-1', title: 'Child run' })
    context.fake.addTodo('child-1', [
      { content: 'Child step', status: 'completed' },
      { content: 'Child next', status: 'pending' },
    ])
    context.events.emit(context.harnessID, threadCreatedEvent(context, child))
    context.events.emit(context.harnessID, threadEvent('thread.idle', 'child-1'))
    await context.service.flush()

    let detail = context.service.get(caseID)
    const link = detail?.threads.find((thread) => thread.threadID === 'child-1')
    expect(link).toMatchObject({
      role: 'subthread',
      completion: { completed: 1, total: 2, rate: 0.5 },
    })
    expect(detail?.case.subthreadCount).toBe(1)

    context.events.emit(context.harnessID, threadEvent('thread.archived', 'child-1'))
    await context.service.flush()

    detail = context.service.get(caseID)
    expect(detail?.case.status).toBe('active')
    expect(detail?.threads.find((thread) => thread.threadID === 'child-1')?.archived).toBe(true)
  })

  it('follows the primary archive, reopen, and delete authority', async () => {
    const context = setup({ cases: { userTurnThreshold: 1 } })
    const caseID = await activate(context, 'thread-1')
    context.fake.addThread('child-1', { parentID: 'thread-1' })
    const child = context.fake.threads.get('child-1')!
    context.events.emit(context.harnessID, threadCreatedEvent(context, child))
    await context.service.flush()

    context.events.emit(context.harnessID, threadEvent('thread.archived', 'thread-1'))
    await context.service.flush()
    expect(context.service.get(caseID)?.case.status).toBe('closed')
    expect(
      context.service.get(caseID)?.threads.find((thread) => thread.threadID === 'child-1')?.archived
    ).toBe(true)

    context.events.emit(context.harnessID, threadEvent('thread.unarchived', 'thread-1'))
    await context.service.flush()
    expect(context.service.get(caseID)?.case.status).toBe('active')
    expect(
      context.service.get(caseID)?.threads.find((thread) => thread.threadID === 'child-1')?.archived
    ).toBe(false)

    context.fake.threads.delete('thread-1')
    context.events.emit(context.harnessID, threadEvent('thread.deleted', 'thread-1'))
    await context.service.flush()

    expect(context.service.get(caseID)).toBeUndefined()
    expect(context.fake.deleteCalls).toContain('child-1')
  })

  it('keeps a draft a draft when it is archived and reopened', async () => {
    const context = setup({ cases: { userTurnThreshold: 5 } })
    const caseID = await createPrimary(context, 'thread-1')
    expect(context.service.get(caseID)?.case.status).toBe('draft')

    context.events.emit(context.harnessID, threadEvent('thread.archived', 'thread-1'))
    await context.service.flush()
    expect(context.service.get(caseID)?.case.status).toBe('closed')

    context.events.emit(context.harnessID, threadEvent('thread.unarchived', 'thread-1'))
    await context.service.flush()
    expect(context.service.get(caseID)?.case).toMatchObject({
      status: 'draft',
      stage: 'created',
    })
  })
})

describe('Case close and delete cascades', () => {
  it('reports a partial close, stays retryable, and only closes when every thread succeeds', async () => {
    const context = setup({ cases: { userTurnThreshold: 1 } })
    const caseID = await activate(context, 'thread-1')
    for (const id of ['child-1', 'child-2']) {
      const thread = context.fake.addThread(id, { parentID: 'thread-1' })
      context.events.emit(context.harnessID, threadCreatedEvent(context, thread))
    }
    await context.service.flush()

    context.fake.failPatch.add('child-1')
    let detail = await context.service.close(caseID)

    expect(detail?.case.status).toBe('active')
    expect(detail?.steps.find((step) => step.step === 'close')?.status).toBe('failed')
    expect(detail?.steps.find((step) => step.step === 'close:harness-a:child-1')?.status).toBe(
      'failed'
    )
    expect(context.fake.patchCalls.filter((call) => call.threadID === 'child-2')).toHaveLength(1)

    context.fake.failPatch.delete('child-1')
    detail = await context.service.retryStep(caseID, 'close')

    expect(detail?.case.status).toBe('closed')
    expect(detail?.steps.find((step) => step.step === 'close')?.status).toBe('succeeded')
    expect(detail?.steps.find((step) => step.step === 'close:harness-a:child-1')?.status).toBe(
      'succeeded'
    )
  })

  it('deletes every linked thread, keeps the Case on a partial delete, then retries', async () => {
    const context = setup({ cases: { userTurnThreshold: 1 } })
    const caseID = await activate(context, 'thread-1')
    for (const id of ['child-1', 'child-2']) {
      const thread = context.fake.addThread(id, { parentID: 'thread-1' })
      context.events.emit(context.harnessID, threadCreatedEvent(context, thread))
    }
    await context.service.flush()

    context.fake.failDelete.add('child-2')
    const partial = await context.service.remove(caseID)

    expect(partial.removed).toBe(false)
    expect(partial.code).toBe('case_partial_failure')
    expect(partial.detail?.steps.find((step) => step.step === 'delete')?.status).toBe('failed')
    expect(context.service.get(caseID)).toBeDefined()

    context.fake.failDelete.delete('child-2')
    const retried = await context.service.remove(caseID)

    expect(retried.removed).toBe(true)
    expect(context.service.get(caseID)).toBeUndefined()
    expect(context.fake.deleteCalls).toEqual(
      expect.arrayContaining(['thread-1', 'child-1', 'child-2'])
    )
  })

  it('treats a missing linked thread as archived during close', async () => {
    const context = setup({ cases: { userTurnThreshold: 1 } })
    const caseID = await activate(context, 'thread-1')
    const child = context.fake.addThread('child-1', { parentID: 'thread-1' })
    context.events.emit(context.harnessID, threadCreatedEvent(context, child))
    await context.service.flush()
    context.fake.threads.delete('child-1')

    const detail = await context.service.close(caseID)

    expect(detail?.case.status).toBe('closed')
    expect(detail?.steps.find((step) => step.step === 'close')?.status).toBe('succeeded')
  })

  it('refuses to retry a delete through retryStep', async () => {
    const context = setup({ cases: { userTurnThreshold: 1 } })
    const caseID = await activate(context, 'thread-1')

    await expect(context.service.retryStep(caseID, 'delete')).rejects.toMatchObject({
      status: 400,
      code: 'delete_not_retryable',
    })
  })

  it('lets the thread route hand a primary delete to the Case service once', async () => {
    const context = setup({ cases: { userTurnThreshold: 1 } })
    const caseID = await activate(context, 'thread-1')
    const child = context.fake.addThread('child-1', { parentID: 'thread-1' })
    context.events.emit(context.harnessID, threadCreatedEvent(context, child))
    await context.service.flush()

    const removal = await context.service.deleteForPrimaryThread(context.harnessID, 'thread-1')

    expect(removal).toMatchObject({ handled: true, removed: true })
    expect(context.service.get(caseID)).toBeUndefined()
    expect(context.fake.deleteCalls).toEqual(expect.arrayContaining(['thread-1', 'child-1']))

    expect(await context.service.deleteForPrimaryThread(context.harnessID, 'not-a-case')).toEqual({
      handled: false,
    })
  })
})
