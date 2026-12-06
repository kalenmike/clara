import type { QueryClient } from '@tanstack/react-query'
import type { ClaraCaseDetail } from '@clara/api-contract'
import type { ClaraCaseListInput } from '@clara/api-client'
import { ClaraApiError, queryKeys, type ClaraClient } from '@clara/sdk'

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

/** The body the hub accepts for a manually created draft Case. */
export type CreateCaseInput = {
  title?: string
  notes?: string
  spaceID: string
  projectID: string
}

export function createCase(client: CaseClient, input: CreateCaseInput) {
  return client.cases.create(input)
}

/** Build a create body, omitting blank title and notes so the hub supplies defaults. */
export function caseCreateInput(
  spaceID: string,
  projectID: string,
  title: string,
  notes: string
): CreateCaseInput {
  const trimmedTitle = title.trim()
  const trimmedNotes = notes.trim()
  return {
    spaceID,
    projectID,
    ...(trimmedTitle ? { title: trimmedTitle } : {}),
    ...(trimmedNotes ? { notes: trimmedNotes } : {}),
  }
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

/**
 * A partial delete still has a Case and a set of failed threads. The hub sends
 * the fresh detail in the API error, so recover it before the caller's toast.
 */
export async function recoverCaseFromError(
  cache: CaseCache,
  caseID: string,
  cause: unknown
): Promise<ClaraCaseDetail | undefined> {
  const detail = caseDetailFromError(cause)
  if (detail) {
    cache.setQueryData(queryKeys.case(caseID), detail)
    await cache.invalidateQueries({ queryKey: queryKeys.case(caseID) })
  }
  await cache.invalidateQueries({ queryKey: queryKeys.casesRoot })
  return detail
}

function caseDetailFromError(cause: unknown): ClaraCaseDetail | undefined {
  if (!(cause instanceof ClaraApiError)) return undefined
  const details = cause.details
  if (isCaseDetail(details)) return details
  if (isRecord(details) && isCaseDetail(details.detail)) return details.detail
  return undefined
}

function isCaseDetail(value: unknown): value is ClaraCaseDetail {
  if (!isRecord(value) || !isRecord(value.case)) return false
  return (
    typeof value.case.id === 'string' &&
    typeof value.case.threadID === 'string' &&
    typeof value.case.status === 'string' &&
    typeof value.request === 'string' &&
    typeof value.notes === 'string' &&
    Array.isArray(value.revisions) &&
    Array.isArray(value.threads) &&
    Array.isArray(value.steps)
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
