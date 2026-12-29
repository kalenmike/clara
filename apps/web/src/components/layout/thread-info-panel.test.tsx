import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraModel, ClaraThread, ClaraThreadMessage } from '@clara/api-contract'
import type { ChatSnapshot } from '@clara/sdk'
import { TooltipProvider } from '@clara/ui/components/tooltip'
import { ThreadInfoPanel } from '@/components/layout/thread-info-panel'
import { formatDateTime } from '@/lib/format'

const catalog = vi.hoisted(() => ({
  models: [] as ClaraModel[],
}))

const cost = vi.hoisted(() => ({
  current: { status: 'actual', value: 0 } as
    | { status: 'actual'; value: number }
    | { status: 'estimated'; value: number }
    | { status: 'unavailable' },
}))

const context = vi.hoisted(() => ({
  data: [] as ClaraThreadMessage[],
}))

// Print each tip after its section, since a closed tip renders nothing.
vi.mock('@clara/ui/patterns/info-tip', () => ({
  InfoTip: ({ label, content, children }: Record<'label' | 'content' | 'children', ReactNode>) => (
    <div>
      {children} [{label}: {content}]
    </div>
  ),
}))

vi.mock('@/features/catalog/use-catalog', () => ({
  useModels: () => ({ data: catalog.models }),
  useProviders: () => ({ data: [{ id: 'anthropic', name: 'Anthropic' }] }),
}))

vi.mock('@/features/chat/use-chat', () => ({
  useCompactThread: () => ({ mutate: vi.fn(), isPending: false }),
}))

vi.mock('@/features/chat/use-thread-context', () => ({
  useThreadContext: () => context,
}))

vi.mock('@/features/cost/use-thread-cost', () => ({
  useThreadCost: () => cost.current,
}))

const THREAD = {
  id: 'thread-1',
  harnessID: 'harness-1',
  harnessThreadID: 'harness-thread-1',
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
  harness?: Parameters<typeof ThreadInfoPanel>[0]['harness'],
  thread: ClaraThread = THREAD,
  onOpenRecords?: () => void
) {
  return renderToStaticMarkup(
    <TooltipProvider>
      <ThreadInfoPanel
        thread={thread}
        snapshot={snapshot}
        harness={harness}
        onOpenRecords={onOpenRecords}
      />
    </TooltipProvider>
  )
}

/** The visible text, with tags, attributes, and tooltips removed. */
function text(html: string) {
  return html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')
}

function openDetails() {
  vi.stubGlobal('window', {
    localStorage: { getItem: () => JSON.stringify({ threadDetails: true }) },
  })
}

function withTokens(tokens: NonNullable<ChatSnapshot['tokens']>): ChatSnapshot {
  return { ...SNAPSHOT, tokens }
}

