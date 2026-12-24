import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { ClaraThread } from '@clara/api-contract'
import { ChatHeader } from '@/components/chat/chat-header'
import type { VerbosityLevel } from '@/features/chat/verbosity'

type CheckboxItemProps = {
  onCheckedChange?: (checked: boolean) => void
  onSelect?: (event: { preventDefault: () => void }) => void
}

const state = vi.hoisted(() => ({
  desktop: true,
  docked: true,
  panelActionsNode: 'panel' as string | null,
  checkboxItems: [] as CheckboxItemProps[],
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
  useAppHeaderSlot: () => ({
    node: 'header',
    actionsNode: 'mobile',
    panelActionsNode: state.panelActionsNode,
  }),
}))

vi.mock('@/components/layout/side-panel-width', () => ({
  useSidePanelWidthState: () => ({ docked: state.docked }),
}))

vi.mock('@/hooks/use-media-query', () => ({
  useMediaQuery: () => state.desktop,
}))

vi.mock('@/features/chat/use-chat', () => ({
  useCompactThread: () => ({ mutate: vi.fn(), isPending: false }),
}))

vi.mock('@/features/chat/composer-header-slot', () => ({
  useChatToolsSlot: () => ({ node: 'tools' }),
}))

vi.mock('@/features/cases/use-cases', () => ({
  useCasesEnabled: () => false,
}))

vi.mock('@/features/threads/use-threads', () => ({
  useDeleteThread: () => ({ mutate: vi.fn() }),
  useReopenThread: () => ({ mutate: vi.fn(), isPending: false }),
  useRenameThread: () => ({ mutate: vi.fn(), isPending: false }),
  useSnoozeThread: () => ({ mutate: vi.fn(), isPending: false }),
}))

vi.mock('@/features/threads/use-archive-threads', () => ({
  useArchiveThreads: () => ({ mutate: vi.fn() }),
}))

vi.mock('@/features/spaces/use-spaces', () => ({
  useSpace: () => ({ space: null, isLoading: false }),
}))

vi.mock('@/components/threads/delete-thread-dialog', () => ({
  DeleteThreadDialog: () => null,
}))

vi.mock('@/components/chat/move-thread-dialog', () => ({
  MoveThreadDialog: () => null,
}))

vi.mock('@/components/chat/thread-parent-link', () => ({
  ThreadParentLink: () => null,
}))

vi.mock('@/components/chat/thread-run-control', () => ({
  ThreadRunControl: ({ active }: { active: boolean }) =>
    active ? <button>Stop run</button> : <span role="img" aria-label="Thread idle" />,
}))

vi.mock('@clara/ui/components/tooltip', () => ({
  Tooltip: ({ children }: { children: ReactNode }) => children,
  TooltipTrigger: ({ children }: { children: ReactNode }) => children,
  TooltipContent: () => null,
}))

vi.mock('@clara/ui/components/dropdown-menu', () => {
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>
  const DropdownMenuCheckboxItem = ({
    children,
    onCheckedChange,
    onSelect,
  }: CheckboxItemProps & { children?: ReactNode }) => {
    state.checkboxItems.push({ onCheckedChange, onSelect })
    return <>{children}</>
  }
  return {
    DropdownMenu: Pass,
    DropdownMenuTrigger: Pass,
    DropdownMenuContent: Pass,
    DropdownMenuCheckboxItem,
    DropdownMenuItem: Pass,
    DropdownMenuLabel: Pass,
    DropdownMenuSeparator: () => null,
  }
})

const thread = {
  id: 'thread-1',
  title: 'Fix the build',
  harnessID: 'harness-1',
  projectID: 'project-1',
  harnessProjectID: 'harness-project-1',
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 2 },
  location: { directory: '/work/app' },
} satisfies ClaraThread

function render(
  activeThread: ClaraThread | undefined = undefined,
  onSetVerbosity: (level: VerbosityLevel, enabled: boolean) => void = vi.fn(),
  active = false
) {
  return renderToStaticMarkup(
    <ChatHeader
      thread={activeThread}
      spaceID="space-1"
      active={active}
      infoOpen={state.docked}
      onToggleInfo={vi.fn()}
      onFork={vi.fn()}
      forkPending={false}
      onFind={vi.fn()}
      canFind
      onDeleted={vi.fn()}
      allCollapsed={false}
      canToggleAll
      onToggleAll={vi.fn()}
      verbosity={{ activity: false, debug: false }}
      onSetVerbosity={onSetVerbosity}
    />
  )
}

