import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { RunnerConsumer } from '../src/device.ts'

export const NOW = Date.UTC(2026, 11, 1, 12, 0, 0)

const roots: string[] = []
const pids: number[] = []

function tempDir(): string {
  const root = mkdtempSync(join(tmpdir(), 'clara-device-'))
  roots.push(root)
  return root
}

export function tempEnv(): { dir: string; env: NodeJS.ProcessEnv } {
  const dir = tempDir()
  return { dir, env: { ...process.env, CLARA_DATA_DIR: dir } }
}

export function consumer(overrides: Partial<RunnerConsumer> = {}): RunnerConsumer {
  return {
    id: 'hub',
    kind: 'hub',
    pid: process.pid,
    machine: 'host',
    workspaces: [{ path: '/work/one' }],
    labels: [],
    capabilities: ['script'],
    updatedAt: NOW,
    ...overrides,
  }
}

export function track(pid: number | undefined): number {
  if (pid === undefined) throw new Error('child has no pid')
  pids.push(pid)
  return pid
}

export async function deadPid(): Promise<number> {
  const child = spawn(process.execPath, ['-e', 'process.exit(0)'], { stdio: 'ignore' })
  const pid = child.pid
  await new Promise<void>((done) => child.once('exit', () => done()))
  if (pid === undefined) throw new Error('child has no pid')
  return pid
}

export async function waitFor(predicate: () => boolean, timeoutMs = 5_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return
    await new Promise((done) => setTimeout(done, 25))
  }
  if (!predicate()) throw new Error('condition did not become true')
}

/** Kill any tracked sleep children and remove temp roots. */
export function cleanupDeviceTests(): void {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
  for (const pid of pids.splice(0)) {
    try {
      process.kill(pid, 'SIGKILL')
    } catch {
      // Already gone.
    }
  }
}
