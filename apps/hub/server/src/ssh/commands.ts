import type { ValidatedSshTarget } from './validation.ts'

const ADAPTER_KIND = /^[a-z0-9][a-z0-9_-]{0,31}$/
const ADAPTER_LOG_MAX_TAIL = 500

export type AdapterServiceSubcommand = 'status' | 'start' | 'stop' | 'logs'

export function validateAdapterKind(kind: unknown): string {
  if (typeof kind !== 'string' || !ADAPTER_KIND.test(kind)) {
    throw new Error('The adapter kind is invalid')
  }
  return kind
}

function validateTail(tail: unknown): number {
  if (
    typeof tail !== 'number' ||
    !Number.isInteger(tail) ||
    tail < 1 ||
    tail > ADAPTER_LOG_MAX_TAIL
  ) {
    throw new Error(`The log tail must be 1-${ADAPTER_LOG_MAX_TAIL}`)
  }
  return tail
}

/**
 * Build the fixed remote command for one adapter service operation. The kind
 * and tail are validated; the command has no arbitrary user input.
 */
export function adapterServiceCommand(
  kind: string,
  sub: AdapterServiceSubcommand,
  options: { tail?: number } = {}
): string {
  const safeKind = validateAdapterKind(kind)
  const binary = `clara-adapter-${safeKind}`
  const invocation =
    sub === 'logs'
      ? `service logs --tail ${validateTail(options.tail)} --json`
      : `service ${sub} --json`
  return [
    `bin="$HOME/.local/bin/${binary}"`,
    `if [ -x "$bin" ]; then exec "$bin" ${invocation}; else exec ${binary} ${invocation}; fi`,
  ].join('; ')
}

export const FORWARD_READY_MARKER = 'clara-forward-ready'

/**
 * Fixed remote command for a reverse-forward process. OpenSSH runs it only
 * after exit-on-forward-failure setup succeeds; holding `stdin` open keeps
 * `cat` and the SSH session alive.
 */
export const FORWARD_READY_COMMAND = `printf '%s\\n' '${FORWARD_READY_MARKER}'; exec cat`

export function buildForwardArgs(
  target: ValidatedSshTarget,
  remotePort: number,
  localPort: number
): string[] {
  const args = [
    '-T',
    '-o',
    'BatchMode=yes',
    '-o',
    'StrictHostKeyChecking=accept-new',
    '-o',
    'ExitOnForwardFailure=yes',
    '-o',
    'ConnectTimeout=10',
    '-o',
    'ServerAliveInterval=30',
    '-o',
    'ServerAliveCountMax=3',
  ]
  if (target.sshPort !== undefined) args.push('-p', String(target.sshPort))
  args.push('-R', `127.0.0.1:${remotePort}:127.0.0.1:${localPort}`, target.destination)
  args.push(FORWARD_READY_COMMAND)
  return args
}

export function buildRemoteCommandArgs(
  target: ValidatedSshTarget,
  remoteCommand: string
): string[] {
  const args = [
    '-T',
    '-o',
    'BatchMode=yes',
    '-o',
    'StrictHostKeyChecking=accept-new',
    '-o',
    'ConnectTimeout=10',
  ]
  if (target.sshPort !== undefined) args.push('-p', String(target.sshPort))
  args.push(target.destination, remoteCommand)
  return args
}
