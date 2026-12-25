import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mergePath, readShellPath } from '@clara/adapter-install'
import { applyShellPath } from '../src/shell-path.ts'

let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'clara-shell-path-'))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

/** A shell whose startup runs `startup` before the `-c` script in `$4`. */
function fakeShell(startup: string, run = 'eval "$4"'): NodeJS.ProcessEnv {
  const shell = join(root, 'shell')
  writeFileSync(shell, `#!/bin/sh\n${startup}\n${run}\n`)
  chmodSync(shell, 0o755)
  return { SHELL: shell, PATH: '/usr/bin:/bin' }
}

function fakeLogger() {
  return { info: vi.fn(), warn: vi.fn() }
}

describe('mergePath', () => {
  it('puts shell entries first and keeps current entries once', () => {
    expect(mergePath('/tools:/usr/bin', '/usr/bin:/service')).toBe('/tools:/usr/bin:/service')
  })

  it('drops empty and relative entries', () => {
    expect(mergePath(':/tools:.:node_modules/.bin:', '')).toBe('/tools')
  })
})

describe.skipIf(process.platform === 'win32')('readShellPath', () => {
  it('ignores startup output around the PATH', async () => {
    const env = fakeShell('echo "Welcome /not/a/path"; echo noise >&2; PATH=/tools:$PATH')
    await expect(readShellPath({ env })).resolves.toBe('/tools:/usr/bin:/bin')
  })

  it('does not wait for a background job that holds the output open', async () => {
    const env = fakeShell('sleep 3 &')
    const started = Date.now()
    await expect(readShellPath({ env })).resolves.toBe('/usr/bin:/bin')
    expect(Date.now() - started).toBeLessThan(2_500)
  })

  it('gives up on a shell that hangs', async () => {
    const env = fakeShell('sleep 30')
    await expect(readShellPath({ env, timeoutMs: 200 })).resolves.toBeUndefined()
  })

  it('returns nothing when the shell fails or does not exist', async () => {
    await expect(readShellPath({ env: fakeShell('exit 1') })).resolves.toBeUndefined()
    await expect(
      readShellPath({ env: { SHELL: join(root, 'missing'), PATH: '/bin' } })
    ).resolves.toBeUndefined()
  })
})

describe.skipIf(process.platform === 'win32')('applyShellPath', () => {
  it('updates PATH and nothing else', async () => {
    const env = fakeShell('PATH=/tools:$PATH; export SECRET=hidden')
    const logger = fakeLogger()
    await applyShellPath(logger, { env, interactive: false })
    expect(env.PATH).toBe('/tools:/usr/bin:/bin')
    expect(env.SECRET).toBeUndefined()
    expect(logger.warn).not.toHaveBeenCalled()
  })

  it('keeps PATH and warns without shell output on failure', async () => {
    const env = fakeShell('echo hidden; exit 1')
    const logger = fakeLogger()
    await applyShellPath(logger, { env, interactive: false })
    expect(env.PATH).toBe('/usr/bin:/bin')
    expect(logger.warn).toHaveBeenCalledOnce()
    expect(logger.warn.mock.calls[0]?.[0]).not.toContain('hidden')
  })

  it('skips the shell when turned off or run from a terminal', async () => {
    const env = fakeShell('PATH=/tools:$PATH')
    await applyShellPath(fakeLogger(), { env, interactive: true })
    expect(env.PATH).toBe('/usr/bin:/bin')
    env.CLARA_ADAPTER_SHELL_PATH = 'off'
    await applyShellPath(fakeLogger(), { env, interactive: false })
    expect(env.PATH).toBe('/usr/bin:/bin')
  })
})
