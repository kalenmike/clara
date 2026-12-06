import { describe, expect, it, vi } from 'vitest'
import type { ClaraCaseDetail } from '@clara/api-contract'
import { ClaraApiError, queryKeys } from '@clara/sdk'
import {
  caseCreateInput,
  closeCase,
  createCase,
  fetchCaseList,
  forgetCase,
  recoverCaseFromError,
  requestCasePlanUpdate,
  storeCaseDetail,
  updateCaseNotes,
  type CaseCache,
  type CaseClient,
} from './case-actions'

function makeDetail(): ClaraCaseDetail {
  return {
    case: {
      id: 'case-1',
      threadID: 'thread-1',
      harnessID: 'harness-1',
      title: 'Case one',
      status: 'active',
      stage: 'tracking',
      completion: { completed: 1, total: 2, rate: 0.5 },
      subthreadCount: 0,
      createdAt: 1,
      updatedAt: 2,
    },
    request: 'Do the work',
    notes: '',
    revisions: [],
    threads: [],
    steps: [],
  }
}

function makeClient() {
  const detail = makeDetail()
  const list = vi.fn(async () => ({ data: [] }))
  const get = vi.fn(async () => detail)
  const create = vi.fn(async () => detail)
  const updateNotes = vi.fn(async () => detail)
  const refreshPlans = vi.fn(async () => detail)
  const requestPlanUpdate = vi.fn(async () => detail)
  const close = vi.fn(async () => detail)
  const reopen = vi.fn(async () => detail)
  const retry = vi.fn(async () => detail)
  const remove = vi.fn(async () => undefined)

  return {
    client: {
      cases: {
        list,
        get,
        create,
        updateNotes,
        refreshPlans,
        requestPlanUpdate,
        close,
        reopen,
        retry,
        remove,
      },
    } as unknown as CaseClient,
    list,
    get,
    create,
    updateNotes,
    refreshPlans,
    requestPlanUpdate,
    close,
    remove,
  }
}

function makeCache() {
  const setQueryData = vi.fn()
  const invalidateQueries = vi.fn(async () => undefined)
  const removeQueries = vi.fn()
  return {
    cache: { setQueryData, invalidateQueries, removeQueries } as unknown as CaseCache,
    setQueryData,
    invalidateQueries,
    removeQueries,
  }
}

describe('case client actions', () => {
  it('passes the space and status filter through the list call', async () => {
    const { client, list } = makeClient()

    await fetchCaseList(client, { space: 'space-1', status: 'active' })

    expect(list).toHaveBeenCalledWith({ space: 'space-1', status: 'active' })
  })

  it('creates a draft Case with the required Space and Project', async () => {
    const { client, create } = makeClient()

    await createCase(client, { spaceID: 'space-1', projectID: 'project-1' })

    expect(create).toHaveBeenCalledWith({ spaceID: 'space-1', projectID: 'project-1' })
  })

  it('trims optional create fields and omits blanks', () => {
    expect(caseCreateInput('space-1', 'project-1', '  My case  ', '  Remember this  ')).toEqual({
      spaceID: 'space-1',
      projectID: 'project-1',
      title: 'My case',
      notes: 'Remember this',
    })
    expect(caseCreateInput('space-1', 'project-1', '   ', '   ')).toEqual({
      spaceID: 'space-1',
      projectID: 'project-1',
    })
  })

  it('updates notes with the Case ID and body', async () => {
    const { client, updateNotes } = makeClient()

    await updateCaseNotes(client, 'case-1', 'Remember the follow-up')

    expect(updateNotes).toHaveBeenCalledWith({ caseID: 'case-1', notes: 'Remember the follow-up' })
  })

  it('trims a plan instruction and omits an empty one', async () => {
    const { client, requestPlanUpdate } = makeClient()

    await requestCasePlanUpdate(client, 'case-1', 'thread-1', '  add a test step  ')
    await requestCasePlanUpdate(client, 'case-1', 'thread-1', '   ')

    expect(requestPlanUpdate).toHaveBeenNthCalledWith(1, {
      caseID: 'case-1',
      threadID: 'thread-1',
      instruction: 'add a test step',
    })
    expect(requestPlanUpdate).toHaveBeenNthCalledWith(2, {
      caseID: 'case-1',
      threadID: 'thread-1',
    })
  })

  it('closes a Case by ID', async () => {
    const { client, close } = makeClient()

    await closeCase(client, 'case-1')

    expect(close).toHaveBeenCalledWith({ caseID: 'case-1' })
  })
})

describe('case cache updates', () => {
  it('stores the fresh detail and refreshes every list', async () => {
    const { cache, setQueryData, invalidateQueries } = makeCache()
    const detail = makeDetail()

    await storeCaseDetail(cache, detail)

    expect(setQueryData).toHaveBeenCalledWith(queryKeys.case('case-1'), detail)
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: queryKeys.case('case-1') })
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: queryKeys.casesRoot })
  })

  it('drops a deleted detail and refreshes every list', async () => {
    const { cache, removeQueries, invalidateQueries } = makeCache()

    await forgetCase(cache, 'case-1')

    expect(removeQueries).toHaveBeenCalledWith({ queryKey: queryKeys.case('case-1') })
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: queryKeys.casesRoot })
  })
})

describe('case error recovery', () => {
  it('seeds the partial delete detail from the hub error before refreshing lists', async () => {
    const { cache, setQueryData, invalidateQueries } = makeCache()
    const detail = makeDetail()
    const error = new ClaraApiError(
      502,
      'case_partial_failure',
      '1 of 2 linked threads could not be deleted',
      detail
    )

    const recovered = await recoverCaseFromError(cache, 'case-1', error)

    expect(recovered).toEqual(detail)
    expect(setQueryData).toHaveBeenCalledWith(queryKeys.case('case-1'), detail)
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: queryKeys.case('case-1') })
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: queryKeys.casesRoot })
  })

  it('still refreshes the lists when the error has no Case detail', async () => {
    const { cache, setQueryData, invalidateQueries } = makeCache()

    const recovered = await recoverCaseFromError(cache, 'case-1', new Error('network'))

    expect(recovered).toBeUndefined()
    expect(setQueryData).not.toHaveBeenCalled()
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: queryKeys.casesRoot })
  })
})
