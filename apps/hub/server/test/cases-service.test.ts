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

/** Case views expose the hub-owned public ID, not the adapter thread ID. */
function publicThreadID(context: CasesHarness, threadID: string): string {
  const publicID = context.metadata.publicIdForThread(context.harnessID, threadID)
  if (!publicID) throw new Error(`Thread ${threadID} has no public ID`)
  return publicID
}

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
    expect(detail?.threads).toMatchObject([
      { role: 'root', threadID: publicThreadID(context, 'thread-1') },
    ])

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
    expect(detail?.case.summary).toBe(
      'The conversation is in progress; no plan has been confirmed yet.'
    )
    expect(detail?.revisions.map((revision) => revision.kind)).toEqual(['intent'])
  })

  it('activates on Plan to Act even below the turn threshold', async () => {
    const context = setup({ cases: { userTurnThreshold: 10 } })
    const caseID = await createPrimary(context, 'thread-1', { mode: 'plan' })
    expect(context.service.get(caseID)?.case.status).toBe('draft')

    context.events.emit(context.harnessID, modeSelectedEvent('thread-1', 'act'))
    await context.service.flush()

    expect(context.service.get(caseID)?.case.status).toBe('active')
    expect(context.service.get(caseID)?.case.summary).toBe(
      'Started from a confirmed plan. Work is beginning.'
    )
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

  it('cleans hub-local hidden threads even while Cases are disabled', async () => {
    const context = setup({ cases: { enabled: false } })
    context.fake.addThread('hub-orphan')
    context.metadata.setAutomation(context.harnessID, 'hub-orphan', true, {
      caseID: 'orphan-case',
      revisionKind: 'current',
    })
    context.fake.addThread('hub-orphan-2')
    context.metadata.setAutomation(context.harnessID, 'hub-orphan-2', true, {
      caseID: 'orphan-case-2',
      revisionKind: 'intent',
    })

    context.service.stop()
    context.service.start()
    await context.service.flush()

    expect(context.fake.threads.has('hub-orphan')).toBe(false)
    expect(context.fake.threads.has('hub-orphan-2')).toBe(false)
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
    expect(detail?.case.summary).toBe('Work is underway; a plan is already in place.')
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
    const childID = publicThreadID(context, 'child-1')
    const link = detail?.threads.find((thread) => thread.threadID === childID)
    expect(link).toMatchObject({
      role: 'subthread',
      completion: { completed: 1, total: 2, rate: 0.5 },
    })
    expect(detail?.case.subthreadCount).toBe(1)

    context.events.emit(context.harnessID, threadEvent('thread.archived', 'child-1'))
    await context.service.flush()

    detail = context.service.get(caseID)
    expect(detail?.case.status).toBe('active')
    expect(detail?.threads.find((thread) => thread.threadID === childID)?.archived).toBe(true)
  })

  it('follows the primary archive, reopen, and delete authority', async () => {
    const context = setup({ cases: { userTurnThreshold: 1 } })
    const caseID = await activate(context, 'thread-1')
    context.fake.addThread('child-1', { parentID: 'thread-1' })
    const child = context.fake.threads.get('child-1')!
    context.events.emit(context.harnessID, threadCreatedEvent(context, child))
    await context.service.flush()
    const childID = publicThreadID(context, 'child-1')

    context.events.emit(context.harnessID, threadEvent('thread.archived', 'thread-1'))
    await context.service.flush()
    expect(context.service.get(caseID)?.case.status).toBe('closed')
    expect(
      context.service.get(caseID)?.threads.find((thread) => thread.threadID === childID)?.archived
    ).toBe(true)

    context.events.emit(context.harnessID, threadEvent('thread.unarchived', 'thread-1'))
    await context.service.flush()
    expect(context.service.get(caseID)?.case.status).toBe('active')
    expect(
      context.service.get(caseID)?.threads.find((thread) => thread.threadID === childID)?.archived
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

  it('restores a draft after a restart using the persisted pre-close status', async () => {
    const context = setup({ cases: { userTurnThreshold: 5 } })
    const caseID = await createPrimary(context, 'thread-1')

    context.events.emit(context.harnessID, threadEvent('thread.archived', 'thread-1'))
    await context.service.flush()
    expect(context.service.get(caseID)?.case.status).toBe('closed')

    context.restart()
    context.events.emit(context.harnessID, threadEvent('thread.unarchived', 'thread-1'))
    await context.service.flush()

    expect(context.service.get(caseID)?.case).toMatchObject({
      status: 'draft',
      stage: 'created',
    })
  })

  it('promotes Plan to Act after a restart using the persisted mode', async () => {
    const context = setup({ cases: { userTurnThreshold: 10 } })
    const caseID = await createPrimary(context, 'thread-1', { mode: 'plan' })
    expect(context.metadata.mode(context.harnessID, 'thread-1')).toBe('plan')

    context.restart()
    // The harness already reports act when the event arrives; only the hub's
    // persisted previous mode can prove this was a Plan→Act transition.
    const thread = context.fake.threads.get('thread-1')!
    thread.mode = { kind: 'act', label: 'Act', planAvailable: true }

    context.events.emit(context.harnessID, modeSelectedEvent('thread-1', 'act'))
    await context.service.flush()

    expect(context.service.get(caseID)?.case.status).toBe('active')
  })

  it('does not promote or summarize while Cases are disabled', async () => {
    const context = setup({ cases: { userTurnThreshold: 5 } })
    const caseID = await createPrimary(context, 'thread-1', { mode: 'plan' })
    context.settings.updateCases({ enabled: false })

    for (let index = 0; index < 5; index += 1) {
      context.fake.addUser('thread-1', `turn ${index}`)
    }
    context.events.emit(context.harnessID, threadEvent('thread.idle', 'thread-1'))
    context.events.emit(context.harnessID, modeSelectedEvent('thread-1', 'act'))
    await context.service.flush()
    expect(context.service.get(caseID)?.case.status).toBe('draft')

    context.events.emit(context.harnessID, threadEvent('thread.archived', 'thread-1'))
    await context.service.flush()
    expect(context.service.get(caseID)?.case.status).toBe('draft')
    expect(
      context.service.get(caseID)?.threads.find((thread) => thread.role === 'root')?.archived
    ).toBe(true)
    expect(context.fake.createRequests).toHaveLength(0)
  })
})

describe('Manual draft Cases', () => {
  function draft(context: CasesHarness, title = 'Manual case', notes = 'Keep these notes') {
    return context.service.createDraft({
      title,
      notes,
      spaceID: context.spaceID,
      projectID: context.projectID,
    })
  }

  it('creates a draft while Case management is enabled', () => {
    const context = setup()
    const detail = draft(context)

    expect(detail.case).toMatchObject({
      title: 'Manual case',
      status: 'draft',
      stage: 'created',
    })
    expect(detail.case.id).toMatch(/^case_[0-9a-f]{32}$/)
    expect(detail.case.threadID).toBeUndefined()
    expect(detail.case.harnessID).toBeUndefined()
    expect(detail.notes).toBe('Keep these notes')
    expect(detail.threads).toEqual([])
    expect(context.service.list({ status: 'all' })).toMatchObject([
      { id: detail.case.id, title: 'Manual case' },
    ])
  })

  it('refuses to create a draft while Case management is disabled', () => {
    const context = setup({ cases: { enabled: false } })

    expect(() => draft(context)).toThrowError(/Enable Case management/)
    expect(context.service.list({ status: 'all' })).toEqual([])
  })

  it('attaches a primary thread and keeps the manual title and notes', () => {
    const context = setup()
    const detail = draft(context)
    context.fake.addThread('thread-1', { title: 'Real thread' })
    context.metadata.setTitle(context.harnessID, 'thread-1', 'Real thread')

    const attached = context.service.attachThread({
      caseID: detail.case.id,
      harnessID: context.harnessID,
      threadID: 'thread-1',
    })
    const attachedThreadID = publicThreadID(context, 'thread-1')

    expect(attached?.case).toMatchObject({
      id: detail.case.id,
      harnessID: context.harnessID,
      threadID: attachedThreadID,
      title: 'Manual case',
      status: 'draft',
      stage: 'created',
    })
    expect(attached?.notes).toBe('Keep these notes')
    expect(attached?.threads).toMatchObject([
      { role: 'root', threadID: attachedThreadID, title: 'Real thread' },
    ])
  })

  it('keeps one manual Case when the thread.created event arrives after attach', async () => {
    const context = setup()
    const detail = draft(context)
    context.fake.addThread('thread-1', { title: 'Auto title' })

    context.service.attachThread({
      caseID: detail.case.id,
      harnessID: context.harnessID,
      threadID: 'thread-1',
    })
    context.events.emit(
      context.harnessID,
      threadCreatedEvent(context, context.fake.threads.get('thread-1')!)
    )
    await context.service.flush()

    const cases = context.service.list({ status: 'all' })
    expect(cases).toHaveLength(1)
    expect(cases[0]?.id).toBe(detail.case.id)
    expect(context.service.get(caseIDFor(context.harnessID, 'thread-1'))).toBeUndefined()
  })

  it('merges an auto-created Case into the manual Case when attach happens after the event', async () => {
    const context = setup()
    const detail = draft(context)
    const thread = context.fake.addThread('thread-1', { title: 'Auto title' })
    context.events.emit(context.harnessID, threadCreatedEvent(context, thread))
    await context.service.flush()

    const autoID = caseIDFor(context.harnessID, 'thread-1')
    expect(context.service.get(autoID)?.case.id).toBe(autoID)

    const attached = context.service.attachThread({
      caseID: detail.case.id,
      harnessID: context.harnessID,
      threadID: 'thread-1',
    })
    const attachedThreadID = publicThreadID(context, 'thread-1')

    expect(attached?.case).toMatchObject({
      id: detail.case.id,
      title: 'Manual case',
      threadID: attachedThreadID,
    })
    expect(attached?.notes).toBe('Keep these notes')
    expect(context.service.get(autoID)).toBeUndefined()
    const cases = context.service.list({ status: 'all' })
    expect(cases).toHaveLength(1)
    expect(cases[0]?.id).toBe(detail.case.id)
    expect(attached?.threads).toMatchObject([{ role: 'root', threadID: attachedThreadID }])
  })

  it('rejects a closed Case and an already-linked Case', () => {
    const context = setup()
    const first = draft(context)
    context.fake.addThread('thread-1')
    context.service.attachThread({
      caseID: first.case.id,
      harnessID: context.harnessID,
      threadID: 'thread-1',
    })
    context.fake.addThread('thread-2')

    expect(() =>
      context.service.attachThread({
        caseID: first.case.id,
        harnessID: context.harnessID,
        threadID: 'thread-2',
      })
    ).toThrowError(/already linked/)

    const closed = draft(context, 'Closed case')
    context.db.prepare("UPDATE clara_cases SET status = 'closed' WHERE id = ?").run(closed.case.id)
    expect(() =>
      context.service.attachThread({
        caseID: closed.case.id,
        harnessID: context.harnessID,
        threadID: 'thread-2',
      })
    ).toThrowError(/Only a draft Case/)
  })

  it('guards thread-scoped operations on an unlinked Case', async () => {
    const context = setup()
    const detail = draft(context)

    await expect(context.service.refreshPlans(detail.case.id)).rejects.toMatchObject({
      status: 409,
      code: 'case_unlinked',
    })
    await expect(
      context.service.requestPlanUpdate(detail.case.id, 'thread-1')
    ).rejects.toMatchObject({ status: 409, code: 'case_unlinked' })
    await expect(context.service.close(detail.case.id)).rejects.toMatchObject({
      status: 409,
      code: 'case_unlinked',
    })
    await expect(context.service.reopen(detail.case.id)).rejects.toMatchObject({
      status: 409,
      code: 'case_unlinked',
    })
    await expect(
      context.service.retryStep(detail.case.id, 'summary:current')
    ).rejects.toMatchObject({ status: 409, code: 'case_unlinked' })

    expect(context.service.get(detail.case.id)?.notes).toBe('Keep these notes')
  })

  it('deletes an unlinked draft without any harness work', async () => {
    const context = setup()
    const detail = draft(context)

    const result = await context.service.remove(detail.case.id)

    expect(result).toEqual({ removed: true })
    expect(context.service.get(detail.case.id)).toBeUndefined()
    expect(context.fake.deleteCalls).toEqual([])
    expect(context.fake.patchCalls).toEqual([])
  })

  it('validates a Case before the thread route creates a thread', () => {
    const context = setup()
    const detail = draft(context)

    expect(() => context.service.assertAttachable(detail.case.id, context.spaceID)).not.toThrow()

    context.fake.addThread('thread-1')
    context.service.attachThread({
      caseID: detail.case.id,
      harnessID: context.harnessID,
      threadID: 'thread-1',
    })
    expect(() => context.service.assertAttachable(detail.case.id)).toThrowError(/already linked/)

    expect(() => context.service.assertAttachable('case_missing')).toThrowError(/no longer exists/)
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

  it('removes a linked thread when reopen finds it missing', async () => {
    const context = setup({ cases: { userTurnThreshold: 1 } })
    const caseID = await activate(context, 'thread-1')
    const child = context.fake.addThread('child-1', { parentID: 'thread-1' })
    context.events.emit(context.harnessID, threadCreatedEvent(context, child))
    await context.service.flush()

    context.events.emit(context.harnessID, threadEvent('thread.archived', 'thread-1'))
    await context.service.flush()
    context.fake.threads.delete('child-1')

    context.events.emit(context.harnessID, threadEvent('thread.unarchived', 'thread-1'))
    await context.service.flush()

    const detail = context.service.get(caseID)
    expect(detail?.case.status).toBe('active')
    expect(
      detail?.threads.some((thread) => thread.threadID === publicThreadID(context, 'child-1'))
    ).toBe(false)
    expect(detail?.case.subthreadCount).toBe(0)
    expect(detail?.steps.find((step) => step.step === 'reopen:harness-a:child-1')?.status).toBe(
      'succeeded'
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

  it('refuses summary retries while harness access is disabled', async () => {
    let allowed = true
    const context = setup({
      cases: { userTurnThreshold: 1 },
      canAccess: () => allowed,
    })
    const caseID = await activate(context, 'thread-1')
    allowed = false

    await expect(context.service.retryStep(caseID, 'summary:current')).rejects.toMatchObject({
      status: 403,
      code: 'disabled',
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

describe('Case home', () => {
  it('keeps the new Space when the project moves during a refresh', async () => {
    const context = setup({ cases: { userTurnThreshold: 1 } })
    const caseID = await createPrimary(context, 'thread-1')
    const target = context.spaces.create({ name: 'Target' })
    const existing = context.spaces.addProject(target.id, {
      harnessID: context.harnessID,
      directory: '/repo/demo',
    }).projectID

    const harness = context.fake.harness
    const request = harness.requestFor.bind(harness)
    let moved = false
    harness.requestFor = async (...args: Parameters<typeof request>) => {
      const response = await request(...args)
      if (!moved && args[1].path.endsWith('/messages')) {
        moved = true
        context.spaces.moveProject(context.projectID, target.id, (id) => [id])
      }
      return response
    }
    context.fake.addUser('thread-1', 'Ship it')
    context.events.emit(context.harnessID, threadEvent('thread.idle', 'thread-1'))
    await context.service.flush()

    expect(moved).toBe(true)
    expect(
      context.db.prepare('SELECT space_id, project_id FROM clara_cases WHERE id = ?').get(caseID)
    ).toEqual({ space_id: target.id, project_id: existing })
    expect(context.service.get(caseID)?.case.status).toBe('active')
  })
})
