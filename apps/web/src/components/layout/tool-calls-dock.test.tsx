import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ClaraThreadMessage } from '@clara/api-contract'
import type { ChatSnapshot } from '@clara/sdk'
import { ToolCallsDock } from '@/components/layout/tool-calls-dock'

const pairProps = vi.hoisted(() => ({
  current: undefined as Record<string, unknown> | undefined,
}))

vi.mock('@/components/chat/pair-terminal', () => ({
  PairTerminal: (props: Record<string, unknown>) => {
    pairProps.current = props
    return <div>Terminal content</div>
  },
}))

const STATUS: ChatSnapshot['status'] = { type: 'idle' }

function render(accordions?: Record<string, boolean>) {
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
      threadID="thread-1"
      title="Fix the sidebar"
      directory="/work/repo"
      messages={[] as ClaraThreadMessage[]}
      status={STATUS}
    />
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
  pairProps.current = undefined
})

describe('ToolCallsDock', () => {
  it('renders an open Tool Calls accordion with the pair terminal by default', () => {
    const html = render()

    expect(html).toContain('aria-label="Tool Calls"')
    expect(html).toContain('aria-expanded="true"')
    expect(html).toContain('>Tool Calls</span>')
    expect(html).toContain('Terminal content')
    expect(pairProps.current).toMatchObject({
      threadID: 'thread-1',
      title: 'Fix the sidebar',
      directory: '/work/repo',
      status: STATUS,
    })
  })

  it('respects a stored closed state', () => {
    const html = render({ toolCalls: false })

    expect(html).toContain('aria-label="Tool Calls"')
    expect(html).toContain('aria-expanded="false"')
    expect(html).not.toContain('Terminal content')
  })
})
