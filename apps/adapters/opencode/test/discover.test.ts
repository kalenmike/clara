import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { discoverOpenCode, findOpenCodeBinary, readOpenCodeVersion } from '../src/discover.ts'
import { parseInstallOptions } from '../src/install.ts'
import { openCodeVersionWarning } from '../src/version.ts'
import { jsonResponse } from './fake-opencode.ts'

function executableScript(dir: string, name: string, body: string): string {
  const path = join(dir, name)
  writeFileSync(path, `#!/bin/sh\n${body}\n`)
  chmodSync(path, 0o755)
  return path
}

describe('OpenCode command fallback discovery', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('prefers an explicit binary path and finds OpenCode on PATH', () => {
    const dir = mkdtempSync(join(tmpdir(), 'clara-opencode-bin-'))
    const explicit = executableScript(dir, 'custom-opencode', 'exit 0')
    const pathDir = join(dir, 'bin')
    mkdirSync(pathDir)
    const onPath = executableScript(pathDir, 'opencode', 'exit 0')

    expect(findOpenCodeBinary(explicit)).toBe(explicit)
    expect(findOpenCodeBinary(undefined, { PATH: pathDir })).toBe(onPath)
    expect(findOpenCodeBinary(join(dir, 'missing'), { PATH: pathDir })).toBeUndefined()
  })

  it('reads a version from the installed binary', () => {
    const dir = mkdtempSync(join(tmpdir(), 'clara-opencode-version-'))
    const binary = executableScript(dir, 'opencode', 'echo "opencode v2.1.1"')
    expect(readOpenCodeVersion(binary)).toBe('2.1.1')
  })

  it('warns for untested or unknown versions and stays quiet for 2.5.x', () => {
    expect(openCodeVersionWarning('2.5.1')).toBeUndefined()
    expect(openCodeVersionWarning('2.5.0')).toBeUndefined()
    expect(openCodeVersionWarning('2.1.1')).toBe(
      'OpenCode 2.1.1 is experimental; this adapter was only tested on OpenCode 2.5.x.'
    )
    expect(openCodeVersionWarning(undefined)).toContain('experimental')
    expect(openCodeVersionWarning(undefined)).toContain('2.5.x')
  })

  it('stores the binary beside a reachable server', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'clara-opencode-discover-'))
    const binary = executableScript(dir, 'opencode', 'exit 0')
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({ version: '2.5.1', pid: 1, urls: [], paths: { tmp: '/tmp' } })
      )
    )

    const config = await discoverOpenCode({ url: 'http://127.0.0.1:4999/', opencodePath: binary })

    expect(config).toMatchObject({
      url: 'http://127.0.0.1:4999',
      username: 'opencode',
      opencodePath: binary,
    })
  })

  it('discovers the local service registration and marks it as localService', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'clara-opencode-discover-'))
    const stateHome = mkdtempSync(join(tmpdir(), 'clara-opencode-state-'))
    const binary = executableScript(dir, 'opencode', 'exit 0')
    mkdirSync(join(stateHome, 'opencode'), { recursive: true })
    writeFileSync(
      join(stateHome, 'opencode', 'service.json'),
      JSON.stringify({
        url: 'http://127.0.0.1:4777',
        password: 'svc-secret',
        pid: 42,
        version: '2.5.1',
      })
    )
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({ version: '2.5.1', pid: 42, urls: [], paths: { tmp: '/tmp' } })
      )
    )
    const previousState = process.env.XDG_STATE_HOME
    const previousUrl = process.env.OPENCODE_URL
    try {
      process.env.XDG_STATE_HOME = stateHome
      delete process.env.OPENCODE_URL
      const config = await discoverOpenCode({ opencodePath: binary })
      expect(config).toEqual({
        url: 'http://127.0.0.1:4777',
        password: 'svc-secret',
        username: 'opencode',
        localService: true,
        opencodePath: binary,
      })
    } finally {
      if (previousState === undefined) delete process.env.XDG_STATE_HOME
      else process.env.XDG_STATE_HOME = previousState
      if (previousUrl === undefined) delete process.env.OPENCODE_URL
      else process.env.OPENCODE_URL = previousUrl
    }
  })

  it('keeps an explicit input URL primary even when a local service registration exists', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'clara-opencode-discover-'))
    const stateHome = mkdtempSync(join(tmpdir(), 'clara-opencode-state-'))
    const binary = executableScript(dir, 'opencode', 'exit 0')
    mkdirSync(join(stateHome, 'opencode'), { recursive: true })
    writeFileSync(
      join(stateHome, 'opencode', 'service.json'),
      JSON.stringify({ url: 'http://127.0.0.1:4777', password: 'svc-secret', pid: 42 })
    )
    const requests: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        requests.push(String(input instanceof Request ? input.url : input))
        return jsonResponse({ version: '2.5.1', pid: 1, urls: [], paths: { tmp: '/tmp' } })
      })
    )
    const previousState = process.env.XDG_STATE_HOME
    const previousUrl = process.env.OPENCODE_URL
    try {
      process.env.XDG_STATE_HOME = stateHome
      delete process.env.OPENCODE_URL
      const config = await discoverOpenCode({
        url: 'http://127.0.0.1:4888/',
        username: 'custom',
        password: 'explicit-pass',
        opencodePath: binary,
      })
      expect(config).toEqual({
        url: 'http://127.0.0.1:4888',
        username: 'custom',
        password: 'explicit-pass',
        opencodePath: binary,
      })
      expect(config).not.toHaveProperty('localService')
      expect(requests).toHaveLength(1)
      expect(requests[0]).toContain('http://127.0.0.1:4888/api/info')
    } finally {
      if (previousState === undefined) delete process.env.XDG_STATE_HOME
      else process.env.XDG_STATE_HOME = previousState
      if (previousUrl === undefined) delete process.env.OPENCODE_URL
      else process.env.OPENCODE_URL = previousUrl
    }
  })

  it('keeps an explicit unreachable server as primary with the binary fallback', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'clara-opencode-discover-'))
    const binary = executableScript(dir, 'opencode', 'exit 0')
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('fetch failed')
      })
    )

    const config = await discoverOpenCode({ url: 'http://127.0.0.1:4999', opencodePath: binary })

    expect(config).toMatchObject({
      url: 'http://127.0.0.1:4999',
      username: 'opencode',
      opencodePath: binary,
    })
  })

  it('uses the installed binary when no server answers', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'clara-opencode-discover-'))
    const binary = executableScript(dir, 'opencode', 'exit 0')
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('fetch failed')
      })
    )
    const previous = process.env.OPENCODE_URL
    delete process.env.OPENCODE_URL
    try {
      const config = await discoverOpenCode({ opencodePath: binary })
      expect(config).toEqual({ opencodePath: binary })
    } finally {
      if (previous !== undefined) process.env.OPENCODE_URL = previous
    }
  })

  it('parses --opencode-path for installs and pairing', () => {
    expect(parseInstallOptions(['--opencode-path', '/opt/opencode']).opencodePath).toBe(
      '/opt/opencode'
    )
  })
})