function portal(html: string, name: string) {
  const match = html.match(new RegExp(`data-portal="${name}">(.*?)</section>`))
  return match?.[1] ?? ''
}

describe('ChatHeader', () => {
  it('keeps the ellipsis in the thread column and portals the panel toggle to the panel header', () => {
    state.desktop = true
    state.docked = true
    state.panelActionsNode = 'panel'
    const html = render()

    expect(portal(html, 'header')).toContain('More actions')
    expect(portal(html, 'header')).not.toContain('Toggle side panel')
    expect(portal(html, 'panel')).toContain('Toggle side panel')
    expect(portal(html, 'panel')).not.toContain('More actions')
  })

  it('keeps both controls in the thread header when the right panel is closed', () => {
    state.desktop = true
    state.docked = false
    state.panelActionsNode = 'panel'
    const html = render()

    expect(portal(html, 'header')).toContain('More actions')
    expect(portal(html, 'header')).toContain('Toggle side panel')
    expect(portal(html, 'panel')).toBe('')
  })

  it('holds the title and ellipsis in the transcript column, with the panel toggle outside', () => {
    state.desktop = true
    state.docked = false
    state.panelActionsNode = 'panel'
    const header = portal(render(thread), 'header')
    const [column = '', gutter = ''] = header
      .slice(header.indexOf('max-w-3xl'))
      .split('justify-end')

    expect(column).toContain('Fix the build')
    expect(column).toContain('More actions')
    expect(column).not.toContain('Toggle side panel')
    expect(gutter).toContain('Toggle side panel')
  })

  it.each([true, false])('puts Stop right after the title (desktop: %s)', (desktop) => {
    state.desktop = desktop
    state.docked = true
    state.panelActionsNode = 'panel'
    const header = portal(render(thread, vi.fn(), true), 'header')
    const column = header.slice(header.indexOf('max-w-3xl'))

    expect(column.indexOf('Stop run')).toBeGreaterThan(column.indexOf('Fix the build'))
    if (desktop) expect(column.indexOf('Stop run')).toBeLessThan(column.indexOf('More actions'))
  })

  it('keeps the idle mark in the control slot after the title', () => {
    state.desktop = true
    state.docked = true
    state.panelActionsNode = 'panel'
    const html = portal(render(thread), 'header')

    expect(html).toContain('aria-label="Thread idle"')
    expect(html.indexOf('Thread idle')).toBeGreaterThan(html.indexOf('Fix the build'))
    expect(html.indexOf('Thread idle')).toBeLessThan(html.indexOf('More actions'))
  })

  it('keeps the mobile header actions together', () => {
    state.desktop = false
    state.docked = true
    state.panelActionsNode = 'panel'
    const html = render()

    expect(portal(html, 'mobile')).toContain('More actions')
    expect(portal(html, 'mobile')).toContain('Toggle side panel')
    expect(portal(html, 'panel')).toBe('')
  })

  it('offers Move location… in the thread actions menu', () => {
    state.desktop = true
    state.docked = true
    state.panelActionsNode = 'panel'
    const html = render(thread)

    expect(portal(html, 'header')).toContain('Move location…')
  })

  it('does not offer Move location… without a thread', () => {
    state.desktop = true
    state.docked = true
    state.panelActionsNode = 'panel'
    const html = render()

    expect(portal(html, 'header')).not.toContain('Move location…')
  })

  it('closes the verbosity menu after toggling a level', () => {
    state.desktop = true
    state.docked = true
    state.panelActionsNode = 'panel'
    state.checkboxItems = []
    const onSetVerbosity = vi.fn()
    render(undefined, onSetVerbosity)

    expect(state.checkboxItems).toHaveLength(2)
    const [activity] = state.checkboxItems
    expect(activity).toBeDefined()
    const event = { preventDefault: vi.fn() }
    activity?.onSelect?.(event)
    expect(event.preventDefault).not.toHaveBeenCalled()
    activity?.onCheckedChange?.(true)
    expect(onSetVerbosity).toHaveBeenCalledWith('activity' satisfies VerbosityLevel, true)
  })
})
