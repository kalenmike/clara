import { describe, expect, it } from 'vitest'
import {
  hostnamesMatch,
  isLoopbackHubConnection,
  normalizeHostname,
  resolveLocalMachine,
} from './local-machine'

describe('local machine helpers', () => {
  it('normalizes and compares hostnames case-insensitively without a trailing dot', () => {
    expect(normalizeHostname('  Build-Box.  ')).toBe('build-box')
    expect(normalizeHostname('...')).toBeUndefined()
    expect(normalizeHostname('   ')).toBeUndefined()
    expect(normalizeHostname(undefined)).toBeUndefined()

    expect(hostnamesMatch('Build-Box.', 'build-box')).toBe(true)
    expect(hostnamesMatch('build-box', 'build-box.local')).toBe(false)
    expect(hostnamesMatch(undefined, 'build-box')).toBe(false)
    expect(hostnamesMatch('build-box', undefined)).toBe(false)
  })

  it('accepts only local-room connections to loopback socket hosts', () => {
    expect(isLoopbackHubConnection({ room: 'local', wsUrl: 'ws://localhost:8788/ws' })).toBe(true)
    expect(isLoopbackHubConnection({ room: 'local', wsUrl: 'ws://127.0.0.1:8788/ws' })).toBe(true)
    expect(isLoopbackHubConnection({ room: 'local', wsUrl: 'ws://[::1]:8788/ws' })).toBe(true)
    expect(isLoopbackHubConnection({ room: 'local', wsUrl: 'ws://LOCALHOST.:8788/ws' })).toBe(true)

    expect(
      isLoopbackHubConnection({ room: 'room-1', wsUrl: 'wss://relay.example/room/room-1' })
    ).toBe(false)
    expect(isLoopbackHubConnection({ room: 'local', wsUrl: 'ws://192.168.1.20:8788/ws' })).toBe(
      false
    )
    expect(
      isLoopbackHubConnection({ room: 'local', wsUrl: 'ws://127.0.0.1.evil.example/ws' })
    ).toBe(false)
    expect(isLoopbackHubConnection({ room: 'local', wsUrl: 'not a url' })).toBe(false)
    expect(isLoopbackHubConnection({ room: 'local', wsUrl: 'http://localhost:8788' })).toBe(false)
    expect(isLoopbackHubConnection(null)).toBe(false)
  })

  it('resolves the desktop hostname while waiting for the shell answer', () => {
    expect(
      resolveLocalMachine({ desktop: true, desktopSettled: false, responseLoaded: false })
    ).toEqual({ status: 'loading' })
    expect(
      resolveLocalMachine({
        desktop: true,
        desktopSettled: true,
        desktopHostname: '  Workstation. ',
        responseLoaded: false,
      })
    ).toEqual({ status: 'ready', hostname: 'workstation' })
    expect(
      resolveLocalMachine({ desktop: true, desktopSettled: true, responseLoaded: true })
    ).toEqual({ status: 'unavailable' })
  })

  it('uses the hub machine hostname only for a loopback web connection', () => {
    const localConnection = { room: 'local', wsUrl: 'ws://127.0.0.1:8788/ws' }
    expect(
      resolveLocalMachine({
        desktop: false,
        desktopSettled: true,
        connection: localConnection,
        hubMachineHostname: 'hub-box',
        responseLoaded: false,
      })
    ).toEqual({ status: 'loading' })
    expect(
      resolveLocalMachine({
        desktop: false,
        desktopSettled: true,
        connection: localConnection,
        hubMachineHostname: ' Hub-Box. ',
        responseLoaded: true,
      })
    ).toEqual({ status: 'ready', hostname: 'hub-box' })
    expect(
      resolveLocalMachine({
        desktop: false,
        desktopSettled: true,
        connection: localConnection,
        responseLoaded: true,
      })
    ).toEqual({ status: 'unavailable' })

    expect(
      resolveLocalMachine({
        desktop: false,
        desktopSettled: true,
        connection: { room: 'room-1', wsUrl: 'wss://relay.example/room/room-1' },
        hubMachineHostname: 'hub-box',
        responseLoaded: true,
      })
    ).toEqual({ status: 'unavailable' })
    expect(
      resolveLocalMachine({
        desktop: false,
        desktopSettled: true,
        connection: { room: 'local', wsUrl: 'ws://10.0.0.4:8788/ws' },
        hubMachineHostname: 'hub-box',
        responseLoaded: true,
      })
    ).toEqual({ status: 'unavailable' })
    expect(
      resolveLocalMachine({
        desktop: false,
        desktopSettled: true,
        connection: null,
        hubMachineHostname: 'hub-box',
        responseLoaded: true,
      })
    ).toEqual({ status: 'unavailable' })
  })
})
