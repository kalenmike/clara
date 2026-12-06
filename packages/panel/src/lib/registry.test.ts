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
  registrySourceStatusLabel,
  registrySourceStatusTone,
  replaceRegistrySource,
  updateRegistrySource,
  validateRegistrySourceDraft,
} from './registry.ts'
import { configurePanelApi, type PanelApiRequest } from './panel-api.ts'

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

  it('replaces one source without dropping the rest', () => {
    const next = replaceRegistrySource(sources, { ...source, status: 'stale' })
    expect(next?.sources[0]?.status).toBe('stale')
    expect(replaceRegistrySource(undefined, source)).toBeUndefined()
  })
})

describe('registry source requests', () => {
  afterEach(() => configurePanelApi(null))

  it('reads sources and asks for a fresh check when requested', async () => {
    const requests: PanelApiRequest[] = []
    configurePanelApi(async (request) => {
      requests.push(request)
      return json(sources)
    })

    await fetchRegistrySources()
    await fetchRegistrySources({ refresh: true })

    expect(requests.map((request) => request.path)).toEqual([
      '/panel/api/v1/registries',
      '/panel/api/v1/registries?refresh=true',
    ])
    expect(requests[0]?.method).toBe('GET')
  })

  it('reads the store catalog and asks for a fresh check when requested', async () => {
    const catalog: PanelRegistryCatalog = {
      provider: 'clara',
      checkedAt: new Date(0).toISOString(),
      packages: [],
      sources: [],
    }
    const requests: PanelApiRequest[] = []
    configurePanelApi(async (request) => {
      requests.push(request)
      return json(catalog)
    })

    expect(await fetchRegistryCatalog()).toEqual(catalog)
    expect(await fetchRegistryCatalog({ refresh: true })).toEqual(catalog)

    expect(requests.map((request) => request.path)).toEqual([
      '/panel/api/v1/store',
      '/panel/api/v1/store?refresh=true',
    ])
    expect(requests[0]?.method).toBe('GET')
  })

  it('adds, checks, updates, and removes a source', async () => {
    const requests: PanelApiRequest[] = []
    configurePanelApi(async (request) => {
      requests.push(request)
      if (request.path.endsWith('/check')) return json({ source: { ...source, id: 'dev' } })
      return json(sources)
    })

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

    expect(requests.map((request) => `${request.method} ${request.path}`)).toEqual([
      'POST /panel/api/v1/registries',
      'POST /panel/api/v1/registries/dev/check',
      'PATCH /panel/api/v1/registries/dev',
      'DELETE /panel/api/v1/registries/dev',
    ])
    expect(JSON.parse(requests[0]?.body ?? '{}')).toMatchObject({ id: 'dev', priority: 1000 })
    expect(JSON.parse(requests[2]?.body ?? '{}')).toEqual({
      priority: 2000,
      trusted: false,
      enabled: false,
    })
    expect(requests[1]?.headers['x-clara-panel']).toBe('1')
  })
})
