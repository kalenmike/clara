import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { resolveRegistrySigningKey } from '../src/task/deploy.mjs'

it('uses CLARA_RELEASE_SIGNING_KEY when it is already set', () => {
  let passCalled = false
  const key = resolveRegistrySigningKey({ CLARA_RELEASE_SIGNING_KEY: '  explicit-key\n' }, () => {
    passCalled = true
    return { status: 0, stdout: 'pass-key\n' }
  })

  expect(key).toBe('explicit-key')
  expect(passCalled).toBe(false)
})

it('falls back to the pass entry when the environment variable is missing or blank', () => {
  const key = resolveRegistrySigningKey({ CLARA_RELEASE_SIGNING_KEY: '   ' }, () => ({
    status: 0,
    stdout: '  pass-key\n',
  }))

  expect(key).toBe('pass-key')
})

it('fails clearly when pass is not installed', () => {
  const error = Object.assign(new Error('spawn pass ENOENT'), { code: 'ENOENT' })
  expect(() => resolveRegistrySigningKey({}, () => ({ error }))).toThrow(
    /pass is not installed.*clara\/signing-key/
  )
})

it('fails clearly when pass exits non-zero', () => {
  expect(() =>
    resolveRegistrySigningKey({}, () => ({
      status: 1,
      stderr: 'Error: not logged in\n',
    }))
  ).toThrow(/pass clara\/signing-key failed: Error: not logged in/)
})

it('fails clearly when pass returns an empty value', () => {
  expect(() => resolveRegistrySigningKey({}, () => ({ status: 0, stdout: ' \n' }))).toThrow(
    /pass clara\/signing-key returned an empty value/
  )
})

it.skipIf(process.platform === 'win32')(
  'runs pass for clara/signing-key when the environment variable is unset',
  () => {
    const dir = mkdtempSync(join(tmpdir(), 'clara-pass-'))
    const argsFile = join(dir, 'args.txt')
    try {
      const script = join(dir, 'pass')
      writeFileSync(
        script,
        `#!/bin/sh\nprintf '%s\\n' "$@" > "${argsFile}"\nprintf '%s\\n' 'from-pass'\n`
      )
      chmodSync(script, 0o755)

      expect(resolveRegistrySigningKey({ PATH: dir })).toBe('from-pass')
      expect(readFileSync(argsFile, 'utf8')).toBe('clara/signing-key\n')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
)
