import type { LifecycleItemResult } from '../lifecycle/result.ts'
import type { ClaraPaths } from '../paths.ts'
import type { Ports } from '../ports.ts'
import { failure, muted, success } from '../ui/index.ts'
import { restartStack, type RestartStackOptions } from './lifecycle.ts'

type StackRestart = (
  paths: ClaraPaths,
  ports: Ports,
  options?: RestartStackOptions | string
) => Promise<number>

export type RestartStackOutcome = {
  code: number
  failures: LifecycleItemResult[]
}

export type RestartInstalledStackOptions = {
  paths: ClaraPaths
  ports: Ports
  /** The binary the install just activated. */
  binary?: string
  restart?: StackRestart
  log?: (message: string) => void
  error?: (message: string) => void
}

/** Format one failed lifecycle item as `kind name: error-or-state`. */
function formatRestartFailure(item: LifecycleItemResult): string {
  return `${item.kind} ${item.name}: ${item.error ?? item.state}`
}

/** Join unique failed lifecycle items for use in an error message. */
function restartFailureDetail(failures: readonly LifecycleItemResult[]): string {
  return [...new Set(failures.map(formatRestartFailure))].join('; ')
}

/** Append failed lifecycle items to an error message when any were reported. */
export function withRestartFailureDetail(
  message: string,
  failures: readonly LifecycleItemResult[]
): string {
  const detail = restartFailureDetail(failures)
  return detail ? `${message} (${detail})` : message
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
): Promise<RestartStackOutcome> {
  const restart = options.restart ?? restartStack
  const log = options.log ?? ((message: string) => console.log(message))
  const error = options.error ?? ((message: string) => console.error(message))
  let failures: LifecycleItemResult[] = []
  const code = await restart(options.paths, options.ports, {
    ...(options.binary ? { binary: options.binary } : {}),
    onFailure: (items) => {
      failures = items
    },
  })
  if (code === 0) {
    log(success('Restarted the Clara stack.'))
    return { code: 0, failures: [] }
  }
  const printed = new Set<string>()
  for (const item of failures) {
    const line = formatRestartFailure(item)
    if (printed.has(line)) continue
    printed.add(line)
    error(failure(line))
  }
  error(failure('Clara is installed, but the running stack did not restart with the new version.'))
  error(muted('Run `clara restart` to start it, then check `clara status`; logs: `clara log`.'))
  return { code, failures }
}
