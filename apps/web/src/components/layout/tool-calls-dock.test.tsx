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

const BUSY = { type: 'busy' } as ChatSnapshot['status']

function toolMessage(...tools: [id: string, status: string][]) {
  return {
    id: 'assistant-1',
    type: 'assistant',
    content: tools.map(([id, status]) => ({ type: 'tool', id, state: { status } })),
  } as unknown as ClaraThreadMessage
}

function render(
  accordions?: Record<string, boolean>,
  status = STATUS,
  messages: ClaraThreadMessage[] = []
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

  it('counts only the calls running now, even when closed', () => {
    const messages = [
      toolMessage(['tool-1', 'completed'], ['tool-2', 'running'], ['tool-3', 'streaming']),
    ]

    expect(render({ toolCalls: false }, BUSY, messages)).toContain('2 running</span>')
  })

  it('shows idle without a number when no call runs', () => {
    const done = [toolMessage(['tool-1', 'completed'])]

    expect(render()).toContain('</span>idle</span>')
    expect(render(undefined, BUSY, done)).toContain('</span>idle</span>')
  })

  it('ignores a tool an interrupted run left open once the thread is idle', () => {
    expect(render(undefined, STATUS, [toolMessage(['tool-1', 'running'])])).toContain('idle</span>')
  })

  it('counts a command run outside a turn', () => {
    const shell = { id: 'shell-1', type: 'shell', status: 'running' } as ClaraThreadMessage

    expect(render(undefined, STATUS, [shell])).toContain('1 running</span>')
  })

  it('counts background work once while the thread is idle or busy', () => {
    background.work = [{ id: 'task-1', toolID: 'tool-1' }, { id: 'task-2' }] as ClaraRunningTool[]

    expect(render()).toContain('2 running</span>')
    expect(listProps.current?.backgroundToolIDs).toEqual(new Set(['tool-1']))
    expect(render(undefined, BUSY, [toolMessage(['tool-1', 'running'])])).toContain(
      '2 running</span>'
    )
  })

  it('shows retrying or reconnecting in place of the count', () => {
    const retrying = { type: 'retry', attempt: 2 } as ChatSnapshot['status']
    background.work = [{ id: 'task-1' }] as ClaraRunningTool[]

    expect(render(undefined, retrying)).toContain('retrying 2</span>')
    events.live = false
    expect(render()).toContain('reconnecting</span>')
    background.work = []
    expect(render(undefined, BUSY)).toContain('reconnecting</span>')
    expect(render()).toContain('idle</span>')
  })

  it('respects a stored closed state', () => {
    const html = render({ toolCalls: false })

    expect(html).toContain('aria-label="Tool Calls"')
    expect(html).toContain('aria-expanded="false"')
    expect(html).not.toContain('List content')
  })
})
