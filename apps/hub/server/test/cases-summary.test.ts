import { afterEach, describe, expect, it } from 'vitest'
import { caseIDFor } from '../src/cases/store.ts'
import {
  createCasesHarness,
  threadCreatedEvent,
  threadEvent,
  type CasesHarness,
} from './support/cases-harness.ts'

const open: CasesHarness[] = []
const model = { id: 'model-a', providerID: 'provider-a' }

function setup(options: Parameters<typeof createCasesHarness>[0] = {}): CasesHarness {
  const context = createCasesHarness(options)
  open.push(context)
  context.service.start()
  return context
}

afterEach(() => {
  for (const context of open.splice(0)) context.close()
})

async function activeCase(context: CasesHarness, id = 'thread-1'): Promise<string> {
  const thread = context.fake.addThread(id, { model })
  context.events.emit(context.harnessID, threadCreatedEvent(context, thread))
  await context.service.flush()
  context.fake.addUser(id, 'Ship the feature')
  context.events.emit(context.harnessID, threadEvent('thread.idle', id))
  await context.service.flush()
  return caseIDFor(context.harnessID, id)
}

function metadataOf(body: Record<string, unknown>): Record<string, unknown> {
  const metadata = body.metadata
  return metadata && typeof metadata === 'object' ? (metadata as Record<string, unknown>) : {}
}

