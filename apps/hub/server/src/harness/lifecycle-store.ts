import type { PanelHarnessLifecycleReason } from '@clara/shared-types'
import type { ClaraDatabase } from '../store/database.ts'
import type {
  AdapterLifecycleDesired,
  AdapterLifecycleDispatch,
  AdapterLifecyclePhase,
  AdapterLifecycleRecord,
} from './lifecycle.ts'

type LifecycleRow = {
  target: string
  desired: string
  phase: string
  attempt_id: string | null
  requested_at: number
  deadline_at: number | null
  dispatch_state: string
  error_code: string | null
  error_message: string | null
  error_at: number | null
  updated_at: number
}

export class AdapterLifecycleStore {
  private readonly db: ClaraDatabase

  constructor(db: ClaraDatabase) {
    this.db = db
  }

  get(target: string): AdapterLifecycleRecord | undefined {
    const row = this.db
      .prepare(
        `SELECT target, desired, phase, attempt_id, requested_at, deadline_at,
                dispatch_state, error_code, error_message, error_at, updated_at
           FROM adapter_lifecycle WHERE target = ?`
      )
      .get(target) as LifecycleRow | undefined
    return row ? fromRow(row) : undefined
  }

  list(): AdapterLifecycleRecord[] {
    const rows = this.db
      .prepare(
        `SELECT target, desired, phase, attempt_id, requested_at, deadline_at,
                dispatch_state, error_code, error_message, error_at, updated_at
           FROM adapter_lifecycle`
      )
      .all() as LifecycleRow[]
    return rows.map(fromRow)
  }

  put(record: AdapterLifecycleRecord): void {
    this.db
      .prepare(
        `INSERT INTO adapter_lifecycle (
           target, desired, phase, attempt_id, requested_at, deadline_at,
           dispatch_state, error_code, error_message, error_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(target) DO UPDATE SET
           desired = excluded.desired,
           phase = excluded.phase,
           attempt_id = excluded.attempt_id,
           requested_at = excluded.requested_at,
           deadline_at = excluded.deadline_at,
           dispatch_state = excluded.dispatch_state,
           error_code = excluded.error_code,
           error_message = excluded.error_message,
           error_at = excluded.error_at,
           updated_at = excluded.updated_at`
      )
      .run(
        record.target,
        record.desired,
        record.phase,
        record.attemptID ?? null,
        record.requestedAt,
        record.deadlineAt ?? null,
        record.dispatch,
        record.error ?? null,
        record.errorMessage ?? null,
        record.errorAt ?? null,
        record.updatedAt
      )
  }
}

function fromRow(row: LifecycleRow): AdapterLifecycleRecord {
  return {
    target: row.target,
    desired: row.desired as AdapterLifecycleDesired,
    phase: row.phase as AdapterLifecyclePhase,
    ...(row.attempt_id ? { attemptID: row.attempt_id } : {}),
    requestedAt: row.requested_at,
    ...(row.deadline_at !== null ? { deadlineAt: row.deadline_at } : {}),
    dispatch: row.dispatch_state as AdapterLifecycleDispatch,
    ...(row.error_code ? { error: row.error_code as PanelHarnessLifecycleReason } : {}),
    ...(row.error_message ? { errorMessage: row.error_message } : {}),
    ...(row.error_at !== null ? { errorAt: row.error_at } : {}),
    updatedAt: row.updated_at,
  }
}
