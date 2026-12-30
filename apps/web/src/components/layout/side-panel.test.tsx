import type { ComponentProps, ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraThread, ClaraThreadMessage } from '@clara/api-contract'
import type { ChatSnapshot } from '@clara/sdk'
import { SidePanel } from '@/components/layout/side-panel'
import { TooltipProvider } from '@clara/ui/components/tooltip'

const gitProps = vi.hoisted(() => ({
  current: undefined as Record<string, unknown> | undefined,
}))
const toolCallsProps = vi.hoisted(() => ({
  current: undefined as Record<string, unknown> | undefined,
}))

const header = vi.hoisted(() => ({ panelTabsNode: null as string | null }))
const activityWork = vi.hoisted(() => ({
  background: [] as string[],
  subagents: [] as string[],
}))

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

vi.mock('@/features/running/use-thread-background-work', () => ({
  useThreadBackgroundWork: () => activityWork.background,
}))

vi.mock('@/features/threads/use-subagent-threads', () => ({
  useRunningSubagentThreads: () => activityWork.subagents,
}))

vi.mock('@/components/layout/side-panel-width', () => ({
  useSidePanelWidthState: () => ({
    width: 320,
    dragging: false,
    handleProps: {},
  }),
}))

vi.mock('@/components/layout/artifacts-panel', () => ({
  ArtifactsPanel: () => <section aria-label="Artifacts">Artifacts content</section>,
}))

vi.mock('@/components/layout/cases-panel', () => ({
  CasesPanel: () => <section aria-label="Cases for this thread">Cases content</section>,
}))

