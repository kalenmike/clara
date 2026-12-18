import { afterEach, describe, expect, it } from 'vitest'
import type { PanelControls } from '@clara/shared-types'
import { configurePanelApi, type PanelApiRequest } from './panel-api.ts'
import { readHistorySetting, saveHistorySetting } from './history-setting.ts'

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
})
