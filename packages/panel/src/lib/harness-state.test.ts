import { describe, expect, it } from 'vitest'
import { harnessProbeCopy, harnessState } from './harness-state.ts'

describe('harnessState', () => {
  it('reports a disabled harness before its live connection state', () => {
    expect(harnessState({ online: true, credentialConfigured: true }, false)).toEqual({
      key: 'disabled',
      label: 'Off',
      tone: 'neutral',
    })
  })

  it('separates a live adapter from a paired but offline one', () => {
    expect(harnessState({ online: true, credentialConfigured: true }, true)).toMatchObject({
      key: 'online',
      label: 'Online',
      tone: 'success',
    })
    expect(harnessState({ online: false, credentialConfigured: true }, true)).toMatchObject({
      key: 'paired',
      label: 'Paired · Offline',
      tone: 'warning',
    })
  })

  it('warns when the adapter is online but its harness is unreachable', () => {
    expect(
      harnessState({ online: true, credentialConfigured: true, harnessReachable: false }, true)
    ).toEqual({
      key: 'unreachable',
      label: 'Online · Harness unreachable',
      tone: 'warning',
    })
    expect(
      harnessState({ online: true, credentialConfigured: true, harnessReachable: true }, true)
    ).toMatchObject({ key: 'online', tone: 'success' })
  })

  it('marks an intentionally offline adapter as expected', () => {
    expect(
      harnessState({ online: false, credentialConfigured: true, notifyWhenOffline: false }, true)
    ).toEqual({ key: 'expected', label: 'Expected offline', tone: 'neutral' })
  })

  it('warns when a connection has no credential yet', () => {
    expect(harnessState({ online: false, credentialConfigured: false }, true)).toMatchObject({
      key: 'unpaired',
      label: 'Not paired',
      tone: 'warning',
    })
  })

  it('uses lifecycle state instead of persisted flags when present', () => {
    const lifecycle = (
      state: 'online' | 'offline' | 'starting' | 'stopping' | 'error',
      reason?: 'start_failed' | 'stop_failed'
    ) =>
      ({
        online: true,
        credentialConfigured: true,
        lifecycle: {
          state,
          desired: 'running' as const,
          ...(reason ? { reason } : {}),
          since: '2026-12-06T00:00:00.000Z',
        },
      }) as const

    expect(harnessState(lifecycle('online'), true)).toEqual({
      key: 'online',
      label: 'Online',
      tone: 'success',
    })
    expect(harnessState(lifecycle('offline'), true)).toEqual({
      key: 'offline',
      label: 'Offline',
      tone: 'neutral',
    })
    expect(harnessState(lifecycle('starting'), true)).toEqual({
      key: 'starting',
      label: 'Starting…',
      tone: 'info',
    })
    expect(harnessState(lifecycle('stopping'), true)).toEqual({
      key: 'stopping',
      label: 'Stopping…',
      tone: 'info',
    })
    expect(harnessState(lifecycle('error', 'stop_failed'), true)).toMatchObject({
      key: 'error',
      label: 'Error',
      tone: 'danger',
    })
    expect(harnessState(lifecycle('error', 'stop_failed'), true).detail).toContain(
      'stop command failed'
    )
  })

  it('reports a forgotten connection before its live state', () => {
    expect(
      harnessState(
        {
          online: true,
          credentialConfigured: true,
          forgottenAt: '2026-11-16T00:00:00.000Z',
        },
        true
      )
    ).toEqual({ key: 'forgotten', label: 'Forgotten', tone: 'neutral' })
  })
})

describe('harnessProbeCopy', () => {
  it('leads with plain language and keeps the raw message as detail', () => {
    expect(
      harnessProbeCopy({
        code: 'unreachable',
        message: 'Transport: Unable to connect to the harness (upstream_error)',
      })
    ).toEqual({
      title: 'The adapter could not reach the harness.',
      detail: 'Transport: Unable to connect to the harness (upstream_error)',
    })
  })

  it('explains the probe codes a person can act on', () => {
    expect(harnessProbeCopy({ code: 'timeout' }).title).toContain('did not answer in time')
    expect(harnessProbeCopy({ code: 'auth' }).title).toContain('credentials')
    expect(harnessProbeCopy({ code: 'http', status: 502 }).title).toContain('(502)')
    expect(harnessProbeCopy({ code: 'offline' }).title).toContain('not connected to the hub')
  })

  it('falls back to a generic summary for an unknown code', () => {
    expect(harnessProbeCopy({ code: 'mystery' })).toEqual({
      title: 'The harness health check failed.',
      detail: undefined,
    })
  })
})
