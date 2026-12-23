import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sha256Hex } from '@clara/registry'
import { runRegistryCommand } from '../src/commands/registry.ts'
import { readCliRegistryConfig } from '../src/registry/config.ts'

const roots: string[] = []
const originalConfigDir = process.env.CLARA_CONFIG_DIR
const originalCacheDir = process.env.CLARA_CACHE_DIR
const originalRuntimeFile = process.env.CLARA_RUNTIME_FILE
const originalApiUrl = process.env.CLARA_API_URL
const originalApiToken = process.env.CLARA_API_TOKEN

function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'clara-registry-command-'))
  roots.push(root)
  return root
}

type Ref = { url: string; sha256: string }

function writeRegistry(root: string): void {
  const v1 = join(root, 'v1')
  const write = (path: string, value: unknown): Ref => {
    const bytes = Buffer.from(JSON.stringify(value))
    const file = join(v1, path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, bytes)
    return { url: `/v1/${path}`, sha256: sha256Hex(bytes) }
  }

  const coreVersion = write('core/clara/0.1.0.json', {
    schemaVersion: 1,
    section: 'core',
    product: 'clara',
    version: '0.1.0',
  })
  const corePackage = write('core/clara/index.json', {
    schemaVersion: 1,
    section: 'core',
    product: 'clara',
    name: 'Clara',
    latest: '0.1.0',
    versions: { '0.1.0': coreVersion },
  })
  const coreIndex = write('core/index.json', {
    schemaVersion: 1,
    section: 'core',
    packages: { clara: corePackage },
  })

  const adapterVersion = write('providers/clara/adapters/opencode/1.0.0.json', {
    schemaVersion: 1,
    section: 'adapters',
    provider: 'clara',
    product: 'opencode',
    version: '1.0.0',
    artifacts: {
      'linux-x64': { url: 'https://example.test/adapter.tar.gz', sha256: 'a'.repeat(64), size: 1 },
    },
  })
  const adapterPackage = write('providers/clara/adapters/opencode/index.json', {
    schemaVersion: 1,
    section: 'adapters',
    provider: 'clara',
    product: 'opencode',
    name: 'OpenCode adapter',
    latest: '1.0.0',
    versions: { '1.0.0': adapterVersion },
  })
  const adapterList = write('providers/clara/adapters/index.json', {
    schemaVersion: 1,
    section: 'adapters',
    provider: 'clara',
    packages: { opencode: adapterPackage },
  })
  const provider = write('providers/clara/index.json', {
    schemaVersion: 1,
    provider: { id: 'clara', name: 'Clara' },
    sections: { adapters: adapterList },
  })
  const adapters = write('adapters/index.json', {
    schemaVersion: 1,
    section: 'adapters',
    providers: { clara: provider },
  })
  write('index.json', {
    schemaVersion: 1,
    sections: { core: coreIndex, adapters },
  })
}

async function serve(root: string): Promise<{ base: string; close: () => Promise<void> }> {
  const server = createServer((request, response) => {
    const path = (request.url ?? '/').split('?')[0] ?? '/'
    try {
      const bytes = readFileSync(join(root, path))
      response.setHeader('content-type', 'application/json')
      response.end(bytes)
    } catch {
      response.statusCode = 404
      response.end('missing')
    }
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return {
    base,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  }
}

// Every source write rechecks the hosted official source. Keep that offline so
// the test does not depend on the network or on how many releases exist.
beforeEach(() => {
  const realFetch = globalThis.fetch
  vi.stubGlobal('fetch', (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input)
    if (url.hostname !== '127.0.0.1') return Promise.reject(new TypeError('offline test'))
    return realFetch(input, init)
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  if (originalConfigDir === undefined) delete process.env.CLARA_CONFIG_DIR
  else process.env.CLARA_CONFIG_DIR = originalConfigDir
  if (originalCacheDir === undefined) delete process.env.CLARA_CACHE_DIR
  else process.env.CLARA_CACHE_DIR = originalCacheDir
  if (originalRuntimeFile === undefined) delete process.env.CLARA_RUNTIME_FILE
  else process.env.CLARA_RUNTIME_FILE = originalRuntimeFile
  if (originalApiUrl === undefined) delete process.env.CLARA_API_URL
  else process.env.CLARA_API_URL = originalApiUrl
  if (originalApiToken === undefined) delete process.env.CLARA_API_TOKEN
  else process.env.CLARA_API_TOKEN = originalApiToken
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('registry commands', () => {
  it('adds, prioritizes, disables, and removes a source without touching official', async () => {
    const root = tempRoot()
    writeRegistry(root)
    const server = await serve(root)
    process.env.CLARA_CONFIG_DIR = join(root, 'config')
    process.env.CLARA_CACHE_DIR = join(root, 'cache')
    process.env.CLARA_RUNTIME_FILE = join(root, 'runtime.json')
    delete process.env.CLARA_API_URL
    delete process.env.CLARA_API_TOKEN
    try {
      const status = await runRegistryCommand([
        'add',
        'dev',
        `${server.base}/v1`,
        '--trusted',
        '--json',
      ])
      expect(status).toBe(0)
      let config = readCliRegistryConfig()
      expect(config.registries.dev).toMatchObject({
        url: `${server.base}/v1`,
        priority: 1000,
        trusted: true,
        enabled: true,
      })

      expect(await runRegistryCommand(['set-priority', 'dev', '5'])).toBe(0)
      config = readCliRegistryConfig()
      expect(config.registries.dev?.priority).toBe(5)

      expect(await runRegistryCommand(['disable', 'dev', '--json'])).toBe(0)
      expect(readCliRegistryConfig().registries.dev?.enabled).toBe(false)

      await expect(runRegistryCommand(['disable', 'official'])).rejects.toThrow(
        /cannot be disabled/
      )
      await expect(runRegistryCommand(['remove', 'official'])).rejects.toThrow(/cannot be removed/)

      expect(await runRegistryCommand(['remove', 'dev'])).toBe(0)
      expect(readCliRegistryConfig().registries.dev).toBeUndefined()
      expect(readCliRegistryConfig().registries.official).toBeDefined()
    } finally {
      await server.close()
    }
  })

  it('refuses to add a source that does not serve a valid index', async () => {
    const root = tempRoot()
    process.env.CLARA_CONFIG_DIR = join(root, 'config')
    process.env.CLARA_CACHE_DIR = join(root, 'cache')
    process.env.CLARA_RUNTIME_FILE = join(root, 'runtime.json')
    delete process.env.CLARA_API_URL
    delete process.env.CLARA_API_TOKEN
    const server = createServer((_request, response) => {
      response.statusCode = 404
      response.end('missing')
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    try {
      await expect(runRegistryCommand(['add', 'dev', `${base}/v1`])).rejects.toThrow(
        /did not validate/
      )
      expect(readCliRegistryConfig().registries.dev).toBeUndefined()
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  })
})
