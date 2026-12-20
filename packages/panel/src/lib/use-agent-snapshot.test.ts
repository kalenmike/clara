import { describe, expect, it } from 'vitest'
import type { ClaraHubLogs, ClaraHubStatus } from '@clara/api-contract'
import { combineHubSnapshot } from './use-agent-snapshot.ts'

const logs: ClaraHubLogs = {
  generatedAt: '2026-12-20T00:00:00.000Z',
  events: [{ at: '2026-12-20T00:00:00.000Z', level: 'info', message: 'hub started' }],
}

describe('combineHubSnapshot', () => {
  it('combines hub status with the logs events and defaults pairings', () => {
    const status = {
      apiVersion: 21,
      generatedAt: '2026-12-20T00:00:00.000Z',
    } as ClaraHubStatus

    const snapshot = combineHubSnapshot(status, logs)

    expect(snapshot.apiVersion).toBe(21)
    expect(snapshot.generatedAt).toBe(status.generatedAt)
    expect(snapshot.harnessPairings).toEqual([])
    expect(snapshot.events).toEqual(logs.events)
    expect(snapshot.auth).toBeUndefined()
  })

  it('keeps harness pairings when the hub status includes them', () => {
    const pairings = [
      {
        id: 'pairing-1',
        kind: 'opencode',
        label: 'OpenCode',
        code: 'code',
        transport: 'local',
        wsUrl: 'ws://127.0.0.1:8788',
        room: 'local',
        fingerprint: 'fp',
        expiresAt: '2026-12-20T00:00:00.000Z',
        createdAt: '2026-12-20T00:00:00.000Z',
      },
    ] as ClaraHubStatus['harnessPairings']
    const status = {
      apiVersion: 21,
      generatedAt: '2026-12-20T00:00:00.000Z',
      harnessPairings: pairings,
    } as ClaraHubStatus

    expect(combineHubSnapshot(status, logs).harnessPairings).toEqual(pairings)
  })
})
