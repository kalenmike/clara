import type { ClaraThread } from '@clara/api-contract'
import type { HistoryThreadRecord } from './store.ts'

const EMPTY_TOKENS = {
  input: 0,
  output: 0,
  reasoning: 0,
  cache: { read: 0, write: 0 },
}

/** Build the public thread shape for a retained transcript or tombstone. */
export function toHistoryThread(record: HistoryThreadRecord): ClaraThread {
  return {
    id: record.id,
    harnessID: record.harnessID,
    harnessThreadID: record.harnessThreadID,
    harnessProjectID: record.harnessProjectID ?? 'global',
    ...(record.spaceID ? { spaceID: record.spaceID } : {}),
    ...(record.projectID ? { projectID: record.projectID } : {}),
    ...(record.parentID ? { parentID: record.parentID } : {}),
    ...(record.title ? { title: record.title } : {}),
    ...(record.agent ? { agent: record.agent } : {}),
    ...(record.model ? { model: record.model } : {}),
    ...(record.outcome ? { outcome: record.outcome } : {}),
    cost: record.cost ?? 0,
    tokens: record.tokens ?? EMPTY_TOKENS,
    time: {
      created: record.createdAt ?? record.capturedAt,
      updated: record.updatedAt ?? record.capturedAt,
      ...(record.idleAt !== undefined ? { idle: record.idleAt } : {}),
      ...(record.archivedAt !== undefined ? { archived: record.archivedAt } : {}),
    },
    location: record.location ?? { directory: '' },
    history: {
      status: record.status,
      capturedAt: record.capturedAt,
      ...(record.truncated ? { truncated: true } : {}),
      ...(record.exportedAt !== undefined ? { exportedAt: record.exportedAt } : {}),
      ...(record.lastExportID ? { exportID: record.lastExportID } : {}),
      messageCount: record.messageCount,
    },
  }
}
