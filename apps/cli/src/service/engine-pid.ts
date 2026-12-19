import { clearPidFile, readPidState } from '@clara/service-control'
import { processAlive } from '../state/services.ts'

/**
 * Remove the engine pid file once its process is gone. A POSIX engine removes
 * the file in its SIGTERM handler, but Windows terminates the child without
 * running it, so the supervisor or the stack stop has to clean up instead.
 */
export function clearDeadEnginePid(dataDir: string): void {
  const pid = readPidState(dataDir)
  if (pid.present && !processAlive(pid.pid)) clearPidFile(pid.pid ?? undefined, dataDir)
}
