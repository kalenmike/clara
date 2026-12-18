import { describe, expect, it, vi } from 'vitest'
import type { HarnessManager } from '../src/harness/manager.ts'
import { createApiApp } from '../src/api/app.ts'
import type { ApiDependencies } from '../src/api/context.ts'
import { CaseOperationError, type CaseListOptions, type CaseRemoval } from '../src/cases/service.ts'
import type { CaseRouteService } from '../src/api/routes/cases.ts'
import type { ClaraCaseCreateBody, ClaraCaseDetail, ClaraCaseSummary } from '@clara/api-contract'
import { createThreadIdentities } from './support/thread-identities.ts'

const threadIdentities = createThreadIdentities()

/** Only thread lookups and paired-harness checks are used by the Case routes. */
const threadHarness = {
  metadata: {
    ensureThread: threadIdentities.ensureThread,
    publicIdForThread: threadIdentities.publicIdForThread,
    threadForPublicId: threadIdentities.threadForPublicId,
  },
  connection: (harnessID: string) =>
    harnessID === 'harness-a' ? { harnessId: harnessID } : undefined,
} as unknown as HarnessManager

function summary(overrides: Partial<ClaraCaseSummary> = {}): ClaraCaseSummary {
  return {
    id: 'case-1',
    threadID: 'thread-1',
    harnessID: 'harness-a',
    title: 'Build Cases',
    status: 'active',
    stage: 'tracking',
    completion: { completed: 1, total: 2, rate: 0.5 },
    subthreadCount: 0,
    createdAt: 1,
    updatedAt: 2,
    ...overrides,
  }
}

function detail(overrides: Partial<ClaraCaseDetail> = {}): ClaraCaseDetail {
  return {
    case: summary(),
    request: 'Ship Cases',
    notes: '',
    revisions: [],
    threads: [],
    steps: [],
    ...overrides,
  }
}

function fakeService(overrides: Partial<CaseRouteService> = {}) {
  const list = vi.fn((_options?: CaseListOptions): ClaraCaseSummary[] => [summary()])
  const create = vi.fn((_input: ClaraCaseCreateBody): ClaraCaseDetail => detail())
  const get = vi.fn((_caseID: string): ClaraCaseDetail | undefined => detail())
  const updateNotes = vi.fn((_caseID: string, notes: string): ClaraCaseDetail | undefined =>
    detail({ notes })
  )
  const refreshPlans = vi.fn(
    async (_caseID: string, _threadID?: string): Promise<ClaraCaseDetail | undefined> => detail()
  )
  const requestPlanUpdate = vi.fn(
    async (
      _caseID: string,
      _threadID: string,
      _instruction?: string
    ): Promise<ClaraCaseDetail | undefined> => detail()
  )
  const close = vi.fn(async (_caseID: string): Promise<ClaraCaseDetail | undefined> => detail())
  const reopen = vi.fn(async (_caseID: string): Promise<ClaraCaseDetail | undefined> => detail())
  const retryStep = vi.fn(
    async (_caseID: string, _step: string): Promise<ClaraCaseDetail | undefined> => detail()
  )
  const remove = vi.fn(async (_caseID: string): Promise<CaseRemoval> => ({ removed: true }))
  const service: CaseRouteService = {
    list,
    create,
    get,
    updateNotes,
    refreshPlans,
    requestPlanUpdate,
    close,
    reopen,
    retryStep,
    remove,
    ...overrides,
  }
  return {
    service,
    list,
    create,
    get,
    updateNotes,
    refreshPlans,
    requestPlanUpdate,
    close,
    reopen,
    retryStep,
    remove,
  }
}

function createTestApi(cases?: CaseRouteService) {
  const deps: ApiDependencies = {
    harness: threadHarness,
    info: { version: '0.1.0', protocol: 1 },
    startedAt: 1000,
    canAccess: () => true,
    sessionCount: () => 0,
    cases: () => cases,
    log: () => undefined,
  }
  return createApiApp(deps, { token: 'secret' })
}

function request(path: string, init: RequestInit = {}): Request {
  const headers = new Headers(init.headers)
  if (!headers.has('authorization')) headers.set('authorization', 'Bearer secret')
  return new Request(`http://clara.local${path}`, { ...init, headers })
}

function jsonBody(value: unknown): RequestInit {
  return {
    method: 'POST',
    body: JSON.stringify(value),
    headers: { 'content-type': 'application/json' },
  }
}

