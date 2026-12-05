import { hostname } from 'node:os'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createNodePlatform, nodeDeviceLabel } from '../src/node.ts'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('node platform', () => {
  it('explains how to get a WebSocket when the global is missing', () => {
    vi.stubGlobal('WebSocket', undefined)
    const platform = createNodePlatform()

    expect(() => platform.webSocket('ws://127.0.0.1:8788/ws', [])).toThrow(/Node 22/)
    expect(() => platform.webSocket('ws://127.0.0.1:8788/ws', [])).toThrow(/platform\.webSocket/)
  })

  it('uses an injected WebSocket instead of the global', () => {
    const socket = { readyState: 1 } as WebSocket
    const webSocket = vi.fn(() => socket)
    const platform = createNodePlatform({ webSocket })

    expect(platform.webSocket('ws://127.0.0.1:8788/ws', ['clara.v1'])).toBe(socket)
    expect(webSocket).toHaveBeenCalledWith('ws://127.0.0.1:8788/ws', ['clara.v1'])
  })

  it('labels the device with the machine hostname', () => {
    expect(nodeDeviceLabel()).toBe(hostname())
    expect(nodeDeviceLabel().length).toBeGreaterThan(0)
  })
})
