import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraModel, ClaraThread, ClaraVcsSummary } from '@clara/api-contract'
import type { ChatSnapshot } from '@clara/sdk'
import { ThreadInfoPanel } from '@/components/layout/thread-info-panel'

const catalog = vi.hoisted(() => ({
  models: [] as ClaraModel[],
}))

const vcs = vi.hoisted(() => ({
  data: null as ClaraVcsSummary | null,
  isPending: false,
  isError: false,
  error: undefined as unknown,
  refetch: vi.fn(),
}))

vi.mock('@/features/catalog/use-catalog', () => ({
  useModels: () => ({ data: catalog.models }),
}))

vi.mock('@/features/git/use-git', () => ({
  useVcsSummary: () => vcs,
}))

vi.mock('@/features/chat/use-thread-context', () => ({
  useThreadContext: () => ({ data: [] }),
}))

vi.mock('@/features/cost/use-thread-cost', () => ({
  useThreadCost: () => ({ value: 0, estimated: false }),
}))

const THREAD = {
  id: 'thread-1',
  harnessID: 'harness-1',
  agent: 'claude',
  model: { id: 'claude-sonnet-4-5-20250929', providerID: 'anthropic' },
  location: { directory: '/work/repo' },
  time: { created: 0, updated: 0 },
} as ClaraThread

const SNAPSHOT: ChatSnapshot = {
  messages: [],
  sent: [],
  status: { type: 'idle' },
  cost: 0,
  tokens: {
    input: 62_200,
    output: 100,
    reasoning: 0,
    cache: { read: 0, write: 0 },
  },
  revision: 0,
  historyRevision: 0,
  hasOlder: false,
}

function model(): ClaraModel {
  return {
    id: 'anthropic/sonnet',
    modelID: 'sonnet',
    providerID: 'anthropic',
    canonical: 'claude-sonnet-4-5-20250929',
    name: 'Claude Sonnet',
    capabilities: { tools: true, input: ['text'], output: ['text'] },
    variants: [],
    time: { released: 0 },
    cost: [],
    status: 'active',
    enabled: true,
    limit: { context: 200_000, output: 64_000 },
  }
}

function render() {
  return renderToStaticMarkup(<ThreadInfoPanel thread={THREAD} snapshot={SNAPSHOT} />)
}

describe('ThreadInfoPanel', () => {
  beforeEach(() => {
    catalog.models = [model()]
    vcs.data = null
    vcs.isPending = false
    vcs.isError = false
    vcs.error = undefined
  })

  it('shows the context limit for a canonical thread model ref', () => {
    const html = render()

    expect(html).toContain('200K')
    expect(html).toContain('max output')
    expect(html).toContain('64K')
    expect(html).not.toContain('—')
  })

  it('falls back to a dash when no catalog row matches', () => {
    catalog.models = []

    const html = render()

    expect(html).not.toContain('200K')
    expect(html).toContain('—')
  })
})
