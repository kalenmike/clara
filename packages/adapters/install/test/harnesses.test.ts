import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { detectHarnesses, userToolPath } from '../src/index.ts'

let home: string
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'clara-harnesses-'))
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

function script(path: string, body: string): string {
  const file = join(home, path)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `#!/bin/sh\n${body}\n`)
  chmodSync(file, 0o755)
  return file
}

/** A hub started at login: a system PATH, and a shell that knows more. */
function loginEnv(): NodeJS.ProcessEnv {
  const shell = script('shell', `PATH="${home}/tools:$PATH"; export PATH; eval "$4"`)
  return { SHELL: shell, PATH: '/usr/bin:/bin' }
}

describe.skipIf(process.platform === 'win32')('detectHarnesses', () => {
  it('finds commands from the login shell and from installer directories', async () => {
    script('tools/claude', 'echo "2.1.325 (Claude Code)"')
    script('.opencode/bin/opencode', 'echo 2.1.1')
    expect(await detectHarnesses({ env: loginEnv(), homeDir: home })).toEqual([
      { kind: 'opencode', installed: true, version: '2.1.1' },
      { kind: 'claude', installed: true, version: '2.1.325' },
      { kind: 'pi', installed: false },
      { kind: 'antigravity', installed: false },
      { kind: 'codex', installed: false },
    ])
  })

  it('counts a harness that cannot report its version', async () => {
    script('tools/pi', 'exit 1')
    const found = await detectHarnesses({ env: loginEnv(), homeDir: home })
    expect(found.find((harness) => harness.kind === 'pi')).toEqual({ kind: 'pi', installed: true })
  })

  it('runs harness launchers with the same tools', async () => {
    script('tools/helper', 'echo 1.5.0')
    script('tools/pi', 'exec helper')
    const found = await detectHarnesses({ env: loginEnv(), homeDir: home })
    expect(found.find((harness) => harness.kind === 'pi')?.version).toBe('1.5.0')
  })

  it('checks for Antigravity without letting it update itself', async () => {
    script('tools/agy', 'echo "1.6.$AGY_CLI_DISABLE_AUTO_UPDATE"')
    const found = await detectHarnesses({ env: loginEnv(), homeDir: home })
    expect(found.find((harness) => harness.kind === 'antigravity')?.version).toBe('1.6.1')
  })

  it('keeps the current PATH when no shell can be read', async () => {
    const env = { SHELL: join(home, 'missing'), PATH: '/usr/bin' }
    const path = (await userToolPath({ env, homeDir: home })).split(':')
    expect(path[0]).toBe('/usr/bin')
    expect(path).toContain(join(home, '.local', 'bin'))
  })
})
