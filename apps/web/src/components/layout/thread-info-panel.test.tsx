import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  ClaraModel,
  ClaraThread,
  ClaraThreadMessage,
  ClaraVcsSummary,
} from '@clara/api-contract'
import type { ChatSnapshot } from '@clara/sdk'
import { ThreadInfoPanel } from '@/components/layout/thread-info-panel'
import { formatDateTime } from '@/lib/format'

const catalog = vi.hoisted(() => ({
  models: [] as ClaraModel[],
}))

const context = vi.hoisted(() => ({
  data: [] as ClaraThreadMessage[],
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
  useThreadContext: () => context,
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

function render(
  snapshot: ChatSnapshot = SNAPSHOT,
  harness?: Parameters<typeof ThreadInfoPanel>[0]['harness']
) {
  return renderToStaticMarkup(
    <ThreadInfoPanel thread={THREAD} snapshot={snapshot} harness={harness} />
  )
}

function withTokens(tokens: NonNullable<ChatSnapshot['tokens']>): ChatSnapshot {
  return { ...SNAPSHOT, tokens }
}

describe('ThreadInfoPanel', () => {
  beforeEach(() => {
    catalog.models = [model()]
    context.data = []
    vcs.data = null
    vcs.isPending = false
    vcs.isError = false
    vcs.error = undefined
  })

  it('orders the Info sections and keeps the directory under the thread ID', () => {
    const html = render(SNAPSHOT, {
      kind: 'opencode',
      version: '2.1.5',
      host: { hostname: 'build-box' },
    })

    const order = [
      'Thread info',
      'thread-1',
      '/work/repo',
      'Context',
      'OpenCode · 2.1.5',
      'Cost',
      'Activity',
      'aria-label="Git"',
    ]
    const positions = order.map((text) => html.indexOf(text))
    expect(positions.every((position) => position >= 0)).toBe(true)
    expect(positions).toEqual([...positions].sort((left, right) => left - right))
    expect(html).not.toContain('>claude</')
    expect(html).not.toContain('Messages')
    expect(html).not.toContain('Timing')
  })

  it('shows context usage, model limits, and model identity together', () => {
    const html = render()

    expect(html).toContain('31% used')
    expect(html).toContain('62.2K / 200K')
    expect(html).toContain('64K max output')
    expect(html).toContain('anthropic · claude-sonnet-4-5-20250929 · default')
  })

  it('puts the model line at the bottom of the harness section, not Context', () => {
    const html = render(SNAPSHOT, { kind: 'claude' })

    expect(html.indexOf('Claude Code')).toBeLessThan(
      html.indexOf('anthropic · claude-sonnet-4-5-20250929 · default')
    )
    expect(html.indexOf('62.2K / 200K')).toBeLessThan(
      html.indexOf('anthropic · claude-sonnet-4-5-20250929 · default')
    )
  })

  it('shows turn, tool, active, and duration activity from thread messages', () => {
    context.data = [
      { id: 'user-1', type: 'user', time: { created: 1_000 }, text: 'one' },
      {
        id: 'assistant-1',
        type: 'assistant',
        time: { created: 2_000, completed: 5_000 },
        agent: 'build',
        model: { id: 'model', providerID: 'provider' },
        content: [
          {
            type: 'tool',
            id: 'tool-1',
            name: 'read',
            time: { created: 2_000, completed: 2_500 },
            state: {
              status: 'completed',
              input: {},
              content: [{ type: 'text', text: 'ok' }],
            },
          },
        ],
      },
      { id: 'user-2', type: 'user', time: { created: 10_000 }, text: 'two' },
      {
        id: 'assistant-2',
        type: 'assistant',
        time: { created: 11_000, completed: 13_000 },
        agent: 'build',
        model: { id: 'model', providerID: 'provider' },
        content: [
          {
            type: 'tool',
            id: 'tool-2',
            name: 'read',
            time: { created: 11_000 },
            state: { status: 'running', input: {}, metadata: {} },
          },
        ],
      },
    ]
    const html = renderToStaticMarkup(
      <ThreadInfoPanel
        thread={{ ...THREAD, time: { created: 600_000, updated: 900_000 } }}
        snapshot={SNAPSHOT}
      />
    )

    expect(html).toContain('2 turns · 2 tool calls · 1 tool context')
    expect(html).toContain('7.0s active · 3.5s average')
    expect(html).toContain('thread duration')
    expect(html).toContain('12.0s')
    expect(html).toContain(`title="${formatDateTime(600_000)}"`)
    expect(html).toContain(`title="${formatDateTime(900_000)}"`)
  })

  it('shows the Git dock expanded with Info, Changes, and Commits tabs', () => {
    const html = render()

    expect(html).toContain('aria-expanded="true"')
    expect(html).toContain('>Info</button>')
    expect(html).toContain('>Changes</button>')
    expect(html).toContain('>Commits</button>')
  })

  it('shows the thread model variant when set', () => {
    const html = renderToStaticMarkup(
      <ThreadInfoPanel
        thread={{
          ...THREAD,
          model: { id: 'claude-sonnet-4-5-20250929', providerID: 'anthropic', variant: 'high' },
        }}
        snapshot={SNAPSHOT}
      />
    )

    expect(html).toContain('anthropic · claude-sonnet-4-5-20250929 · high')
  })

  it('falls back to a dash when no catalog row matches', () => {
    catalog.models = []

    const html = render()

    expect(html).not.toContain('200K')
    expect(html).toContain('— max output')
    expect(html).toContain('62.2K / —')
  })

  it('shows token usage and cache stats on separate compact lines', () => {
    const html = render(
      withTokens({
        input: 232_700,
        output: 23_600,
        reasoning: 25_000,
        cache: { read: 7_300_000, write: 2_000_000 },
      })
    )

    expect(html).toContain('title="232.7K in · 23.6K out · 25K rsn"')
    expect(html).toContain('title="77% cache hit · 7.3M cache-r · 2M cache-w"')
  })

  it('omits zero token and cache stats from their lines', () => {
    const html = render(
      withTokens({
        input: 62_200,
        output: 100,
        reasoning: 0,
        cache: { read: 0, write: 0 },
      })
    )

    expect(html).toContain('title="62.2K in · 100 out"')
    expect(html).toContain('title="0% cache hit"')
    expect(html).not.toContain('rsn')
    expect(html).not.toContain('cache-r')
    expect(html).not.toContain('cache-w')
  })

  it('shows the cache hit rate beside cache stats without a progress bar', () => {
    const html = render(
      withTokens({
        input: 25_000,
        output: 0,
        reasoning: 1_000_000,
        cache: { read: 50_000, write: 25_000 },
      })
    )

    expect(html).toContain('title="50% cache hit · 50K cache-r · 25K cache-w"')
    expect(html).not.toContain('Cache hit rate')
    expect(html).not.toContain('width:50%')
  })

  it('omits the cache line when no prompt tokens were reported', () => {
    const html = render(
      withTokens({
        input: 0,
        output: 0,
        reasoning: 0,
        cache: { read: 0, write: 0 },
      })
    )

    expect(html).not.toContain('cache hit')
    expect(html).not.toContain('cache-r')
    expect(html).not.toContain('cache-w')
  })

  it('shows the harness label, version, host, install method, and transport', () => {
    const html = render(SNAPSHOT, {
      kind: 'opencode',
      version: '2.1.5',
      host: { hostname: 'build-box', installMethod: 'ssh' },
      transport: 'relay',
    })

    expect(html).toContain('OpenCode · 2.1.5')
    expect(html).toContain('build-box (ssh) · relay')
  })

  it('drops missing harness details instead of showing placeholders', () => {
    const html = render(SNAPSHOT, { kind: 'claude' })

    expect(html).toContain('Claude Code')
    expect(html).not.toContain('Claude Code ·')
    expect(html).not.toContain('(local)')
  })
})
