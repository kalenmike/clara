import { afterEach, describe, expect, it, vi } from 'vitest'
import { ClaraApiError } from '@clara/api-client'
import {
  configurePanelApi,
  fetchPanelApi,
  getPanel,
  isPanelUnauthorized,
  isPanelUnavailable,
  PANEL_UNAVAILABLE_MESSAGE,
  PanelApiError,
  panelErrorMessage,
  type PanelApiRequest,
} from './panel-api.ts'

function statusRequest(signal?: AbortSignal): PanelApiRequest {
  return {
    method: 'GET',
    path: '/panel/api/v1/status',
    headers: { accept: 'application/json' },
    credentials: 'same-origin',
    cache: 'no-store',
    ...(signal ? { signal } : {}),
  }
}

afterEach(() => {
  configurePanelApi(null)
  vi.unstubAllGlobals()
})

describe('panel api requests', () => {
  it('passes the abort signal through the same-origin fetch', async () => {
    const controller = new AbortController()
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    await fetchPanelApi(statusRequest(controller.signal))

    expect(fetchMock).toHaveBeenCalledWith(
      '/panel/api/v1/status',
      expect.objectContaining({ signal: controller.signal, credentials: 'same-origin' })
    )
  })

  it('passes the abort signal from getPanel to the configured transport', async () => {
    const controller = new AbortController()
    const seen: PanelApiRequest[] = []
    configurePanelApi(async (request) => {
      seen.push(request)
      return new Response(JSON.stringify({ apiVersion: 17 }), { status: 200 })
    })

    const data = await getPanel<{ apiVersion: number }>('/panel/api/v1/status', {
      signal: controller.signal,
    })

    expect(seen).toHaveLength(1)
    expect(seen[0]?.path).toBe('/panel/api/v1/status')
    expect(seen[0]?.signal).toBe(controller.signal)
    expect(seen[0]?.headers).toEqual({ accept: 'application/json' })
    expect(data.apiVersion).toBe(17)
  })

  it('reports a rejected request as a panel API error with its status', async () => {
    configurePanelApi(
      async () =>
        new Response(JSON.stringify({ error: { code: 'unauthorized', message: 'Sign in' } }), {
          status: 401,
        })
    )

    const error = await getPanel('/panel/api/v1/status').catch((cause: unknown) => cause)

    expect(error).toBeInstanceOf(PanelApiError)
    expect(error).toMatchObject({ status: 401, code: 'unauthorized', message: 'Sign in' })
  })

  it('shows a clear message when the hub panel is turned off or unavailable', async () => {
    configurePanelApi(
      async () =>
        new Response(
          JSON.stringify({
            error: { code: 'panel_unavailable', message: 'The hub panel is not running' },
          }),
          { status: 503 }
        )
    )

    const error = await getPanel('/panel/api/v1/login').catch((cause: unknown) => cause)

    expect(isPanelUnavailable(error)).toBe(true)
    expect(panelErrorMessage(error)).toBe(PANEL_UNAVAILABLE_MESSAGE)
    expect(PANEL_UNAVAILABLE_MESSAGE).toContain('Hub panel is turned off or unavailable')
    expect(panelErrorMessage(new Error('Other failure'))).toBe('Other failure')
  })

  it('does not treat other 503 responses as the panel being unavailable', async () => {
    configurePanelApi(
      async () =>
        new Response(
          JSON.stringify({ error: { code: 'setup_required', message: 'Create the owner' } }),
          { status: 503 }
        )
    )

    const error = await getPanel('/panel/api/v1/status').catch((cause: unknown) => cause)

    expect(isPanelUnavailable(error)).toBe(false)
    expect(panelErrorMessage(error)).toBe('Create the owner')
  })

  it('recognizes hub API client errors for unavailable and unauthorized states', () => {
    const unavailable = new ClaraApiError(503, 'panel_unavailable', 'The hub panel is not running')
    const unauthorized = new ClaraApiError(401, 'unauthorized', 'Sign in')
    const legacyUnauthorized = new PanelApiError({ status: 401, message: 'Sign in' })

    expect(isPanelUnavailable(unavailable)).toBe(true)
    expect(panelErrorMessage(unavailable)).toBe(PANEL_UNAVAILABLE_MESSAGE)
    expect(isPanelUnauthorized(unauthorized)).toBe(true)
    expect(isPanelUnauthorized(legacyUnauthorized)).toBe(true)
    expect(isPanelUnauthorized(new ClaraApiError(503, 'setup_required', 'Create the owner'))).toBe(
      false
    )
  })
})
