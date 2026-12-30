import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraPlanUsage, ClaraThread } from '@clara/api-contract'
import { PlanUsageDock } from '@/components/layout/plan-usage-dock'

const query = vi.hoisted(() => ({
  options: undefined as { enabled?: boolean } | undefined,
  data: undefined as unknown,
}))
const harness = vi.hoisted(() => ({ capabilities: {} as Record<string, unknown> }))

vi.mock('@tanstack/react-query', () => ({
  useQuery: (options: { enabled?: boolean }) => {
    query.options = options
    return { data: options.enabled ? query.data : undefined }
  },
}))
vi.mock('@clara/sdk-react', () => ({ useClaraConnection: () => ({ client: {} }) }))
vi.mock('@/features/catalog/use-catalog', () => ({ useModels: () => ({ data: [] }) }))
vi.mock('@/features/spaces/use-spaces', () => ({
  useHarnesses: () => ({ data: [{ harnessID: 'h1', capabilities: harness.capabilities }] }),
}))

const THREAD = {
  id: 'thread-1',
  harnessID: 'h1',
  location: { directory: '/work/repo' },
  model: { id: 'opus', providerID: 'anthropic' },
} as ClaraThread

const USAGE: ClaraPlanUsage = {
  providerID: 'anthropic',
  plan: 'Claude Max',
  windows: [
    { id: 'five_hour', label: '5-hour limit', usedPercent: 37.8 },
    { id: 'seven_day', label: 'Weekly limit', usedPercent: 100, resetsAt: 1, limited: true },
  ],
}

const render = () => renderToStaticMarkup(<PlanUsageDock thread={THREAD} />)

describe('PlanUsageDock', () => {
  beforeEach(() => {
    harness.capabilities = { usage: true }
    query.data = USAGE
  })
  afterEach(() => vi.unstubAllGlobals())

  it('shows the plan and every limit, open by default', () => {
    const html = render()
    expect(html).toContain('aria-label="Usage"')
    expect(html).toContain('aria-expanded="true"')
    expect(html).toContain('Claude Max')
    expect(html).toContain('>38%<')
    expect(html).toContain('>100%<')
    expect(html).toContain('>resets ')
    expect(html.match(/Limit reached/g)).toHaveLength(1)
    expect(html.match(/bg-destructive/g)).toHaveLength(1)
  })

  it('warns in amber before a limit turns red', () => {
    query.data = {
      ...USAGE,
      windows: [
        { id: 'a', label: 'A', usedPercent: 70 },
        { id: 'b', label: 'B', usedPercent: 72 },
        { id: 'c', label: 'C', usedPercent: 86 },
      ],
    }
    const html = render()

    expect(html.match(/bg-amber-500/g)).toHaveLength(1)
    expect(html.match(/bg-destructive/g)).toHaveLength(1)
  })

  it('offers the exact reset time only when the plan reports one', () => {
    const html = render()

    expect(html).toContain('aria-label="Weekly limit details"')
    expect(html).not.toContain('aria-label="5-hour limit details"')
  })

  it('names the most used limit instead of the plan when collapsed', () => {
    vi.stubGlobal('window', {
      localStorage: { getItem: () => JSON.stringify({ usage: false }) },
    })
    const html = render()

    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain('Weekly limit · 100%')
    expect(html).not.toContain('Claude Max ·')
    expect(html).toContain('title="Weekly limit · 100% on Claude Max"')
  })

  it('keeps the first limit when two are equally used', () => {
    query.data = {
      ...USAGE,
      windows: [
        { id: 'rolling', label: 'Rolling limit', usedPercent: 40 },
        { id: 'weekly', label: 'Weekly limit', usedPercent: 40 },
      ],
    }
    vi.stubGlobal('window', {
      localStorage: { getItem: () => JSON.stringify({ usage: false }) },
    })

    expect(render()).toContain('Rolling limit · 40%')
  })

  it('renders nothing without a plan or before one loads', () => {
    query.data = null
    expect(render()).toBe('')
    query.data = undefined
    expect(render()).toBe('')
  })

  it('never asks an adapter that lacks the capability', () => {
    harness.capabilities = {}
    expect(render()).toBe('')
    expect(query.options?.enabled).toBe(false)
  })
})
