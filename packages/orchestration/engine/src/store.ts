import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { openSqlite, type SqliteDatabase } from '@clara/sqlite'
import type { RoutingScopeType, RoutingSelection, ScriptSpec } from './types.ts'

export type Row = Record<string, unknown>

export interface RunRow extends Row {
  id: number
  workspace: string
  prompt: string
  target: string
  state: string
  root_run_id: number
  parent_run_id: number | null
  parent_step_path: string | null
  origin_thread_id: string | null
  origin_harness: string | null
  origin_agent: string | null
  /** Absolute workspace where the origin adapter runs the steps. */
  origin_workspace?: string | null
  /** Machine name of the host that started the run, when known. */
  origin_machine?: string | null
  origin_kind: string
  pipeline_ref: string
  snapshot: string
  hash: string
  enforcement: string
  notification: string | null
  created_at: string
  updated_at: string
  finished_at: string | null
  error: string | null
}

export interface StepRow extends Row {
  id: number
  run_id: number
  path: string
  parent_path: string | null
  name: string
  type: string
  status: string
  attempt: number
  max_attempts: number
  prompt: string | null
  /** Present only on a script step detail read; the command lives in the snapshot. */
  script?: ScriptSpec
  model: string | null
  provider: string | null
  policy: string | null
  limits: string | null
  /** Resolved directory for a wrapper scope container. Null outside a scope. */
  workspace: string | null
  background: number
  result: string | null
  error: string | null
  recovery_cycles: number
  recovered: number
  recovered_by: string | null
  lease_id: string | null
  lease_owner: string | null
  lease_expires_at: string | null
  heartbeat_at: string | null
  started_at: string | null
  finished_at: string | null
  current_attempt_id: number | null
  turns: number
  tokens: number
  tool_calls: number
  violations: number
  created_at: string
  updated_at: string
}

/**
 * One row per claim. `steps` keeps the live projection; this table is the
 * append-only history so retries can be inspected without losing usage,
 * timings, errors, or results.
 */
export interface StepAttemptRow extends Row {
  id: number
  run_id: number
  step_path: string
  attempt: number
  status: string
  turns: number
  tokens: number
  tool_calls: number
  violations: number
  budget_exhausted: number
  exit_code: number | null
  error: string | null
  result: string | null
  model: string | null
  provider: string | null
  started_at: string | null
  finished_at: string | null
  created_at: string
  updated_at: string
}

/** One persisted routing layer for a workspace. */
export interface RoutingScopeRow extends Row {
  workspace: string
  scope_type: RoutingScopeType
  scope_id: string
  adapter: string | null
  provider: string | null
  model: string | null
  updated_at: string
}

/** A run row safe to return to MCP callers: the pinned tree stays internal. */
export type RunSummary = Omit<RunRow, 'snapshot'>

/**
 * A step row safe to return to MCP callers. Prompts, policy, limits, and lease
 * credentials are available only from the step detail endpoint; results stay
 * because status answers report what a step produced.
 */
export type StepSummary = Omit<
  StepRow,
  'prompt' | 'script' | 'policy' | 'limits' | 'lease_id' | 'lease_owner' | 'lease_expires_at'
>

export function runSummary(run: RunRow): RunSummary {
  const { snapshot: _snapshot, ...summary } = run
  return summary
}

export function stepSummary(step: StepRow): StepSummary {
  const {
    prompt: _prompt,
    script: _script,
    policy: _policy,
    limits: _limits,
    lease_id: _leaseId,
    lease_owner: _leaseOwner,
    lease_expires_at: _leaseExpiresAt,
    ...summary
  } = step
  return summary
}

export interface AlertRow extends Row {
  id: number
  run_id: number
  step_path: string | null
  kind: string
  title: string
  body: string
  status: string
  created_at: string
  resolved_at: string | null
}

export interface EventRow extends Row {
  id: number
  run_id: number
  attempt_id: number | null
  type: string
  payload: string
  created_at: string
}

