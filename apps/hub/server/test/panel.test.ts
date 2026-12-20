import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { startPanelProxyServer, type PanelProxyServer } from '../src/panel/proxy.ts'

const tempDirs: string[] = []
const proxies: PanelProxyServer[] = []

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'clara-panel-static-'))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  for (const proxy of proxies.splice(0)) await proxy.close()
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function assetsDir(): string {
  const dir = tempDir()
  mkdirSync(join(dir, 'assets'))
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>Clara</title>')
  writeFileSync(join(dir, 'assets', 'app-abc123.js'), 'console.log("clara")')
  writeFileSync(join(dir, 'secret.txt'), 'not public')
  return dir
}

async function startProxy(assets?: string): Promise<PanelProxyServer> {
  const dir = tempDir()
  const proxy = await startPanelProxyServer({
    port: 0,
    assetsDir: assets ?? assetsDir(),
    backendHandoffFile: join(dir, 'missing-backend.json'),
    registrationFile: join(dir, 'panel.json'),
  })
  proxies.push(proxy)
  return proxy
}

function rawRequest(port: number, path: string, headers: Record<string, string>): Promise<number> {
  return new Promise((resolve, reject) => {
    const request = httpRequest(
      {
        host: '127.0.0.1',
        port,
        path,
        method: 'GET',
        headers: { host: `127.0.0.1:${port}`, ...headers },
      },
      (response) => {
        response.resume()
        response.once('end', () => resolve(response.statusCode ?? 0))
      }
    )
    request.once('error', reject)
    request.end()
  })
}

describe('public panel process boundary', () => {
  it('serves the built panel with security headers and hashed assets only', async () => {
    const proxy = await startProxy()

    const index = await fetch(`${proxy.url}`)
    expect(index.status).toBe(200)
    expect(index.headers.get('content-type')).toContain('text/html')
    expect(index.headers.get('content-security-policy')).toContain("default-src 'none'")
    expect(index.headers.get('x-frame-options')).toBe('DENY')

    const asset = await fetch(`${proxy.url}assets/app-abc123.js`)
    expect(asset.status).toBe(200)
    expect(asset.headers.get('content-type')).toContain('text/javascript')
    expect(asset.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')

    expect((await fetch(`${proxy.url}secret.txt`)).status).toBe(404)
    expect((await fetch(`${proxy.url}assets/missing.js`)).status).toBe(404)
    expect((await fetch(`${proxy.url}`, { method: 'POST' })).status).toBe(405)
  })

  it('serves no legacy panel API paths', async () => {
    const proxy = await startProxy()
    for (const method of ['GET', 'POST', 'DELETE']) {
      for (const path of [
        'panel/api/v1/threads',
        'panel/api/v1/features',
        'panel/api/v1/relay/cloudflare/deploy',
      ]) {
        const response = await fetch(`${proxy.url}${path}`, { method })
        expect(response.status).toBe(404)
        expect(await response.json()).toMatchObject({ error: { code: 'not_found' } })
      }
    }
  })

  it('explains how to build the panel when assets are missing', async () => {
    const proxy = await startProxy('')
    const response = await fetch(proxy.url)
    expect(response.status).toBe(503)
    expect(await response.text()).toContain('pnpm build')
  })

  it('rejects a forged Host, Origin, or cross-site fetch metadata', async () => {
    const proxy = await startProxy()
    expect(await rawRequest(proxy.port, '/health', { host: 'evil.example' })).toBe(403)
    expect(await rawRequest(proxy.port, '/health', { origin: 'https://evil.example' })).toBe(403)
    expect(await rawRequest(proxy.port, '/health', { 'sec-fetch-site': 'cross-site' })).toBe(403)
  })
})
