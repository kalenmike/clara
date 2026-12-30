import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ClaraCaseDetail, ClaraCaseSummary } from '@clara/api-contract'
import { createCasesFixture, type CasesFixture } from './support/cases-fixture.ts'

const open: CasesFixture[] = []

function setup(): CasesFixture {
  const fixture = createCasesFixture()
  open.push(fixture)
  return fixture
}

afterEach(() => {
  for (const fixture of open.splice(0)) fixture.close()
})

function body(value: unknown, method = 'POST'): RequestInit {
  return {
    method,
    body: JSON.stringify(value),
    headers: { 'content-type': 'application/json' },
  }
}

async function createCase(
  fixture: CasesFixture,
  input: {
    spaceID?: string
    name?: string
    description?: string
    threads?: Array<{ harnessID: string; threadID: string }>
  } = {}
): Promise<ClaraCaseDetail> {
  const response = await fixture.request(
    '/v1/cases',
    body({
      spaceID: input.spaceID ?? fixture.spaceID,
      name: input.name ?? 'Research options',
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.threads ? { threads: input.threads } : {}),
    })
  )
  expect(response.status).toBe(201)
  return (await response.json()) as ClaraCaseDetail
}

async function getCase(fixture: CasesFixture, caseID: string): Promise<ClaraCaseDetail> {
  const response = await fixture.request(`/v1/cases/${encodeURIComponent(caseID)}`)
  expect(response.status).toBe(200)
  return (await response.json()) as ClaraCaseDetail
}

/** Read a Case until its background refresh has recorded every subthread. */
function getCaseWith(
  fixture: CasesFixture,
  caseID: string,
  threadCount: number
): Promise<ClaraCaseDetail> {
  return vi.waitFor(async () => {
    const detail = await getCase(fixture, caseID)
    expect(detail.case.threadCount).toBe(threadCount)
    return detail
  })
}

