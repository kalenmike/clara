import { afterEach, describe, expect, it } from 'vitest'
import type { ClaraInterfaceMutationResponse, ClaraInterfacesResponse } from '@clara/api-contract'
import { configurePanelHubClient } from './hub-api.ts'
import {
  buildInterfaceRequest,
  emptyInterfaceDraft,
  fetchInterfaces,
  interfaceActionLabel,
  interfaceActionPastLabel,
  interfaceActionPendingLabel,
  interfaceCliCommand,
  interfaceKindLabel,
  interfaceKindTitle,
  interfaceProvenance,
  interfaceStatusFor,
  mutateInterface,
} from './interfaces.ts'

const status = {
  kind: 'desktop' as const,
  installed: true,
  version: '1.2.3',
  platform: 'linux-x64',
  path: '/opt/clara/desktop',
  installedAt: '2026-12-20T00:00:00.000Z',
  registryId: 'official',
  registryUrl: 'https://official.example/v1',
}

describe('interface helpers', () => {
  it('labels kinds, actions, provenance, and missing status', () => {
    expect(interfaceKindLabel('desktop')).toBe('Desktop')
    expect(interfaceKindLabel('tui')).toBe('TUI')
    expect(interfaceKindTitle('desktop')).toBe('Clara Desktop')
    expect(interfaceKindTitle('tui')).toBe('Clara Terminal (TUI)')
    expect(interfaceActionLabel('install')).toBe('Install')
    expect(interfaceActionLabel('upgrade')).toBe('Upgrade')
    expect(interfaceActionLabel('uninstall')).toBe('Uninstall')
    expect(interfaceActionPastLabel('install')).toBe('Installed')
    expect(interfaceActionPendingLabel('uninstall')).toBe('Uninstalling…')
    expect(interfaceProvenance(status)).toBe('official · https://official.example/v1')
    expect(interfaceProvenance({ kind: 'tui', installed: false })).toBe('—')
    expect(interfaceStatusFor([status], 'tui')).toEqual({ kind: 'tui', installed: false })
    expect(interfaceStatusFor([status], 'desktop')).toBe(status)
  })

  it('builds validated action requests', () => {
    const draft = {
      ...emptyInterfaceDraft(),
      registryId: ' dev ',
      version: ' 2.0.0 ',
      target: ' linux-x64 ',
      binDir: '/opt/bin',
      optional: true,
      purge: true,
    }

    expect(buildInterfaceRequest('install', draft)).toEqual({
      ok: true,
      input: {
        registryId: 'dev',
        version: '2.0.0',
        target: 'linux-x64',
        binDir: '/opt/bin',
        optional: true,
      },
    })
    expect(buildInterfaceRequest('upgrade', draft)).toEqual({
      ok: true,
      input: { registryId: 'dev', binDir: '/opt/bin' },
    })
    expect(buildInterfaceRequest('uninstall', draft)).toEqual({
      ok: true,
      input: { purge: true },
    })
    expect(
      buildInterfaceRequest('install', {
        ...emptyInterfaceDraft(),
        registryId: 'dev',
        baseUrl: 'https://dev.example/v1',
      })
    ).toEqual({ ok: false, error: '--registry and --base-url cannot be combined.' })
    expect(buildInterfaceRequest('uninstall', emptyInterfaceDraft())).toEqual({
      ok: true,
      input: {},
    })
  })

  it('builds exact CLI commands from the mutation options', () => {
    expect(
      interfaceCliCommand('desktop', 'install', {
        registryId: 'dev',
        version: '1.2.3',
        target: 'linux-x64',
        binDir: '/opt/bin',
        optional: true,
      })
    ).toBe(
      'clara interfaces desktop install --registry dev --version 1.2.3 --target linux-x64 --bin-dir /opt/bin --optional'
    )
    expect(
      interfaceCliCommand('tui', 'upgrade', {
        registryId: 'official',
        binDir: '/home/me/.local/bin',
      })
    ).toBe('clara interfaces tui upgrade --registry official --bin-dir /home/me/.local/bin')
    expect(interfaceCliCommand('desktop', 'uninstall', { purge: true })).toBe(
      'clara interfaces desktop uninstall --purge'
    )
    expect(
      interfaceCliCommand('desktop', 'install', {
        baseUrl: 'https://registry.example/v1 with space',
      })
    ).toBe("clara interfaces desktop install --base-url 'https://registry.example/v1 with space'")
  })
})

describe('interface requests', () => {
  afterEach(() => configurePanelHubClient(null))

  it('routes list and mutations through the hub API', async () => {
    const requests: Array<{ method: string; path: string; body?: string }> = []
    const list: ClaraInterfacesResponse = { interfaces: [status] }
    const mutation: ClaraInterfaceMutationResponse = {
      kind: 'desktop',
      action: 'install',
      interfaces: [status],
    }
    const json = (value: unknown): Response =>
      new Response(JSON.stringify(value), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    configurePanelHubClient({
      baseUrl: 'http://panel.test',
      fetch: async (input, init) => {
        const request = new Request(input, init)
        const url = new URL(request.url)
        requests.push({
          method: request.method,
          path: url.pathname,
          ...(typeof init?.body === 'string' ? { body: init.body } : {}),
        })
        return json(url.pathname === '/v1/interfaces' ? list : mutation)
      },
    })

    await expect(fetchInterfaces()).resolves.toEqual(list)
    await expect(
      mutateInterface('desktop', 'install', { registryId: 'official', version: '1.2.3' })
    ).resolves.toEqual(mutation)
    await expect(mutateInterface('tui', 'uninstall', { purge: true })).resolves.toEqual(mutation)

    expect(requests.map((entry) => `${entry.method} ${entry.path}`)).toEqual([
      'GET /v1/interfaces',
      'POST /v1/interfaces/desktop/install',
      'POST /v1/interfaces/tui/uninstall',
    ])
    expect(JSON.parse(requests[1]?.body ?? '{}')).toEqual({
      registryId: 'official',
      version: '1.2.3',
    })
    expect(JSON.parse(requests[2]?.body ?? '{}')).toEqual({ purge: true })
  })
})
