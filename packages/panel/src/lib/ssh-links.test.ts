import { afterEach, describe, expect, it } from 'vitest'
import type { PanelSshLink } from '@clara/shared-types'
import { configurePanelApi, type PanelApiRequest } from './panel-api.ts'
import {
  SSH_LINK_DEFAULT_REMOTE_PORT,
  closeSshLink,
  createSshLink,
  deleteSshLink,
  fetchSshLinkLogs,
  fetchSshLinks,
  openSshLink,
  refreshSshLink,
  removeSshLink,
  replaceSshLink,
  sshLinkAdapterStateLabel,
  sshLinkAdapterStateTone,
  sshLinkDraft,
  sshLinkInstallHost,
  sshLinkStateLabel,
  sshLinkStateTone,
  sshLinkTargetLabel,
  sshLinkUnreachable,
  startSshLinkAdapter,
  stopSshLinkAdapter,
  updateSshLink,
  validateSshLinkDraft,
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

describe('ssh link form validation', () => {
  it('starts with the default remote port', () => {
    expect(sshLinkDraft()).toMatchObject({
      remotePort: String(SSH_LINK_DEFAULT_REMOTE_PORT),
    })
  })

  it('accepts an SSH alias with an optional name', () => {
    expect(
      validateSshLinkDraft({
        name: '  Build host ',
        alias: ' build-box ',
        hostname: '',
        user: '',
        port: '',
        remotePort: '8788',
      })
    ).toEqual({
      ok: true,
      value: { name: 'Build host', alias: 'build-box', remotePort: 8788 },
    })
  })

  it('accepts a hostname with user, port, and a custom remote port', () => {
    expect(
      validateSshLinkDraft({
        name: '',
        alias: '',
        hostname: 'build.example.com',
        user: 'jet',
        port: '2222',
        remotePort: '9000',
      })
    ).toEqual({
      ok: true,
      value: {
        hostname: 'build.example.com',
        user: 'jet',
        port: 2222,
        remotePort: 9000,
      },
    })
  })

  it('rejects a missing or ambiguous SSH target', () => {
    const base = sshLinkDraft()
    expect(validateSshLinkDraft(base)).toEqual({
      ok: false,
      errors: { target: 'Enter an SSH config alias or a hostname.' },
    })
    expect(validateSshLinkDraft({ ...base, alias: 'box', hostname: 'box.example' })).toEqual({
      ok: false,
      errors: {
        target: 'Enter either an SSH config alias or a hostname, not both.',
      },
    })
  })

  it('rejects ports outside 1-65535 and missing remote ports', () => {
    for (const port of ['0', '65536', 'abc', '22.5']) {
      expect(validateSshLinkDraft({ ...sshLinkDraft(), alias: 'box', port })).toEqual({
        ok: false,
        errors: { port: 'Port must be between 1 and 65535.' },
      })
    }
    for (const remotePort of ['', '0', '65536', 'abc']) {
      expect(validateSshLinkDraft({ ...sshLinkDraft(), alias: 'box', remotePort })).toEqual({
        ok: false,
        errors: { remotePort: 'Remote port must be between 1 and 65535.' },
      })
    }
  })
})

describe('ssh link labels and helpers', () => {
  it('labels and tones link and adapter states', () => {
    expect(sshLinkStateLabel('stopped')).toBe('Stopped')
    expect(sshLinkStateLabel('open')).toBe('Open')
    expect(sshLinkStateLabel('running')).toBe('Running')
    expect(sshLinkStateLabel('error')).toBe('Error')
    expect(sshLinkStateTone('stopped')).toBe('neutral')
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
    expect(sshLinkUnreachable({ state: 'open', reachable: false })).toBe(true)
    expect(sshLinkUnreachable({ state: 'running', reachable: true })).toBe(false)
    expect(sshLinkUnreachable({ state: 'error', reachable: false })).toBe(true)
  })

  it('maps a link to the SSH install target for the same host', () => {
    expect(sshLinkInstallHost({ alias: 'build-box' })).toEqual({ alias: 'build-box' })
    expect(
      sshLinkInstallHost({
        hostname: 'build.example.com',
        user: 'jet',
        port: 2222,
      })
    ).toEqual({ hostname: 'build.example.com', user: 'jet', port: 2222 })
    expect(sshLinkInstallHost({})).toBeUndefined()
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
  afterEach(() => configurePanelApi(null))

  it('lists, creates, updates, controls, and removes links', async () => {
    const requests: PanelApiRequest[] = []
    configurePanelApi(async (request) => {
      requests.push(request)
      if (request.method === 'GET') return json({ links: [link()] })
      if (request.method === 'DELETE') return new Response(null, { status: 204 })
      return json({ link: link() })
    })

    const controller = new AbortController()
    expect(await fetchSshLinks({ signal: controller.signal })).toEqual({ links: [link()] })
    await createSshLink({ alias: 'build-box', remotePort: 8788 })
    await updateSshLink('link/1', { name: 'Renamed' })
    await openSshLink('link/1')
    await closeSshLink('link/1')
    await refreshSshLink('link/1')
    await startSshLinkAdapter('link/1', 'harness/1')
    await stopSshLinkAdapter('link/1', 'harness/1')
    await deleteSshLink('link/1')

    expect(requests.map((request) => `${request.method} ${request.path}`)).toEqual([
      'GET /panel/api/v1/ssh-links',
      'POST /panel/api/v1/ssh-links',
      'PATCH /panel/api/v1/ssh-links/link%2F1',
      'POST /panel/api/v1/ssh-links/link%2F1/open',
      'POST /panel/api/v1/ssh-links/link%2F1/close',
      'POST /panel/api/v1/ssh-links/link%2F1/refresh',
      'POST /panel/api/v1/ssh-links/link%2F1/adapters/harness%2F1/start',
      'POST /panel/api/v1/ssh-links/link%2F1/adapters/harness%2F1/stop',
      'DELETE /panel/api/v1/ssh-links/link%2F1',
    ])
    expect(requests[0]?.signal).toBe(controller.signal)
    expect(JSON.parse(requests[1]?.body ?? '{}')).toEqual({
      alias: 'build-box',
      remotePort: 8788,
    })
    expect(JSON.parse(requests[2]?.body ?? '{}')).toEqual({ name: 'Renamed' })
    expect(JSON.parse(requests[3]?.body ?? '{}')).toEqual({})
    expect(requests[3]?.headers['x-clara-panel']).toBe('1')
  })

  it('reads link and adapter logs with a query', async () => {
    const requests: PanelApiRequest[] = []
    configurePanelApi(async (request) => {
      requests.push(request)
      return json({
        linkId: 'link-1',
        entries: [{ at: new Date(0).toISOString(), source: 'link', line: 'up' }],
        truncated: false,
      })
    })

    const controller = new AbortController()
    await fetchSshLinkLogs('link/1')
    await fetchSshLinkLogs('link/1', {
      source: 'adapter',
      harnessId: 'harness/1',
      limit: 50,
      signal: controller.signal,
    })

    expect(requests.map((request) => request.path)).toEqual([
      '/panel/api/v1/ssh-links/link%2F1/logs',
      '/panel/api/v1/ssh-links/link%2F1/logs?source=adapter&harnessId=harness%2F1&limit=50',
    ])
    expect(requests[1]?.signal).toBe(controller.signal)
  })
})
