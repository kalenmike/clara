import { readFileSync } from 'node:fs'
import { createClaraClient } from '@clara/api-client'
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

/**
 * Create the hub owner over the live hub's private panel backend API. The
 * stack must be running first; a hub without an owner only serves setup.
 */
export async function createOwner(
  username: string,
  password: string,
  options: CreateOwnerOptions = {}
): Promise<CreateOwnerResult> {
  const env = options.env ?? process.env
  try {
    const handoff = livePanelBackendHandoff(panelBackendFile(env))
    if (!handoff) {
      return {
        code: 1,
        error:
          'The hub setup API is not ready. Start the hub with `clara start hub`, then try again.',
      }
    }
    const client = createClaraClient({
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

    const status = await client.panelAuth.status()
    if (status.authenticated) {
      return { code: 1, error: 'The hub already has an owner account' }
    }
    if (status.setupRequired !== true) {
      return { code: 1, error: 'The hub is already configured' }
    }
    const token = resolveSetupToken(options.token, env)
    if (status.setupTokenRequired && !token) {
      return {
        code: 1,
        error: 'This hub requires a setup token. Pass --token or set CLARA_ADMIN_SETUP_TOKEN.',
      }
    }

    await client.panelAuth.setup({
      username,
      password,
      ...(token ? { token } : {}),
    })
    return { code: 0 }
  } catch (cause) {
    return { code: 1, error: errorText(cause) }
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
