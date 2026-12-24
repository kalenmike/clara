import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraThread, ClaraThreadMessage } from '@clara/api-contract'
import type { ChatSnapshot } from '@clara/sdk'
import { SidePanel } from '@/components/layout/side-panel'

const gitProps = vi.hoisted(() => ({
  current: undefined as Record<string, unknown> | undefined,
}))
const toolCallsProps = vi.hoisted(() => ({
  current: undefined as Record<string, unknown> | undefined,
}))

const header = vi.hoisted(() => ({ panelTabsNode: null as string | null }))

vi.mock('react-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-dom')>()
  return {
    ...actual,
    createPortal: (children: ReactNode, container: unknown) => (
      <section data-portal={String(container)}>{children}</section>
    ),
  }
})

vi.mock('@/components/layout/app-header-slot', () => ({
  useAppHeaderSlot: () => header,
}))

vi.mock('@/components/layout/side-panel-width', () => ({
  useSidePanelWidthState: () => ({
    width: 320,
    dragging: false,
    handleProps: {},
  }),
}))

vi.mock('@/components/layout/files-panel', () => ({
  FilesPanel: () => <div>Files content</div>,
}))

vi.mock('@/components/layout/notes-panel', () => ({
  NotesPanel: (props: Record<string, unknown>) => (
    <div data-thread={String(props.threadID)}>Notes content</div>
  ),
}))

vi.mock('@/components/layout/thread-actions-bar', () => ({
  ThreadActionsBar: () => <section aria-label="Thread actions">Thread actions content</section>,
}))

vi.mock('@/components/layout/thread-info-dock', () => ({
  ThreadInfoDock: () => <section aria-label="Thread info">Thread info content</section>,
}))

vi.mock('@/components/layout/plan-usage-dock', () => ({
  PlanUsageDock: () => <section aria-label="Usage">Usage content</section>,
}))

vi.mock('@/components/layout/thread-git-section', () => ({
  ThreadGitSection: (props: Record<string, unknown>) => {
    gitProps.current = props
    return <section aria-label="Git">Git content</section>
  },
}))

vi.mock('@/components/layout/tool-calls-dock', () => ({
  ToolCallsDock: (props: Record<string, unknown>) => {
    toolCallsProps.current = props
    return <section aria-label="Tool Calls">Tool Calls content</section>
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
  title: 'Fix the sidebar',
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

const onSelectToolCall = vi.fn()

function render(
  tab: 'info' | 'files' | 'notes' = 'info',
  props: { resizable?: boolean; onClose?: () => void } = {}
) {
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
      onFork={vi.fn()}
      forkPending={false}
      onDeleted={vi.fn()}
      onSelectToolCall={onSelectToolCall}
      {...props}
    />
  )
}

describe('SidePanel', () => {
  beforeEach(() => {
    header.panelTabsNode = null
    gitProps.current = undefined
    toolCallsProps.current = undefined
  })

  it('shows only the Info, Files, and Notes tabs', () => {
    const html = render('info')

    expect(html).toContain('>Info</button>')
    expect(html).toContain('>Files</button>')
    expect(html).toContain('>Notes</button>')
    expect(html).not.toContain('>Terminal</button>')
    expect(html).not.toContain('>Git</button>')
    expect(html).not.toContain('Files content')
    expect(html).not.toContain('Notes content')
  })

  it('puts the thread actions first on Info only', () => {
    const html = render('info')

    expect(html.indexOf('Thread actions content')).toBeGreaterThan(-1)
    expect(html.indexOf('Thread actions content')).toBeLessThan(html.indexOf('Thread info content'))
    expect(render('files')).not.toContain('Thread actions content')
  })

  it('moves the docked tabs into the app header row', () => {
    header.panelTabsNode = 'panel-tabs'
    const html = render('info')
    const portal = html.match(/data-portal="panel-tabs">(.*?)<\/section>/)?.[1] ?? ''

    expect(portal).toContain('>Notes</button>')
    expect(html.match(/role="tablist"/g)).toHaveLength(1)
    expect(html).not.toContain('border-b p-2')
  })

  it('keeps the sheet tabs beside its close button', () => {
    header.panelTabsNode = 'panel-tabs'
    const html = render('info', { resizable: false, onClose: vi.fn() })

    expect(html).not.toContain('data-portal')
    expect(html).toMatch(/role="tablist".*Close panel.*Thread info content/)
  })

  it('passes only the thread directory and harness to the Git dock', () => {
    render('info')

    expect(gitProps.current).toMatchObject({ directory: '/work/repo', harnessID: 'harness-1' })
    expect(gitProps.current).not.toHaveProperty('commitWindow')
  })

  it('passes the thread and snapshot details to the Tool Calls dock', () => {
    render('info')

    expect(toolCallsProps.current).toMatchObject({
      thread: THREAD,
      status: { type: 'idle' },
      onSelectCall: onSelectToolCall,
    })
  })

  it('pins Thread info, Usage, Git, and Tool Calls above Sub-agents and Plan on Info', () => {
    const html = render('info')
    const order = [
      'Thread info content',
      'Usage content',
      'Git content',
      'Tool Calls content',
      'Sub-agents content',
      'Plan content',
    ]
    const positions = order.map((text) => html.indexOf(text))
    expect(positions.every((position) => position >= 0)).toBe(true)
    expect(positions).toEqual([...positions].sort((left, right) => left - right))
  })

  it('hides the top accordions on Files while keeping the bottom docks pinned', () => {
    const html = render('files')

    expect(html).toContain('Files content')
    expect(html).not.toContain('Thread info content')
    expect(html).not.toContain('Usage content')
    expect(html).not.toContain('Git content')
    expect(html).not.toContain('Tool Calls content')
    expect(html.indexOf('Sub-agents content')).toBeGreaterThanOrEqual(0)
    expect(html.indexOf('Sub-agents content')).toBeLessThan(html.indexOf('Plan content'))
  })

  it('passes the thread ID to Notes and keeps the bottom docks pinned', () => {
    const html = render('notes')

    expect(html).toContain('Notes content')
    expect(html).toContain('data-thread="thread-1"')
    expect(html).not.toContain('Thread info content')
    expect(html).not.toContain('Files content')
    expect(html.indexOf('Sub-agents content')).toBeGreaterThanOrEqual(0)
    expect(html.indexOf('Sub-agents content')).toBeLessThan(html.indexOf('Plan content'))
  })
})
