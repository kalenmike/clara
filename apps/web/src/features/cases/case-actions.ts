import type { QueryClient } from '@tanstack/react-query'
import type {
  ClaraCaseDetail,
  ClaraCaseLogCreateBody,
  ClaraCaseLogUpdateBody,
  ClaraCaseThreadRef,
  ClaraCaseUpdateBody,
} from '@clara/api-contract'
import type { ClaraCaseListInput } from '@clara/api-client'
import { queryKeys, type ClaraClient } from '@clara/sdk'

/** The Case calls the web uses; tests can provide only this slice. */
export type CaseClient = Pick<ClaraClient, 'cases'>

/** The cache operations every Case mutation and test needs. */
export type CaseCache = Pick<QueryClient, 'invalidateQueries' | 'removeQueries' | 'setQueryData'>

export function fetchCaseList(client: CaseClient, input?: ClaraCaseListInput) {
  return client.cases.list(input)
}

export function fetchCase(client: CaseClient, caseID: string) {
  return client.cases.get({ caseID })
}

/** Build a create body, omitting blank description and empty initial threads. */
export function caseCreateInput(
  spaceID: string,
  name: string,
  description?: string,
  threads?: readonly ClaraCaseThreadRef[]
): {
  spaceID: string
  name: string
  description?: string
  threads?: ClaraCaseThreadRef[]
} {
  const trimmedName = name.trim()
  const trimmedDescription = description?.trim()
  const initialThreads = threads?.filter((thread) => Boolean(thread.harnessID && thread.threadID))
  return {
    spaceID,
    name: trimmedName,
    ...(trimmedDescription ? { description: trimmedDescription } : {}),
    ...(initialThreads && initialThreads.length > 0 ? { threads: [...initialThreads] } : {}),
  }
}

export function caseUpdateInput(name: string, description: string): ClaraCaseUpdateBody {
  return { name: name.trim(), description: description.trim() }
}

export function caseLogCreateInput(category: string, body: string): ClaraCaseLogCreateBody {
  return { category: category.trim(), body: body.trim() }
}

export function caseLogUpdateInput(category: string, body: string): ClaraCaseLogUpdateBody {
  return { category: category.trim(), body: body.trim() }
}

export function createCase(
  client: CaseClient,
  input: Parameters<CaseClient['cases']['create']>[0]
) {
  return client.cases.create(input)
}

export function updateCase(client: CaseClient, caseID: string, input: ClaraCaseUpdateBody) {
  return client.cases.update({ caseID, ...input })
}

export function archiveCase(client: CaseClient, caseID: string) {
  return client.cases.archive({ caseID })
}

export function unarchiveCase(client: CaseClient, caseID: string) {
  return client.cases.unarchive({ caseID })
}

export function removeCase(client: CaseClient, caseID: string) {
  return client.cases.remove({ caseID })
}

export function addCaseThreads(
  client: CaseClient,
  caseID: string,
  threads: readonly ClaraCaseThreadRef[]
) {
  return client.cases.addThreads({ caseID, threads: [...threads] })
}

export function removeCaseThread(client: CaseClient, caseID: string, thread: ClaraCaseThreadRef) {
  return client.cases.removeThread({
    caseID,
    harnessID: thread.harnessID,
    threadID: thread.threadID,
  })
}

export function createCaseLog(client: CaseClient, caseID: string, input: ClaraCaseLogCreateBody) {
  return client.cases.addLog({ caseID, ...input })
}

export function updateCaseLog(
  client: CaseClient,
  caseID: string,
  logID: string,
  input: ClaraCaseLogUpdateBody
) {
  return client.cases.updateLog({ caseID, logID, ...input })
}

export function removeCaseLog(client: CaseClient, caseID: string, logID: string) {
  return client.cases.removeLog({ caseID, logID })
}

/**
 * Every Case mutation returns the fresh detail. Store it under the detail key so
 * the open page updates immediately, then refresh every loaded list. The refresh
 * is not awaited, so a mutation finishes as soon as the hub has saved it.
 */
export function storeCaseDetail(cache: CaseCache, detail: ClaraCaseDetail): void {
  cache.setQueryData(queryKeys.case(detail.case.id), detail)
  void cache.invalidateQueries({ queryKey: queryKeys.case(detail.case.id) })
  void cache.invalidateQueries({ queryKey: queryKeys.casesRoot })
}

/** A deleted Case has no detail to keep; refresh the lists and drop the entry. */
export function forgetCase(cache: CaseCache, caseID: string): void {
  cache.removeQueries({ queryKey: queryKeys.case(caseID) })
  void cache.invalidateQueries({ queryKey: queryKeys.casesRoot })
}
