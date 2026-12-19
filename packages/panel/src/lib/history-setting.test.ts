import { afterEach, describe, expect, it } from 'vitest'
import type { PanelControls } from '@clara/shared-types'
import { configurePanelApi, type PanelApiRequest } from './panel-api.ts'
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
  configurePanelApi(null)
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
  it('posts the boolean setting through the panel API', async () => {
    const seen: PanelApiRequest[] = []
    configurePanelApi(async (request) => {
      seen.push(request)
      return new Response(JSON.stringify({ controls: {} }), { status: 200 })
    })

    await saveHistorySetting(true)

    expect(seen).toHaveLength(1)
    expect(seen[0]).toMatchObject({
      method: 'POST',
      path: '/panel/api/v1/history',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
    })
    expect(JSON.parse(seen[0]?.body ?? '')).toEqual({ enabled: true })
  })

  it('posts policy ages and clear-all through the panel API', async () => {
    const seen: PanelApiRequest[] = []
    configurePanelApi(async (request) => {
      seen.push(request)
      return new Response(JSON.stringify({ controls: {} }), { status: 200 })
    })

    await saveHistoryPolicy({ archiveSealDays: 14, retentionDays: 30 })
    await clearSavedHistory()

    expect(seen.map((item) => [item.method, item.path])).toEqual([
      ['POST', '/panel/api/v1/history'],
      ['POST', '/panel/api/v1/history/clear'],
    ])
    expect(JSON.parse(seen[0]?.body ?? '')).toEqual({ archiveSealDays: 14, retentionDays: 30 })
    expect(JSON.parse(seen[1]?.body ?? '')).toEqual({})
  })
})
