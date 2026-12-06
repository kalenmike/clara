import type {
  ClaraCaseCompletion,
  ClaraCaseDetail,
  ClaraCaseRevision,
  ClaraCaseStep,
  ClaraCaseSummary,
  ClaraCaseThread,
} from '@clara/api-contract'
import type { CaseRecord, CaseRevision, CaseStep, CaseThreadRecord } from './store.ts'

const TEMPORARY_TITLE = 'Untitled case'

/** Map a stored harness thread ID to the public thread ID clients see. */
export type ThreadIDResolver = (harnessID: string | undefined, threadID: string) => string

export function toCaseSummary(
  record: CaseRecord,
  resolveThreadID?: ThreadIDResolver
): ClaraCaseSummary {
  const threadID = record.threadID
    ? (resolveThreadID?.(record.harnessID, record.threadID) ?? record.threadID)
    : undefined
  return {
    id: record.id,
    ...(threadID !== undefined ? { threadID } : {}),
    ...(record.harnessID !== undefined ? { harnessID: record.harnessID } : {}),
    ...(record.spaceID ? { spaceID: record.spaceID } : {}),
    ...(record.projectID ? { projectID: record.projectID } : {}),
    title: record.title?.trim() || TEMPORARY_TITLE,
    status: record.status,
    stage: record.stage,
    ...(record.summary ? { summary: record.summary } : {}),
    ...(record.summaryError ? { summaryError: record.summaryError } : {}),
    ...(record.intentSummary ? { intentSummary: record.intentSummary } : {}),
    ...(record.outcomeSummary ? { outcomeSummary: record.outcomeSummary } : {}),
    completion: completion(record.completion),
    subthreadCount: record.subthreadCount,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    ...(record.closedAt !== undefined ? { closedAt: record.closedAt } : {}),
  }
}

export function toCaseThread(
  record: CaseThreadRecord,
  resolveThreadID?: ThreadIDResolver
): ClaraCaseThread {
  return {
    harnessID: record.harnessID,
    threadID: resolveThreadID?.(record.harnessID, record.threadID) ?? record.threadID,
    role: record.role,
    title: record.title?.trim() || 'Untitled thread',
    ...(record.agent ? { agent: record.agent } : {}),
    ...(record.status ? { status: record.status } : {}),
    completion: completion(record.completion),
    ...(record.todos ? { todos: record.todos } : {}),
    ...(record.todosUnavailable ? { todosUnavailable: true } : {}),
    archived: record.archived,
    updatedAt: record.updatedAt,
  }
}

export function toCaseRevision(record: CaseRevision): ClaraCaseRevision {
  return {
    id: record.id,
    kind: record.kind,
    schemaVersion: record.schemaVersion,
    summary: record.summary,
    ...(record.intent ? { intent: record.intent } : {}),
    ...(record.outcome ? { outcome: record.outcome } : {}),
    ...(record.comparison ? { comparison: record.comparison } : {}),
    ...(record.scope ? { scope: record.scope } : {}),
    ...(record.nonGoals ? { nonGoals: record.nonGoals } : {}),
    ...(record.completed ? { completed: record.completed } : {}),
    ...(record.incomplete ? { incomplete: record.incomplete } : {}),
    ...(record.model ? { model: record.model } : {}),
    ...(record.provider ? { provider: record.provider } : {}),
    ...(record.runID ? { runID: record.runID } : {}),
    state: record.state,
    ...(record.error ? { error: record.error } : {}),
    createdAt: record.createdAt,
  }
}

export function toCaseStep(record: CaseStep): ClaraCaseStep {
  return {
    step: record.step,
    status: record.status,
    ...(record.error ? { error: record.error } : {}),
    ...(record.startedAt !== undefined ? { startedAt: record.startedAt } : {}),
    ...(record.finishedAt !== undefined ? { finishedAt: record.finishedAt } : {}),
  }
}

export function toCaseDetail(
  input: {
    case: CaseRecord
    threads: CaseThreadRecord[]
    revisions: CaseRevision[]
    steps: CaseStep[]
  },
  resolveThreadID?: ThreadIDResolver
): ClaraCaseDetail {
  return {
    case: toCaseSummary(input.case, resolveThreadID),
    request: input.case.request,
    notes: input.case.notes,
    revisions: input.revisions.map(toCaseRevision),
    threads: input.threads.map((thread) => toCaseThread(thread, resolveThreadID)),
    steps: input.steps.map(toCaseStep),
  }
}

function completion(input: {
  completed: number
  total: number
  rate?: number
}): ClaraCaseCompletion {
  return {
    completed: input.completed,
    total: input.total,
    ...(input.rate === undefined ? {} : { rate: input.rate }),
  }
}
