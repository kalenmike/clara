import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ClaraRunningTool, ClaraThread, ClaraThreadMessage } from '@clara/api-contract'
import type { ChatSnapshot } from '@clara/sdk'
import { ToolCallsDock } from '@/components/layout/tool-calls-dock'

const listProps = vi.hoisted(() => ({
  current: undefined as Record<string, unknown> | undefined,
}))

vi.mock('@/components/chat/tool-call-list', () => ({
  ToolCallList: (props: Record<string, unknown>) => {
    listProps.current = props
    return <div>List content</div>
  },
}))

const events = vi.hoisted(() => ({ live: true }))
vi.mock('@clara/sdk-react', () => ({ useClaraEvents: () => events }))

const background = vi.hoisted(() => ({ work: [] as unknown[] }))
vi.mock('@/features/running/use-thread-background-work', () => ({
  useThreadBackgroundWork: () => background.work,
}))

const THREAD = { id: 'thread-1', harnessID: 'harness-1' } as ClaraThread
const STATUS: ChatSnapshot['status'] = { type: 'idle' }
const onSelectCall = vi.fn()

const MESSAGES = [
  { id: 'shell-1', type: 'shell' },
  { id: 'assistant-1', type: 'assistant', content: [{ type: 'tool' }, { type: 'text' }] },
  { id: 'user-1', type: 'user' },
] as unknown as ClaraThreadMessage[]

function render(
  accordions?: Record<string, boolean>,
  status = STATUS,
  { messages = [], hasOlder }: { messages?: ClaraThreadMessage[]; hasOlder?: boolean } = {}
) {
  if (accordions) {
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) =>
          key === 'clara.sidePanelAccordions' ? JSON.stringify(accordions) : null,
      },
    })
  }
  return renderToStaticMarkup(
    <ToolCallsDock
      thread={THREAD}
      messages={messages}
      status={status}
      hasOlder={hasOlder}
      onSelectCall={onSelectCall}
    />
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
  listProps.current = undefined
  events.live = true
  background.work = []
})

describe('ToolCallsDock', () => {
  it('renders an open Tool Calls accordion with the call list by default', () => {
    const html = render()

    expect(html).toContain('aria-label="Tool Calls"')
    expect(html).toContain('aria-expanded="true"')
    expect(html).toContain('>Tool Calls</span>')
    expect(html).toContain('List content')
    expect(listProps.current).toMatchObject({ threadID: 'thread-1', onSelect: onSelectCall })
  })

  it('shows activity in the header even when closed, and nothing when idle', () => {
    const busy = { type: 'busy' } as ChatSnapshot['status']

    expect(render({ toolCalls: false })).not.toMatch(/idle|rounded-full/)
    expect(render({ toolCalls: false }, busy)).toContain('running</span>')
    events.live = false
    expect(render({ toolCalls: false }, busy)).toContain('reconnecting</span>')
  })

  it('shows running for background work while the thread is idle', () => {
    background.work = [{ id: 'task-1', toolID: 'tool-1' }, { id: 'task-2' }] as ClaraRunningTool[]
    const retrying = { type: 'retry', attempt: 2 } as ChatSnapshot['status']

    expect(render()).toContain('running</span>')
    expect(listProps.current?.backgroundToolIDs).toEqual(new Set(['tool-1']))
    expect(render(undefined, retrying)).toContain('retrying 2</span>')
    events.live = false
    expect(render()).toContain('reconnecting</span>')
  })

  it('counts commands and tool calls, as a minimum while older messages are unloaded', () => {
    expect(render(undefined, STATUS, { messages: MESSAGES })).toContain('>2</span>')
    expect(render(undefined, STATUS, { messages: MESSAGES, hasOlder: true })).toContain(
      '>2+</span>'
    )
    expect(render()).not.toContain('tabular-nums')
  })

  it('respects a stored closed state', () => {
    const html = render({ toolCalls: false })

    expect(html).toContain('aria-label="Tool Calls"')
    expect(html).toContain('aria-expanded="false"')
    expect(html).not.toContain('List content')
  })
})