describe('Case API', () => {
  it('creates an empty Case with no threads or logs and lists it as open', async () => {
    const fixture = setup()
    const detail = await createCase(fixture, { description: 'Start with notes' })

    expect(detail.case).toMatchObject({
      spaceID: fixture.spaceID,
      name: 'Research options',
      description: 'Start with notes',
      createdBy: { kind: 'human', id: 'owner', name: 'Owner' },
      explicitThreadCount: 0,
      threadCount: 0,
      logCount: 0,
    })
    expect(detail.case.archivedAt).toBeUndefined()
    expect(detail.threads).toEqual([])
    expect(detail.logs).toEqual([])

    const listed = await fixture.request(`/v1/cases?space=${fixture.spaceID}`)
    expect(listed.status).toBe(200)
    const payload = (await listed.json()) as { data: ClaraCaseSummary[] }
    expect(payload.data.map((item) => item.id)).toEqual([detail.case.id])
  })

  it('computes inherited membership across cases and late subthreads', async () => {
    const fixture = setup()
    const root = fixture.addThread('root', {
      spaceID: fixture.spaceID,
      title: 'Root work',
      agent: 'build',
    })
    const child = fixture.addThread('child', {
      spaceID: fixture.spaceID,
      parentID: 'root',
      title: 'Child task',
      agent: 'plan',
    })

    const first = await createCase(fixture, {
      name: 'First case',
      threads: [{ harnessID: fixture.harnessID, threadID: root.publicID }],
    })
    const second = await createCase(fixture, {
      name: 'Second case',
      threads: [{ harnessID: fixture.harnessID, threadID: child.publicID }],
    })

    let firstDetail = await getCaseWith(fixture, first.case.id, 2)
    expect(firstDetail.case).toMatchObject({ explicitThreadCount: 1, threadCount: 2 })
    expect(firstDetail.threads).toEqual([
      expect.objectContaining({
        harnessID: fixture.harnessID,
        threadID: root.publicID,
        title: 'Root work',
        agent: 'build',
        spaceID: fixture.spaceID,
        explicit: true,
      }),
      expect.objectContaining({
        harnessID: fixture.harnessID,
        threadID: child.publicID,
        title: 'Child task',
        spaceID: fixture.spaceID,
        explicit: false,
        inheritedFrom: { harnessID: fixture.harnessID, threadID: root.publicID },
      }),
    ])
    expect(firstDetail.threads[0]?.inheritedFrom).toBeUndefined()

    // A thread may belong to many Cases independently.
    const secondDetail = await getCase(fixture, second.case.id)
    expect(secondDetail.threads.map((thread) => [thread.threadID, thread.explicit])).toEqual([
      [child.publicID, true],
    ])

    // A subthread created after the Case reads joins after a refresh.
    const grandchild = fixture.addThread('grandchild', {
      spaceID: fixture.spaceID,
      parentID: 'child',
      title: 'Grandchild task',
    })
    firstDetail = await getCaseWith(fixture, first.case.id, 3)
    expect(firstDetail.case).toMatchObject({ explicitThreadCount: 1, threadCount: 3 })
    expect(
      firstDetail.threads.find((thread) => thread.threadID === grandchild.publicID)
    ).toMatchObject({
      explicit: false,
      inheritedFrom: { harnessID: fixture.harnessID, threadID: root.publicID },
    })
    const refreshedSecond = await getCaseWith(fixture, second.case.id, 2)
    expect(
      refreshedSecond.threads.find((thread) => thread.threadID === grandchild.publicID)
    ).toMatchObject({
      explicit: false,
      inheritedFrom: { harnessID: fixture.harnessID, threadID: child.publicID },
    })
  })

  it('reports explicit and inherited together and recomputes after unlinking', async () => {
    const fixture = setup()
    const root = fixture.addThread('root', { spaceID: fixture.spaceID, title: 'Root' })
    const child = fixture.addThread('child', {
      spaceID: fixture.spaceID,
      parentID: 'root',
      title: 'Child',
    })
    const grandchild = fixture.addThread('grandchild', {
      spaceID: fixture.spaceID,
      parentID: 'child',
      title: 'Grandchild',
    })
    const created = await createCase(fixture, {
      threads: [{ harnessID: fixture.harnessID, threadID: root.publicID }],
    })
    await getCaseWith(fixture, created.case.id, 3)

    const added = await fixture.request(
      `/v1/cases/${created.case.id}/threads`,
      body({ threads: [{ harnessID: fixture.harnessID, threadID: child.publicID }] })
    )
    expect(added.status).toBe(200)
    const explicitAndInherited = (await added.json()) as ClaraCaseDetail
    expect(explicitAndInherited.case).toMatchObject({ explicitThreadCount: 2, threadCount: 3 })
    expect(explicitAndInherited.threads.find((t) => t.threadID === child.publicID)).toMatchObject({
      explicit: true,
      inheritedFrom: { harnessID: fixture.harnessID, threadID: root.publicID },
    })
    expect(
      explicitAndInherited.threads.find((t) => t.threadID === grandchild.publicID)
    ).toMatchObject({
      explicit: false,
      inheritedFrom: { harnessID: fixture.harnessID, threadID: child.publicID },
    })

    const unlinkedRoot = await fixture.request(
      `/v1/cases/${created.case.id}/threads/${fixture.harnessID}/${encodeURIComponent(root.publicID)}`,
      { method: 'DELETE' }
    )
    expect(unlinkedRoot.status).toBe(200)
    const afterRoot = (await unlinkedRoot.json()) as ClaraCaseDetail
    expect(afterRoot.case).toMatchObject({ explicitThreadCount: 1, threadCount: 2 })
    expect(afterRoot.threads.find((t) => t.threadID === root.publicID)).toBeUndefined()
    expect(afterRoot.threads.find((t) => t.threadID === child.publicID)).toMatchObject({
      explicit: true,
    })
    expect(
      afterRoot.threads.find((t) => t.threadID === child.publicID)?.inheritedFrom
    ).toBeUndefined()
    expect(afterRoot.threads.find((t) => t.threadID === grandchild.publicID)).toMatchObject({
      inheritedFrom: { harnessID: fixture.harnessID, threadID: child.publicID },
    })

    const unlinkedChild = await fixture.request(
      `/v1/cases/${created.case.id}/threads/${fixture.harnessID}/${encodeURIComponent(child.publicID)}`,
      { method: 'DELETE' }
    )
    expect(unlinkedChild.status).toBe(200)
    const afterChild = (await unlinkedChild.json()) as ClaraCaseDetail
    expect(afterChild.case).toMatchObject({ explicitThreadCount: 0, threadCount: 0 })
    expect(afterChild.threads).toEqual([])
  })

  it('removes explicit links when a thread is deleted without deleting Cases or logs', async () => {
    const fixture = setup()
    const root = fixture.addThread('root', { spaceID: fixture.spaceID, title: 'Root' })
    fixture.addThread('child', { spaceID: fixture.spaceID, parentID: 'root', title: 'Child' })
    const created = await createCase(fixture, {
      threads: [{ harnessID: fixture.harnessID, threadID: root.publicID }],
    })
    const logged = await fixture.request(
      `/v1/cases/${created.case.id}/logs`,
      body({ category: 'Summary', body: 'Keep this note' })
    )
    expect(logged.status).toBe(200)

    const deleted = await fixture.request(`/v1/threads/${encodeURIComponent(root.publicID)}`, {
      method: 'DELETE',
    })
    expect(deleted.status).toBe(204)

    const detail = await getCase(fixture, created.case.id)
    expect(detail.case).toMatchObject({ explicitThreadCount: 0, threadCount: 0, logCount: 1 })
    expect(detail.threads).toEqual([])
    expect(detail.logs[0]).toMatchObject({ category: 'Summary', body: 'Keep this note' })
  })

  it('fails invalid, unknown, mismatched, or cross-space refs atomically', async () => {
    const fixture = setup()
    const root = fixture.addThread('root', { spaceID: fixture.spaceID })
    const child = fixture.addThread('child', {
      spaceID: fixture.spaceID,
      parentID: 'root',
    })
    const other = fixture.addThread('other', { spaceID: fixture.secondSpaceID })

    const unknown = await fixture.request(
      '/v1/cases',
      body({
        spaceID: fixture.spaceID,
        name: 'Bad refs',
        threads: [
          { harnessID: fixture.harnessID, threadID: root.publicID },
          { harnessID: fixture.harnessID, threadID: 'missing-thread' },
        ],
      })
    )
    expect(unknown.status).toBe(404)
    expect((await unknown.json()) as { error: { code: string } }).toMatchObject({
      error: { code: 'thread_unknown' },
    })

    const crossSpace = await fixture.request(
      '/v1/cases',
      body({
        spaceID: fixture.spaceID,
        name: 'Wrong space',
        threads: [{ harnessID: fixture.harnessID, threadID: other.publicID }],
      })
    )
    expect(crossSpace.status).toBe(400)
    expect((await crossSpace.json()) as { error: { code: string } }).toMatchObject({
      error: { code: 'thread_space_mismatch' },
    })

    const mismatch = await fixture.request(
      '/v1/cases',
      body({
        spaceID: fixture.spaceID,
        name: 'Wrong harness',
        threads: [{ harnessID: 'harness-b', threadID: root.publicID }],
      })
    )
    expect(mismatch.status).toBe(409)

    const listed = await fixture.request(`/v1/cases?space=${fixture.spaceID}`)
    expect(((await listed.json()) as { data: ClaraCaseSummary[] }).data).toEqual([])

    const created = await createCase(fixture, {
      threads: [{ harnessID: fixture.harnessID, threadID: root.publicID }],
    })
    const partial = await fixture.request(
      `/v1/cases/${created.case.id}/threads`,
      body({
        threads: [
          { harnessID: fixture.harnessID, threadID: child.publicID },
          { harnessID: fixture.harnessID, threadID: other.publicID },
        ],
      })
    )
    expect(partial.status).toBe(400)
    const unchanged = await getCase(fixture, created.case.id)
    expect(
      unchanged.threads
        .filter((thread) => thread.explicit)
        .map((thread) => [thread.threadID, thread.explicit])
    ).toEqual([[root.publicID, true]])
  })

  it('enforces archived read-only writes and never mutates threads on archive or delete', async () => {
    const fixture = setup()
    const root = fixture.addThread('root', { spaceID: fixture.spaceID, title: 'Root' })
    const child = fixture.addThread('child', {
      spaceID: fixture.spaceID,
      parentID: 'root',
      title: 'Child',
    })
    const created = await createCase(fixture, {
      threads: [{ harnessID: fixture.harnessID, threadID: root.publicID }],
    })
    const withLog = await fixture.request(
      `/v1/cases/${created.case.id}/logs`,
      body({ category: 'Note', body: 'Before archive' })
    )
    const logID = ((await withLog.json()) as ClaraCaseDetail).logs[0]!.id

    const archived = await fixture.request(`/v1/cases/${created.case.id}/archive`, {
      method: 'POST',
    })
    expect(archived.status).toBe(200)
    const archivedDetail = (await archived.json()) as ClaraCaseDetail
    expect(archivedDetail.case.archivedAt).toBeTypeOf('number')
    expect(fixture.mutations).toEqual([])
    expect(fixture.threads.has('root')).toBe(true)
    expect(fixture.threads.has('child')).toBe(true)

    const openList = await fixture.request(`/v1/cases?space=${fixture.spaceID}`)
    expect(((await openList.json()) as { data: ClaraCaseSummary[] }).data).toEqual([])
    const archivedList = await fixture.request(`/v1/cases?space=${fixture.spaceID}&view=archived`)
    expect(((await archivedList.json()) as { data: ClaraCaseSummary[] }).data).toHaveLength(1)

    const blocked = [
      await fixture.request(`/v1/cases/${created.case.id}`, body({ name: 'Renamed' }, 'PATCH')),
      await fixture.request(
        `/v1/cases/${created.case.id}/threads`,
        body({ threads: [{ harnessID: fixture.harnessID, threadID: child.publicID }] })
      ),
      await fixture.request(
        `/v1/cases/${created.case.id}/threads/${fixture.harnessID}/${encodeURIComponent(root.publicID)}`,
        { method: 'DELETE' }
      ),
      await fixture.request(
        `/v1/cases/${created.case.id}/logs`,
        body({ category: 'Note', body: 'Blocked' })
      ),
      await fixture.request(
        `/v1/cases/${created.case.id}/logs/${logID}`,
        body({ body: 'Changed' }, 'PATCH')
      ),
      await fixture.request(`/v1/cases/${created.case.id}/logs/${logID}`, { method: 'DELETE' }),
    ]
    for (const response of blocked) {
      expect(response.status).toBe(409)
      expect((await response.json()) as { error: { code: string } }).toMatchObject({
        error: { code: 'case_archived' },
      })
    }

    const unarchived = await fixture.request(`/v1/cases/${created.case.id}/unarchive`, {
      method: 'POST',
    })
    expect(unarchived.status).toBe(200)
    expect(((await unarchived.json()) as ClaraCaseDetail).case.archivedAt).toBeUndefined()

    const updated = await fixture.request(
      `/v1/cases/${created.case.id}`,
      body({ name: 'Renamed', description: 'Now writable' }, 'PATCH')
    )
    expect(updated.status).toBe(200)
    expect(((await updated.json()) as ClaraCaseDetail).case).toMatchObject({
      name: 'Renamed',
      description: 'Now writable',
    })

    const removed = await fixture.request(`/v1/cases/${created.case.id}`, { method: 'DELETE' })
    expect(removed.status).toBe(204)
    expect(fixture.mutations).toEqual([])
    expect(fixture.threads.has('root')).toBe(true)
    expect(fixture.threads.has('child')).toBe(true)
    expect((await fixture.request(`/v1/cases/${created.case.id}`)).status).toBe(404)
  })

  it('attributes logs to the actor, edits mutable fields, and orders consistently', async () => {
    const fixture = setup()
    const root = fixture.addThread('root', { spaceID: fixture.spaceID, title: 'Root' })
    const created = await createCase(fixture, {
      threads: [{ harnessID: fixture.harnessID, threadID: root.publicID }],
    })

    const first = await fixture.request(
      `/v1/cases/${created.case.id}/logs`,
      body({ category: 'Finding', body: 'First note' })
    )
    expect(first.status).toBe(200)
    const firstDetail = (await first.json()) as ClaraCaseDetail
    const firstLog = firstDetail.logs[0]!
    expect(firstLog).toMatchObject({
      caseID: created.case.id,
      category: 'Finding',
      body: 'First note',
      createdBy: { kind: 'human', id: 'owner', name: 'Owner' },
    })
    expect(firstLog.sourceThread).toBeUndefined()
    expect(firstLog.createdAt).toBe(firstLog.updatedAt)

    const second = await fixture.request(
      `/v1/cases/${created.case.id}/logs`,
      body({ category: 'Decision', body: 'Second note' })
    )
    expect(second.status).toBe(200)
    const withTwo = (await second.json()) as ClaraCaseDetail
    expect(withTwo.logs.map((log) => log.body)).toEqual(['First note', 'Second note'])
    expect(withTwo.case.logCount).toBe(2)

    const edited = await fixture.request(
      `/v1/cases/${created.case.id}/logs/${firstLog.id}`,
      body({ category: 'Updated', body: 'Edited note' }, 'PATCH')
    )
    expect(edited.status).toBe(200)
    const editedLog = ((await edited.json()) as ClaraCaseDetail).logs[0]!
    expect(editedLog).toMatchObject({
      id: firstLog.id,
      category: 'Updated',
      body: 'Edited note',
      createdBy: firstLog.createdBy,
      createdAt: firstLog.createdAt,
    })
    expect(editedLog.updatedAt).toBeGreaterThanOrEqual(firstLog.updatedAt)

    const agentLog = await fixture.service.addLog(
      created.case.id,
      { category: 'Agent', body: 'Automated note' },
      { kind: 'agent', id: 'agent-1', name: 'Build agent' },
      { harnessID: fixture.harnessID, threadID: root.publicID, title: 'Root', archived: false }
    )
    expect(agentLog?.logs.at(-1)).toMatchObject({
      category: 'Agent',
      body: 'Automated note',
      createdBy: { kind: 'agent', id: 'agent-1', name: 'Build agent' },
      sourceThread: {
        harnessID: fixture.harnessID,
        threadID: root.publicID,
        title: 'Root',
        archived: false,
      },
    })

    const deleted = await fixture.request(`/v1/cases/${created.case.id}/logs/${firstLog.id}`, {
      method: 'DELETE',
    })
    expect(deleted.status).toBe(200)
    const remaining = (await deleted.json()) as ClaraCaseDetail
    expect(remaining.logs.map((log) => log.body)).toEqual(['Second note', 'Automated note'])
    expect(remaining.case.logCount).toBe(2)

    // Link and metadata actions never generate logs.
    await fixture.request(
      `/v1/cases/${created.case.id}/threads`,
      body({ threads: [{ harnessID: fixture.harnessID, threadID: root.publicID }] })
    )
    await fixture.request(`/v1/cases/${created.case.id}`, body({ description: 'Updated' }, 'PATCH'))
    expect((await getCase(fixture, created.case.id)).logs).toHaveLength(2)
  })

  it('updates the name and description and publishes the new paths', async () => {
    const fixture = setup()
    const created = await createCase(fixture)
    const patched = await fixture.request(
      `/v1/cases/${created.case.id}`,
      body({ description: 'Only the description' }, 'PATCH')
    )
    expect(patched.status).toBe(200)
    expect(((await patched.json()) as ClaraCaseDetail).case).toMatchObject({
      name: 'Research options',
      description: 'Only the description',
    })

    const document = await fixture.api.openapi()
    const paths = document.paths as Record<string, unknown>
    expect(paths['/v1/cases']).toBeDefined()
    expect(paths['/v1/cases/{caseID}']).toBeDefined()
    expect(paths['/v1/cases/{caseID}/archive']).toBeDefined()
    expect(paths['/v1/cases/{caseID}/unarchive']).toBeDefined()
    expect(paths['/v1/cases/{caseID}/threads']).toBeDefined()
    expect(paths['/v1/cases/{caseID}/threads/{harnessID}/{threadID}']).toBeDefined()
    expect(paths['/v1/cases/{caseID}/logs']).toBeDefined()
    expect(paths['/v1/cases/{caseID}/logs/{logID}']).toBeDefined()
    expect(paths['/v1/cases/settings']).toBeUndefined()
    expect(paths['/v1/cases/catalog']).toBeUndefined()
  })

  it('keeps archived thread state out of membership decisions', async () => {
    const fixture = setup()
    const root = fixture.addThread('root', { spaceID: fixture.spaceID, title: 'Root' })
    fixture.addThread('child', {
      spaceID: fixture.spaceID,
      parentID: 'root',
      title: 'Child',
      archived: true,
    })
    const created = await createCase(fixture, {
      threads: [{ harnessID: fixture.harnessID, threadID: root.publicID }],
    })
    const detail = await getCaseWith(fixture, created.case.id, 2)
    expect(detail.case).toMatchObject({ explicitThreadCount: 1, threadCount: 2 })
    expect(detail.threads.find((thread) => thread.threadID === root.publicID)).toMatchObject({
      archived: false,
    })
    const child = detail.threads.find((thread) => thread.threadID !== root.publicID)
    expect(child).toMatchObject({ archived: true, explicit: false })
  })

  it('filters the list to Cases containing one thread', async () => {
    const fixture = setup()
    const root = fixture.addThread('root', { spaceID: fixture.spaceID, title: 'Root' })
    const child = fixture.addThread('child', {
      spaceID: fixture.spaceID,
      parentID: 'root',
      title: 'Child',
    })
    const parentCase = await createCase(fixture, {
      name: 'Parent',
      threads: [{ harnessID: fixture.harnessID, threadID: root.publicID }],
    })
    const childCase = await createCase(fixture, {
      name: 'Child',
      threads: [{ harnessID: fixture.harnessID, threadID: child.publicID }],
    })
    await createCase(fixture, { name: 'Empty' })
    await getCaseWith(fixture, parentCase.case.id, 2)
    const query = `harnessID=${encodeURIComponent(fixture.harnessID)}`
    const rootList = await fixture.request(
      `/v1/cases?space=${fixture.spaceID}&${query}&threadID=${encodeURIComponent(root.publicID)}`
    )
    expect(rootList.status).toBe(200)
    expect(
      ((await rootList.json()) as { data: ClaraCaseSummary[] }).data.map((item) => item.id)
    ).toEqual([parentCase.case.id])
    const childList = await fixture.request(
      `/v1/cases?space=${fixture.spaceID}&view=open&${query}&threadID=${encodeURIComponent(child.publicID)}`
    )
    expect(
      ((await childList.json()) as { data: ClaraCaseSummary[] }).data.map((item) => item.id).sort()
    ).toEqual([parentCase.case.id, childCase.case.id].sort())
    expect((await fixture.request(`/v1/cases?space=${fixture.spaceID}&${query}`)).status).toBe(400)
  })

  it('limits agent tokens to open Cases containing their thread', async () => {
    const fixture = setup()
    const root = fixture.addThread('root', { spaceID: fixture.spaceID, title: 'Root' })
    const included = await createCase(fixture, {
      name: 'Included',
      threads: [{ harnessID: fixture.harnessID, threadID: root.publicID }],
    })
    const other = await createCase(fixture, { name: 'Other' })
    const humanLog = await fixture.request(
      `/v1/cases/${included.case.id}/logs`,
      body({ category: 'Update', body: 'Human note' })
    )
    expect(humanLog.status).toBe(200)
    const humanDetail = (await humanLog.json()) as ClaraCaseDetail
    const humanLogID = humanDetail.logs[0]!.id

    const tokenResponse = await fixture.request(
      '/v1/cases/agent-tokens',
      body({ harnessID: fixture.harnessID, threadID: root.publicID, name: 'Build agent' })
    )
    expect(tokenResponse.status).toBe(201)
    const token = (await tokenResponse.json()) as { id: string; token: string }
    const agentRequest = (path: string, init?: RequestInit) =>
      fixture.api.fetch(
        new Request(`http://clara.local${path}`, {
          ...init,
          headers: {
            authorization: `Bearer ${token.token}`,
            ...(init?.body ? { 'content-type': 'application/json' } : {}),
          },
        })
      )

    const listed = await agentRequest('/agent/v1/cases')
    expect(listed.status).toBe(200)
    const listPayload = (await listed.json()) as { data: ClaraCaseSummary[] }
    expect(listPayload.data.map((item) => item.id)).toEqual([included.case.id])

    const hidden = await agentRequest(`/agent/v1/cases/${other.case.id}`)
    expect(hidden.status).toBe(404)
    const hiddenWrite = await agentRequest(
      `/agent/v1/cases/${other.case.id}/logs`,
      body({ category: 'Update', body: 'Should not land' })
    )
    expect(hiddenWrite.status).toBe(404)

    const appended = await agentRequest(
      `/agent/v1/cases/${included.case.id}/logs`,
      body({ category: 'Summary', body: 'Agent note' })
    )
    expect(appended.status).toBe(200)
    const agentDetail = (await appended.json()) as ClaraCaseDetail
    const entry = agentDetail.logs.find((item) => item.body === 'Agent note')!
    expect(entry).toMatchObject({
      category: 'Summary',
      createdBy: { kind: 'agent', name: 'Build agent' },
      sourceThread: { harnessID: fixture.harnessID, threadID: root.publicID, title: 'Root' },
    })
    const forbidden = await agentRequest(
      `/agent/v1/cases/${included.case.id}/logs/${humanLogID}`,
      body({ body: 'Changed' }, 'PATCH')
    )
    expect(forbidden.status).toBe(403)
    const edited = await agentRequest(
      `/agent/v1/cases/${included.case.id}/logs/${entry.id}`,
      body({ body: 'Revised agent note' }, 'PATCH')
    )
    expect(edited.status).toBe(200)

    const archived = await fixture.request(
      `/v1/cases/${included.case.id}/archive`,
      body({}, 'POST')
    )
    expect(archived.status).toBe(200)
    const afterArchive = await agentRequest('/agent/v1/cases')
    expect(((await afterArchive.json()) as { data: ClaraCaseSummary[] }).data).toEqual([])
    expect(
      (await agentRequest(`/agent/v1/cases/${included.case.id}`, { method: 'GET' })).status
    ).toBe(404)

    const revoked = await fixture.request(`/v1/cases/agent-tokens/${token.id}`, {
      method: 'DELETE',
    })
    expect(revoked.status).toBe(204)
    expect((await agentRequest('/agent/v1/cases')).status).toBe(401)
  })
})
