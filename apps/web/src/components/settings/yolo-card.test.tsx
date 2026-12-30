import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  query: {} as { data?: { enabled: boolean }; isError?: boolean },
}))
vi.mock('@/features/settings/use-yolo', () => ({
  useYoloSettings: () => state.query,
  useUpdateYoloSettings: () => ({ mutate: vi.fn(), isPending: false }),
}))

import { YoloBadge } from '@/components/chat/yolo-badge'
import { YoloCard } from './yolo-card'

beforeEach(() => {
  state.query = { data: { enabled: false } }
})

describe('YOLO controls', () => {
  it('shows the hub choice and a badge only while on', () => {
    expect(renderToStaticMarkup(<YoloCard />)).toContain('aria-checked="false"')
    expect(renderToStaticMarkup(<YoloBadge />)).toBe('')
    state.query = { data: { enabled: true } }
    expect(renderToStaticMarkup(<YoloCard />)).toContain('aria-checked="true"')
    expect(renderToStaticMarkup(<YoloBadge />)).toContain('YOLO')
  })

  it('disables the switch when the hub has no setting', () => {
    state.query = { isError: true }
    const html = renderToStaticMarkup(<YoloCard />)
    expect(html).toContain('It may need an update')
    expect(html).toContain('disabled=""')
  })
})
