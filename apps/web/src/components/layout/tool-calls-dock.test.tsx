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

function render(accordions?: Record<string, boolean>, status = STATUS) {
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
      messages={[] as ClaraThreadMessage[]}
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

  it('shows the run state in the header even when closed', () => {
    const busy = { type: 'busy' } as ChatSnapshot['status']

    expect(render({ toolCalls: false })).toContain('idle</span>')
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

  it('respects a stored closed state', () => {
    const html = render({ toolCalls: false })

    expect(html).toContain('aria-label="Tool Calls"')
    expect(html).toContain('aria-expanded="false"')
    expect(html).not.toContain('List content')
  })
})
