import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraThread, ClaraThreadMessage } from '@clara/api-contract'
import type { ChatSnapshot } from '@clara/sdk'
import { SidePanel } from '@/components/layout/side-panel'

const gitProps = vi.hoisted(() => ({
  current: undefined as Record<string, unknown> | undefined,
}))

vi.mock('@/components/layout/side-panel-width', () => ({
  useSidePanelWidthState: () => ({
    width: 320,
    dragging: false,
    handleProps: {},
  }),
}))

vi.mock('@/components/chat/pair-terminal', () => ({
  PairTerminal: () => <div>Terminal content</div>,
}))

vi.mock('@/components/layout/files-panel', () => ({
  FilesPanel: () => <div>Files content</div>,
}))

vi.mock('@/components/layout/thread-info-dock', () => ({
  ThreadInfoDock: () => <section aria-label="Thread info">Thread info content</section>,
}))

vi.mock('@/components/layout/thread-git-section', () => ({
  ThreadGitSection: (props: Record<string, unknown>) => {
    gitProps.current = props
    return <section aria-label="Git">Git content</section>
  },
}))

vi.mock('@/components/layout/subagent-dock', () => ({
  SubagentDock: () => <section aria-label="Sub-agents">Sub-agents content</section>,
}))

vi.mock('@/components/layout/thread-plan-dock', () => ({
  ThreadPlanDock: () => <section aria-label="Plan">Plan content</section>,
}))

const THREAD = {
  id: 'thread-1',
  harnessID: 'harness-1',
  location: { directory: '/work/repo' },
  time: { created: 1 },
} as ClaraThread

const SNAPSHOT: ChatSnapshot = {
  messages: [],
  sent: [],
  status: { type: 'idle' },
  cost: 0,
  revision: 0,
  historyRevision: 0,
  hasOlder: false,
}

function render(tab: 'files' | 'terminal' = 'files') {
  return renderToStaticMarkup(
    <SidePanel
      thread={THREAD}
      snapshot={SNAPSHOT}
      messages={[] as ClaraThreadMessage[]}
      directory="/work/repo"
      spaceID="space-1"
      draft={false}
      tab={tab}
      onTabChange={vi.fn()}
      onOpenFile={vi.fn()}
    />
  )
}

describe('SidePanel', () => {
  beforeEach(() => {
    gitProps.current = undefined
  })

  it('keeps only the Files and Terminal tabs', () => {
    const html = render()

    expect(html).toContain('>Files</button>')
    expect(html).toContain('>Terminal</button>')
    expect(html).not.toContain('>Info</button>')
    expect(html).toContain('Files content')
  })

  it('passes only the thread directory and harness to the Git dock', () => {
    render()

    expect(gitProps.current).toMatchObject({ directory: '/work/repo', harnessID: 'harness-1' })
    expect(gitProps.current).not.toHaveProperty('commitWindow')
  })

  it('pins Thread info, Git, Sub-agents, and Plan below the tab content, in order', () => {
    const html = render()
    const order = [
      'Files content',
      'aria-label="Thread info"',
      'aria-label="Git"',
      'aria-label="Sub-agents"',
      'aria-label="Plan"',
    ]
    const positions = order.map((text) => html.indexOf(text))
    expect(positions.every((position) => position >= 0)).toBe(true)
    expect(positions).toEqual([...positions].sort((left, right) => left - right))
  })

  it('shows the terminal tab content when selected', () => {
    const html = render('terminal')

    expect(html).toContain('Terminal content')
    expect(html).not.toContain('Files content')
  })
})