describe('Case API routes', () => {
  it('lists Cases with coerced filters and defaults', async () => {
    const fake = fakeService()
    const api = createTestApi(fake.service)

    const filtered = await api.fetch(request('/v1/cases?space=s1&status=draft&limit=5'))
    expect(filtered.status).toBe(200)
    const body = (await filtered.json()) as { data: ClaraCaseSummary[] }
    expect(body.data[0]?.id).toBe('case-1')
    expect(fake.list).toHaveBeenCalledWith({ spaceID: 's1', status: 'draft', limit: 5 })

    const defaults = await api.fetch(request('/v1/cases'))
    expect(defaults.status).toBe(200)
    expect(fake.list).toHaveBeenLastCalledWith({})
  })

  it('creates a manual draft Case and returns 201', async () => {
    const fake = fakeService()
    const api = createTestApi(fake.service)

    const response = await api.fetch(
      request(
        '/v1/cases',
        jsonBody({
          title: 'Draft the migration',
          notes: 'Watch the legacy table',
          spaceID: 's1',
          projectID: 'p1',
        })
      )
    )
    expect(response.status).toBe(201)
    expect(fake.create).toHaveBeenCalledWith({
      title: 'Draft the migration',
      notes: 'Watch the legacy table',
      spaceID: 's1',
      projectID: 'p1',
    })
    const body = (await response.json()) as ClaraCaseDetail
    expect(body.case.id).toBe('case-1')
  })

  it('maps a disabled create to the Case error response', async () => {
    const fake = fakeService()
    fake.create.mockImplementation(() => {
      throw new CaseOperationError(
        409,
        'cases_disabled',
        'Enable Case management in the hub panel before creating a Case.'
      )
    })
    const api = createTestApi(fake.service)

    const response = await api.fetch(
      request('/v1/cases', jsonBody({ spaceID: 's1', projectID: 'p1' }))
    )
    expect(response.status).toBe(409)
    const body = (await response.json()) as { error: { code: string; message: string } }
    expect(body.error.code).toBe('cases_disabled')
    expect(body.error.message).toContain('Enable Case management')
  })

  it('rejects an invalid limit before reaching the service', async () => {
    const fake = fakeService()
    const api = createTestApi(fake.service)

    const response = await api.fetch(request('/v1/cases?limit=0'))
    expect(response.status).toBe(400)
    expect(fake.list).not.toHaveBeenCalled()
  })

  it('returns 404 for an unknown Case', async () => {
    const fake = fakeService()
    fake.get.mockReturnValue(undefined)
    const api = createTestApi(fake.service)

    const response = await api.fetch(request('/v1/cases/missing'))
    expect(response.status).toBe(404)
    const body = (await response.json()) as { error: { code: string } }
    expect(body.error.code).toBe('case_not_found')
  })

  it('updates owner notes', async () => {
    const fake = fakeService()
    const api = createTestApi(fake.service)

    const response = await api.fetch(
      request('/v1/cases/case-1/notes', {
        method: 'PATCH',
        body: JSON.stringify({ notes: 'Watch the migration' }),
        headers: { 'content-type': 'application/json' },
      })
    )
    expect(response.status).toBe(200)
    expect(fake.updateNotes).toHaveBeenCalledWith('case-1', 'Watch the migration')
    const body = (await response.json()) as ClaraCaseDetail
    expect(body.notes).toBe('Watch the migration')
  })

  it('refreshes and requests plan updates', async () => {
    const fake = fakeService()
    const api = createTestApi(fake.service)

    const bodyless = await api.fetch(request('/v1/cases/case-1/plans/refresh', { method: 'POST' }))
    expect(bodyless.status).toBe(200)
    expect(fake.refreshPlans).toHaveBeenLastCalledWith('case-1', undefined)

    const emptyJson = await api.fetch(
      request('/v1/cases/case-1/plans/refresh', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
      })
    )
    expect(emptyJson.status).toBe(200)
    expect(fake.refreshPlans).toHaveBeenLastCalledWith('case-1', undefined)

    const linkedThreadID = threadIdentities.publicID('harness-a', 'thread-2')
    const linked = await api.fetch(
      request('/v1/cases/case-1/plans/refresh', jsonBody({ threadID: linkedThreadID }))
    )
    expect(linked.status).toBe(200)
    expect(fake.refreshPlans).toHaveBeenLastCalledWith('case-1', 'thread-2')

    const requested = await api.fetch(
      request(
        '/v1/cases/case-1/plans/request',
        jsonBody({ threadID: linkedThreadID, instruction: 'Mark finished items done' })
      )
    )
    expect(requested.status).toBe(200)
    expect(fake.requestPlanUpdate).toHaveBeenCalledWith(
      'case-1',
      'thread-2',
      'Mark finished items done'
    )
  })

  it('rejects malformed plan refresh JSON', async () => {
    const fake = fakeService()
    const api = createTestApi(fake.service)

    const response = await api.fetch(
      request('/v1/cases/case-1/plans/refresh', {
        method: 'POST',
        body: '{not json',
        headers: { 'content-type': 'application/json' },
      })
    )
    expect(response.status).toBe(400)
    const body = (await response.json()) as { error: { code: string } }
    expect(body.error.code).toBe('invalid_json')
    expect(fake.refreshPlans).not.toHaveBeenCalled()
  })

  it('closes, reopens, and retries Case steps', async () => {
    const fake = fakeService()
    const api = createTestApi(fake.service)

    expect((await api.fetch(request('/v1/cases/case-1/close', { method: 'POST' }))).status).toBe(
      200
    )
    expect(fake.close).toHaveBeenCalledWith('case-1')

    expect((await api.fetch(request('/v1/cases/case-1/reopen', { method: 'POST' }))).status).toBe(
      200
    )
    expect(fake.reopen).toHaveBeenCalledWith('case-1')

    expect(
      (await api.fetch(request('/v1/cases/case-1/retry', jsonBody({ step: 'summary' })))).status
    ).toBe(200)
    expect(fake.retryStep).toHaveBeenCalledWith('case-1', 'summary')
  })

  it('rejects delete retries and points at DELETE', async () => {
    const fake = fakeService()
    const api = createTestApi(fake.service)

    const direct = await api.fetch(request('/v1/cases/case-1/retry', jsonBody({ step: 'delete' })))
    expect(direct.status).toBe(400)
    const body = (await direct.json()) as { error: { code: string; message: string } }
    expect(body.error.code).toBe('invalid_step')
    expect(body.error.message).toContain('DELETE /v1/cases/case-1')

    const prefixed = await api.fetch(
      request('/v1/cases/case-1/retry', jsonBody({ step: 'delete:harness-a:thread-1' }))
    )
    expect(prefixed.status).toBe(400)
    expect(fake.retryStep).not.toHaveBeenCalled()
  })

  it('deletes a Case and returns 204', async () => {
    const fake = fakeService()
    const api = createTestApi(fake.service)

    const response = await api.fetch(request('/v1/cases/case-1', { method: 'DELETE' }))
    expect(response.status).toBe(204)
    expect(fake.remove).toHaveBeenCalledWith('case-1')
  })

  it('reports a partial delete failure with the remaining detail', async () => {
    const fake = fakeService()
    fake.remove.mockResolvedValue({
      removed: false,
      code: 'case_partial_failure',
      error: '1 of 2 linked threads could not be deleted',
      detail: detail(),
    })
    const api = createTestApi(fake.service)

    const response = await api.fetch(request('/v1/cases/case-1', { method: 'DELETE' }))
    expect(response.status).toBe(502)
    const body = (await response.json()) as {
      error: { code: string; message: string; details?: ClaraCaseDetail }
    }
    expect(body.error.code).toBe('case_partial_failure')
    expect(body.error.message).toBe('1 of 2 linked threads could not be deleted')
    expect(body.error.details?.case.id).toBe('case-1')
  })

  it('maps a busy Case delete to 409', async () => {
    const fake = fakeService()
    fake.remove.mockResolvedValue({
      removed: false,
      code: 'case_busy',
      error: 'The Case action is still running.',
      detail: detail(),
    })
    const api = createTestApi(fake.service)

    const response = await api.fetch(request('/v1/cases/case-1', { method: 'DELETE' }))
    expect(response.status).toBe(409)
    const body = (await response.json()) as { error: { code: string } }
    expect(body.error.code).toBe('case_busy')
  })

  it('maps CaseOperationError status, code, and details', async () => {
    const fake = fakeService()
    fake.refreshPlans.mockRejectedValue(
      new CaseOperationError(404, 'thread_not_linked', 'That thread is not linked.', {
        threadID: 'thread-9',
      })
    )
    const api = createTestApi(fake.service)
    const publicThreadID = threadIdentities.publicID('harness-a', 'thread-9')

    const response = await api.fetch(
      request('/v1/cases/case-1/plans/refresh', jsonBody({ threadID: publicThreadID }))
    )
    expect(response.status).toBe(404)
    const body = (await response.json()) as {
      error: { code: string; details?: { threadID: string } }
    }
    expect(body.error.code).toBe('thread_not_linked')
    expect(body.error.details?.threadID).toBe('thread-9')
  })

  it('returns 503 when Case management is not running', async () => {
    const api = createTestApi()

    const response = await api.fetch(request('/v1/cases'))
    expect(response.status).toBe(503)
    const body = (await response.json()) as { error: { code: string } }
    expect(body.error.code).toBe('cases_unavailable')
  })

  it('requires a bearer token and rejects writes from read-only clients', async () => {
    const fake = fakeService()
    const api = createTestApi(fake.service)

    const unauthenticated = await api.fetch(new Request('http://clara.local/v1/cases'))
    expect(unauthenticated.status).toBe(401)

    const readOnly = await api.fetch(
      request('/v1/cases/case-1', {
        method: 'DELETE',
        headers: { authorization: 'Bearer secret', 'x-clara-readonly': '1' },
      })
    )
    expect(readOnly.status).toBe(403)
    expect(fake.remove).not.toHaveBeenCalled()
  })

  it('publishes the Case paths in OpenAPI', async () => {
    const api = createTestApi(fakeService().service)
    const response = await api.fetch(request('/openapi.json'))
    expect(response.status).toBe(200)
    const document = (await response.json()) as {
      paths: Record<
        string,
        {
          get?: { operationId?: string; tags?: string[] }
          post?: { operationId?: string; tags?: string[] }
        }
      >
    }
    expect(document.paths['/v1/cases']?.get?.operationId).toBe('listCases')
    expect(document.paths['/v1/cases']?.post?.operationId).toBe('createCase')
    expect(document.paths['/v1/cases']?.get?.tags).toEqual(['cases'])
    expect(document.paths['/v1/cases/{caseID}']).toBeDefined()
  })
})
