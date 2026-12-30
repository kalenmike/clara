import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadIdentity, writeConfig } from '../src/config.ts'
import { installOpenCodeAdapter } from '../src/install.ts'
import { openCodeVersionWarning } from '../src/version.ts'

const url = 'http://127.0.0.1:49374'
let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'clara-opencode-install-'))
  vi.stubEnv('HOME', dir)
  vi.stubEnv('PATH', dir)
  vi.stubEnv('XDG_STATE_HOME', dir)
  vi.stubEnv('CLARA_ADAPTER_CONFIG_DIR', join(dir, 'config'))
  vi.stubEnv('CLARA_ADAPTER_DATA_DIR', join(dir, 'data'))
  vi.stubGlobal('fetch', () => Promise.reject(new Error('ECONNREFUSED')))
  writeConfig({
    ...loadIdentity(),
    wsUrl: 'ws://127.0.0.1:8788/ws',
    grant: '',
    opencode: { url },
    label: 'OpenCode',
  })
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  rmSync(dir, { recursive: true, force: true })
})

const install = (opencodePath?: string) =>
  installOpenCodeAdapter({
    reusePairing: true,
    dryRun: true,
    opencodeUrl: url,
    ...(opencodePath ? { opencodePath } : {}),
  })

describe('OpenCode install with an unreachable server', () => {
  it('logs the local fallback without a warning', async () => {
    const binary = join(dir, 'opencode')
    writeFileSync(binary, '#!/bin/sh\necho "opencode v2.5.1"\n')
    chmodSync(binary, 0o755)

    const result = await install(binary)
    expect(result.warnings).toEqual([])
    expect(result.actions).toContainEqual(
      expect.stringMatching(/^fall back to local OpenCode .*unreachable.*ECONNREFUSED/)
    )
  })

  it('warns when there is no local binary to fall back to', async () => {
    const result = await install()
    expect(result.warnings).toContainEqual(
      expect.stringContaining(`OpenCode server ${url} is unreachable`)
    )
  })
})

describe('tested OpenCode version', () => {
  it('matches the pinned client', () => {
    const { dependencies } = JSON.parse(
      readFileSync(new URL('../package.json', import.meta.url), 'utf8')
    ) as { dependencies: Record<string, string> }
    expect(openCodeVersionWarning(dependencies['@opencode/client'])).toBeUndefined()
  })
})