describe('Case summary lifecycle', () => {
  it('creates a hidden automation thread, registers it, and deletes it after the revision', async () => {
    const context = setup({ cases: { userTurnThreshold: 1 } })
    const caseID = await activeCase(context)

    const create = context.fake.createRequests[0]
    expect(create).toBeDefined()
    const metadata = metadataOf(create!)
    expect(metadata).toMatchObject({
      automation: true,
      clara: { caseID, revisionKind: 'intent' },
    })

    const hiddenID = context.fake.hiddenIDs[0]!
    expect(context.metadata.harnessIdForThread(hiddenID)).toBe(context.harnessID)
    expect(context.fake.deleteCalls).toContain(hiddenID)
    expect(create?.mode).toBe('plan')
    expect(create?.permissions).toEqual([{ action: '*', resource: '*', effect: 'deny' }])

    const detail = context.service.get(caseID)
    expect(detail?.case.intentSummary).toBe('Ship the cases feature')
    expect(detail?.case.summary).toBe(
      'The conversation is in progress; no plan has been confirmed yet.'
    )
    expect(detail?.revisions).toMatchObject([
      { kind: 'intent', state: 'applied', summary: 'Ship the cases feature' },
    ])
  })

  it('summarizes a transcript the harness paginates with a cursor', async () => {
    const context = setup({ cases: { userTurnThreshold: 1 } })
    context.fake.setStrictMessagePagination(true)
    const thread = context.fake.addThread('thread-1', { model })
    context.events.emit(context.harnessID, threadCreatedEvent(context, thread))
    await context.service.flush()

    context.fake.addUser('thread-1', 'Ship the feature')
    for (let index = 0; index < 140; index += 1) {
      context.fake.addAssistant('thread-1', `progress ${index}`)
    }
    context.events.emit(context.harnessID, threadEvent('thread.idle', 'thread-1'))
    await context.service.flush()

    const caseID = caseIDFor(context.harnessID, 'thread-1')
    const detail = context.service.get(caseID)
    expect(detail?.case.intentSummary).toBe('Ship the cases feature')
    expect(detail?.revisions.at(-1)).toMatchObject({ kind: 'intent', state: 'applied' })

    const hiddenID = context.fake.hiddenIDs[0]!
    const prompt = context.fake.prompts.find((item) => item.threadID === hiddenID)?.text ?? ''
    expect(prompt).toContain('User: Ship the feature')
    expect(prompt).toContain('Assistant: progress 0')
    expect(prompt).toContain('Assistant: progress 139')
  })

  it('keeps a summary thread hidden when the adapter drops create metadata', async () => {
    const context = setup({ cases: { userTurnThreshold: 1 } })
    context.fake.setDropCreateMetadata(true)
    context.fake.failDelete.add('hidden-1')
    const caseID = await activeCase(context)

    const hiddenID = context.fake.hiddenIDs[0]!
    const hidden = context.fake.threads.get(hiddenID)!
    expect(hidden.metadata?.automation).toBeUndefined()
    expect(context.metadata.thread(context.harnessID, hiddenID).metadata.automation).toBe(true)
    expect(context.metadata.overlayThread(context.harnessID, hidden).metadata?.automation).toBe(
      true
    )

    context.events.emit(context.harnessID, threadCreatedEvent(context, hidden))
    await context.service.flush()

    expect(context.service.get(caseIDFor(context.harnessID, hiddenID))).toBeUndefined()
    expect(context.service.get(caseID)?.case.intentSummary).toBe('Ship the cases feature')
  })

  it('uses a fixed adapter, provider, and model when configured', async () => {
    const context = setup({
      cases: {
        userTurnThreshold: 1,
        target: 'fixed',
        adapterId: 'adapter-a',
        provider: 'provider-fixed',
        model: 'model-fixed',
      },
    })
    await activeCase(context)

    const create = context.fake.createRequests[0]
    expect(create?.model).toEqual({ id: 'model-fixed', providerID: 'provider-fixed' })
    expect(context.fake.hiddenIDs).toHaveLength(1)
  })

  it('retries once with the validation error, then stores the valid JSON', async () => {
    const context = setup({ cases: { userTurnThreshold: 1 } })
    context.fake.summaryResponses.push('not json at all')
    context.fake.summaryResponses.push(
      JSON.stringify({
        schemaVersion: 1,
        summary: 'Intent after retry',
        intent: 'Ship Cases',
        scope: ['hub'],
        nonGoals: [],
        confidence: 0.9,
      })
    )

    const caseID = await activeCase(context)
    const hiddenID = context.fake.hiddenIDs[0]!

    expect(context.fake.prompts.filter((prompt) => prompt.threadID === hiddenID)).toHaveLength(2)
    expect(context.service.get(caseID)?.case.intentSummary).toBe('Intent after retry')
    expect(context.service.warning).toBeUndefined()
  })

  it('stores the raw response and raises a warning after two invalid answers', async () => {
    const context = setup({ cases: { userTurnThreshold: 1 } })
    context.fake.summaryResponses.push('first bad answer')
    context.fake.summaryResponses.push('second bad answer')

    const caseID = await activeCase(context)
    const detail = context.service.get(caseID)

    expect(context.service.warning).toBeUndefined()
    expect(detail?.case.summaryError).toMatch(/did not contain a JSON object/)
    const revision = detail?.revisions.at(-1)
    expect(revision).toMatchObject({
      kind: 'intent',
      state: 'invalid',
      summary: 'second bad answer',
    })
    expect(revision?.error).toMatch(/did not contain a JSON object/)
  })
})

