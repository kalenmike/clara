import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isRuntimeLive, readRuntimeState, runtimeFile } from '@clara/runtime-state'
import { resolveHubClient } from '../hub/client.ts'
import {
  claimOwner,
  panelBackendClient,
  waitForPanelBackend,
  type ClaimOwnerResult,
} from '../hub/setup.ts'
import type { ClaraPaths } from '../paths.ts'
import { resolvePorts } from '../ports.ts'
import { defaultServices, startStack } from '../service/lifecycle.ts'
import { detectRole } from '../state/role.ts'
import { runSetup } from './setup.ts'

const LISTENER_TIMEOUT_MS = 20_000
const LISTENER_POLL_MS = 250

export type OnboardState = 'needs-owner' | 'reset-pending' | 'stopped' | 'ready' | 'adapter-host'

export type OnboardStatus = {
  state: OnboardState
  /** The operator started this hub with a setup token the user must supply. */
  tokenRequired?: boolean
}

export type OnboardCredentials = { username: string; password: string; token?: string }

export type OnboardClaim = {
  username: string
  login: { token: string; remember: boolean }
  /** Absent when the account exists but the hub could not issue a code. */
  pairingCode?: string
  /** A step after the account was created that did not finish. */
  warning?: string
}

export class OnboardError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'OnboardError'
    this.code = code
  }
}

export type OnboardContext = {
  paths: ClaraPaths
  env?: NodeJS.ProcessEnv
  /** Test seams. */
  setup?: typeof runSetup
  start?: typeof startStack
  listenerTimeoutMs?: number
}

/** What a client app on this machine can do with the local hub. */
export async function onboardStatus(context: OnboardContext): Promise<OnboardStatus> {
  const env = context.env ?? process.env
  // A hub without an owner publishes no local listener, so ask its private
  // backend before trusting the runtime file.
  const backend = panelBackendClient({ env })
  if (backend) {
    const status = await backend.panelAuth.status()
    if (status.authenticated) return { state: 'ready' }
    if (status.setupRequired) {
      return {
        state: 'needs-owner',
        ...(status.setupTokenRequired ? { tokenRequired: true } : {}),
      }
    }
    if (status.resetPending && readResetToken(context.paths)) return { state: 'reset-pending' }
    return { state: 'ready' }
  }
  if (isRuntimeLive(readRuntimeState(runtimeFile(env)))) return { state: 'ready' }
  if (detectRole(context.paths) === 'adapter') return { state: 'adapter-host' }
  const database = env.CLARA_DB_PATH?.trim() || join(context.paths.dataDir, 'clara.db')
  return { state: existsSync(database) ? 'stopped' : 'needs-owner' }
}

export async function onboardStart(context: OnboardContext): Promise<OnboardStatus> {
  const code = await (context.start ?? startStack)({
    paths: context.paths,
    ports: resolvePorts(),
    services: defaultServices(context.paths),
    foreground: false,
  })
  if (code !== 0) {
    throw new OnboardError('start_failed', 'The hub did not start. Run `clara log` for details.')
  }
  // Asked too early, a hub without an owner looks like one that has stopped.
  await waitForPanelBackend(context.env, context.listenerTimeoutMs)
  return onboardStatus(context)
}

/**
 * Create the hub account and pair the caller in one step. Pairing is offered
 * only here: a hub that already has an owner needs a code from that owner, so
 * no action pairs a client with a claimed hub.
 */
export async function onboardClaim(
  credentials: OnboardCredentials,
  context: OnboardContext & { installService: boolean }
): Promise<OnboardClaim> {
  const env = context.env ?? process.env
  const { state } = await onboardStatus(context)
  if (state !== 'needs-owner' && state !== 'reset-pending') {
    throw new OnboardError('already_claimed', 'This hub already has an account.')
  }

  let warning: string | undefined
  let claimed: ClaimOwnerResult | undefined
  if (state === 'reset-pending') {
    const resetToken = readResetToken(context.paths)
    claimed = await claimOwner(credentials.username, credentials.password, {
      env,
      remember: true,
      ...(resetToken ? { resetToken } : {}),
    })
  } else {
    const result = await (context.setup ?? runSetup)({
      paths: context.paths,
      ports: resolvePorts(),
      ...credentials,
      installService: context.installService,
      start: true,
      createOwner: async (username, password, options) => {
        claimed = await claimOwner(username, password, { ...options, env, remember: true })
        return claimed.ok ? { code: 0 } : { code: 1, error: claimed.error }
      },
    })
    const failed = result.steps.find((step) => step.status === 'failed')
    if (failed) warning = failed.detail ?? failed.name
  }

  if (!claimed) throw new OnboardError('start_failed', warning ?? 'The hub did not start.')
  if (!claimed.ok) throw new OnboardError(claimed.code, claimed.error)
  const { login } = claimed

  let pairingCode: string | undefined
  try {
    pairingCode = await localPairingCode(env, context.listenerTimeoutMs ?? LISTENER_TIMEOUT_MS)
  } catch (cause) {
    warning = `The hub could not create a pairing code: ${errorText(cause)}`
  }
  return {
    username: login.user.username,
    login: { token: login.token, remember: login.remember },
    ...(pairingCode ? { pairingCode } : {}),
    ...(warning ? { warning } : {}),
  }
}

/** The hub opens its listener after the owner exists, so give it a moment. */
async function localPairingCode(env: NodeJS.ProcessEnv, timeoutMs: number): Promise<string> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    try {
      const hub = resolveHubClient({ env })
      if (hub.status !== 'ready') {
        throw new Error(
          hub.status === 'unavailable' ? hub.message : 'The hub is not listening yet.'
        )
      }
      const { pairing } = await hub.client.devices.createPairing({ localOnly: true })
      return pairing.code
    } catch (cause) {
      if (Date.now() >= deadline) throw cause
      await new Promise((resolve) => setTimeout(resolve, LISTENER_POLL_MS))
    }
  }
}

/** `clara-server admin reset` leaves this file readable only by the hub's user. */
function readResetToken(paths: Pick<ClaraPaths, 'configDir'>): string | undefined {
  try {
    return readFileSync(join(paths.configDir, 'admin-setup.txt'), 'utf8').trim() || undefined
  } catch {
    return undefined
  }
}

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}
