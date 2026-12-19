import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defaultServices, reportedService, resolveServices } from '../src/service/lifecycle.ts'
import { ordered, SPECS, START_ORDER, STOP_ORDER } from '../src/service/specs.ts'
import { resolvePorts } from '../src/ports.ts'
import { resolvePaths } from '../src/paths.ts'
import { updateComposition, withServiceIntent } from '../src/lifecycle/composition.ts'

const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function tempPaths(): ReturnType<typeof resolvePaths> {
  const root = mkdtempSync(join(tmpdir(), 'clara-services-test-'))
  roots.push(root)
  return resolvePaths({
    CLARA_CONFIG_DIR: join(root, 'config'),
    CLARA_DATA_DIR: join(root, 'data'),
    CLARA_CACHE_DIR: join(root, 'cache'),
  })
}

describe('service selection', () => {
  it('starts hub before optional services and stops hub last', () => {
    const paths = tempPaths()
    expect(defaultServices(paths, {})).toEqual(['hub'])
    updateComposition(
      paths,
      (current) => withServiceIntent(withServiceIntent(current, 'engine', true), 'web', true),
      {}
    )
    expect(defaultServices(paths, {})).toEqual(['hub', 'engine', 'web'])
    expect(ordered(['web', 'engine', 'lab', 'hub', 'panel'], START_ORDER)).toEqual([
      'hub',
      'engine',
      'lab',
      'panel',
      'web',
    ])
    expect(ordered(['web', 'engine', 'lab', 'hub', 'panel'], STOP_ORDER)).toEqual([
      'web',
      'panel',
      'lab',
      'engine',
      'hub',
    ])
  })

  it('splits comma lists and drops unknown values', () => {
    expect(resolveServices(['hub,web'])).toEqual(['hub', 'web'])
    expect(resolveServices(['lab'])).toEqual(['lab'])
    expect(resolveServices(['bogus'])).toEqual([])
    expect(resolveServices([])).toEqual([])
  })
})

describe('service endpoints', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('describes the lab as a service with its own health route', () => {
    const ports = resolvePorts({})
    expect(SPECS.lab.serviceId).toBe('clara-lab')
    expect(SPECS.lab.healthPath).toBe('/api/health')
    expect(SPECS.lab.port(ports)).toBe(8791)
    expect(SPECS.lab.url(ports)).toBe('http://127.0.0.1:8791')
  })

  it('points the hub bridge at the supervised lab unless it is configured', () => {
    vi.stubEnv('CLARA_LAB_URL', '')
    const ports = resolvePorts({ CLARA_LAB_PORT: '9101' })
    expect(SPECS.hub.env(ports).CLARA_LAB_URL).toBe('http://127.0.0.1:9101')

    vi.stubEnv('CLARA_LAB_URL', 'off')
    expect(SPECS.hub.env(ports).CLARA_LAB_URL).toBe('off')

    vi.stubEnv('CLARA_LAB_URL', 'http://lab.example:8791')
    expect(SPECS.hub.env(ports).CLARA_LAB_URL).toBe('http://lab.example:8791')
  })

  it('points the lab at the supervised engine unless it is configured', () => {
    vi.stubEnv('CLARA_ENGINE_URL', '')
    vi.stubEnv('CLARA_ORCHESTRATION_URL', '')
    const ports = resolvePorts({ CLARA_ENGINE_PORT: '9102' })
    expect(SPECS.lab.env(ports).CLARA_ENGINE_URL).toBe('http://127.0.0.1:9102')

    vi.stubEnv('CLARA_ENGINE_URL', 'http://engine.example:8789')
    expect(SPECS.lab.env(ports).CLARA_ENGINE_URL).toBe('http://engine.example:8789')
  })

  it('reads the lab port from the environment', () => {
    expect(resolvePorts({ CLARA_LAB_PORT: '9200' }).lab).toBe(9200)
    expect(resolvePorts({ CLARA_LAB_PORT: 'nope' }).lab).toBe(8791)
  })

  it('pins the engine workspace instead of the service working directory', () => {
    const ports = resolvePorts({})
    vi.stubEnv('CLARA_ENGINE_WORKSPACE', '')
    vi.stubEnv('CLARA_ORCHESTRATION_WORKSPACE', '')
    const fallback = SPECS.engine.env(ports).CLARA_ENGINE_WORKSPACE
    expect(fallback).toBeTruthy()
    expect(fallback).not.toBe(process.cwd())
    expect(SPECS.lab.env(ports).CLARA_ENGINE_WORKSPACE).toBe(fallback)

    vi.stubEnv('CLARA_ENGINE_WORKSPACE', '/srv/project')
    expect(SPECS.engine.env(ports).CLARA_ENGINE_WORKSPACE).toBe('/srv/project')
    expect(SPECS.lab.env(ports).CLARA_ENGINE_WORKSPACE).toBe('/srv/project')
  })
})

describe('reported service identity', () => {
  it('reads a version and protocol from a health body', () => {
    expect(reportedService({ version: '1.2.3', protocol: 4 })).toEqual({
      version: '1.2.3',
      protocol: 4,
    })
  })

  it('keeps only valid values', () => {
    expect(reportedService({ version: '', protocol: 0 })).toEqual({})
    expect(reportedService({ version: 4, protocol: '4' })).toEqual({})
    expect(reportedService({ version: '1.2.3' })).toEqual({ version: '1.2.3' })
    expect(reportedService(undefined)).toEqual({})
  })
})
