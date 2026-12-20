import { createClaraClient, type ClaraClient } from '@clara/api-client'

/** The server BFF mutation guard; legacy panel API requests send the same header. */
export const PANEL_MUTATION_HEADER = 'x-clara-panel'

/**
 * Mirrors `CLARA_PANEL_SESSION_HEADER` in `@clara/api-contract`; the literal
 * keeps the contract package and its zod schemas out of the browser bundle.
 */
export const PANEL_SESSION_HEADER = 'x-clara-panel-session'

/** The origin the bundled `/hub` route uses for typed hub API calls over E2EE. */
export const PANEL_HUB_BASE_URL = 'http://clara.api'

export type PanelHubClientOptions = {
  /**
   * The fetch implementation carrying the request. The served panel leaves this
   * unset so cookies ride the same-origin fetch; `/hub` supplies `control.fetch`.
   */
  fetch?: typeof globalThis.fetch
  /** Defaults to the served page's origin, or `http://clara.api` outside a browser. */
  baseUrl?: string
  /**
   * Reads the bundled panel login token before each request. The served panel
   * leaves this unset and authenticates with its same-origin cookie.
   */
  getToken?: () => string | null | undefined
}

function defaultBaseUrl(): string {
  const origin =
    typeof window !== 'undefined' ? window.location?.origin : globalThis.location?.origin
  return origin && origin !== 'null' ? origin : PANEL_HUB_BASE_URL
}

/** Build a hub API client with the panel's mutation guard and optional session header. */
export function createPanelHubClient(options: PanelHubClientOptions = {}): ClaraClient {
  const baseFetch: typeof globalThis.fetch =
    options.fetch ?? ((input, init) => globalThis.fetch(input, init))
  const baseUrl = options.baseUrl ?? defaultBaseUrl()
  const getToken = options.getToken

  const panelFetch: typeof globalThis.fetch = async (input, init) => {
    const headers = new Headers(init?.headers)
    const method = (init?.method ?? 'GET').toUpperCase()
    if (method !== 'GET' && method !== 'HEAD') {
      headers.set(PANEL_MUTATION_HEADER, '1')
    }
    if (getToken) {
      const token = getToken()
      if (token) headers.set(PANEL_SESSION_HEADER, token)
    }
    return baseFetch(input, {
      ...init,
      headers,
      credentials: init?.credentials ?? 'same-origin',
      cache: init?.cache ?? 'no-store',
    })
  }

  return createClaraClient({ fetch: panelFetch, baseUrl })
}

let hubClient: ClaraClient | undefined

/** Replace the panel hub client; pass `null` to restore the served same-origin fetch. */
export function configurePanelHubClient(options: PanelHubClientOptions | null = null): void {
  hubClient = options ? createPanelHubClient(options) : undefined
}

/** The active hub client. It is created on first use in served same-origin mode. */
export function getPanelHubClient(): ClaraClient {
  hubClient ??= createPanelHubClient()
  return hubClient
}
