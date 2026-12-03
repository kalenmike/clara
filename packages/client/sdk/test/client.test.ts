import { describe, expect, it } from 'vitest'
import { resolveRelayWsUrl } from '../src/client.ts'

describe('resolveRelayWsUrl', () => {
  it('uses the pairing URL when no deployment endpoint is configured', () => {
    expect(resolveRelayWsUrl('ws://127.0.0.1:8788/ws', 'local')).toBe('ws://127.0.0.1:8788/ws')
    expect(resolveRelayWsUrl('wss://relay.example/room/abc', 'abc')).toBe(
      'wss://relay.example/room/abc'
    )
  })

  it('keeps a local pairing on its own endpoint even with a relay deployment', () => {
    expect(resolveRelayWsUrl('ws://127.0.0.1:8788/ws', 'local', 'wss://relay.example')).toBe(
      'ws://127.0.0.1:8788/ws'
    )
  })

  it('builds the relay room URL from the deployment endpoint', () => {
    expect(resolveRelayWsUrl('wss://ignored/room/abc', 'room-1', 'wss://relay.example/')).toBe(
      'wss://relay.example/room/room-1'
    )
  })

  it('keeps an explicit room path and drops the query', () => {
    expect(
      resolveRelayWsUrl(
        'wss://ignored/room/abc',
        'abc',
        'wss://relay.example/base/room/other?token=1'
      )
    ).toBe('wss://relay.example/base/room/other')
  })
})
