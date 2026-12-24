import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { createNodeHost } from '../src/node.ts'

const root = mkdtempSync(join(tmpdir(), 'clara-node-host-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

function command(name: string, body: string): string {
  const path = join(root, name)
  writeFileSync(path, `#!/bin/sh\n${body}\n`)
  chmodSync(path, 0o755)
  return path
}

describe.skipIf(process.platform === 'win32')('createNodeHost', () => {
  it('sends the password on stdin, never as an argument', async () => {
    const path = command(
      'claim',
      `input=$(cat); case "$input" in *'"password":"secret words"'*) ok=yes;; *) ok=no;; esac
printf '{"username":"%s","login":{"token":"%s","remember":true}}' "$*" "$ok"`
    )
    const claim = await createNodeHost({ command: path }).claim({
      username: 'kim',
      password: 'secret words',
      startAtLogin: false,
    })
    expect(claim.username).toBe('onboard claim --no-service')
    expect(claim.login.token).toBe('yes')
  })

  it('recognizes a missing and an older command', async () => {
    const missing = createNodeHost({ command: join(root, 'absent') })
    expect(await missing.status()).toEqual({ state: 'not-installed' })
    const older = createNodeHost({ command: command('older', 'echo "Usage: clara"; exit 2') })
    expect(await older.status()).toEqual({ state: 'outdated' })
  })

  it('gives up on a command that hangs', async () => {
    const host = createNodeHost({ command: command('slow', 'exec sleep 5'), timeoutMs: 50 })
    await expect(host.status()).rejects.toMatchObject({ code: 'timeout' })
  })
})