export interface AdapterRow extends Row {
  id: string
  /** Shared id of one runner process that serves several workspaces. */
  runner_id: string | null
  harness: string
  role: string
  machine: string | null
  labels: string
  platform: string | null
  version: string | null
  thread_id: string | null
  workspace: string
  capabilities: string
  heartbeat_at: string
  created_at: string
}

export interface DeliveryClaimResult {
  terminal: boolean
  alerts: number[]
}

export const now = (): string => new Date().toISOString()

export class Store {
  readonly db: SqliteDatabase

  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
    this.db = openSqlite(path)
    this.db.pragma('journal_mode = WAL')
    this.db.pragma('foreign_keys = ON')
    this.db.pragma('busy_timeout = 5000')
    this.migrate()
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        workspace TEXT NOT NULL,
        prompt TEXT NOT NULL,
        target TEXT NOT NULL,
        state TEXT NOT NULL,
        root_run_id INTEGER NOT NULL,
        parent_run_id INTEGER,
        parent_step_path TEXT,
        origin_thread_id TEXT,
        origin_harness TEXT,
        origin_agent TEXT,
        origin_workspace TEXT,
        origin_kind TEXT NOT NULL DEFAULT 'human',
        pipeline_ref TEXT NOT NULL,
        snapshot TEXT NOT NULL,
        hash TEXT NOT NULL,
        enforcement TEXT NOT NULL DEFAULT 'observed',
        notification TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        finished_at TEXT,
        error TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_runs_state ON runs (state, id);
      CREATE INDEX IF NOT EXISTS idx_runs_parent ON runs (parent_run_id, id);

