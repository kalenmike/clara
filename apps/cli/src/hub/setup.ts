import { readFileSync } from 'node:fs'
import { ClaraApiError, createClaraClient, type ClaraClient } from '@clara/api-client'
import {
  livePanelBackendHandoff,
  PANEL_BACKEND_TOKEN_HEADER,
  panelBackendFile,
} from '@clara/runtime-state'

export type CreateOwnerOptions = {
  token?: string
  env?: NodeJS.ProcessEnv
  fetch?: typeof globalThis.fetch
}

export type CreateOwnerResult = {
  code: number
  error?: string
}

export type ClaimOwnerOptions = CreateOwnerOptions & {
  /** Ask for a panel login that survives restarts. */
  remember?: boolean
  /** Complete a pending host reset with this token instead of creating an owner. */
  resetToken?: string
}

type PanelLogin = Awaited<ReturnType<ClaraClient['panelAuth']['setup']>>

export type ClaimOwnerResult =
  { ok: true; login: PanelLogin } | { ok: false; code: string; error: string }

/** The live hub's private panel backend, or undefined when no hub answers there. */
export function panelBackendClient(
  options: Pick<CreateOwnerOptions, 'env' | 'fetch'> = {}
): ClaraClient | undefined {
  const handoff = livePanelBackendHandoff(panelBackendFile(options.env ?? process.env))
  if (!handoff) return undefined
  return createClaraClient({
    baseUrl: handoff.url.replace(/\/+$/, ''),
    headers: { [PANEL_BACKEND_TOKEN_HEADER]: handoff.token },
    fetch:
      options.fetch ??
      ((input, init) =>
        globalThis.fetch(input, {
          ...init,
          signal: init?.signal ?? AbortSignal.timeout(30_000),
        })),
  })
}

/**
 * Wait for a hub that was just started to open its private backend. The
 * supervisor reports the process as running before it can answer.
 */
export async function waitForPanelBackend(
  env: NodeJS.ProcessEnv = process.env,
  timeoutMs = 20_000
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (!livePanelBackendHandoff(panelBackendFile(env))) {
    if (Date.now() >= deadline) return false
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  return true
}

/**
 * Create the hub owner over the live hub's private panel backend API. The
 * stack must be running first; a hub without an owner only serves setup.
 */
export async function createOwner(
  username: string,
  password: string,
  options: CreateOwnerOptions = {}
): Promise<CreateOwnerResult> {
  const result = await claimOwner(username, password, options)
  return result.ok ? { code: 0 } : { code: 1, error: result.error }
}

/** Create the owner, or finish a host reset, and return the panel login. */
export async function claimOwner(
  username: string,
  password: string,
  options: ClaimOwnerOptions = {}
): Promise<ClaimOwnerResult> {
  const env = options.env ?? process.env
  const refuse = (code: string, error: string): ClaimOwnerResult => ({ ok: false, code, error })
  try {
    const client = panelBackendClient(options)
    if (!client) {
      return refuse(
        'hub_not_ready',
        'The hub setup API is not ready. Start the hub with `clara start hub`, then try again.'
      )
    }

    const status = await client.panelAuth.status()
    if (status.authenticated) {
      return refuse('already_claimed', 'The hub already has an owner account')
    }
    const resetting = status.resetPending && options.resetToken !== undefined
    if (status.setupRequired !== true && !resetting) {
      return refuse('already_claimed', 'The hub is already configured')
    }
    const token = resetting ? options.resetToken : resolveSetupToken(options.token, env)
    if (status.setupTokenRequired && !token) {
      return refuse(
        'token_required',
        'This hub requires a setup token. Pass --token or set CLARA_ADMIN_SETUP_TOKEN.'
      )
    }

    const login = await client.panelAuth.setup({
      username,
      password,
      ...(token ? { token } : {}),
      ...(options.remember ? { remember: true } : {}),
    })
    return { ok: true, login }
  } catch (cause) {
    return refuse(cause instanceof ClaraApiError ? cause.code : 'claim_failed', errorText(cause))
  }
}

function resolveSetupToken(
  explicit: string | undefined,
  env: NodeJS.ProcessEnv
): string | undefined {
  const direct = explicit?.trim() || env.CLARA_ADMIN_SETUP_TOKEN?.trim()
  if (direct) return direct
  const file = env.CLARA_ADMIN_SETUP_TOKEN_FILE?.trim()
  if (!file) return undefined
  try {
    const value = readFileSync(file, 'utf8').trim()
    return value || undefined
  } catch (cause) {
    throw new Error(`Could not read ${file}: ${errorText(cause)}`, { cause })
  }
}

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}
