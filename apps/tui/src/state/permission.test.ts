import { describe, expect, it } from 'vitest'
import { permissionDecision } from './permission.ts'

describe('permissionDecision', () => {
  it('maps the approval keys', () => {
    expect(['1', 'a', '2', 'A', '3', 'r', 'x'].map((key) => permissionDecision(key, {}))).toEqual([
      'once',
      'once',
      'always',
      'always',
      'reject',
      'reject',
      undefined,
    ])
  })

  it('ignores the always keys when the request cannot be remembered', () => {
    const request = { alwaysAvailable: false }
    expect(permissionDecision('2', request)).toBeUndefined()
    expect(permissionDecision('A', request)).toBeUndefined()
    expect(permissionDecision('1', request)).toBe('once')
  })
})