      CREATE TABLE IF NOT EXISTS step_attempts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        step_path TEXT NOT NULL,
        attempt INTEGER NOT NULL,
        status TEXT NOT NULL,
        turns INTEGER NOT NULL DEFAULT 0,
        tokens INTEGER NOT NULL DEFAULT 0,
        tool_calls INTEGER NOT NULL DEFAULT 0,
        violations INTEGER NOT NULL DEFAULT 0,
        budget_exhausted INTEGER NOT NULL DEFAULT 0,
        error TEXT,
        result TEXT,
        model TEXT,
        provider TEXT,
        started_at TEXT,
        finished_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (run_id, step_path, attempt)
      );
      CREATE INDEX IF NOT EXISTS idx_attempts_run ON step_attempts (run_id, id);

      CREATE TABLE IF NOT EXISTS steps (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        path TEXT NOT NULL,
        parent_path TEXT,
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        status TEXT NOT NULL,
        attempt INTEGER NOT NULL DEFAULT 0,
        max_attempts INTEGER NOT NULL DEFAULT 3,
        prompt TEXT,
        model TEXT,
        provider TEXT,
        policy TEXT,
        limits TEXT,
        workspace TEXT,
        background INTEGER NOT NULL DEFAULT 0,
        result TEXT,
        error TEXT,
        recovery_cycles INTEGER NOT NULL DEFAULT 0,
        recovered INTEGER NOT NULL DEFAULT 0,
        recovered_by TEXT,
        lease_id TEXT,
        lease_owner TEXT,
        lease_expires_at TEXT,
        heartbeat_at TEXT,
        started_at TEXT,
        finished_at TEXT,
        current_attempt_id INTEGER REFERENCES step_attempts(id) ON DELETE SET NULL,
        turns INTEGER NOT NULL DEFAULT 0,
        tokens INTEGER NOT NULL DEFAULT 0,
        tool_calls INTEGER NOT NULL DEFAULT 0,
        violations INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (run_id, path)
      );
      CREATE INDEX IF NOT EXISTS idx_steps_run ON steps (run_id, id);
      CREATE INDEX IF NOT EXISTS idx_steps_status ON steps (status);

      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        attempt_id INTEGER REFERENCES step_attempts(id) ON DELETE SET NULL,
        type TEXT NOT NULL,
        payload TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_events_run ON events (run_id, id);

      CREATE TABLE IF NOT EXISTS alerts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        step_path TEXT,
        kind TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open',
        created_at TEXT NOT NULL,
        resolved_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_alerts_open ON alerts (status, id);
      CREATE INDEX IF NOT EXISTS idx_alerts_run ON alerts (run_id, id);

      CREATE TABLE IF NOT EXISTS adapters (
        id TEXT PRIMARY KEY,
        runner_id TEXT,
        harness TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'harness',
        machine TEXT,
        labels TEXT NOT NULL DEFAULT '[]',
        thread_id TEXT,
        workspace TEXT NOT NULL,
        capabilities TEXT NOT NULL,
        heartbeat_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_adapters_workspace ON adapters (workspace, heartbeat_at);

      CREATE TABLE IF NOT EXISTS routing_scopes (
        workspace TEXT NOT NULL,
        scope_type TEXT NOT NULL,
        scope_id TEXT NOT NULL,
        adapter TEXT,
        provider TEXT,
        model TEXT,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (workspace, scope_type, scope_id)
      );

      CREATE TABLE IF NOT EXISTS delivery_claims (
        run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        ref_id INTEGER NOT NULL,
        thread_id TEXT,
        created_at TEXT NOT NULL,
        PRIMARY KEY (kind, ref_id)
      );
      CREATE INDEX IF NOT EXISTS idx_delivery_claims_run ON delivery_claims (run_id, kind);
    `)
    // Rename the Clara conversation columns in place. Existing databases keep
    // their runs, adapters, and delivery claims; fresh databases already use
    // the thread names from the CREATE TABLE statements above.
    this.copyColumn('runs', 'origin_session_id', 'origin_thread_id', 'TEXT')
    this.copyColumn('delivery_claims', 'session_id', 'thread_id', 'TEXT')
    this.copyColumn('adapters', 'session_id', 'thread_id', 'TEXT')
    this.ensureColumn('runs', 'origin_workspace', 'TEXT')
    this.ensureColumn('runs', 'origin_machine', 'TEXT')
    this.ensureColumn('steps', 'provider', 'TEXT')
    this.ensureColumn('steps', 'workspace', 'TEXT')
    this.ensureColumn('steps', 'current_attempt_id', 'INTEGER')
    this.ensureColumn('steps', 'recovery_cycles', 'INTEGER NOT NULL DEFAULT 0')
    this.ensureColumn('steps', 'recovered', 'INTEGER NOT NULL DEFAULT 0')
    this.ensureColumn('steps', 'recovered_by', 'TEXT')
    this.ensureColumn('events', 'attempt_id', 'INTEGER')
    this.ensureColumn('step_attempts', 'budget_exhausted', 'INTEGER NOT NULL DEFAULT 0')
    this.ensureColumn('step_attempts', 'exit_code', 'INTEGER')
    this.ensureColumn('adapters', 'runner_id', 'TEXT')
    this.ensureColumn('adapters', 'role', "TEXT NOT NULL DEFAULT 'harness'")
    this.ensureColumn('adapters', 'machine', 'TEXT')
    this.ensureColumn('adapters', 'labels', "TEXT NOT NULL DEFAULT '[]'")
    this.ensureColumn('adapters', 'platform', 'TEXT')
    this.ensureColumn('adapters', 'version', 'TEXT')
  }

  /** Run a callback in one SQLite transaction (savepoints when nested). */
  transaction<T>(fn: () => T): T {
    return this.db.transaction(fn)()
  }

  private ensureColumn(table: string, column: string, type: string): void {
    const columns = this.db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>
    if (columns.some((entry) => entry.name === column)) return
    this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`)
  }

  /**
   * Move a legacy Clara conversation column to its thread name. The new column
   * is added when needed, existing values are copied, and the old column is
   * dropped when SQLite can do so safely. A database that cannot drop the old
   * column keeps it, with the copied values still in place.
   */
  private copyColumn(table: string, from: string, to: string, type: string): void {
    const columns = this.db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>
    const names = new Set(columns.map((entry) => entry.name))
    if (!names.has(from)) return
    if (!names.has(to)) this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${to} ${type}`)
    this.db.exec(`UPDATE ${table} SET ${to} = ${from} WHERE ${to} IS NULL AND ${from} IS NOT NULL`)
    try {
      this.db.exec(`ALTER TABLE ${table} DROP COLUMN ${from}`)
    } catch {
      // Older SQLite builds cannot drop columns. The new column is populated,
      // so the legacy column is ignored and the data is not lost.
    }
  }

  run(id: number): RunRow | undefined {
    return this.db.prepare('SELECT * FROM runs WHERE id = ?').get(id) as RunRow | undefined
  }

  runs(): RunRow[] {
    return this.db.prepare('SELECT * FROM runs ORDER BY id DESC').all() as RunRow[]
  }

  activeRuns(): RunRow[] {
    return this.db
      .prepare("SELECT * FROM runs WHERE state IN ('queued','running','waiting') ORDER BY id")
      .all() as RunRow[]
  }

  steps(runID: number): StepRow[] {
    return this.db
      .prepare('SELECT * FROM steps WHERE run_id = ? ORDER BY id')
      .all(runID) as StepRow[]
  }

  step(runID: number, path: string): StepRow | undefined {
    return this.db.prepare('SELECT * FROM steps WHERE run_id = ? AND path = ?').get(runID, path) as
      StepRow | undefined
  }

  stepAttempts(runID: number, path?: string): StepAttemptRow[] {
    if (path === undefined) {
      return this.db
        .prepare('SELECT * FROM step_attempts WHERE run_id = ? ORDER BY id')
        .all(runID) as StepAttemptRow[]
    }
    return this.db
      .prepare('SELECT * FROM step_attempts WHERE run_id = ? AND step_path = ? ORDER BY attempt')
      .all(runID, path) as StepAttemptRow[]
  }

  stepAttempt(runID: number, path: string, attempt: number): StepAttemptRow | undefined {
    return this.db
      .prepare('SELECT * FROM step_attempts WHERE run_id = ? AND step_path = ? AND attempt = ?')
      .get(runID, path, attempt) as StepAttemptRow | undefined
  }

  insertStepAttempt(input: {
    run_id: number
    step_path: string
    attempt: number
    status: string
    model?: string | null
    provider?: string | null
    started_at?: string | null
  }): StepAttemptRow {
    const at = now()
    const info = this.db
      .prepare(
        `INSERT INTO step_attempts
          (run_id, step_path, attempt, status, model, provider, started_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        input.run_id,
        input.step_path,
        input.attempt,
        input.status,
        input.model ?? null,
        input.provider ?? null,
        input.started_at ?? at,
        at,
        at
      )
    return this.db
      .prepare('SELECT * FROM step_attempts WHERE id = ?')
      .get(info.lastInsertRowid) as StepAttemptRow
  }

  updateStepAttempt(id: number, fields: Partial<Record<string, unknown>>): void {
    const entries = Object.entries(fields)
    if (!entries.length) return
    const set = entries.map(([key]) => `${key} = ?`).join(', ')
    this.db
      .prepare(`UPDATE step_attempts SET ${set}, updated_at = ? WHERE id = ?`)
      .run(...entries.map(([, value]) => value), now(), id)
  }

  childRuns(runID: number, stepPath: string): RunRow[] {
    return this.db
      .prepare('SELECT * FROM runs WHERE parent_run_id = ? AND parent_step_path = ? ORDER BY id')
      .all(runID, stepPath) as RunRow[]
  }

  insertRun(input: {
    workspace: string
    prompt: string
    target: string
    root_run_id: number
    parent_run_id: number | null
    parent_step_path: string | null
    origin_thread_id: string | null
    origin_harness: string | null
    origin_agent: string | null
    origin_workspace?: string | null
    origin_machine?: string | null
    origin_kind: string
    pipeline_ref: string
    snapshot: string
    hash: string
    enforcement: string
    notification: string | null
  }): RunRow {
    const at = now()
    const info = this.db
      .prepare(
        `INSERT INTO runs
          (workspace, prompt, target, state, root_run_id, parent_run_id, parent_step_path,
           origin_thread_id, origin_harness, origin_agent, origin_workspace, origin_machine,
           origin_kind, pipeline_ref, snapshot, hash, enforcement, notification,
           created_at, updated_at)
         VALUES (?, ?, ?, 'queued', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        input.workspace,
        input.prompt,
        input.target,
        input.root_run_id,
        input.parent_run_id,
        input.parent_step_path,
        input.origin_thread_id,
        input.origin_harness,
        input.origin_agent,
        input.origin_workspace ?? null,
        input.origin_machine ?? null,
        input.origin_kind,
        input.pipeline_ref,
        input.snapshot,
        input.hash,
        input.enforcement,
        input.notification,
        at,
        at
      )
    return this.run(Number(info.lastInsertRowid)) as RunRow
  }

  updateRun(id: number, fields: Partial<Record<string, unknown>>): void {
    const entries = Object.entries(fields)
    if (!entries.length) return
    const set = entries.map(([key]) => `${key} = ?`).join(', ')
    this.db
      .prepare(`UPDATE runs SET ${set}, updated_at = ? WHERE id = ?`)
      .run(...entries.map(([, value]) => value), now(), id)
  }

  ensureStep(
    run: RunRow,
    node: {
      path: string
      parent_path: string | null
      name: string
      type: string
      prompt?: string
      model?: string
      provider?: string
      policy?: unknown
      limits?: unknown
      background?: boolean
      max_attempts?: number
    }
  ): StepRow {
    const existing = this.step(Number(run.id), node.path)
    if (existing) return existing
    const at = now()
    this.db
      .prepare(
        `INSERT INTO steps
          (run_id, path, parent_path, name, type, status, attempt, max_attempts, prompt,
           model, provider, policy, limits, background, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'pending', 0, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        run.id,
        node.path,
        node.parent_path,
        node.name,
        node.type,
        node.max_attempts ?? 3,
        node.prompt ?? null,
        node.model ?? null,
        node.provider ?? null,
        node.policy === undefined ? null : JSON.stringify(node.policy),
        node.limits === undefined ? null : JSON.stringify(node.limits),
        node.background ? 1 : 0,
        at,
        at
      )
    return this.step(Number(run.id), node.path) as StepRow
  }

  updateStep(id: number, fields: Partial<Record<string, unknown>>): void {
    const entries = Object.entries(fields)
    if (!entries.length) return
    const set = entries.map(([key]) => `${key} = ?`).join(', ')
    this.db
      .prepare(`UPDATE steps SET ${set}, updated_at = ? WHERE id = ?`)
      .run(...entries.map(([, value]) => value), now(), id)
  }

  event(
    runID: number,
    type: string,
    payload: Record<string, unknown>,
    attemptID?: number | null
  ): EventRow {
    const at = now()
    const info = this.db
      .prepare(
        'INSERT INTO events (run_id, attempt_id, type, payload, created_at) VALUES (?, ?, ?, ?, ?)'
      )
      .run(runID, attemptID ?? null, type, JSON.stringify(payload), at)
    return this.db
      .prepare('SELECT * FROM events WHERE id = ?')
      .get(info.lastInsertRowid) as EventRow
  }

  events(runID: number, since = 0, limit = 200): EventRow[] {
    return this.db
      .prepare('SELECT * FROM events WHERE run_id = ? AND id > ? ORDER BY id LIMIT ?')
      .all(runID, since, limit) as EventRow[]
  }

  allEvents(since = 0, limit = 500): EventRow[] {
    return this.db
      .prepare('SELECT * FROM events WHERE id > ? ORDER BY id LIMIT ?')
      .all(since, limit) as EventRow[]
  }

  alert(input: {
    run_id: number
    step_path: string | null
    kind: string
    title: string
    body: string
  }): AlertRow {
    const at = now()
    const info = this.db
      .prepare(
        `INSERT INTO alerts (run_id, step_path, kind, title, body, status, created_at)
         VALUES (?, ?, ?, ?, ?, 'open', ?)`
      )
      .run(input.run_id, input.step_path, input.kind, input.title, input.body, at)
    return this.db
      .prepare('SELECT * FROM alerts WHERE id = ?')
      .get(info.lastInsertRowid) as AlertRow
  }

  alerts(status?: string): AlertRow[] {
    if (status) {
      return this.db
        .prepare('SELECT * FROM alerts WHERE status = ? ORDER BY id')
        .all(status) as AlertRow[]
    }
    return this.db.prepare('SELECT * FROM alerts ORDER BY id').all() as AlertRow[]
  }

  resolveAlert(id: number): void {
    this.db
      .prepare(
        "UPDATE alerts SET status = 'resolved', resolved_at = ? WHERE id = ? AND status = 'open'"
      )
      .run(now(), id)
  }

  openAlerts(runID?: number): AlertRow[] {
    if (runID === undefined) {
      return this.alerts('open')
    }
    return this.db
      .prepare("SELECT * FROM alerts WHERE status = 'open' AND run_id = ? ORDER BY id")
      .all(runID) as AlertRow[]
  }

  /**
   * Reserve a terminal run and/or its alerts for delivery to one origin
   * thread. Each kind is claimed at most once, so independent adapter
   * processes cannot queue the same wake. A claim is written before the
   * adapter awaits its prompt and released explicitly when that prompt fails.
   */
  claimDelivery(input: {
    run_id: number
    thread_id?: string | null
    terminal?: boolean
    alert_ids?: number[]
  }): DeliveryClaimResult {
    const at = now()
    return this.transaction(() => {
      const insert = this.db.prepare(
        `INSERT OR IGNORE INTO delivery_claims (run_id, kind, ref_id, thread_id, created_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      let terminal = false
      if (input.terminal) {
        const info = insert.run(input.run_id, 'terminal', input.run_id, input.thread_id ?? null, at)
        terminal = info.changes === 1
        if (!terminal) return { terminal: false, alerts: [] }
      }

      const alerts: number[] = []
      if (input.alert_ids?.length) {
        const belongs = this.db.prepare('SELECT id FROM alerts WHERE id = ? AND run_id = ?')
        for (const value of input.alert_ids) {
          const alertID = Number(value)
          if (!Number.isInteger(alertID) || alertID <= 0) continue
          if (!belongs.get(alertID, input.run_id)) continue
          const info = insert.run(input.run_id, 'alert', alertID, input.thread_id ?? null, at)
          if (info.changes === 1) alerts.push(alertID)
        }
      }
      return { terminal, alerts }
    })
  }

  releaseDelivery(input: { run_id: number; terminal?: boolean; alert_ids?: number[] }): void {
    this.transaction(() => {
      if (input.terminal) {
        this.db
          .prepare(
            "DELETE FROM delivery_claims WHERE kind = 'terminal' AND ref_id = ? AND run_id = ?"
          )
          .run(input.run_id, input.run_id)
      }
      if (!input.alert_ids?.length) return
      const remove = this.db.prepare(
        "DELETE FROM delivery_claims WHERE kind = 'alert' AND ref_id = ? AND run_id = ?"
      )
      for (const value of input.alert_ids) {
        const alertID = Number(value)
        if (!Number.isInteger(alertID) || alertID <= 0) continue
        remove.run(alertID, input.run_id)
      }
    })
  }

  adapter(id: string): AdapterRow | undefined {
    return this.db.prepare('SELECT * FROM adapters WHERE id = ?').get(id) as AdapterRow | undefined
  }

  upsertAdapter(input: {
    id: string
    runner_id?: string | null
    harness: string
    role?: string
    machine?: string | null
    labels?: string[]
    platform?: string | null
    version?: string | null
    thread_id: string | null
    workspace: string
    capabilities: string[]
  }): AdapterRow {
    const at = now()
    this.db
      .prepare(
        `INSERT INTO adapters (id, runner_id, harness, role, machine, labels, platform, version, thread_id, workspace, capabilities, heartbeat_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           runner_id = excluded.runner_id,
           harness = excluded.harness,
           role = excluded.role,
           machine = excluded.machine,
           labels = excluded.labels,
           platform = excluded.platform,
           version = excluded.version,
           thread_id = excluded.thread_id,
           workspace = excluded.workspace,
           capabilities = excluded.capabilities,
           heartbeat_at = excluded.heartbeat_at`
      )
      .run(
        input.id,
        input.runner_id ?? null,
        input.harness,
        input.role ?? 'harness',
        input.machine ?? null,
        JSON.stringify(input.labels ?? []),
        input.platform ?? null,
        input.version ?? null,
        input.thread_id,
        input.workspace,
        JSON.stringify(input.capabilities),
        at,
        at
      )
    return this.adapter(input.id) as AdapterRow
  }

  adapters(workspace?: string): AdapterRow[] {
    if (workspace) {
      return this.db
        .prepare('SELECT * FROM adapters WHERE workspace = ? ORDER BY heartbeat_at DESC')
        .all(workspace) as AdapterRow[]
    }
    return this.db
      .prepare('SELECT * FROM adapters ORDER BY heartbeat_at DESC')
      .all() as AdapterRow[]
  }

  heartbeatAdapter(id: string): void {
    this.db.prepare('UPDATE adapters SET heartbeat_at = ? WHERE id = ?').run(now(), id)
  }

  removeAdapter(id: string): void {
    this.db.prepare('DELETE FROM adapters WHERE id = ?').run(id)
  }

  routing(workspace: string): RoutingScopeRow[] {
    return this.db
      .prepare('SELECT * FROM routing_scopes WHERE workspace = ? ORDER BY scope_type, scope_id')
      .all(workspace) as RoutingScopeRow[]
  }

  /**
   * Upsert one routing layer. Clearing every selection value removes the row so
   * the next specific layer is inherited again.
   */
  setRouting(
    workspace: string,
    scopeType: RoutingScopeType,
    scopeId: string,
    selection: RoutingSelection
  ): RoutingScopeRow | undefined {
    const adapter = selection.adapter ?? null
    const provider = selection.provider ?? null
    const model = selection.model ?? null
    if (!adapter && !provider && !model) {
      this.db
        .prepare(
          'DELETE FROM routing_scopes WHERE workspace = ? AND scope_type = ? AND scope_id = ?'
        )
        .run(workspace, scopeType, scopeId)
      return undefined
    }
    this.db
      .prepare(
        `INSERT INTO routing_scopes (workspace, scope_type, scope_id, adapter, provider, model, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(workspace, scope_type, scope_id) DO UPDATE SET
           adapter = excluded.adapter,
           provider = excluded.provider,
           model = excluded.model,
           updated_at = excluded.updated_at`
      )
      .run(workspace, scopeType, scopeId, adapter, provider, model, now())
    return this.routing(workspace).find(
      (row) => row.scope_type === scopeType && row.scope_id === scopeId
    )
  }

  /**
   * Delete adapter and runner registrations whose heartbeat is older than
   * `beforeISO`. A host that goes away for good must not leave its rows in the
   * registry forever; the cutoff is far past the stale window, so a live but
   * briefly quiet registration is never purged.
   */
  purgeAdapters(beforeISO: string): number {
    return this.db.prepare('DELETE FROM adapters WHERE heartbeat_at < ?').run(beforeISO).changes
  }
}
