import {
  OnboardingError,
  type HubClaim,
  type HubClaimInput,
  type HubState,
  type HubStatus,
  type OnboardingHost,
} from './host.ts'

/** The screen a client should show. */
export type OnboardingStep =
  /** Looking for a hub, or finishing setup with nothing to ask. */
  | 'checking'
  | 'install'
  | 'update'
  | 'start'
  | 'account'
  | 'reset'
  /** The account exists but this client did not connect; offer `retry`. */
  | 'connect-failed'
  /** Hand over to the client's own pairing-code form. */
  | 'code'
  | 'done'

export type OnboardingSnapshot = {
  step: OnboardingStep
  busy: boolean
  error: string | null
  tokenRequired: boolean
}

export type OnboardingOptions = {
  host: OnboardingHost
  /** Pair and connect with a code. Reject with a message to show on failure. */
  connect: (pairingCode: string) => Promise<void>
  /** Store the hub panel login so the user does not sign in again. */
  onLogin?: (login: HubClaim['login'] & { username: string }) => void
  /** Setup succeeded, but something optional did not. */
  onWarning?: (message: string) => void
}

const STEPS: Record<HubState, OnboardingStep> = {
  'not-installed': 'install',
  outdated: 'update',
  'needs-owner': 'account',
  'reset-pending': 'reset',
  stopped: 'start',
  ready: 'code',
  'adapter-host': 'code',
}

/**
 * First-run setup without a user interface. A client is paired without a code
 * only as part of creating the hub account or completing a password reset.
 */
export class Onboarding {
  private readonly options: OnboardingOptions
  private readonly listeners = new Set<() => void>()
  private snapshot: OnboardingSnapshot = {
    step: 'checking',
    busy: true,
    error: null,
    tokenRequired: false,
  }
  /** Outdates answers to an operation the user has moved on from. */
  private operation = 0
  private pairingCode: string | undefined

  constructor(options: OnboardingOptions) {
    this.options = options
  }

  getSnapshot = (): OnboardingSnapshot => this.snapshot

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** Look for the hub on this machine. */
  check = (): Promise<void> => this.locate(this.options.host.status)

  /** Start a hub that is installed but not running. */
  start = (): Promise<void> => this.locate(this.options.host.start)

  /** Create the hub account, or set the new password, then connect. */
  claim = async (input: HubClaimInput): Promise<void> => {
    // Creating the account cannot be undone, so its answer is never dropped.
    if (this.snapshot.busy) return
    const operation = this.begin()
    let claim: HubClaim
    try {
      claim = await this.options.host.claim(input)
    } catch (cause) {
      if (cause instanceof OnboardingError && cause.code === 'already_claimed') {
        this.update(operation, { step: 'code', busy: false, error: cause.message })
        return
      }
      this.update(operation, {
        busy: false,
        error: errorText(cause),
        ...(cause instanceof OnboardingError && cause.code === 'token_required'
          ? { tokenRequired: true }
          : {}),
      })
      return
    }
    this.options.onLogin?.({ ...claim.login, username: claim.username })
    if (!claim.pairingCode) {
      this.update(operation, {
        step: 'code',
        busy: false,
        error:
          `Your hub account is ready, but this app is not connected yet. ${claim.warning ?? ''}`.trim(),
      })
      return
    }
    if (claim.warning) this.options.onWarning?.(claim.warning)
    this.pairingCode = claim.pairingCode
    await this.connect(operation)
  }

  /** Try the code from the last claim again. */
  retry = async (): Promise<void> => {
    if (this.snapshot.busy || !this.pairingCode) return
    await this.connect(this.begin())
  }

  /** Leave setup for the client's own pairing-code form. */
  useCode = (): void => {
    this.update(++this.operation, { step: 'code', busy: false, error: null })
  }

  private async locate(read: () => Promise<HubStatus>): Promise<void> {
    const operation = this.begin()
    try {
      const status = await read()
      this.update(operation, {
        step: STEPS[status.state],
        busy: false,
        tokenRequired: status.tokenRequired === true,
      })
    } catch (cause) {
      const { step } = this.snapshot
      // With no screen of its own to return to, a failed check offers the form.
      this.update(operation, {
        step: step === 'checking' ? 'code' : step,
        busy: false,
        error: errorText(cause),
      })
    }
  }

  private async connect(operation: number): Promise<void> {
    const code = this.pairingCode
    if (!code) return
    this.update(operation, { step: 'checking' })
    try {
      await this.options.connect(code)
      this.pairingCode = undefined
      this.update(operation, { step: 'done', busy: false })
    } catch (cause) {
      this.update(operation, { step: 'connect-failed', busy: false, error: errorText(cause) })
    }
  }

  private begin(): number {
    const operation = ++this.operation
    this.update(operation, { busy: true, error: null })
    return operation
  }

  private update(operation: number, patch: Partial<OnboardingSnapshot>): void {
    if (operation !== this.operation) return
    this.snapshot = { ...this.snapshot, ...patch }
    for (const listener of this.listeners) listener()
  }
}

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}
