import { randomUUID } from 'node:crypto'
import { claimDeviceLock, releaseDeviceLock } from './lock.ts'
import { isAlive, signal, waitForExit } from './paths.ts'
import { liveConsumers } from './registry.ts'
import { readManagedRunner, removeManagedRunner } from './state.ts'

const STOP_WAIT_MS = 5_000
const KILL_WAIT_MS = 1_000

/**
 * Stop the device runner when no consumer still wants one. Unlike the daemon
 * manager this helper never spawns a child: it claims the machine lock, stops
 * the recorded child, and leaves the lock free for the next consumer.
 */
export async function stopIdleDeviceRunner(
  env: NodeJS.ProcessEnv = process.env
): Promise<number | undefined> {
  if (liveConsumers(env).length > 0) return undefined

  const owner = `stop-idle:${randomUUID()}`
  if (!claimDeviceLock(env, { owner, adapter: 'cli' })) return undefined

  try {
    // A consumer may have registered between the first check and the claim.
    if (liveConsumers(env).length > 0) return undefined
    const managed = readManagedRunner(env)
    if (!managed) return undefined
    const running = isAlive(managed.pid)
    if (running) {
      signal(managed.pid, 'SIGTERM')
      if (!(await waitForExit(managed.pid, STOP_WAIT_MS)) && isAlive(managed.pid)) {
        signal(managed.pid, 'SIGKILL')
        await waitForExit(managed.pid, KILL_WAIT_MS)
      }
    }
    removeManagedRunner(env, managed.pid)
    return running ? managed.pid : undefined
  } finally {
    releaseDeviceLock(env, owner)
  }
}
