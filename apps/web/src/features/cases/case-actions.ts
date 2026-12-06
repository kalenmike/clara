import type { QueryClient } from '@tanstack/react-query'
import type { ClaraCaseDetail } from '@clara/api-contract'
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

export function updateCaseNotes(client: CaseClient, caseID: string, notes: string) {
  return client.cases.updateNotes({ caseID, notes })
}

export function refreshCasePlans(client: CaseClient, caseID: string, threadID?: string) {
  return client.cases.refreshPlans({ caseID, ...(threadID ? { threadID } : {}) })
}

export function requestCasePlanUpdate(
  client: CaseClient,
  caseID: string,
  threadID: string,
  instruction?: string
) {
  const trimmed = instruction?.trim()
  return client.cases.requestPlanUpdate({
    caseID,
    threadID,
    ...(trimmed ? { instruction: trimmed } : {}),
  })
}

export function closeCase(client: CaseClient, caseID: string) {
  return client.cases.close({ caseID })
}

export function reopenCase(client: CaseClient, caseID: string) {
  return client.cases.reopen({ caseID })
}

export function retryCaseStep(client: CaseClient, caseID: string, step: string) {
  return client.cases.retry({ caseID, step })
}

export function removeCase(client: CaseClient, caseID: string) {
  return client.cases.remove({ caseID })
}

/**
 * Every Case mutation returns the fresh detail. Store it under the detail key so
 * the open page updates immediately, then refresh every loaded list.
 */
export async function storeCaseDetail(cache: CaseCache, detail: ClaraCaseDetail): Promise<void> {
  cache.setQueryData(queryKeys.case(detail.case.id), detail)
  await Promise.all([
    cache.invalidateQueries({ queryKey: queryKeys.case(detail.case.id) }),
    cache.invalidateQueries({ queryKey: queryKeys.casesRoot }),
  ])
}

/** A deleted Case has no detail to keep; refresh the lists and drop the entry. */
export async function forgetCase(cache: CaseCache, caseID: string): Promise<void> {
  cache.removeQueries({ queryKey: queryKeys.case(caseID) })
  await cache.invalidateQueries({ queryKey: queryKeys.casesRoot })
}
