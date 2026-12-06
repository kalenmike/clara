import { afterEach, describe, expect, it } from 'vitest'
import { createApiApp } from '../src/api/app.ts'
import type { ApiDependencies } from '../src/api/context.ts'
import { setCaseService } from '../src/cases/registry.ts'
import { createCasesHarness, type CasesHarness } from './support/cases-harness.ts'

const open: CasesHarness[] = []

function setup(): CasesHarness {
  const context = createCasesHarness()
  open.push(context)
  setCaseService(context.service)
  return context
}

afterEach(() => {
  setCaseService(undefined)
  for (const context of open.splice(0)) context.close()
})

function apiFor(context: CasesHarness) {
  const deps: ApiDependencies = {
    harness: context.fake.harness,
    info: { version: '0.1.0', protocol: 1 },
    startedAt: 1000,
    canAccess: () => true,
    sessionCount: () => 0,
    cases: () => context.service,
    log: () => undefined,
  }
  return createApiApp(deps, { token: 'secret' })
}

function request(path: string, init: RequestInit = {}): Request {
  const headers = new Headers(init.headers)
  if (!headers.has('authorization')) headers.set('authorization', 'Bearer secret')
  if (!headers.has('content-type')) headers.set('content-type', 'application/json')
  return new Request(`http://clara.local${path}`, { ...init, headers })
}

describe('thread creation with a Case link', () => {
  it('strips the Case link from the adapter request and attaches the new thread', async () => {
    const context = setup()
    const draft = context.service.createDraft({
      title: 'Manual case',
      notes: 'Keep these notes',
      spaceID: context.spaceID,
      projectID: context.projectID,
    })
    const api = apiFor(context)

    const response = await api.fetch(
      request('/v1/threads', {
        method: 'POST',
        body: JSON.stringify({
          harnessID: context.harnessID,
          spaceID: context.spaceID,
          caseID: draft.case.id,
          title: 'New thread',
        }),
      })
    )

    expect(response.status).toBe(200)
    const forwarded = context.fake.createRequests[0]!
    expect(forwarded).toMatchObject({ title: 'New thread' })
    expect(forwarded).not.toHaveProperty('caseID')
    expect(forwarded).not.toHaveProperty('spaceID')

    const threadID = context.fake.hiddenIDs[0]!
    const attached = context.service.get(draft.case.id)
    expect(attached?.case).toMatchObject({
      id: draft.case.id,
      harnessID: context.harnessID,
      threadID,
      title: 'Manual case',
    })
    expect(attached?.notes).toBe('Keep these notes')
    expect(attached?.threads).toMatchObject([{ role: 'root', threadID }])
  })

  it('rejects an invalid Case before creating a thread', async () => {
    const context = setup()
    const draft = context.service.createDraft({
      spaceID: context.spaceID,
      projectID: context.projectID,
    })
    const thread = context.fake.addThread('thread-1')
    context.service.attachThread({
      caseID: draft.case.id,
      harnessID: context.harnessID,
      threadID: thread.id,
    })
    const api = apiFor(context)

    const response = await api.fetch(
      request('/v1/threads', {
        method: 'POST',
        body: JSON.stringify({
          harnessID: context.harnessID,
          caseID: draft.case.id,
          title: 'Orphan',
        }),
      })
    )

    expect(response.status).toBe(409)
    const body = (await response.json()) as { error: { code: string } }
    expect(body.error.code).toBe('case_linked')
    expect(context.fake.createRequests).toHaveLength(0)
  })
})