describe('Case summary target safety', () => {
  it('warns and does not fall back when a fixed target adapter is missing', async () => {
    const context = setup({
      cases: {
        userTurnThreshold: 1,
        target: 'fixed',
        adapterId: 'missing-adapter',
        provider: 'provider-a',
        model: 'model-a',
      },
    })

    const caseID = await activeCase(context)

    expect(context.service.warning).toMatch(/not paired/)
    expect(context.service.get(caseID)?.case.summaryError).toMatch(/not paired/)
    expect(context.fake.createRequests).toHaveLength(0)
    expect(context.fake.hiddenIDs).toHaveLength(0)
  })

  it('pauses and warns when the configured target rejects the summary thread', async () => {
    const context = setup({ cases: { userTurnThreshold: 1 } })
    context.fake.setFailCreate(true)

    const caseID = await activeCase(context)

    expect(context.service.warning).toMatch(/model rejected the create/)
    expect(context.service.get(caseID)?.case.summaryError).toMatch(/model rejected the create/)
    expect(context.fake.createRequests).toHaveLength(0)
  })

  it('clears the panel warning when the target settings change', async () => {
    const context = setup({
      cases: {
        userTurnThreshold: 1,
        target: 'fixed',
        adapterId: 'missing-adapter',
        provider: 'provider-a',
        model: 'model-a',
      },
    })
    await activeCase(context)
    expect(context.service.warning).toMatch(/not paired/)

    context.settings.updateCases({ target: 'thread' })
    expect(context.service.warning).toBeUndefined()
  })

  it('pauses after a target failure and resumes when the target changes', async () => {
    const context = setup({
      cases: {
        userTurnThreshold: 1,
        target: 'fixed',
        adapterId: 'missing-adapter',
        provider: 'provider-a',
        model: 'model-a',
      },
    })
    const caseID = await activeCase(context)
    expect(context.service.warning).toMatch(/not paired/)

    for (let index = 0; index < 10; index += 1) {
      context.fake.addAssistant('thread-1', `progress ${index}`)
    }
    context.events.emit(context.harnessID, threadEvent('thread.idle', 'thread-1'))
    await context.service.flush()
    expect(context.fake.createRequests).toHaveLength(0)

    context.settings.updateCases({ target: 'thread' })
    await context.service.retryStep(caseID, 'summary:current')

    expect(context.fake.createRequests).toHaveLength(1)
    expect(context.service.warning).toBeUndefined()
  })

  it('warns when the thread adapter is offline instead of choosing another one', async () => {
    const context = setup({ cases: { userTurnThreshold: 1 } })
    const caseID = await activeCase(context)
    context.fake.setOnline(false)

    await context.service.retryStep(caseID, 'summary:current')

    expect(context.service.warning).toMatch(/offline/)
    expect(context.service.get(caseID)?.case.summaryError).toMatch(/offline/)
    expect(context.fake.createRequests).toHaveLength(1)
  })
})

describe('Case summary scheduling', () => {
  it('summarizes after the assistant-message interval and deduplicates an unchanged transcript', async () => {
    const context = setup({
      cases: { userTurnThreshold: 1, assistantMessageInterval: 10, minSummaryIntervalMs: 0 },
    })
    const caseID = await activeCase(context)
    const before = context.service.get(caseID)?.revisions.length ?? 0

    for (let index = 0; index < 10; index += 1) {
      context.fake.addAssistant('thread-1', `progress ${index}`)
    }
    context.events.emit(context.harnessID, threadEvent('thread.idle', 'thread-1'))
    await context.service.flush()

    let detail = context.service.get(caseID)
    expect(detail?.revisions.length).toBe(before + 1)
    expect(detail?.revisions.at(-1)?.kind).toBe('current')
    expect(detail?.revisions.at(-1)?.summary).toBe('Case is progressing')
    expect(detail?.case.summary).toBe('Case is progressing')
    expect(detail?.case.intentSummary).toBe('Ship the cases feature')

    const after = detail?.revisions.length ?? 0
    await context.service.retryStep(caseID, 'summary:current')
    detail = context.service.get(caseID)
    expect(detail?.revisions.length).toBe(after)
  })

  it('debounces summary runs by the minimum interval', async () => {
    const context = setup({
      cases: { userTurnThreshold: 1, assistantMessageInterval: 10, minSummaryIntervalMs: 1_000 },
    })
    const caseID = await activeCase(context)
    expect(context.service.get(caseID)?.revisions.map((revision) => revision.kind)).toEqual([
      'intent',
    ])

    for (let index = 0; index < 10; index += 1) {
      context.fake.addAssistant('thread-1', `progress ${index}`)
    }
    context.events.emit(context.harnessID, threadEvent('thread.idle', 'thread-1'))
    await context.service.flush()

    expect(context.service.get(caseID)?.revisions.map((revision) => revision.kind)).toEqual([
      'intent',
    ])

    context.scheduler.advance(999)
    await context.service.flush()
    expect(context.service.get(caseID)?.revisions.map((revision) => revision.kind)).toEqual([
      'intent',
    ])

    context.scheduler.advance(1)
    await context.service.flush()
    expect(context.service.get(caseID)?.revisions.map((revision) => revision.kind)).toEqual([
      'intent',
      'current',
    ])
  })
})
