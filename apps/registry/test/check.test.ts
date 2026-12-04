import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkRegistry } from '../src/check.ts'
import { buildFixtureRegistry, TEST_BASE_URL } from './helpers.ts'

describe('registry check failures', () => {
  it('detects a broken hash chain', () => {
    const fixture = buildFixtureRegistry()
    try {
      const path = join(fixture.dir, 'v1/core/clara/0.2.0.json')
      writeFileSync(path, readFileSync(path, 'utf8').replace('0.2.0', '9.9.9'))
      const result = checkRegistry({ dir: fixture.dir, baseUrl: TEST_BASE_URL })
      expect(result.problems.some((problem) => problem.includes('hash did not match'))).toBe(true)
    } finally {
      fixture.cleanup()
    }
  })

  it('detects a bad master signature', () => {
    const fixture = buildFixtureRegistry()
    try {
      writeFileSync(join(fixture.dir, 'v1/index.json.sig'), 'not-a-signature\n')
      const result = checkRegistry({ dir: fixture.dir, baseUrl: TEST_BASE_URL })
      expect(result.problems.some((problem) => problem.includes('signature is invalid'))).toBe(true)
    } finally {
      fixture.cleanup()
    }
  })

  it('detects an unreplaced installer placeholder', () => {
    const fixture = buildFixtureRegistry()
    try {
      const path = join(fixture.dir, 'v1/install')
      writeFileSync(path, `${readFileSync(path, 'utf8')}\n__CLARA_LEFTOVER__\n`)
      const result = checkRegistry({ dir: fixture.dir, baseUrl: TEST_BASE_URL })
      expect(result.problems.some((problem) => problem.includes('left __CLARA_LEFTOVER__'))).toBe(
        true
      )
    } finally {
      fixture.cleanup()
    }
  })

  it('detects a legacy root path', () => {
    const fixture = buildFixtureRegistry()
    try {
      mkdirSync(join(fixture.dir, 'release'))
      const result = checkRegistry({ dir: fixture.dir, baseUrl: TEST_BASE_URL })
      expect(result.problems.some((problem) => problem.includes('legacy path release'))).toBe(true)
    } finally {
      fixture.cleanup()
    }
  })

  it('detects a non-immutable version manifest header', () => {
    const fixture = buildFixtureRegistry()
    try {
      const path = join(fixture.dir, '_headers')
      writeFileSync(path, readFileSync(path, 'utf8').replaceAll('immutable', 'no-cache'))
      const result = checkRegistry({ dir: fixture.dir, baseUrl: TEST_BASE_URL })
      expect(result.problems.some((problem) => problem.includes('immutable'))).toBe(true)
    } finally {
      fixture.cleanup()
    }
  })

  it('detects a missing installer projection signature', () => {
    const fixture = buildFixtureRegistry()
    try {
      writeFileSync(join(fixture.dir, 'v1/core/install.json.sig'), '')
      const result = checkRegistry({ dir: fixture.dir, baseUrl: TEST_BASE_URL })
      expect(result.problems.some((problem) => problem.includes('core/install.json.sig'))).toBe(
        true
      )
    } finally {
      fixture.cleanup()
    }
  })
})
