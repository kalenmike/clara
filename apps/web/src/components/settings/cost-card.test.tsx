import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CostCard } from './cost-card'

const state = vi.hoisted(() => ({ estimateMissing: false }))

vi.mock('@/features/cost/use-cost-display', () => ({
  useCostDisplay: () => ({
    estimateMissing: state.estimateMissing,
    setEstimateMissing: vi.fn(),
  }),
}))

describe('CostCard', () => {
  beforeEach(() => {
    state.estimateMissing = false
  })

  it('presents one estimate switch instead of actual and estimated choices', () => {
    const html = renderToStaticMarkup(<CostCard />)

    expect(html).toContain('Estimate missing costs')
    expect(html).toContain('Clara always shows a reported cost above zero')
    expect(html).not.toContain('>Actual<')
    expect(html).not.toContain('>Estimated<')
  })

  it('reflects the enabled state', () => {
    state.estimateMissing = true
    const html = renderToStaticMarkup(<CostCard />)

    expect(html).toContain('data-state="checked"')
  })
})
