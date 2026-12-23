import { readdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import {
  deviceRunnerDir,
  fileExists,
  isAlive,
  parseRunnerWorkspaces,
  parseStringArray,
  readDisabled,
  readJson,
  signal,
  waitForExit,
  writeDisabled,
  writeJsonAtomic,
  type DeviceRunnerWorkspace,
} from '@clara/runner'
import type { AdapterPaths } from './types.ts'

const STOP_WAIT_MS = 5_000

/** One workspace this adapter's runner consumer should serve. */
export type RunnerDesired = DeviceRunnerWorkspace

/** The per-adapter runner control written by `runner start|stop`. */
export type AdapterRunnerControl = {
  /** Follow live harness registrations on this machine. */
  auto: boolean
  /** Workspaces requested explicitly with `runner start --workspace`. */
  workspaces: RunnerDesired[]
}

export function runnerControlPath(paths: AdapterPaths): string {
  return join(paths.dataDir, 'runner-control.json')
}

/** The control file, defaulting to automatic discovery when it is unreadable. */
export function readRunnerControl(paths: AdapterPaths): AdapterRunnerControl {
  const parsed = readJson(runnerControlPath(paths))
  if (!parsed || typeof parsed !== 'object') return { auto: true, workspaces: [] }
  const entry = parsed as { auto?: unknown; workspaces?: unknown }
  return {
    auto: entry.auto !== false,
    workspaces: parseRunnerWorkspaces(entry.workspaces),
  }
}

export function writeRunnerControl(paths: AdapterPaths, control: AdapterRunnerControl): void {
  writeJsonAtomic(runnerControlPath(paths), control)
}

/**
 * Keep one workspace stopped on this device. The disabled list is shared by
 * every consumer, so it wins over live registrations and other adapters.
 */
export function disableRunnerWorkspace(
  control: AdapterRunnerControl,
  writeControl: (control: AdapterRunnerControl) => void,
  env: NodeJS.ProcessEnv,
  workspace: string
): string {
  const target = resolve(workspace)
  writeControl({
    ...control,
    workspaces: control.workspaces.filter((entry) => resolve(entry.path) !== target),
  })
  writeDisabled(env, [...readDisabled(env).filter((path) => resolve(path) !== target), target])
  return target
}

/** The legacy per-adapter desired file, if the operator ever wrote one. */
function readLegacyAdapterDesired(paths: AdapterPaths): RunnerDesired[] | undefined {
  const path = join(paths.dataDir, 'runner.json')
  if (!fileExists(path)) return undefined
  const parsed = readJson(path)
  const value =
    parsed && typeof parsed === 'object'
      ? (parsed as { workspaces?: unknown }).workspaces
      : undefined
  return parseRunnerWorkspaces(value)
}

/** The old shared machine state, written by the previous supervisor. */
function readLegacyMachineState(
  env: NodeJS.ProcessEnv
): { auto: boolean; workspaces: RunnerDesired[]; disabled: string[] } | undefined {
  const path = join(deviceRunnerDir(env), 'state.json')
  if (!fileExists(path)) return undefined
  const parsed = readJson(path)
  if (!parsed || typeof parsed !== 'object') {
    return { auto: true, workspaces: [], disabled: [] }
  }
  const entry = parsed as { auto?: unknown; workspaces?: unknown; disabled?: unknown }
  return {
    auto: entry.auto !== false,
    workspaces: parseRunnerWorkspaces(entry.workspaces),
    disabled: parseStringArray(entry.disabled),
  }
}

/**
 * Seed the per-adapter control from the files an older adapter wrote. Only the
 * new control is written; the old files stay in place and are ignored.
 */
export function ensureRunnerControl(
  paths: AdapterPaths,
  env: NodeJS.ProcessEnv = process.env
): AdapterRunnerControl {
  if (fileExists(runnerControlPath(paths))) return readRunnerControl(paths)

  const legacyAdapter = readLegacyAdapterDesired(paths)
  let control: AdapterRunnerControl
  if (legacyAdapter !== undefined) {
    control = { auto: true, workspaces: legacyAdapter }
  } else {
    const legacyMachine = readLegacyMachineState(env)
    if (legacyMachine) {
      control = { auto: legacyMachine.auto, workspaces: legacyMachine.workspaces }
      if (legacyMachine.disabled.length > 0) {
        writeDisabled(env, [...readDisabled(env), ...legacyMachine.disabled])
      }
    } else {
      control = { auto: true, workspaces: [] }
    }
  }

  writeRunnerControl(paths, control)
  return control
}

/**
 * Stop the per-workspace runner children an older adapter daemon recorded in
 * `runner-<hash>.pid` files. The machine-wide runner is tracked separately in
 * `runner-managed/runner.pid`, so it is deliberately left alone here.
 */
export async function stopLegacyRunnerChildren(paths: AdapterPaths): Promise<number[]> {
  let names: string[]
  try {
    names = readdirSync(paths.dataDir)
  } catch {
    return []
  }

  const stopped: number[] = []
  for (const name of names) {
    if (!name.startsWith('runner-') || !name.endsWith('.pid')) continue
    const path = join(paths.dataDir, name)
    const parsed = readJson(path)
    const pid = parsed && typeof parsed === 'object' ? (parsed as { pid?: unknown }).pid : undefined
    if (typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 0) {
      rmSync(path, { force: true })
      continue
    }
    if (isAlive(pid)) {
      signal(pid, 'SIGTERM')
      await waitForExit(pid, STOP_WAIT_MS)
      stopped.push(pid)
    }
    rmSync(path, { force: true })
  }
  return stopped
}
