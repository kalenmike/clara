import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { ChatHeader } from '@/components/chat/chat-header'

const state = vi.hoisted(() => ({
  desktop: true,
  docked: true,
  panelActionsNode: 'panel' as string | null,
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
  useChatToolsSlot: () => ({ node: null }),
}))

vi.mock('@/features/cases/use-cases', () => ({
  useCasesEnabled: () => false,
}))

vi.mock('@/features/threads/use-threads', () => ({
  useArchiveThread: () => ({ mutate: vi.fn() }),
  useDeleteThread: () => ({ mutate: vi.fn() }),
  useReopenThread: () => ({ mutate: vi.fn(), isPending: false }),
  useRenameThread: () => ({ mutate: vi.fn(), isPending: false }),
  useSnoozeThread: () => ({ mutate: vi.fn(), isPending: false }),
}))

vi.mock('@/components/threads/delete-thread-dialog', () => ({
  DeleteThreadDialog: () => null,
}))

vi.mock('@/components/chat/thread-parent-link', () => ({
  ThreadParentLink: () => null,
}))

vi.mock('@clara/ui/components/tooltip', () => ({
  Tooltip: ({ children }: { children: ReactNode }) => children,
  TooltipTrigger: ({ children }: { children: ReactNode }) => children,
  TooltipContent: () => null,
}))

vi.mock('@clara/ui/components/dropdown-menu', () => {
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>
  return {
    DropdownMenu: Pass,
    DropdownMenuTrigger: Pass,
    DropdownMenuContent: Pass,
    DropdownMenuCheckboxItem: Pass,
    DropdownMenuItem: Pass,
    DropdownMenuLabel: Pass,
    DropdownMenuSeparator: () => null,
  }
})

function render() {
  return renderToStaticMarkup(
    <ChatHeader
      thread={undefined}
      spaceID="space-1"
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
      onSetVerbosity={vi.fn()}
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

  it('keeps the mobile header actions together', () => {
    state.desktop = false
    state.docked = true
    state.panelActionsNode = 'panel'
    const html = render()

    expect(portal(html, 'mobile')).toContain('More actions')
    expect(portal(html, 'mobile')).toContain('Toggle side panel')
    expect(portal(html, 'panel')).toBe('')
  })
})
