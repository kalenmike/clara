import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { writeRuntimeState } from '@clara/runtime-state'
import { resolveHubClient } from '../src/hub/client.ts'

const dirs: string[] = []

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'clara-hub-client-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('CLI hub client resolution', () => {
  it('uses an explicit URL and bearer token', async () => {
    const seen: Array<{ url: string; authorization: string | null }> = []
    const resolved = resolveHubClient({
      env: { CLARA_API_URL: 'http://127.0.0.1:9999/', CLARA_API_TOKEN: 'secret' },
      fetch: async (input, init) => {
        const request = new Request(input, init)
        seen.push({ url: request.url, authorization: request.headers.get('authorization') })
        return new Response(JSON.stringify({ workspace: '/work', scopes: [] }), {
          headers: { 'content-type': 'application/json' },
        })
      },
    })
    expect(resolved.status).toBe('ready')
    if (resolved.status !== 'ready') return
    await resolved.client.routing.get()
    expect(seen).toEqual([
      { url: 'http://127.0.0.1:9999/v1/routing', authorization: 'Bearer secret' },
    ])
  })

  it('refuses an explicit URL without a token instead of falling back', () => {
    const dir = tempDir()
    const resolved = resolveHubClient({
      env: {
        CLARA_API_URL: 'http://127.0.0.1:9999',
        CLARA_CONFIG_DIR: dir,
        CLARA_RUNTIME_FILE: join(dir, 'runtime.json'),
      },
    })
    expect(resolved.status).toBe('unavailable')
  })

  it('reports not-running when no live runtime state exists', () => {
    const dir = tempDir()
    const resolved = resolveHubClient({
      env: { CLARA_RUNTIME_FILE: join(dir, 'runtime.json') },
    })
    expect(resolved).toEqual({ status: 'not-running' })
  })

  it('uses the live runtime endpoint and config-dir token', async () => {
    const dir = tempDir()
    const runtimeFile = join(dir, 'runtime.json')
    const configDir = join(dir, 'config')
    mkdirSync(configDir, { recursive: true })
    writeFileSync(join(configDir, 'api.token'), 'runtime-secret\n', { mode: 0o600 })
    writeRuntimeState(
      {
        schema: 1,
        state: 'running',
        pid: process.pid,
        startedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        version: '0.1.0',
        mode: 'local',
        configDir,
        dataDir: join(dir, 'data'),
        local: {
          host: '127.0.0.1',
          port: 8788,
          url: 'http://127.0.0.1:8788/',
          wsUrl: 'ws://127.0.0.1:8788/ws',
        },
      },
      runtimeFile
    )
    const seen: Array<{ url: string; authorization: string | null }> = []
    const resolved = resolveHubClient({
      env: { CLARA_RUNTIME_FILE: runtimeFile },
      fetch: async (input, init) => {
        const request = new Request(input, init)
        seen.push({ url: request.url, authorization: request.headers.get('authorization') })
        return new Response(JSON.stringify({ workspace: '/work', scopes: [] }), {
          headers: { 'content-type': 'application/json' },
        })
      },
    })
    expect(resolved.status).toBe('ready')
    if (resolved.status !== 'ready') return
    await resolved.client.routing.get()
    expect(seen).toEqual([
      { url: 'http://127.0.0.1:8788/v1/routing', authorization: 'Bearer runtime-secret' },
    ])
  })
})
