import { describe, expect, it } from 'vitest'
import type { ClaraConnectionSnapshot } from '@clara/sdk'
import { isRelayed } from './connection.ts'

type Summary = NonNullable<ClaraConnectionSnapshot['config']>

function summary(room: string): Summary {
  return { wsUrl: 'ws://clara/ws', room, label: 'Terminal' }
}

describe('isRelayed', () => {
  it('treats a local room as a direct connection', () => {
    expect(isRelayed({ config: summary('local'), attempt: null })).toBe(false)
  })

  it('treats any other room as relayed', () => {
    expect(isRelayed({ config: summary('room-abc'), attempt: null })).toBe(true)
  })

  it('falls back to the in-flight attempt while connecting', () => {
    expect(isRelayed({ config: null, attempt: summary('room-abc') })).toBe(true)
  })

  it('reports no relay before a connection attempt exists', () => {
    expect(isRelayed({ config: null, attempt: null })).toBe(false)
  })
})
