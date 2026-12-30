import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ClaraCaseDetail, ClaraCaseSummary, ClaraEvent } from '@clara/api-contract'
import { createCasesFixture, type CasesFixture } from './support/cases-fixture.ts'

const open: CasesFixture[] = []

function setup(options?: { refreshIntervalMs?: number }): CasesFixture {
  const fixture = createCasesFixture(options)
  open.push(fixture)
  return fixture
}

afterEach(() => {
  for (const fixture of open.splice(0)) fixture.close()
})

async function createCase(fixture: CasesFixture, threadID?: string): Promise<ClaraCaseDetail> {
  return fixture.service.create(
    {
      spaceID: fixture.spaceID,
      name: 'Case',
      ...(threadID ? { threads: [{ harnessID: fixture.harnessID, threadID }] } : {}),
    },
    { kind: 'human', id: 'owner', name: 'Owner' }
  )
}

async function threadIDs(fixture: CasesFixture, caseID: string): Promise<string[]> {
  return (await fixture.service.get(caseID))!.threads.map((thread) => thread.threadID)
}

const event = (type: string, data: Record<string, unknown>) => ({ type, data }) as ClaraEvent

/** Let every started refresh of the synchronous fake harness finish. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 20))

describe('Case subthread refresh', () => {
  it('lists, reads, and links without waiting for a harness that never answers', async () => {
    const fixture = setup()
    const first = fixture.addThread('first', { spaceID: fixture.spaceID, title: 'First' })
    const second = fixture.addThread('second', { spaceID: fixture.spaceID, title: 'Second' })
    fixture.setHarnessMode('hang')

    const created = await createCase(fixture, first.publicID)
    const linked = await fixture.request(`/v1/cases/${created.case.id}/threads`, {
      method: 'POST',
      body: JSON.stringify({
        threads: [{ harnessID: fixture.harnessID, threadID: second.publicID }],
      }),
    })
    expect(linked.status).toBe(200)
    const listed = await fixture.request(
      `/v1/cases?space=${fixture.spaceID}&harnessID=${fixture.harnessID}&threadID=${second.publicID}`
    )
    expect(((await listed.json()) as { data: ClaraCaseSummary[] }).data).toHaveLength(1)
    expect(await threadIDs(fixture, created.case.id)).toEqual([first.publicID, second.publicID])
    expect(fixture.reads.length).toBeGreaterThan(0)
  })

  it('keeps recorded subthreads when a refresh fails', async () => {
    const fixture = setup()
    const root = fixture.addThread('root', { spaceID: fixture.spaceID })
    const child = fixture.addThread('child', { spaceID: fixture.spaceID, parentID: 'root' })
    const { case: item } = await createCase(fixture, root.publicID)
    await flush()

    fixture.setHarnessMode('fail')
    await threadIDs(fixture, item.id)
    await flush()

    expect(await threadIDs(fixture, item.id)).toEqual([root.publicID, child.publicID])
  })

  it('drops subthreads the harness no longer has and never adds forks', async () => {
    const fixture = setup()
    const root = fixture.addThread('root', { spaceID: fixture.spaceID })
    const child = fixture.addThread('child', { spaceID: fixture.spaceID, parentID: 'root' })
    fixture.addThread('fork', {
      spaceID: fixture.spaceID,
      parentID: 'root',
      fork: { threadID: 'root', boundary: { type: 'through', messageID: 'message-1' } },
    })
    const { case: item } = await createCase(fixture, root.publicID)
    await flush()
    expect(await threadIDs(fixture, item.id)).toEqual([root.publicID, child.publicID])

    await flush()
    fixture.threads.delete('child')
    await vi.waitFor(async () => expect(await threadIDs(fixture, item.id)).toEqual([root.publicID]))
  })

  it('refreshes a linked thread once per interval', async () => {
    const fixture = setup({ refreshIntervalMs: 60_000 })
    const root = fixture.addThread('root', { spaceID: fixture.spaceID })
    const { case: item } = await createCase(fixture, root.publicID)
    await threadIDs(fixture, item.id)
    await flush()
    await threadIDs(fixture, item.id)
    await flush()

    expect(fixture.reads).toHaveLength(2)
  })

  it('follows created and deleted events between refreshes', async () => {
    const fixture = setup({ refreshIntervalMs: 60_000 })
    const root = fixture.addThread('root', { spaceID: fixture.spaceID })
    fixture.addThread('unrelated', { spaceID: fixture.spaceID })
    const { case: item } = await createCase(fixture, root.publicID)
    await flush()

    const reads = fixture.reads.length
    fixture.emit(event('thread.created', { threadID: 'other', parentID: 'unrelated' }))
    await flush()
    expect(fixture.reads).toHaveLength(reads)

    const child = fixture.addThread('child', { spaceID: fixture.spaceID, parentID: 'root' })
    fixture.emit(event('thread.created', { threadID: 'child', parentID: 'root' }))
    await vi.waitFor(async () =>
      expect(await threadIDs(fixture, item.id)).toEqual([root.publicID, child.publicID])
    )

    fixture.emit(event('thread.deleted', { threadID: 'child' }))
    expect(await threadIDs(fixture, item.id)).toEqual([root.publicID])
  })

  it('checks the harness before denying a new subagent, but not on every call', async () => {
    const fixture = setup({ refreshIntervalMs: 60_000 })
    const root = fixture.addThread('root', { spaceID: fixture.spaceID })
    const { case: item } = await createCase(fixture, root.publicID)
    const { case: other } = await createCase(fixture)
    await flush()

    const child = fixture.addThread('child', { spaceID: fixture.spaceID, parentID: 'root' })
    const stranger = fixture.addThread('stranger', { spaceID: fixture.spaceID })
    const principal = (threadID: string) =>
      fixture.service.authenticateAgent(
        fixture.service.createAgentToken({ harnessID: fixture.harnessID, threadID }, 'Agent').token
      )!

    expect((await fixture.service.agentCase(item.id, principal(child.publicID)))?.case.id).toBe(
      item.id
    )
    expect(await fixture.service.agentCase(other.id, principal(child.publicID))).toBeUndefined()

    expect(await fixture.service.agentCases(principal(stranger.publicID))).toEqual([])
    const reads = fixture.reads.length
    expect(await fixture.service.agentCases(principal(stranger.publicID))).toEqual([])
    expect(fixture.reads).toHaveLength(reads)
  })
})
