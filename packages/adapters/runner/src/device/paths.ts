import { randomUUID } from 'node:crypto'
import {
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { claraDataDir } from '../config.ts'

/** Directory that holds every machine-wide runner control file. */
export function deviceRunnerDir(env: NodeJS.ProcessEnv = process.env): string {
  return join(claraDataDir(env), 'runner-managed')
}

export function deviceConsumersDir(env: NodeJS.ProcessEnv = process.env): string {
  return join(deviceRunnerDir(env), 'consumers')
}

export function deviceLockPath(env: NodeJS.ProcessEnv = process.env): string {
  return join(deviceRunnerDir(env), 'machine.lock')
}

export function deviceDisabledPath(env: NodeJS.ProcessEnv = process.env): string {
  return join(deviceRunnerDir(env), 'disabled.json')
}

export function deviceWorkspacesPath(env: NodeJS.ProcessEnv = process.env): string {
  return join(deviceRunnerDir(env), 'workspaces.json')
}

export function deviceManagedPidPath(env: NodeJS.ProcessEnv = process.env): string {
  return join(deviceRunnerDir(env), 'runner.pid')
}

export function deviceLogPath(env: NodeJS.ProcessEnv = process.env): string {
  return join(deviceRunnerDir(env), 'runner.log')
}

/** Encode a consumer id into a safe filename; the id stays inside the JSON. */
export function consumerFileName(id: string): string {
  return `${encodeURIComponent(id).replace(/\./g, '%2E')}.json`
}

export function consumerFilePath(env: NodeJS.ProcessEnv, id: string): string {
  return join(deviceConsumersDir(env), consumerFileName(id))
}

/** Write JSON atomically in the target directory with owner-only permissions. */
export function writeJsonAtomic(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  const temporary = `${path}.${process.pid}.${randomUUID()}.tmp`
  try {
    writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
    renameSync(temporary, path)
  } catch (error) {
    rmSync(temporary, { force: true })
    throw error
  }
}

/** Read JSON, returning undefined for a missing or malformed file. */
export function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as unknown
  } catch {
    return undefined
  }
}

export function statSafe(path: string): { mtimeMs: number } | undefined {
  try {
    return { mtimeMs: statSync(path).mtimeMs }
  } catch {
    return undefined
  }
}

export function fileExists(path: string): boolean {
  return statSafe(path) !== undefined
}

/** True when a pid exists (including a process we may not signal). */
export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

export function signal(pid: number, signalName: NodeJS.Signals): void {
  try {
    process.kill(pid, signalName)
  } catch {
    // Already gone.
  }
}

/** Poll until a pid is gone, bounded by `timeoutMs`. */
export async function waitForExit(pid: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (!isAlive(pid)) return true
    await new Promise((done) => setTimeout(done, 100))
  }
  return !isAlive(pid)
}

/** Create a file atomically; returns false when it already exists. */
export function createJsonFile(path: string, value: unknown): boolean {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  let fd: number
  try {
    fd = openSync(path, 'wx', 0o600)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false
    throw error
  }
  try {
    writeFileSync(fd, `${JSON.stringify(value, null, 2)}\n`)
  } finally {
    closeSync(fd)
  }
  return true
}
