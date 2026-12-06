import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  buildIdentity,
  bundleContainsVersion,
  parseDirty,
  readHealthVersion,
} from '../../../tools/build/identity.mjs'

const temporary: string[] = []

afterEach(() => {
  for (const directory of temporary.splice(0)) {
    rmSync(directory, { recursive: true, force: true })
  }
})

describe('packaged build identity', () => {
  it('derives one dev identity from the command version and commit', () => {
    const identity = buildIdentity({
      env: {},
      packageVersion: '0.1.2',
      commit: 'abcdef12',
    })

    expect(identity.version).toBe('0.1.2-dev+abcdef1')
    expect(identity.env).toEqual({
      CLARA_VERSION: '0.1.2-dev+abcdef1',
      CLARA_COMMIT: 'abcdef12',
      CLARA_DIRTY: '0',
    })
  })

  it('keeps an explicit release version while passing the checkout metadata', () => {
    const identity = buildIdentity({
      env: { CLARA_VERSION: '9.9.9' },
      packageVersion: '0.1.2',
      commit: 'abcdef12',
      dirty: true,
    })

    expect(identity.version).toBe('9.9.9')
    expect(identity.env).toEqual({
      CLARA_VERSION: '9.9.9',
      CLARA_COMMIT: 'abcdef12',
      CLARA_DIRTY: '1',
    })
  })

  it('falls back to the declared dirty flag when git is unavailable', () => {
    const identity = buildIdentity({
      env: { CLARA_DIRTY: 'true' },
      packageVersion: '0.1.2',
      commit: 'abcdef12',
    })

    expect(identity.dirty).toBe(true)
    expect(identity.env.CLARA_DIRTY).toBe('1')
  })

  it('reads the flag values the build scripts pass around', () => {
    expect(parseDirty('1')).toBe(true)
    expect(parseDirty('true')).toBe(true)
    expect(parseDirty('0')).toBe(false)
    expect(parseDirty('')).toBeUndefined()
    expect(parseDirty(undefined)).toBeUndefined()
  })
})

describe('embedded asset version checks', () => {
  it('reads the version from a web health file', () => {
    const dist = tempDir()
    writeFileSync(
      join(dist, 'healthz'),
      JSON.stringify({ ok: true, service: 'clara-web', version: '9.9.9' })
    )

    expect(readHealthVersion(dist)).toBe('9.9.9')
  })

  it('reports a missing health file as no version', () => {
    expect(readHealthVersion(tempDir())).toBeUndefined()
  })

  it('finds a version literal in nested panel assets', () => {
    const dist = tempDir()
    mkdirSync(join(dist, 'assets'))
    writeFileSync(join(dist, 'assets', 'index-abc.js'), 'const v="9.9.9";')

    expect(bundleContainsVersion(dist, '9.9.9')).toBe(true)
    expect(bundleContainsVersion(dist, '0.1.0-dev+1165b6f')).toBe(false)
  })
})

function tempDir() {
  const directory = mkdtempSync(join(tmpdir(), 'clara-build-version-'))
  temporary.push(directory)
  return directory
}