describe('ThreadInfoPanel', () => {
  beforeEach(() => {
    catalog.models = [model()]
    context.data = []
    cost.current = { status: 'actual', value: 0 }
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('displays reported context without catalog limits and distinguishes an unavailable charge', () => {
    catalog.models = []
    cost.current = { status: 'unavailable' }
    const thread = {
      ...THREAD,
      costReported: false,
      contextUsage: { used: 40_000, limit: 200_000 },
    }
    const visible = text(render(SNAPSHOT, undefined, thread))
    expect(visible).toContain('40K / 200K')
    expect(visible).toContain('20%')
    expect(visible).toContain('Cost Unavailable')
    expect(visible).toContain('62.3K tokens')
    const live = text(
      render({ ...SNAPSHOT, contextUsage: { used: 80_000, limit: 200_000 } }, undefined, thread)
    )
    expect(live).toContain('40%')
  })

  it('orders the model, harness, Context, Cost, Activity, and Details', () => {
    const visible = text(render(SNAPSHOT, { kind: 'opencode', host: { hostname: 'build-box' } }))
    const order = [
      'claude-sonnet-4-5-20250929',
      'OpenCode',
      'build-box',
      'Context',
      'Cost',
      'Activity',
      'Details',
    ]
    const positions = order.map((item) => visible.indexOf(item))

    expect(positions.every((position) => position >= 0)).toBe(true)
    expect(positions).toEqual([...positions].sort((left, right) => left - right))
  })

  it('emphasizes the model between its provider and variant', () => {
    const html = render(SNAPSHOT, undefined, {
      ...THREAD,
      model: { ...THREAD.model!, variant: 'high' },
    })

    expect(html).toContain('title="Anthropic · claude-sonnet-4-5-20250929 · high"')
    expect(html).toMatch(/font-semibold[^>]*>claude-sonnet-4-5-20250929</)
  })

  it('moves the harness version, install method, and transport into the tip', () => {
    const visible = text(
      render(SNAPSHOT, {
        kind: 'opencode',
        version: '2.1.5',
        host: { hostname: 'build-box', installMethod: 'ssh' },
        transport: 'relay',
      })
    )

    expect(visible).toContain(
      'build-box [Harness details: Version 2.1.5 Install method ssh Connection relay ]'
    )
  })

  it('offers no harness tip without details to show', () => {
    expect(text(render(SNAPSHOT, { kind: 'claude' }))).not.toContain('Harness details')
  })

  it('shows context usage with the max output in the tip', () => {
    const html = render()

    expect(text(html)).toContain('62.2K / 200K 31%')
    expect(html).toContain('aria-valuenow="31"')
    expect(text(html)).toContain(
      '[Context details: Used 62.2K Limit 200K Max output 64K Compact context ]'
    )
  })

  it('offers Compact context inside the Context details tip only while the thread is idle', () => {
    const button = (html: string) =>
      html.match(/<button[^>]*>(?:(?!<\/button>).)*Compact context<\/button>/)?.[0]

    expect(text(render())).toMatch(/\[Context details: .*Compact context/)
    expect(button(render())).not.toContain(' disabled=""')
    expect(button(render())).toContain('w-full')
    expect(button(render({ ...SNAPSHOT, status: { type: 'busy' } }))).toContain(' disabled=""')
  })

  it('claims no percentage when the model limit is unknown', () => {
    catalog.models = []
    const html = render()

    expect(text(html)).toContain('62.2K / — —')
    expect(html).not.toContain('role="progressbar"')
    expect(html).not.toContain('Max output')
  })

  it('sums tokens into one line and breaks them down in the tip', () => {
    const visible = text(
      render(
        withTokens({
          input: 232_700,
          output: 23_600,
          reasoning: 25_000,
          cache: { read: 7_300_000, write: 2_000_000 },
        })
      )
    )

    expect(visible).toContain(
      '9.6M tokens · 77% cache hit [Cost details: ' +
        'Input 232.7K Output 23.6K Reasoning 25K Cache read 7.3M Cache write 2M ]'
    )
  })

  it('omits zero totals and the cache hit rate without cache reads', () => {
    const visible = text(render())

    expect(visible).toContain('62.3K tokens [Cost details: Input 62.2K Output 100 ]')
    expect(visible).not.toContain('cache hit')
  })

  it('omits the token line and tip when no tokens were reported', () => {
    const visible = text(
      render(withTokens({ input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }))
    )

    expect(visible).not.toContain('tokens')
    expect(visible).not.toContain('Cost details')
  })

  it('notes an estimated cost in the tip', () => {
    cost.current = { status: 'estimated', value: 1.2 }

    expect(text(render())).toContain('Estimated from model prices ]')
  })

  it('shows active time, turns, and tool calls with averages in the tip', () => {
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
    const html = render()

    expect(text(html)).toContain('7.0s active 2 turns · 2 tool calls')
    expect(text(html)).toContain('[Activity details: Average turn 3.5s Total elapsed 12.0s ]')
  })

  it('keeps Details folded by default', () => {
    const html = render()

    expect(html).toContain('aria-expanded="false"')
    expect(html).not.toContain('Copy Thread ID')
  })

  it('offers copy rows without printing the identifiers', () => {
    openDetails()
    const html = render(SNAPSHOT, undefined, {
      ...THREAD,
      time: { created: 600_000, updated: 900_000 },
    })

    expect(html).toContain('aria-label="Copy Thread ID"')
    expect(html).toContain('aria-label="Move location: Directory"')
    expect(html).not.toContain('aria-label="Copy Directory"')
    expect(html).toContain('aria-label="Copy Harness thread ID"')
    expect(html).not.toContain('Copy Parent ID')
    expect(text(html)).not.toContain('thread-1')
    expect(text(html)).not.toContain('harness-thread-1')
    expect(text(html)).not.toContain('/work/repo')
    expect(html).toContain(`title="${formatDateTime(600_000)}"`)
    expect(html).toContain(`title="${formatDateTime(900_000)}"`)
  })

  it('offers Move location from Directory, and Retained records only with a retained log', () => {
    openDetails()

    const html = render()
    expect(html).toMatch(/<button[^>]*aria-label="Move location: Directory"[^>]*>Directory<svg/)
    expect(text(html)).not.toContain('Move location…')
    expect(text(render())).not.toContain('Retained records…')
    expect(text(render(SNAPSHOT, undefined, THREAD, vi.fn()))).toContain('Retained records…')
  })

  it('lists the IDs together, then Directory without a separate move row', () => {
    openDetails()
    const visible = text(render(SNAPSHOT, undefined, { ...THREAD, parentID: 'parent-1' }))

    expect(visible).toMatch(/Thread ID +Harness thread ID +Parent ID +Directory/)
    expect(visible).not.toContain('Move location')
  })

  it('offers the parent ID for a child thread', () => {
    openDetails()

    expect(render(SNAPSHOT, undefined, { ...THREAD, parentID: 'parent-1' })).toContain(
      'aria-label="Copy Parent ID"'
    )
  })

  it('shows the harness thread ID, never the paired harness ID', () => {
    openDetails()

    const withHarnessThread = render(SNAPSHOT, undefined, {
      ...THREAD,
      harnessID: undefined,
      harnessThreadID: 'harness-thread-1',
    })
    expect(withHarnessThread).toContain('aria-label="Copy Harness thread ID"')
    expect(withHarnessThread).not.toContain('harness-thread-1')

    const withoutHarnessThread = render(SNAPSHOT, undefined, {
      ...THREAD,
      harnessID: 'harness-1',
      harnessThreadID: undefined,
    })
    expect(withoutHarnessThread).not.toContain('Copy Harness thread ID')
  })
})
