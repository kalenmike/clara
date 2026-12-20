import { afterEach, describe, expect, it } from 'vitest'
import type { PanelControls } from '@clara/shared-types'
import { configurePanelHubClient } from './hub-api.ts'
import {
  clearSavedHistory,
  readHistoryPolicy,
  readHistorySetting,
  saveHistoryPolicy,
  saveHistorySetting,
} from './history-setting.ts'

function controls(history?: unknown): PanelControls {
  return { history } as unknown as PanelControls
}

afterEach(() => {
  configurePanelHubClient(null)
})

describe('readHistorySetting', () => {
  it('reads the enabled flag from the snapshot', () => {
    expect(readHistorySetting(controls({ enabled: true }))).toEqual({ enabled: true })
    expect(readHistorySetting(controls({ enabled: false }))).toEqual({ enabled: false })
  })

  it('defaults off when an older hub omits the setting', () => {
    expect(readHistorySetting(controls())).toEqual({ enabled: false })
    expect(readHistorySetting(controls({ enabled: 'yes' }))).toEqual({ enabled: false })
  })

  it('reads the policy ages with safe defaults', () => {
    expect(readHistoryPolicy(controls({ archiveSealDays: 14, retentionDays: 30 }))).toEqual({
      archiveSealDays: 14,
      retentionDays: 30,
    })
    expect(readHistoryPolicy(controls())).toEqual({ archiveSealDays: 30, retentionDays: 0 })
    expect(readHistoryPolicy(controls({ archiveSealDays: -1, retentionDays: 'x' }))).toEqual({
      archiveSealDays: 30,
      retentionDays: 0,
    })
  })
})

describe('saveHistorySetting', () => {
  it('patches the boolean setting through the hub API', async () => {
    const seen: Request[] = []
    configurePanelHubClient({
      baseUrl: 'http://panel.test',
      fetch: async (input, init) => {
        seen.push(new Request(input, init))
        return new Response(JSON.stringify({ controls: {} }), { status: 200 })
      },
    })

    await saveHistorySetting(true)

    expect(seen).toHaveLength(1)
    expect(seen[0]?.method).toBe('PATCH')
    expect(seen[0]?.url).toBe('http://panel.test/v1/history/settings')
    expect(seen[0]?.headers.get('content-type')).toBe('application/json')
    expect(await seen[0]?.json()).toEqual({ enabled: true })
  })

  it('patches policy ages and clears all through the hub API', async () => {
    const seen: Request[] = []
    configurePanelHubClient({
      baseUrl: 'http://panel.test',
      fetch: async (input, init) => {
        seen.push(new Request(input, init))
        return new Response(JSON.stringify({ controls: {}, cleared: 0 }), { status: 200 })
      },
    })

    await saveHistoryPolicy({ archiveSealDays: 14, retentionDays: 30 })
    await clearSavedHistory()

    expect(seen.map((item) => [item.method, item.url])).toEqual([
      ['PATCH', 'http://panel.test/v1/history/settings'],
      ['DELETE', 'http://panel.test/v1/history'],
    ])
    expect(await seen[0]?.json()).toEqual({ archiveSealDays: 14, retentionDays: 30 })
  })
})
