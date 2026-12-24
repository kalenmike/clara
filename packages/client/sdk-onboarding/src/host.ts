/** What this machine's hub needs before a client can use it. */
export type HubState =
  /** No `clara` command on this machine. */
  | 'not-installed'
  /** A `clara` command that predates first-run setup for clients. */
  | 'outdated'
  /** No account yet, whether or not the hub is running. */
  | 'needs-owner'
  /** The owner's password was reset on this machine and awaits a new one. */
  | 'reset-pending'
  /** Set up before, but not running. */
  | 'stopped'
  /** Has an account; pairing needs a code. */
  | 'ready'
  /** Only runs an adapter for a hub on another machine. */
  | 'adapter-host'

export type HubStatus = {
  state: HubState
  /** The operator started this hub with a setup token the user must enter. */
  tokenRequired?: boolean
}

export type HubClaimInput = {
  /** Ignored for a password reset, which keeps the existing name. */
  username: string
  password: string
  token?: string
  /** Start the hub when the user signs in to this computer. */
  startAtLogin: boolean
}

export type HubClaim = {
  username: string
  /** A revocable hub panel login; never the password. */
  login: { token: string; remember: boolean }
  /** Absent when the account was created but no code could be issued. */
  pairingCode?: string
  /** Something after account creation that did not finish. */
  warning?: string
}

/**
 * How a client reaches the hub on its own machine. A sandboxed client supplies
 * a bridge to its native shell; a Node client can run the command directly.
 */
export type OnboardingHost = {
  status: () => Promise<HubStatus>
  start: () => Promise<HubStatus>
  claim: (input: HubClaimInput) => Promise<HubClaim>
}

export type OnboardingAction = 'status' | 'start' | 'claim'

/**
 * Runs `clara onboard <action>` and returns the parsed JSON answer. Reject with
 * `not_installed` when there is no command, and `outdated` when it exits
 * with status 2 and no JSON, as a command without `onboard` does.
 */
export type OnboardingCommand = (
  action: OnboardingAction,
  input?: HubClaimInput
) => Promise<unknown>

export class OnboardingError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'OnboardingError'
    this.code = code
  }
}

const REPORTED_STATES: readonly string[] = [
  'needs-owner',
  'reset-pending',
  'stopped',
  'ready',
  'adapter-host',
] satisfies HubState[]

/** Build a host on the `clara onboard` command, however the client runs it. */
export function createCommandHost(command: OnboardingCommand): OnboardingHost {
  const call = async (action: OnboardingAction, input?: HubClaimInput) => {
    let answer: unknown
    try {
      answer = await command(action, input)
    } catch (cause) {
      throw toOnboardingError(cause)
    }
    if (isRecord(answer) && isRecord(answer.error)) throw toOnboardingError(answer.error)
    return answer
  }

  return {
    status: async () => {
      try {
        return parseStatus(await call('status'))
      } catch (cause) {
        if (cause instanceof OnboardingError) {
          if (cause.code === 'not_installed') return { state: 'not-installed' }
          if (cause.code === 'outdated') return { state: 'outdated' }
        }
        throw cause
      }
    },
    start: async () => parseStatus(await call('start')),
    claim: async (input) => parseClaim(await call('claim', input)),
  }
}

function parseStatus(value: unknown): HubStatus {
  if (!isRecord(value) || !REPORTED_STATES.includes(String(value.state))) throw unreadable()
  return {
    state: value.state as HubState,
    ...(value.tokenRequired === true ? { tokenRequired: true } : {}),
  }
}

function parseClaim(value: unknown): HubClaim {
  if (!isRecord(value) || !isRecord(value.login)) throw unreadable()
  const { username, login, pairingCode, warning } = value
  if (typeof username !== 'string' || typeof login.token !== 'string') throw unreadable()
  return {
    username,
    login: { token: login.token, remember: login.remember === true },
    ...(typeof pairingCode === 'string' && pairingCode ? { pairingCode } : {}),
    ...(typeof warning === 'string' && warning ? { warning } : {}),
  }
}

function unreadable(): OnboardingError {
  return new OnboardingError('unreadable', 'The hub on this computer sent an unexpected answer.')
}

function toOnboardingError(cause: unknown): OnboardingError {
  if (cause instanceof OnboardingError) return cause
  if (isRecord(cause) && typeof cause.message === 'string' && cause.message) {
    return new OnboardingError(
      typeof cause.code === 'string' ? cause.code : 'unknown',
      cause.message
    )
  }
  return new OnboardingError('unknown', 'Clara could not reach the hub on this computer.')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
