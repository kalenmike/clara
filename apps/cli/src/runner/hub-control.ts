import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  claraDataDir,
  deviceRunnerDir,
  fileExists,
  isAlive,
  parseRunnerWorkspaces,
  readJson,
  readRunnerConfig,
  signal,
  waitForExit,
  writeJsonAtomic,
  type RunnerWorkspace,
} from '@clara/runner'
import { runnerWorkspace } from '@clara/service-control'
import type { ClaraPaths } from '../paths.ts'

const STOP_WAIT_MS = 5_000
const KILL_WAIT_MS = 1_000

/** What the hub wants the device runner to serve on this machine. */
export type HubRunnerControl = {
  enabled: boolean
  workspaces: RunnerWorkspace[]
}

/** `<data>/clara/runner-managed/hub.json`, beside the other device runner files. */
export function hubRunnerControlPath(
  paths: ClaraPaths,
  env: NodeJS.ProcessEnv = process.env
): string {
  const pinned = env.CLARA_DATA_DIR?.trim() ? env : { ...env, CLARA_DATA_DIR: paths.dataDir }
  return join(deviceRunnerDir(pinned), 'hub.json')
}

function parseHubRunnerControl(value: unknown): HubRunnerControl {
  if (!value || typeof value !== 'object') return { enabled: true, workspaces: [] }
  const entry = value as { enabled?: unknown; workspaces?: unknown }
  return {
    enabled: entry.enabled !== false,
    workspaces: parseRunnerWorkspaces(entry.workspaces),
  }
}

/** Read the hub control, defaulting to enabled with no extra workspaces. */
export function readHubRunnerControl(
  paths: ClaraPaths,
  env: NodeJS.ProcessEnv = process.env
): HubRunnerControl {
  return parseHubRunnerControl(readJson(hubRunnerControlPath(paths, env)))
}

export function writeHubRunnerControl(
  paths: ClaraPaths,
  control: HubRunnerControl,
  env: NodeJS.ProcessEnv = process.env
): void {
  writeJsonAtomic(hubRunnerControlPath(paths, env), control)
}

/**
 * Write the hub control once. A legacy single-workspace `runner.json` seeds the
 * explicit workspace list, so an existing `clara runners start` keeps working.
 */
export function ensureHubRunnerControl(
  paths: ClaraPaths,
  env: NodeJS.ProcessEnv = process.env
): HubRunnerControl {
  if (existsSync(hubRunnerControlPath(paths, env))) return readHubRunnerControl(paths, env)
  const configDir = env.CLARA_CONFIG_DIR?.trim() || paths.configDir
  const saved = readRunnerConfig(join(configDir, 'runner.json'))
  const control: HubRunnerControl = {
    enabled: true,
    workspaces: saved
      ? [{ path: saved.workspace, concurrency: saved.concurrency, labels: saved.labels }]
      : [],
  }
  writeHubRunnerControl(paths, control, env)
  return control
}

/** The hub's default workspace matches the supervised engine. */
export function hubRunnerWorkspace(env: NodeJS.ProcessEnv = process.env): string {
  return runnerWorkspace(env)
}

/** The old single-workspace runner pid, kept apart from `runner-managed/runner.pid`. */
function legacyCliRunnerPidPath(env: NodeJS.ProcessEnv): string {
  return join(claraDataDir(env), 'runner.pid')
}

/**
 * Stop a runner started by the legacy `clara runners start`. The machine-wide
 * child recorded in `runner-managed/runner.pid` is deliberately left alone.
 */
export async function stopLegacyCliRunner(
  env: NodeJS.ProcessEnv = process.env
): Promise<number | undefined> {
  const path = legacyCliRunnerPidPath(env)
  if (!fileExists(path)) return undefined
  const pid = readPlainPid(path)
  if (pid === undefined || pid === process.pid || !isAlive(pid)) {
    rmSync(path, { force: true })
    return undefined
  }
  signal(pid, 'SIGTERM')
  if (!(await waitForExit(pid, STOP_WAIT_MS)) && isAlive(pid)) {
    signal(pid, 'SIGKILL')
    await waitForExit(pid, KILL_WAIT_MS)
  }
  rmSync(path, { force: true })
  return pid
}

function readPlainPid(path: string): number | undefined {
  try {
    const value = Number.parseInt(readFileSync(path, 'utf8').trim(), 10)
    return Number.isInteger(value) && value > 0 ? value : undefined
  } catch {
    return undefined
  }
}

export function hubManagerPidPath(env: NodeJS.ProcessEnv = process.env): string {
  return join(deviceRunnerDir(env), 'hub-manager.pid')
}

export function readHubManagerPid(env: NodeJS.ProcessEnv = process.env): number | undefined {
  return readPlainPid(hubManagerPidPath(env))
}

export function writeHubManagerPid(env: NodeJS.ProcessEnv, pid: number): void {
  const path = hubManagerPidPath(env)
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  writeFileSync(path, `${pid}\n`, { mode: 0o600 })
}

export function clearHubManagerPid(env: NodeJS.ProcessEnv = process.env): void {
  rmSync(hubManagerPidPath(env), { force: true })
}

/** A transient hold keeps the supervisor from reviving the runner during stop-all. */
export function hubRunnerHoldPath(paths: ClaraPaths, env: NodeJS.ProcessEnv = process.env): string {
  const pinned = env.CLARA_DATA_DIR?.trim() ? env : { ...env, CLARA_DATA_DIR: paths.dataDir }
  return join(deviceRunnerDir(pinned), 'hold')
}

export function hubRunnerHeld(paths: ClaraPaths, env: NodeJS.ProcessEnv = process.env): boolean {
  return fileExists(hubRunnerHoldPath(paths, env))
}

export function writeHubRunnerHold(paths: ClaraPaths, env: NodeJS.ProcessEnv = process.env): void {
  const path = hubRunnerHoldPath(paths, env)
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  writeFileSync(path, 'held\n', { mode: 0o600 })
}

export function clearHubRunnerHold(paths: ClaraPaths, env: NodeJS.ProcessEnv = process.env): void {
  rmSync(hubRunnerHoldPath(paths, env), { force: true })
}
