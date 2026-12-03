import { spawn, type ChildProcess } from 'node:child_process'
import { closeSync, mkdirSync, openSync } from 'node:fs'
import { dirname } from 'node:path'
import type { SpawnChildOptions } from './types.ts'

/**
 * Spawn the device runner detached so it outlives the consumer that owns the
 * machine lock right now. Its stdout and stderr both go to `runner.log`.
 */
export function defaultSpawnChild(
  command: string,
  args: string[],
  options: SpawnChildOptions
): ChildProcess {
  mkdirSync(dirname(options.logPath), { recursive: true, mode: 0o700 })
  const log = openSync(options.logPath, 'a', 0o600)
  try {
    const child = spawn(command, args, {
      detached: true,
      stdio: ['ignore', log, log],
      env: options.env,
      windowsHide: true,
    })
    child.unref()
    return child
  } finally {
    closeSync(log)
  }
}
