import { describe, expect, it } from 'vitest'
import { HARNESS_PROTOCOL_VERSION } from '@clara/harness-protocol'
import { ApiRequestError } from '../src/api/context.ts'
import { assertHarnessProtocolSupported } from '../src/harness/compat.ts'
import type { HarnessConnection } from '../src/harness/types.ts'
import { toPanelHarness } from '../src/panel/harness.ts'

function connection(overrides: Partial<HarnessConnection> = {}): HarnessConnection {
  return {
    id: 'harness-1',
    harnessId: 'harness-a',
    kind: 'opencode',
    label: 'OpenCode',
    transport: 'local',
    online: true,
    capabilities: {},
    credentialConfigured: true,
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  }
}

describe('panel harness protocol visibility', () => {
  it('marks protocol 1 as outdated while keeping it visible', () => {
    expect(toPanelHarness(connection({ protocolVersion: 1 }))).toMatchObject({
      protocolVersion: 1,
      requiredProtocolVersion: HARNESS_PROTOCOL_VERSION,
      outdated: true,
    })
  })

  it('marks the current protocol as current', () => {
    expect(toPanelHarness(connection({ protocolVersion: HARNESS_PROTOCOL_VERSION }))).toMatchObject(
      {
        protocolVersion: HARNESS_PROTOCOL_VERSION,
        requiredProtocolVersion: HARNESS_PROTOCOL_VERSION,
        outdated: false,
      }
    )
  })

  it('marks a missing protocol as outdated and omits the reported version', () => {
    const panel = toPanelHarness(connection())
    expect(panel).toMatchObject({
      requiredProtocolVersion: HARNESS_PROTOCOL_VERSION,
      outdated: true,
    })
    expect(panel).not.toHaveProperty('protocolVersion')
  })

  it('carries the offline-alert choice, defaulting to on', () => {
    expect(toPanelHarness(connection())).toMatchObject({ notifyWhenOffline: true })
    expect(toPanelHarness(connection({ notifyWhenOffline: false }))).toMatchObject({
      notifyWhenOffline: false,
    })
  })
})

describe('adapter protocol enforcement', () => {
  it.each([0, undefined])('refuses protocol %s with an upgrade command', (version) => {
    const error = thrown(() =>
      assertHarnessProtocolSupported({
        kind: 'opencode',
        label: 'OpenCode',
        protocolVersion: version,
      })
    )
    expect(error).toBeInstanceOf(ApiRequestError)
    const apiError = error as ApiRequestError
    expect(apiError.status).toBe(409)
    expect(apiError.code).toBe('adapter_outdated')
    expect(apiError.message).toContain('OpenCode (opencode)')
    expect(apiError.message).toContain(version === undefined ? 'unknown' : String(version))
    expect(apiError.message).toContain(`Clara requires protocol ${HARNESS_PROTOCOL_VERSION}`)
    expect(apiError.message).toContain('clara adapters upgrade opencode')
  })

  it.each([1, HARNESS_PROTOCOL_VERSION])('allows protocol %s through the shim', (version) => {
    expect(() =>
      assertHarnessProtocolSupported({
        kind: 'opencode',
        label: 'OpenCode',
        protocolVersion: version,
      })
    ).not.toThrow()
  })
})

function thrown(run: () => void): unknown {
  try {
    run()
  } catch (error) {
    return error
  }
  throw new Error('Expected the call to throw')
}
