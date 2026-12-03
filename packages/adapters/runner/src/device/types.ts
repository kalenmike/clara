import type { ChildProcess } from 'node:child_process'
import type { RunnerWorkspace } from '../types.ts'

/** One workspace a device manager should run scripts in. */
export type DeviceRunnerWorkspace = RunnerWorkspace

/** A daemon, hub, or adapter that wants a runner on this device. */
export type RunnerConsumer = {
  /** `hub`, `adapter:opencode:<pid>`, or any other stable key. */
  id: string
  kind: 'hub' | 'adapter'
  /** Adapter kind, kept for display only. */
  name?: string
  pid: number
  machine: string
  workspaces: DeviceRunnerWorkspace[]
  labels: string[]
  capabilities: ['script']
  updatedAt: number
}

/** The machine-wide runner lock, compatible with the legacy `RunnerLock`. */
export type DeviceLock = {
  pid: number
  owner: string
  adapter: string
  childPid?: number
  startedAt: number
  heartbeatAt: number
}

/** The one runner child recorded for this machine. */
export type ManagedRunner = {
  pid: number
  workspaces: string[]
  startedAt: number
}

export type DeviceRunnerBackoff = {
  failures: number
  nextAt: number
}

export type DeviceRunnerStatus = {
  owner: boolean
  lock?: DeviceLock
  childPid?: number
  childRunning: boolean
  consumers: RunnerConsumer[]
  workspaces: DeviceRunnerWorkspace[]
  disabled: string[]
  backoff?: DeviceRunnerBackoff
}

export type SpawnChildOptions = {
  env: NodeJS.ProcessEnv
  logPath: string
}

export type SpawnChild = (
  command: string,
  args: string[],
  options: SpawnChildOptions
) => ChildProcess

export type DeviceRunnerManagerOptions = {
  /** Defaults to `claraDataDir(env)`. */
  dataDir?: string
  env?: NodeJS.ProcessEnv
  /** Reconcile interval. Defaults to 5s. */
  intervalMs?: number
  /** Consumer heartbeat and stale window. Defaults to 60s. */
  consumerStaleMs?: number
  log?: (message: string) => void
  childCommand: (workspacesFile: string) => { command: string; args: string[] }
  /** Test seam for the runner child spawn. */
  spawnChild?: SpawnChild
  /** Test seam for backoff and staleness. */
  now?: () => number
}
