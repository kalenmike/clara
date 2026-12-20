import { afterEach, describe, expect, it } from 'vitest'
import type { PanelSshLink } from '@clara/shared-types'
import { configurePanelHubClient } from './hub-api.ts'
import {
  closeSshLink,
  deleteSshLink,
  fetchSshLinkLogs,
  fetchSshLinks,
  openSshLink,
  refreshSshLink,
  removeSshLink,
  replaceSshLink,
  sshLinkAdapterStateLabel,
  sshLinkAdapterStateTone,
  sshLinkStateLabel,
  sshLinkStateTone,
  sshLinkTargetLabel,
  sshLinkUnreachable,
  startSshLinkAdapter,
  stopSshLinkAdapter,
} from './ssh-links.ts'

function link(overrides: Partial<PanelSshLink> = {}): PanelSshLink {
  return {
    id: 'link-1',
    name: 'Build host',
    alias: 'build-box',
    remotePort: 8788,
    desired: 'up',
    state: 'open',
    reachable: true,
    adapters: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function json(value: unknown): Response {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

describe('ssh link labels and helpers', () => {
  it('labels and tones link and adapter states', () => {
    expect(sshLinkStateLabel('stopped')).toBe('Stopped')
    expect(sshLinkStateLabel('connecting')).toBe('Connecting')
    expect(sshLinkStateLabel('open')).toBe('Open')
    expect(sshLinkStateLabel('running')).toBe('Running')
    expect(sshLinkStateLabel('error')).toBe('Error')
    expect(sshLinkStateTone('stopped')).toBe('neutral')
    expect(sshLinkStateTone('connecting')).toBe('info')
    expect(sshLinkStateTone('open')).toBe('info')
    expect(sshLinkStateTone('running')).toBe('success')
    expect(sshLinkStateTone('error')).toBe('danger')

    expect(sshLinkAdapterStateLabel('starting')).toBe('Starting')
    expect(sshLinkAdapterStateLabel('stopping')).toBe('Stopping')
    expect(sshLinkAdapterStateTone('running')).toBe('success')
    expect(sshLinkAdapterStateTone('error')).toBe('danger')
  })

  it('describes the SSH target from an alias or explicit address', () => {
    expect(sshLinkTargetLabel({ alias: 'build-box' })).toBe('build-box')
    expect(
      sshLinkTargetLabel({
        hostname: 'build.example.com',
        user: 'jet',
        port: 2222,
      })
    ).toBe('jet@build.example.com:2222')
    expect(sshLinkTargetLabel({ hostname: 'build.example.com' })).toBe('build.example.com')
  })

  it('reports a non-stopped link as unreachable only when the host does not answer', () => {
    expect(sshLinkUnreachable({ state: 'stopped', reachable: false })).toBe(false)
    expect(sshLinkUnreachable({ state: 'connecting', reachable: false })).toBe(false)
    expect(sshLinkUnreachable({ state: 'open', reachable: false })).toBe(true)
    expect(sshLinkUnreachable({ state: 'running', reachable: true })).toBe(false)
    expect(sshLinkUnreachable({ state: 'error', reachable: false })).toBe(true)
  })

  it('replaces and removes links without touching the rest', () => {
    const first = link()
    const second = link({ id: 'link-2', name: 'Test host' })
    expect(replaceSshLink([first, second], { ...first, state: 'error' })).toEqual([
      { ...first, state: 'error' },
      second,
    ])
    expect(removeSshLink([first, second], first.id)).toEqual([second])
  })
})

describe('ssh link requests', () => {
  afterEach(() => configurePanelHubClient(null))

  function record(handler?: (request: Request) => Response) {
    const requests: Array<{
      method: string
      url: string
      headers: Headers
      signal?: AbortSignal | null
      body?: string
    }> = []
    configurePanelHubClient({
      baseUrl: 'http://panel.test',
      fetch: async (input, init) => {
        const request = new Request(input, init)
        requests.push({
          method: request.method,
          url: request.url,
          headers: request.headers,
          signal: init?.signal,
          ...(typeof init?.body === 'string' ? { body: init.body } : {}),
        })
        return handler ? handler(request) : json({})
      },
    })
    return requests
  }

  it('lists, controls, and removes links', async () => {
    const requests = record((request) => {
      if (request.method === 'GET') return json({ links: [link()] })
      if (request.method === 'DELETE') return json({ ok: true })
      return json({ link: link() })
    })

    const controller = new AbortController()
    expect(await fetchSshLinks({ signal: controller.signal })).toEqual({ links: [link()] })
    await openSshLink('link/1')
    await closeSshLink('link/1')
    await refreshSshLink('link/1')
    await startSshLinkAdapter('link/1', 'harness/1')
    await stopSshLinkAdapter('link/1', 'harness/1')
    await deleteSshLink('link/1')

    expect(requests.map((request) => `${request.method} ${new URL(request.url).pathname}`)).toEqual(
      [
        'GET /v1/ssh-links',
        'POST /v1/ssh-links/link%2F1/open',
        'POST /v1/ssh-links/link%2F1/close',
        'POST /v1/ssh-links/link%2F1/refresh',
        'POST /v1/ssh-links/link%2F1/adapters/harness%2F1/start',
        'POST /v1/ssh-links/link%2F1/adapters/harness%2F1/stop',
        'DELETE /v1/ssh-links/link%2F1',
      ]
    )
    expect(requests[0]?.signal).toBe(controller.signal)
    expect(requests[1]?.body).toBeUndefined()
    expect(requests[1]?.headers.get('x-clara-panel')).toBe('1')
  })

  it('reads link and adapter logs with a query', async () => {
    const requests = record(() =>
      json({
        linkId: 'link-1',
        entries: [{ at: new Date(0).toISOString(), source: 'link', line: 'up' }],
        truncated: false,
      })
    )

    const controller = new AbortController()
    await fetchSshLinkLogs('link/1')
    await fetchSshLinkLogs('link/1', {
      source: 'adapter',
      harnessId: 'harness/1',
      limit: 50,
      signal: controller.signal,
    })

    expect(
      requests.map((request) => {
        const url = new URL(request.url)
        return `${url.pathname}${url.search}`
      })
    ).toEqual([
      '/v1/ssh-links/link%2F1/logs',
      '/v1/ssh-links/link%2F1/logs?source=adapter&harnessId=harness%2F1&limit=50',
    ])
    expect(requests[1]?.signal).toBe(controller.signal)
  })
})
