import type { ClaraPaths } from '../paths.ts'
import type { Ports } from '../ports.ts'
import { failure, muted, success } from '../ui/index.ts'
import { restartStack } from './lifecycle.ts'

export type StackRestart = (
  paths: ClaraPaths,
  ports: Ports,
  options?: { binary?: string } | string
) => Promise<number>

export type RestartInstalledStackOptions = {
  paths: ClaraPaths
  ports: Ports
  /** The binary the install just activated. */
  binary?: string
  restart?: StackRestart
  log?: (message: string) => void
  error?: (message: string) => void
}

/**
 * Restart the stack with the binary an update or install just activated.
 *
 * `restartStack` defaults to the running command, which is still the previous
 * version during a self-update, so the new binary has to be passed explicitly.
 * A failed restart is reported as a failure with the next action instead of
 * letting the command claim success.
 */
export async function restartInstalledStack(
  options: RestartInstalledStackOptions
): Promise<number> {
  const restart = options.restart ?? restartStack
  const log = options.log ?? ((message: string) => console.log(message))
  const error = options.error ?? ((message: string) => console.error(message))
  const code = await restart(
    options.paths,
    options.ports,
    options.binary ? { binary: options.binary } : {}
  )
  if (code === 0) {
    log(success('Restarted the Clara stack.'))
    return 0
  }
  error(failure('Clara is installed, but the running stack did not restart with the new version.'))
  error(muted('Run `clara restart` to start it, then check `clara status`; logs: `clara logs`.'))
  return code
}