vi.mock('@/components/layout/links-panel', () => ({
  LinksPanel: () => <section aria-label="Links">Links content</section>,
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

function panelProps(
  overrides: Partial<ComponentProps<typeof SidePanel>> = {}
): ComponentProps<typeof SidePanel> {
  return {
    thread: THREAD,
    snapshot: SNAPSHOT,
    messages: [] as ClaraThreadMessage[],
    directory: '/work/repo',
    spaceID: 'space-1',
    draft: false,
    working: false,
    tab: 'info',
    onTabChange: vi.fn(),
    onOpenFile: vi.fn(),
    onOpenArtifact: vi.fn(),
    onAddToMessage: vi.fn(),
    onFork: vi.fn(),
    forkPending: false,
    onDeleted: vi.fn(),
    onSelectToolCall,
    ...overrides,
  }
}

function render(
  tab: 'info' | 'related' | 'activity' | 'files' = 'info',
  props: { resizable?: boolean; onClose?: () => void } = {}
) {
  return renderToStaticMarkup(
    <TooltipProvider>
      <SidePanel {...panelProps({ tab, ...props })} />
    </TooltipProvider>
  )
}

describe('SidePanel', () => {
  beforeEach(() => {
    header.panelTabsNode = null
    activityWork.background = []
    activityWork.subagents = []
    gitProps.current = undefined
    toolCallsProps.current = undefined
  })

  it('keys the panel body by thread so another thread replaces it', () => {
    const first = SidePanel(panelProps())
    const second = SidePanel(
      panelProps({ thread: { ...THREAD, id: 'thread-2', title: 'Another thread' } })
    )

    expect(first.key).toBe('thread-1')
    expect(second.key).toBe('thread-2')
  })

  it('leaves the Activity icon still without background tasks or sub-agents', () => {
    const html = render('info')
    const activity =
      html.match(/<button[^>]*aria-label="Activity"[^>]*>[\s\S]*?<\/button>/)?.[0] ?? ''

    expect(activity).toContain('aria-selected="false"')
    expect(activity).not.toContain('clara-work-pulse')
  })

  it.each([
    ['background task', ['task-1'], [], 'info', false],
    ['sub-agent', [], ['child-1'], 'activity', true],
  ] as const)(
    'pulses the Activity icon for a running %s while %s is open',
    (_, background, subagents, tab, selected) => {
      activityWork.background = [...background]
      activityWork.subagents = [...subagents]
      const html = render(tab)
      const activity =
        html.match(
          /<button[^>]*aria-label="Activity, tasks running"[^>]*>[\s\S]*?<\/button>/
        )?.[0] ?? ''
      const iconClass = activity.match(/<svg[^>]*class="([^"]*)"/)?.[1] ?? ''

      expect(activity).toContain(`aria-selected="${selected}"`)
      expect(iconClass).toContain('clara-work-pulse')
      expect(iconClass).not.toMatch(/\b(?:text|bg)-/)
    }
  )

  it('passes the Activity pulse signal into header-portaled tabs', () => {
    header.panelTabsNode = 'panel-tabs'
    activityWork.background = ['task-1']
    const html = render('info')
    const portal = html.match(/data-portal="panel-tabs">(.*?)<\/section>/)?.[1] ?? ''

    expect(portal).toContain('aria-label="Activity, tasks running"')
    expect(portal).toContain('clara-work-pulse')
  })

  it('shows Info, Related, Activity, and Files tabs in that order', () => {
    const html = render('info')
    const labels = [...html.matchAll(/aria-label="(Info|Related|Activity|Files)"/g)].map(
      (match) => match[1]
    )

    expect(labels).toEqual(['Info', 'Related', 'Activity', 'Files'])
    expect(html.match(/role="tab"/g)).toHaveLength(4)
    expect(html).not.toContain('Cases')
    expect(html).not.toContain('Notes content')
    expect(html).not.toContain('Links content')
    expect(html).not.toContain('Files content')
  })

  it.each([
    ['info', 'Thread info content'],
    ['related', 'Notes content'],
    ['activity', 'Plan content'],
    ['files', 'Files content'],
  ] as const)('pins the thread actions below the %s tab', (tab, content) => {
    const html = render(tab)

    // After the tab's closing tag, so the actions sit outside its scroll area.
    expect(html).toMatch(new RegExp(`${content}.*</div></div><section aria-label="Thread actions"`))
  })

  it('marks the open tab as selected', () => {
    const html = render('files')

    expect(html.match(/aria-selected="true"/g)).toHaveLength(1)
    expect(html).toMatch(
      /<button[^>]*(aria-selected="true"[^>]*aria-label="Files"|aria-label="Files"[^>]*aria-selected="true")/
    )
  })

  it('moves the docked tabs into the app header row', () => {
    header.panelTabsNode = 'panel-tabs'
    const html = render('info')
    const portal = html.match(/data-portal="panel-tabs">(.*?)<\/section>/)?.[1] ?? ''

    expect(portal).toContain('aria-label="Related"')
    expect(portal).not.toContain('aria-label="Notes"')
    expect(html.match(/role="tablist"/g)).toHaveLength(1)
    expect(html).not.toContain('h-12 shrink-0')
  })

  it('keeps the sheet tabs beside its close button', () => {
    header.panelTabsNode = 'panel-tabs'
    const html = render('info', { resizable: false, onClose: vi.fn() })

    expect(html).not.toContain('data-portal')
    expect(html).toMatch(/role="tablist".*Close panel.*Thread info content/)
  })

  it('makes the panel a navigation region with a marked native tab rail and separator', () => {
    const html = render('files')
    const aside = html.match(/<aside[^>]*>/)?.[0] ?? ''
    const separator = html.match(/<div[^>]*role="separator"[^>]*>/)?.[0] ?? ''
    const tablist = html.match(/<div[^>]*role="tablist"[^>]*>/)?.[0] ?? ''

    expect(aside).toContain('data-navigation-region=""')
    expect(aside).toContain('tabindex="-1"')
    expect(separator).toContain('data-navigation-native=""')
    expect(tablist).toContain('data-navigation-native=""')
  })

  it.each(['info', 'related', 'activity', 'files'] as const)(
    'marks the active %s scroll surface for region navigation',
    (tab) => {
      const html = render(tab)
      const scroller = html.match(/<div[^>]*data-navigation-scroll=""[^>]*>/)?.[0] ?? ''

      expect(html.match(/data-navigation-scroll=""/g)).toHaveLength(1)
      expect(scroller).toContain('data-state="active"')
      expect(scroller).toContain('overflow-y-auto')
    }
  )

  it('keeps the sheet inside the region without a resize separator', () => {
    header.panelTabsNode = 'panel-tabs'
    const html = render('info', { resizable: false, onClose: vi.fn() })

    expect(html.match(/<aside[^>]*>/)?.[0] ?? '').toContain('data-navigation-region=""')
    expect(html).not.toContain('role="separator"')
    expect(html.match(/<div[^>]*role="tablist"[^>]*>/)?.[0] ?? '').toContain(
      'data-navigation-native=""'
    )
  })

  it('keeps the panel tab rail content-sized and left-aligned', () => {
    const html = render('info')
    const tablist = html.match(/<div[^>]*role="tablist"[^>]*class="([^"]*)"/)?.[1] ?? ''

    expect(tablist).toContain('justify-start')
    expect(tablist).not.toContain('flex-1')
  })

  it('passes only the thread directory and harness to the Git dock', () => {
    render('files')

    expect(gitProps.current).toMatchObject({ directory: '/work/repo', harnessID: 'harness-1' })
    expect(gitProps.current).not.toHaveProperty('commitWindow')
  })

  it('passes the thread and snapshot details to the Tool Calls dock', () => {
    render('activity')

    expect(toolCallsProps.current).toMatchObject({
      thread: THREAD,
      status: { type: 'idle' },
      onSelectCall: onSelectToolCall,
    })
  })

  it('orders the Info sections from Thread info down to Usage', () => {
    const html = render('info')
    const order = ['Thread info content', 'Usage content']
    const positions = order.map((text) => html.indexOf(text))
    expect(positions.every((position) => position >= 0)).toBe(true)
    expect(positions).toEqual([...positions].sort((left, right) => left - right))
    expect(html).not.toContain('Sub-agents content')
  })

  it('shows Git above the file tree on Files', () => {
    const html = render('files')

    expect(html).toMatch(/Git content.*Files content/)
    expect(html).not.toContain('Artifacts content')
    expect(html).not.toContain('Links content')
    expect(html).not.toContain('Thread info content')
    expect(html).not.toContain('Usage content')
    expect(html).not.toContain('Tool Calls content')
    expect(html).not.toContain('Sub-agents content')
    expect(html).not.toContain('Plan content')
    expect(html).not.toContain('Notes content')
  })

  it('stacks Artifacts, Links, Cases, and Notes on Related', () => {
    const html = render('related')

    expect(html).toMatch(/Artifacts content.*Links content.*Cases content.*Notes content/)
    expect(html).toContain('data-thread="thread-1"')
    expect(html).not.toContain('Thread info content')
    expect(html).not.toContain('Files content')
    expect(html).not.toContain('Git content')
    expect(html).not.toContain('Tool Calls content')
    expect(html).not.toContain('Sub-agents content')
    expect(html).not.toContain('Plan content')
  })

  it('stacks Tool Calls, Sub-agents, and Plan on Activity', () => {
    const html = render('activity')

    expect(html).toMatch(/Tool Calls content.*Sub-agents content.*Plan content/)
    expect(html).not.toContain('Thread info content')
    expect(html).not.toContain('Files content')
    expect(html).not.toContain('Git content')
    expect(html).not.toContain('Artifacts content')
    expect(html).not.toContain('Links content')
    expect(html).not.toContain('Cases content')
    expect(html).not.toContain('Notes content')
  })
})
