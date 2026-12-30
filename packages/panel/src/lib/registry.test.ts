import { afterEach, describe, expect, it } from 'vitest'
import type {
  PanelRegistryCatalog,
  PanelRegistrySource,
  PanelRegistrySources,
} from '@clara/shared-types'
import {
  OFFICIAL_REGISTRY_SOURCE_ID,
  addRegistrySource,
  canDisableRegistrySource,
  canRemoveRegistrySource,
  checkRegistrySource,
  deleteRegistrySource,
  fetchRegistryCatalog,
  fetchRegistrySources,
  isOfficialRegistrySource,
  registrySourceDraft,
  registrySourceBadges,
  registrySourceStatusLabel,
  registrySourceStatusTone,
  replaceRegistrySource,
  updateRegistrySource,
  validateRegistrySourceDraft,
} from './registry.ts'
import { configurePanelHubClient } from './hub-api.ts'

const source: PanelRegistrySource = {
  id: OFFICIAL_REGISTRY_SOURCE_ID,
  url: 'https://registry.example/v1',
  priority: 100,
  trusted: true,
  enabled: true,
  publicKeyConfigured: true,
  status: 'ok',
  checkedAt: new Date(0).toISOString(),
  signed: true,
  verified: true,
  counts: {
    sections: 2,
    providers: 1,
    packages: 1,
    versions: 1,
    artifacts: 1,
    themes: 1,
    plugins: 0,
  },
  errors: [],
}

const sources: PanelRegistrySources = {
  path: '/home/clara/.config/clara/config.json',
  provider: 'clara',
  checkedAt: new Date(0).toISOString(),
  sources: [source],
}

function json(value: unknown): Response {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

type RecordedRequest = {
  method: string
  url: string
  headers: Headers
  body?: string
}

function recordingFetch(handler: (request: Request) => Response | Promise<Response>): {
  fetch: typeof globalThis.fetch
  requests: RecordedRequest[]
} {
  const requests: RecordedRequest[] = []
  const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init)
    requests.push({
      method: request.method,
      url: request.url,
      headers: request.headers,
      ...(typeof init?.body === 'string' ? { body: init.body } : {}),
    })
    return handler(request)
  }
  return { fetch: fetch as typeof globalThis.fetch, requests }
}

describe('registry source validation', () => {
  it('accepts a normal source draft', () => {
    expect(
      validateRegistrySourceDraft({
        id: 'dev',
        url: 'http://127.0.0.1:8799/v1',
        priority: '1000',
        trusted: true,
        enabled: true,
      })
    ).toEqual({
      ok: true,
      value: {
        id: 'dev',
        url: 'http://127.0.0.1:8799/v1',
        priority: 1000,
        trusted: true,
        enabled: true,
      },
    })
  })

  it('rejects an unsafe id, a non-http URL, and a fractional priority', () => {
    const result = validateRegistrySourceDraft({
      id: 'Bad Source',
      url: 'file:///tmp/registry',
      priority: '1.5',
      trusted: false,
      enabled: false,
    })
    expect(result).toEqual({
      ok: false,
      errors: {
        id: 'Use 1-32 lowercase letters, numbers, or dashes.',
        url: 'Use an http:// or https:// URL.',
        priority: 'Priority must be a whole number.',
      },
    })
  })

  it('builds a draft from a source and locks the official id', () => {
    expect(registrySourceDraft(source)).toEqual({
      id: 'official',
      url: 'https://registry.example/v1',
      priority: '100',
      trusted: true,
      enabled: true,
    })
    expect(isOfficialRegistrySource('official')).toBe(true)
    expect(canRemoveRegistrySource(source)).toBe(false)
    expect(canDisableRegistrySource(source)).toBe(false)
    expect(canRemoveRegistrySource({ id: 'dev' })).toBe(true)
    expect(canDisableRegistrySource({ id: 'dev' })).toBe(true)
  })

  it('labels and tones every status', () => {
    expect(registrySourceStatusLabel('ok')).toBe('Ready')
    expect(registrySourceStatusLabel('stale')).toBe('Cached')
    expect(registrySourceStatusLabel('unsigned')).toBe('Unsigned')
    expect(registrySourceStatusTone('ok')).toBe('success')
    expect(registrySourceStatusTone('stale')).toBe('warning')
    expect(registrySourceStatusTone('invalid')).toBe('danger')
    expect(registrySourceStatusTone('disabled')).toBe('neutral')
  })

  it('badges only what is unusual about a source, once each', () => {
    const healthy = { status: 'ok', enabled: true, trusted: true, signed: true } as const
    const labels = (source: Parameters<typeof registrySourceBadges>[0]) =>
      registrySourceBadges(source).map((badge) => badge.label)

    expect(labels(healthy)).toEqual([])
    expect(labels({ ...healthy, status: 'unchecked', signed: undefined })).toEqual(['Not checked'])
    expect(labels({ ...healthy, status: 'unsigned', signed: false, trusted: false })).toEqual([
      'Unsigned',
      'Untrusted',
    ])
    expect(labels({ ...healthy, status: 'disabled', enabled: false, stale: true })).toEqual([
      'Disabled',
      'Cached',
    ])
  })

  it('replaces one source without dropping the rest', () => {
    const next = replaceRegistrySource(sources, { ...source, status: 'stale' })
    expect(next?.sources[0]?.status).toBe('stale')
    expect(replaceRegistrySource(undefined, source)).toBeUndefined()
  })
})

