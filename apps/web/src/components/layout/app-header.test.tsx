import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AppHeader } from '@/components/layout/app-header'
import { rememberChatRoute, resetActiveThreads } from '@/features/spaces/active-thread'

const state = vi.hoisted(() => ({
  sidebar: { width: 240, open: true, toggle: () => {} } as {
    width: number
    open: boolean
    toggle: () => void
  } | null,
  desktop: true,
  sidePanel: { width: 320, docked: false } as { width: number; docked: boolean } | null,
}))

vi.mock('@/components/layout/sidebar-width', () => ({
  HIDE_SIDEBAR_ID: 'hide-sidebar-pane',
  SHOW_SIDEBAR_ID: 'show-sidebar-pane',
  useSidebarWidthState: () => state.sidebar,
}))

vi.mock('@/hooks/use-media-query', () => ({
  useMediaQuery: () => state.desktop,
}))

vi.mock('@/components/layout/side-panel-width', () => ({
  useSidePanelWidthState: () => state.sidePanel,
}))

vi.mock('@/components/layout/connection-health', () => ({
  ConnectionHealth: () => null,
}))

vi.mock('@/components/master-control/master-control-dialog', () => ({
  MasterControlDialog: () => null,
}))

vi.mock('@clara/ui/components/tooltip', () => ({
  Tooltip: ({ children }: { children: ReactNode }) => children,
  TooltipTrigger: ({ children }: { children: ReactNode }) => children,
  TooltipContent: () => null,
}))

function render(pathname: string, onOpenNav?: () => void) {
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[pathname]}>
      <AppHeader onOpenNav={onOpenNav} />
    </MemoryRouter>
  )
}

afterEach(() => {
  resetActiveThreads()
  state.sidebar = { width: 240, open: true, toggle: () => {} }
  state.desktop = true
})

describe('AppHeader', () => {
  it('aligns the header divider with a docked right panel on a thread', () => {
    state.sidePanel = { width: 320, docked: true }
    const html = render('/s/space-1/t/thread-1')

    expect(html).toContain('data-region="side-panel-header"')
    expect(html).toContain('--sidebar-width:15rem')
    expect(html).toContain('--side-panel-width:20rem')
    expect(html).toContain('md:border-l')
    expect(html).toContain('md:pr-4')
  })

  it('puts the panel tabs slot before the toggle slot in the panel column', () => {
    state.sidePanel = { width: 320, docked: true }
    const html = render('/s/space-1/t/thread-1')
    const column = html.slice(html.indexOf('data-region="side-panel-header"'))

    expect(column).toMatch(/data-region="side-panel-tabs"[^>]*><\/div><div class="[^"]*shrink-0/)
  })

  it('keeps the header flush without the divider when the right panel is closed', () => {
    state.sidePanel = { width: 320, docked: false }
    const html = render('/s/space-1/t/thread-1')

    expect(html).not.toContain('data-region="side-panel-header"')
    expect(html).not.toContain('data-region="side-panel-tabs"')
    expect(html).not.toContain('--side-panel-width')
  })

  it('tracks the right panel width while it is resized', () => {
    state.sidePanel = { width: 480, docked: true }
    const html = render('/s/space-1/t/thread-1')

    expect(html).toContain('--side-panel-width:30rem')
  })

  it('leaves Master Control to the sidebar on every screen', () => {
    for (const pathname of ['/s/space-1/t/thread-1', '/settings']) {
      const html = render(pathname)
      expect(html).not.toContain('aria-keyshortcuts="Control+P Meta+P"')
      expect(html).not.toContain('Open Master Control')
    }
  })

  it('omits the divider outside thread routes', () => {
    state.sidePanel = { width: 320, docked: true }
    const html = render('/settings')

    expect(html).not.toContain('data-region="side-panel-header"')
  })

  it('sends the Clara home link to the remembered thread from a full-window surface', () => {
    rememberChatRoute('/s/space-1/t/thread-1')
    const html = render('/settings')

    expect(html).toContain('href="/s/space-1/t/thread-1"')
  })

  it('keeps the Clara home link on the current chat route', () => {
    const html = render('/s/space-1/t/thread-1')

    expect(html).toContain('href="/s/space-1/t/thread-1"')
  })

  it('swaps the sidebar toggle for the logo and releases its column when collapsed', () => {
    state.sidebar = { width: 240, open: false, toggle: () => {} }
    const closed = render('/s/space-1/t/thread-1')

    expect(closed).toContain('aria-controls="app-sidebar-pane"')
    expect(closed).toContain('aria-expanded="false"')
    expect(closed).toContain('Show sidebar')
    expect(closed).not.toContain('--sidebar-width')
    expect(closed).toContain('id="show-sidebar-pane"')
    expect(closed).not.toContain('id="hide-sidebar-pane"')
    expect(closed).not.toContain('data-direction')
    expect(closed).not.toContain('Clara home')

    state.sidebar = { width: 240, open: true, toggle: () => {} }
    const open = render('/s/space-1/t/thread-1')
    expect(open).toContain('aria-expanded="true"')
    expect(open).toContain('Hide sidebar')
    expect(open).toContain('--sidebar-width:15rem')
    expect(open).toContain('data-direction="left"')
    expect(open).toContain('ml-auto')
    expect(open).toContain('Clara home')
    expect(open).not.toContain('id="show-sidebar-pane"')
  })

  it('keeps the logo a chat link on phones and outside the chat view', () => {
    state.sidebar = { width: 240, open: false, toggle: () => {} }
    state.desktop = false
    expect(render('/s/space-1')).toContain('Clara home')

    state.desktop = true
    state.sidebar = null
    const settings = render('/settings')
    expect(settings).toContain('Clara home')
    expect(settings).not.toContain('Show sidebar')
  })
})
