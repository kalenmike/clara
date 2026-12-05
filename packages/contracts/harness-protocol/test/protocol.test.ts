import { describe, expect, it } from 'vitest'
import {
  HARNESS_PROTOCOL_VERSION,
  isHarnessProtocolOutdated,
  isHarnessProtocolSupported,
  MIN_SUPPORTED_HARNESS_PROTOCOL_VERSION,
} from '../src/protocol.ts'

describe('harness protocol compatibility', () => {
  it('advertises protocol 3 for the thread contract', () => {
    expect(HARNESS_PROTOCOL_VERSION).toBe(3)
    expect(isHarnessProtocolSupported(2)).toBe(true)
    expect(isHarnessProtocolOutdated(2)).toBe(true)
  })

  it('supports protocol 1 for one release but marks it outdated', () => {
    expect(MIN_SUPPORTED_HARNESS_PROTOCOL_VERSION).toBe(1)
    expect(isHarnessProtocolSupported(1)).toBe(true)
    expect(isHarnessProtocolOutdated(1)).toBe(true)
  })

  it('treats the current protocol as supported and current', () => {
    expect(isHarnessProtocolSupported(HARNESS_PROTOCOL_VERSION)).toBe(true)
    expect(isHarnessProtocolOutdated(HARNESS_PROTOCOL_VERSION)).toBe(false)
  })

  it('treats a missing protocol as unsupported and outdated', () => {
    expect(isHarnessProtocolSupported(undefined)).toBe(false)
    expect(isHarnessProtocolOutdated(undefined)).toBe(true)
  })

  it('treats protocol 0 as unsupported', () => {
    expect(isHarnessProtocolSupported(0)).toBe(false)
    expect(isHarnessProtocolOutdated(0)).toBe(true)
  })
})
