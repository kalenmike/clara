import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ClaraThread, ClaraThreadMessage } from '@clara/api-contract'
import { ThreadPlanDock } from '@/components/layout/thread-plan-dock'

vi.mock('@/features/chat/use-thread-context', () => ({
  useThreadContext: () => ({ data: [] }),
}))

vi.mock('@/features/chat/use-chat', () => ({
  useSendSynthetic: () => ({ isPending: false, mutateAsync: vi.fn() }),
}))

vi.mock('@/features/spaces/use-spaces', () => ({
  useHarnesses: () => ({ data: [{ harnessID: 'harness-1', capabilities: harness.capabilities }] }),
}))

const harness = vi.hoisted(() => ({ capabilities: {} as Record<string, unknown> }))

const THREAD = {
  id: 'thread-1',
  harnessID: 'harness-1',
  cost: 0,
  location: { directory: '/work/repo' },
  time: { created: 0, updated: 0 },
} as ClaraThread

function render(messages: ClaraThreadMessage[] = [], draft = false, busy = false) {
  return renderToStaticMarkup(
    <ThreadPlanDock thread={THREAD} messages={messages} draft={draft} busy={busy} />
  )
}

function planMessage(): ClaraThreadMessage {
  return {
    id: 'assistant-1',
    type: 'assistant',
    time: { created: 1 },
    agent: 'build',
    model: { id: 'model', providerID: 'provider' },
    content: [
      {
        type: 'tool',
        id: 'todo',
        name: 'todowrite',
        time: { created: 1 },
        state: {
          status: 'completed',
          input: {
            todos: [
              { content: 'First', status: 'completed' },
              { content: 'Second', status: 'in_progress' },
              { content: 'Third', status: 'pending' },
              { content: 'Dropped', status: 'cancelled' },
            ],
          },
          content: [{ type: 'text', text: 'ok' }],
        },
      },
    ],
  }
}

describe('ThreadPlanDock', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    harness.capabilities = {}
  })

  it('does not offer a request the agent has no tool to answer', () => {
    harness.capabilities = { todos: false }
    const html = render()

    expect(html).toContain('No plan yet.')
    expect(html).not.toContain('Request Plan')
    expect(render([planMessage()])).toContain('Request Update')
  })

  it('renders an open collapsible Plan section by default', () => {
    const html = render()

    expect(html).toContain('aria-label="Plan"')
    expect(html).toContain('aria-expanded="true"')
    expect(html).toContain('>Plan<')
    expect(html).toContain('No plan yet.')
    expect(html).toContain('Request Plan')
  })

  it('counts finished steps without cancelled ones and offers an update in the header', () => {
    const html = render([planMessage()])

    expect(html).toContain('1/3</span>')
    expect(html).toContain('aria-valuemax="3" aria-valuenow="1"')
    expect(html).toContain('Dropped')
    expect(html).toContain('First')
    expect(html).toContain('Second')
    expect(html).toContain('title="Request Update"')
    expect(html).not.toContain('Request Plan')
    expect(html.indexOf('Request Update')).toBeLessThan(html.indexOf('First'))
  })

  it('names the current step in a closed header', () => {
    expect(render([planMessage()]).match(/Second/g)).toHaveLength(1)

    vi.stubGlobal('window', {
      localStorage: { getItem: () => JSON.stringify({ plan: false }) },
    })
    const html = render([planMessage()])

    expect(html).toContain('>Second</span>')
    expect(html).toContain('1/3</span>')
    expect(html).not.toContain('First')
    expect(html).not.toContain('Request Update')
  })

  it('keeps the draft message and hides plan actions while drafting', () => {
    const html = render([], true)

    expect(html).toContain('Send your thread to view the plan.')
    expect(html).not.toContain('Request Plan')
  })

  it('grows with its content instead of capping height or scrolling internally', () => {
    const html = render([planMessage()])

    expect(html).not.toContain('max-h-[45%]')
    expect(html).not.toContain('max-h-')
    expect(html).not.toContain('overflow-y-auto')
    expect(html).not.toContain('scrollbar-gutter')
    expect(html).not.toContain('min-h-0')
  })
})
