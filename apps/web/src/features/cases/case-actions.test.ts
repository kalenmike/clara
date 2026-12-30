import { describe, expect, it, vi } from 'vitest'
import type { ClaraCaseDetail } from '@clara/api-contract'
import { queryKeys } from '@clara/sdk'
import {
  addCaseThreads,
  archiveCase,
  caseCreateInput,
  caseLogCreateInput,
  caseLogUpdateInput,
  caseUpdateInput,
  createCase,
  createCaseLog,
  fetchCase,
  fetchCaseList,
  forgetCase,
  removeCase,
  removeCaseLog,
  removeCaseThread,
  storeCaseDetail,
  unarchiveCase,
  updateCase,
  updateCaseLog,
  type CaseCache,
  type CaseClient,
} from './case-actions'

function makeDetail(): ClaraCaseDetail {
  return {
    case: {
      id: 'case-1',
      spaceID: 'space-1',
      name: 'Case one',
      description: '',
      createdBy: { kind: 'human', id: 'owner', name: 'Owner' },
      createdAt: 1,
      updatedAt: 2,
      explicitThreadCount: 0,
      threadCount: 0,
      logCount: 0,
    },
    threads: [],
    logs: [],
  }
}

function makeClient() {
  const detail = makeDetail()
  const list = vi.fn(async () => ({ data: [] }))
  const get = vi.fn(async () => detail)
  const create = vi.fn(async () => detail)
  const update = vi.fn(async () => detail)
  const archive = vi.fn(async () => detail)
  const unarchive = vi.fn(async () => detail)
  const remove = vi.fn(async () => undefined)
  const addThreads = vi.fn(async () => detail)
  const removeThread = vi.fn(async () => detail)
  const addLog = vi.fn(async () => detail)
  const updateLog = vi.fn(async () => detail)
  const removeLog = vi.fn(async () => detail)

  return {
    client: {
      cases: {
        list,
        get,
        create,
        update,
        archive,
        unarchive,
        remove,
        addThreads,
        removeThread,
        addLog,
        updateLog,
        removeLog,
      },
    } as unknown as CaseClient,
    list,
    get,
    create,
    update,
    archive,
    unarchive,
    remove,
    addThreads,
    removeThread,
    addLog,
    updateLog,
    removeLog,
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
  it('passes the space and view through the list call', async () => {
    const { client, list } = makeClient()

    await fetchCaseList(client, { space: 'space-1', view: 'archived' })

    expect(list).toHaveBeenCalledWith({ space: 'space-1', view: 'archived' })
  })

  it('trims create fields and omits blank description and empty threads', () => {
    expect(caseCreateInput('space-1', '  My case  ', '  Context  ', [])).toEqual({
      spaceID: 'space-1',
      name: 'My case',
      description: 'Context',
    })
    expect(caseCreateInput('space-1', '  My case  ', '   ')).toEqual({
      spaceID: 'space-1',
      name: 'My case',
    })
    expect(
      caseCreateInput('space-1', 'My case', '', [{ harnessID: 'h1', threadID: 't1' }])
    ).toEqual({
      spaceID: 'space-1',
      name: 'My case',
      threads: [{ harnessID: 'h1', threadID: 't1' }],
    })
  })

  it('calls create, get, update, archive, and unarchive with the Case ID', async () => {
    const { client, create, get, update, archive, unarchive } = makeClient()

    await createCase(client, { spaceID: 'space-1', name: 'Case' })
    await fetchCase(client, 'case-1')
    await updateCase(client, 'case-1', caseUpdateInput(' Renamed ', ' Updated '))
    await archiveCase(client, 'case-1')
    await unarchiveCase(client, 'case-1')

    expect(create).toHaveBeenCalledWith({ spaceID: 'space-1', name: 'Case' })
    expect(get).toHaveBeenCalledWith({ caseID: 'case-1' })
    expect(update).toHaveBeenCalledWith({
      caseID: 'case-1',
      name: 'Renamed',
      description: 'Updated',
    })
    expect(archive).toHaveBeenCalledWith({ caseID: 'case-1' })
    expect(unarchive).toHaveBeenCalledWith({ caseID: 'case-1' })
  })

  it('adds and removes linked threads with harness and thread IDs', async () => {
    const { client, addThreads, removeThread } = makeClient()
    const thread = { harnessID: 'h/1', threadID: 't/1' }

    await addCaseThreads(client, 'case-1', [thread])
    await removeCaseThread(client, 'case-1', thread)

    expect(addThreads).toHaveBeenCalledWith({ caseID: 'case-1', threads: [thread] })
    expect(removeThread).toHaveBeenCalledWith({
      caseID: 'case-1',
      harnessID: 'h/1',
      threadID: 't/1',
    })
  })

  it('creates, edits, and deletes log entries with trimmed text', async () => {
    const { client, addLog, updateLog, removeLog } = makeClient()

    await createCaseLog(client, 'case-1', caseLogCreateInput(' Update ', ' Progress '))
    await updateCaseLog(client, 'case-1', 'log-1', caseLogUpdateInput('Decision', ' Chosen '))
    await removeCaseLog(client, 'case-1', 'log-1')

    expect(addLog).toHaveBeenCalledWith({
      caseID: 'case-1',
      category: 'Update',
      body: 'Progress',
    })
    expect(updateLog).toHaveBeenCalledWith({
      caseID: 'case-1',
      logID: 'log-1',
      category: 'Decision',
      body: 'Chosen',
    })
    expect(removeLog).toHaveBeenCalledWith({ caseID: 'case-1', logID: 'log-1' })
  })

  it('deletes a Case by ID', async () => {
    const { client, remove } = makeClient()

    await removeCase(client, 'case-1')

    expect(remove).toHaveBeenCalledWith({ caseID: 'case-1' })
  })
})

describe('case cache updates', () => {
  it('stores the fresh detail and refreshes the detail and every list', () => {
    const { cache, setQueryData, invalidateQueries } = makeCache()
    const detail = makeDetail()

    // Returning a promise would hold the mutation open until the lists reload.
    expect(storeCaseDetail(cache, detail)).toBeUndefined()

    expect(setQueryData).toHaveBeenCalledWith(queryKeys.case('case-1'), detail)
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: queryKeys.case('case-1') })
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: queryKeys.casesRoot })
  })

  it('drops a deleted detail and refreshes every list', () => {
    const { cache, removeQueries, invalidateQueries } = makeCache()

    forgetCase(cache, 'case-1')

    expect(removeQueries).toHaveBeenCalledWith({ queryKey: queryKeys.case('case-1') })
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: queryKeys.casesRoot })
  })
})
