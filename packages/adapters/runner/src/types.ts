/** Options for one embedded or standalone Clara script runner. */
export interface RunnerConfig {
  /** Engine base URL, for example http://127.0.0.1:8789. */
  url: string
  /** Engine bearer token. */
  token: string
  /**
   * Resolve the endpoint again before each request. Embedded runners use this
   * so a direct-to-proxy switch or a token refresh needs no restart.
   */
  resolve?: () => { url: string; token: string }
  /** Absolute workspace path the runner executes in. */
  workspace: string
  /** Stable runner id. Defaults to host/pid based. */
  id?: string
  /**
   * Shared identity for one runner process that serves several workspaces.
   * Registration rows carry it so status can group them; defaults to `id`.
   */
  runnerId?: string
  /** Labels used to satisfy a step's `requires.runner`. */
  labels?: string[]
  /** Machine name reported to the orchestrator. Defaults to os.hostname(). */
  machine?: string
  /** Harness kind that owns this runner, such as `opencode` or `clara`. */
  harness?: string
  /** Platform tag reported for the runner host. Defaults to os/arch. */
  platform?: string
  /** Clara version reported for the runner process, when known. */
  version?: string
  /** Maximum concurrent script processes. Defaults to 2. */
  concurrency?: number
  /** Capabilities advertised to the orchestrator. Defaults to ["script"]. */
  capabilities?: string[]
  /** Step-lease heartbeat interval. Defaults to 10s. */
  heartbeatMs?: number
  /** Active claim interval. Defaults to 1s. */
  pollMs?: number
  /** Claim interval when a workspace has no work. Defaults to `pollMs`. */
  idlePollMs?: number
  /** Runner registration heartbeat interval. Defaults to 30s. */
  adapterHeartbeatMs?: number
  logger?: RunnerLogger
}

export interface RunnerLogger {
  log(message: string): void
  warn(message: string): void
  error(message: string): void
}

/** One workspace a multi-workspace runner process serves. */
export interface RunnerWorkspace {
  path: string
  concurrency?: number
  labels?: string[]
}

export interface ScriptSpec {
  command: string
  interpreter?: string
  cwd?: string
  env?: Record<string, string>
  passEnv?: string[]
  timeoutSeconds?: number
  successCodes?: number[]
  resultMode?: 'auto' | 'json' | 'text' | 'exit' | 'tail'
  maxOutputBytes?: number
}

export interface WorkInput {
  label: string
  path: string
  name: string
  result: unknown
}

export interface WorkArtifact {
  label: string
  path: string
  exists?: boolean
}

export interface WorkFailure {
  step: string
  attempt: number
  error?: string
  result?: unknown
}

/** The script subset of an orchestrator work order. */
export interface ScriptWorkOrder {
  run_id: number
  step_path: string
  name: string
  kind: 'script'
  workspace: string
  work_token: string
  attempt: number
  max_attempts: number
  enforcement: string
  background: boolean
  script: ScriptSpec
  context: {
    prompt: string
    inputs: WorkInput[]
    artifacts: WorkArtifact[]
    failure?: WorkFailure
  }
}

export interface RunnerStatus {
  id: string
  workspace: string
  registered: boolean
  active: number
  completed: number
  failed: number
  lastError?: string
}

/** Per-workspace state inside one multi-workspace runner process. */
export interface RunnerWorkspaceStatus {
  workspace: string
  registered: boolean
  active: number
  completed: number
  failed: number
  lastError?: string
}

export interface MultiRunnerStatus {
  id: string
  runnerId: string
  workspaces: RunnerWorkspaceStatus[]
  active: number
  completed: number
  failed: number
}

/** One adapter or runner registration as the engine returns it. */
export interface EngineAdapterRow {
  id: string
  runner_id?: string | null
  harness: string
  role: 'harness' | 'runner' | string
  machine: string | null
  labels: string
  platform: string | null
  version: string | null
  session_id: string | null
  workspace: string
  capabilities: string
  heartbeat_at: string
  created_at: string
}

/** A runner registration with parsed labels and age against the stale window. */
export interface RunnerSnapshot {
  id: string
  /** Shared id of the runner process that owns this registration row. */
  runnerId: string
  harness: string
  machine: string | null
  workspace: string
  platform: string | null
  version: string | null
  labels: string[]
  capabilities: string[]
  ageMs: number
  uptimeMs: number | null
  live: boolean
}
