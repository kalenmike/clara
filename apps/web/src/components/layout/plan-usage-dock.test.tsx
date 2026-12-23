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
    expect(html).toContain('38% used')
    expect(html).toContain('100% used')
    expect(html).toContain('Limit reached · resets')
    expect(html.match(/bg-destructive/g)).toHaveLength(1)
  })

  it('remembers a collapsed state', () => {
    vi.stubGlobal('window', {
      localStorage: { getItem: () => JSON.stringify({ usage: false }) },
    })
    expect(render()).toContain('aria-expanded="false"')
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
