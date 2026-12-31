import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  DevRegistryService,
  RegistryError,
  parseDevRegistryConfig,
  registryIndexUrl,
} from '../src/registry.mjs'
import { waitFor } from './helpers.mjs'

const tempDirs = []
const services = []

afterEach(async () => {
  for (const service of services.splice(0)) await service.shutdown()
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createNetServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
}

function tempConfig(url) {
  const dir = mkdtempSync(join(tmpdir(), 'clara-dev-registry-'))
  tempDirs.push(dir)
  const configDir = join(dir, 'config')
  mkdirSync(configDir, { recursive: true })
  writeFileSync(
    join(configDir, 'config.json'),
    JSON.stringify({ registries: { dev: { url, enabled: true } } })
  )
  return { root: dir, env: { CLARA_CONFIG_DIR: configDir } }
}

function parseConfig(url, enabled = true) {
  return parseDevRegistryConfig(
    JSON.stringify({ registries: { dev: { url, enabled } } }),
    '/tmp/config.json'
  )
}

describe('dev registry configuration', () => {
  it('validates the dev source and maps wildcard hosts for probes', () => {
    expect(parseConfig('http://localhost:8799/v1/')).toEqual({
      url: 'http://localhost:8799/v1',
      path: '/tmp/config.json',
    })
    expect(registryIndexUrl('http://0.0.0.0:8799/v1')).toBe('http://127.0.0.1:8799/v1/index.json')
    expect(registryIndexUrl('http://[::]:8799/v1')).toBe('http://[::1]:8799/v1/index.json')
    expect(() => parseConfig('http://user:pass@localhost:8799/v1')).toThrow(RegistryError)
    expect(() => parseConfig('http://localhost:8799/v1', false)).toThrow(/disabled/)
    expect(() => parseConfig('not a url')).toThrow(/invalid/)
  })
})

describe('DevRegistryService', () => {
  it('serves, reports, and stops a console-managed dev store', async () => {
    const port = await freePort()
    const { root, env } = tempConfig(`http://127.0.0.1:${port}/v1`)
    mkdirSync(join(root, 'dist', 'dev-registry', 'v1'), { recursive: true })
    writeFileSync(join(root, 'dist', 'dev-registry', 'v1', 'index.json'), '{}')

    const script = join(root, 'registry.mjs')
    writeFileSync(
      script,
      `import http from 'node:http'
const port = Number(process.argv[2])
http.createServer((req, res) => {
  if (req.url === '/v1/index.json') {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end('{}')
  } else {
    res.writeHead(404)
    res.end()
  }
}).listen(port, '127.0.0.1', () => console.log('ready on', port))
`
    )

    const service = new DevRegistryService({ root, env, home: root })
    services.push(service)
    const initial = await service.snapshot()
    expect(initial).toMatchObject({
      state: 'stopped',
      serving: false,
      managed: false,
      storeExists: true,
      url: `http://127.0.0.1:${port}/v1`,
    })

    await service.start({ command: process.execPath, args: [script, String(port)] })
    const running = await waitFor(async () => {
      const snapshot = await service.snapshot()
      return snapshot.state === 'running' ? snapshot : null
    })
    expect(running.managed).toBe(true)
    expect(running.serving).toBe(true)
    expect(running.pid).toBeTypeOf('number')
    expect(running.logs.join('\n')).toContain(`ready on ${port}`)

    const stopped = await service.stop()
    expect(stopped.state).toBe('stopped')
    expect(stopped.managed).toBe(false)
    expect(stopped.serving).toBe(false)
    expect(stopped.lastExit).not.toBeNull()
  }, 15_000)

  it('reports an externally started registry without adopting or stopping it', async () => {
    const port = await freePort()
    const external = createServer((req, res) => {
      if (req.url === '/v1/index.json') {
        res.writeHead(200)
        res.end('{}')
      } else {
        res.writeHead(404)
        res.end()
      }
    })
    await new Promise((resolve) => external.listen(port, '127.0.0.1', resolve))
    try {
      const { root, env } = tempConfig(`http://127.0.0.1:${port}/v1`)
      const service = new DevRegistryService({ root, env, home: root })
      services.push(service)
      const snapshot = await service.snapshot()
      expect(snapshot.state).toBe('external')
      expect(snapshot.managed).toBe(false)
      await expect(
        service.start({ command: process.execPath, args: ['-e', ''] })
      ).rejects.toMatchObject({ code: 'registry_external' })
      await expect(service.stop()).rejects.toMatchObject({ code: 'registry_external' })
      expect((await service.snapshot()).serving).toBe(true)
    } finally {
      await new Promise((resolve) => external.close(resolve))
    }
  })

  it('explains a missing registry config instead of failing state collection', async () => {
    const root = mkdtempSync(join(tmpdir(), 'clara-dev-registry-empty-'))
    tempDirs.push(root)
    const service = new DevRegistryService({
      root,
      env: { CLARA_CONFIG_DIR: join(root, 'missing') },
      home: root,
    })
    services.push(service)
    const snapshot = await service.snapshot()
    expect(snapshot).toMatchObject({ state: 'stopped', url: null, managed: false })
    expect(snapshot.configError).toMatch(/No registry config exists/)
  })
})
