import type { NetworkInterfaceInfo } from 'node:os'
import { describe, expect, it } from 'vitest'
import {
  isLoopbackHost,
  isWildcardHost,
  preferredEndpoint,
  preferredHost,
  type InterfaceMap,
} from '../src/service/endpoint.ts'

function ipv4(address: string, internal = false): NetworkInterfaceInfo {
  return {
    address,
    netmask: '255.255.255.0',
    family: 'IPv4',
    mac: '00:00:00:00:00:00',
    internal,
    cidr: `${address}/24`,
  }
}

function interfaces(entries: Record<string, NetworkInterfaceInfo[]>): InterfaceMap {
  return entries
}

describe('preferredEndpoint', () => {
  it('keeps loopback when the service binds loopback', () => {
    expect(preferredEndpoint('http://127.0.0.1:8789', '127.0.0.1', {})).toEqual({
      url: 'http://127.0.0.1:8789',
      host: '127.0.0.1',
      wildcard: false,
    })
  })

  it('keeps an advertised non-loopback URL when the bind is loopback', () => {
    expect(preferredEndpoint('http://192.168.1.20:8789', '127.0.0.1', {})).toEqual({
      url: 'http://192.168.1.20:8789',
      host: '192.168.1.20',
      wildcard: false,
    })
  })

  it('uses a LAN address for a wildcard bind', () => {
    const endpoint = preferredEndpoint('http://127.0.0.1:8789', '0.0.0.0', {
      lo: [ipv4('127.0.0.1', true)],
      docker0: [ipv4('172.17.0.1')],
      eth0: [ipv4('192.168.1.20')],
    })
    expect(endpoint).toEqual({
      url: 'http://192.168.1.20:8789',
      host: '192.168.1.20',
      wildcard: true,
    })
  })

  it('falls back to a Docker bridge when no LAN address exists', () => {
    const endpoint = preferredEndpoint('http://127.0.0.1:8789', '::', {
      lo: [ipv4('127.0.0.1', true)],
      docker0: [ipv4('172.17.0.1')],
    })
    expect(endpoint.url).toBe('http://172.17.0.1:8789')
    expect(endpoint.wildcard).toBe(true)
  })

  it('uses a concrete bind address without a wildcard marker', () => {
    const endpoint = preferredEndpoint('http://127.0.0.1:8789', '10.0.0.5', {})
    expect(endpoint).toEqual({
      url: 'http://10.0.0.5:8789',
      host: '10.0.0.5',
      wildcard: false,
    })
  })

  it('preserves the port and path when replacing the host', () => {
    expect(
      preferredEndpoint('http://127.0.0.1:8790/panel?tab=1', '0.0.0.0', {
        eth0: [ipv4('192.168.1.20')],
      }).url
    ).toBe('http://192.168.1.20:8790/panel?tab=1')
  })

  it('leaves a malformed URL untouched', () => {
    expect(preferredEndpoint('not a url', '0.0.0.0', {})).toEqual({
      url: 'not a url',
      host: '0.0.0.0',
      wildcard: false,
    })
  })
})

describe('host helpers', () => {
  it('recognizes wildcard and loopback hosts', () => {
    expect(isWildcardHost('0.0.0.0')).toBe(true)
    expect(isWildcardHost('[::]')).toBe(true)
    expect(isLoopbackHost('localhost')).toBe(true)
    expect(isLoopbackHost('192.168.1.20')).toBe(false)
  })

  it('prefers LAN addresses over Docker bridges', () => {
    expect(
      preferredHost(
        interfaces({
          docker0: [ipv4('172.17.0.1')],
          eth0: [ipv4('192.168.1.20')],
        })
      )
    ).toBe('192.168.1.20')
  })
})
