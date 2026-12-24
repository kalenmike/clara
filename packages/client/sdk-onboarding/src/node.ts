import { spawn } from 'node:child_process'
import {
  createCommandHost,
  OnboardingError,
  type HubClaimInput,
  type OnboardingAction,
  type OnboardingHost,
} from './host.ts'

export type NodeHostOptions = {
  /** Defaults to `clara` on `PATH`. */
  command?: string
  /** Starting the hub for the first time can take over a minute. */
  timeoutMs?: number
}

/** Drive the local `clara` command from a terminal, Electron, or Node client. */
export function createNodeHost(options: NodeHostOptions = {}): OnboardingHost {
  return createCommandHost((action, input) => run(action, input, options))
}

function run(
  action: OnboardingAction,
  input: HubClaimInput | undefined,
  { command = 'clara', timeoutMs = 180_000 }: NodeHostOptions
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const args = ['onboard', action]
    if (input && !input.startAtLogin) args.push('--no-service')
    const child = spawn(command, args, {
      stdio: ['pipe', 'pipe', 'ignore'],
      timeout: timeoutMs,
      windowsHide: true,
    })
    let output = ''
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => (output += chunk))
    child.once('error', (cause: NodeJS.ErrnoException) => {
      reject(
        cause.code === 'ENOENT'
          ? new OnboardingError('not_installed', 'Clara is not installed on this computer.')
          : new OnboardingError('command_failed', cause.message)
      )
    })
    child.once('close', (code, signal) => {
      if (signal) {
        reject(new OnboardingError('timeout', 'The hub on this computer did not answer in time.'))
        return
      }
      try {
        resolve(JSON.parse(output))
      } catch {
        // A command without `onboard` prints its help and exits 2.
        reject(
          code === 2
            ? new OnboardingError('outdated', 'Update Clara on this computer, then try again.')
            : new OnboardingError('command_failed', 'Clara on this computer stopped unexpectedly.')
        )
      }
    })
    // An older command can exit without reading its input.
    child.stdin.on('error', () => {})
    const { username, password, token } = input ?? {}
    child.stdin.end(input ? JSON.stringify({ username, password, token }) : '')
  })
}