describe('registry source requests', () => {
  afterEach(() => configurePanelHubClient(null))

  it('reads sources and asks for a fresh check when requested', async () => {
    const recorded = recordingFetch(() => json(sources))
    configurePanelHubClient({ baseUrl: 'http://panel.test', fetch: recorded.fetch })

    await fetchRegistrySources()
    await fetchRegistrySources({ refresh: true })

    expect(recorded.requests.map((request) => request.url)).toEqual([
      'http://panel.test/v1/registry-sources',
      'http://panel.test/v1/registry-sources?refresh=true',
    ])
    expect(recorded.requests[0]?.method).toBe('GET')
    expect(recorded.requests[0]?.headers.get('x-clara-panel')).toBeNull()
  })

  it('reads the store catalog and asks for a fresh check when requested', async () => {
    const catalog: PanelRegistryCatalog = {
      provider: 'clara',
      checkedAt: new Date(0).toISOString(),
      packages: [],
      sources: [],
    }
    const recorded = recordingFetch(() => json(catalog))
    configurePanelHubClient({ baseUrl: 'http://panel.test', fetch: recorded.fetch })

    expect(await fetchRegistryCatalog()).toEqual(catalog)
    expect(await fetchRegistryCatalog({ refresh: true })).toEqual(catalog)

    expect(recorded.requests.map((request) => request.url)).toEqual([
      'http://panel.test/v1/registry/catalog',
      'http://panel.test/v1/registry/catalog?refresh=true',
    ])
    expect(recorded.requests[0]?.method).toBe('GET')
  })

  it('adds, checks, updates, and removes a source', async () => {
    const recorded = recordingFetch((request) => {
      if (request.url.endsWith('/check')) return json({ source: { ...source, id: 'dev' } })
      return json(sources)
    })
    configurePanelHubClient({ baseUrl: 'http://panel.test', fetch: recorded.fetch })

    await addRegistrySource({
      id: 'dev',
      url: 'http://127.0.0.1:8799/v1',
      priority: 1000,
      trusted: true,
      enabled: true,
    })
    await checkRegistrySource('dev')
    await updateRegistrySource('dev', { priority: 2000, trusted: false, enabled: false })
    await deleteRegistrySource('dev')

    expect(
      recorded.requests.map((request) => `${request.method} ${new URL(request.url).pathname}`)
    ).toEqual([
      'POST /v1/registry-sources',
      'POST /v1/registry-sources/dev/check',
      'PATCH /v1/registry-sources/dev',
      'DELETE /v1/registry-sources/dev',
    ])
    expect(JSON.parse(recorded.requests[0]?.body ?? '{}')).toMatchObject({
      id: 'dev',
      priority: 1000,
    })
    expect(JSON.parse(recorded.requests[2]?.body ?? '{}')).toEqual({
      priority: 2000,
      trusted: false,
      enabled: false,
    })
    expect(recorded.requests[1]?.headers.get('x-clara-panel')).toBe('1')
  })
})
