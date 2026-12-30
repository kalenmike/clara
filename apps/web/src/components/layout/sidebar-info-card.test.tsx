import type { ReactNode, RefObject } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { ClaraThread, ClaraVcsSummary } from '@clara/api-contract'
import { SidebarInfoCardHost } from '@/components/layout/sidebar-info-card'
import { createSidebarInfoCardStore } from '@/components/layout/sidebar-info-card-store'

type HostProps = {
  open?: boolean
  modal?: boolean
  onOpenChange?: (open: boolean) => void
  children?: ReactNode
}

type ContentProps = {
  id?: string
  role?: string
  side?: string
  align?: string
  sideOffset?: number
  alignOffset?: number
  collisionPadding?: number | Record<string, number>
  className?: string
  style?: Record<string, unknown>
  children?: ReactNode
  onOpenAutoFocus?: (event: { preventDefault: () => void }) => void
  onCloseAutoFocus?: (event: { preventDefault: () => void }) => void
  onPointerDownOutside?: (event: { preventDefault: () => void }) => void
  onFocusOutside?: (event: { preventDefault: () => void }) => void
  onInteractOutside?: (event: { preventDefault: () => void }) => void
  onEscapeKeyDown?: (event: { preventDefault: () => void }) => void
}

const capture = vi.hoisted(() => ({
  popover: [] as HostProps[],
  anchors: [] as { virtualRef?: RefObject<unknown> }[],
  content: [] as ContentProps[],
}))

const git = vi.hoisted(() => ({
  data: undefined as ClaraVcsSummary | null | undefined,
  isPending: false,
}))

vi.mock('@clara/ui/components/popover', () => ({
  Popover: (props: HostProps) => {
    capture.popover.push(props)
    return <div data-slot="popover">{props.children}</div>
  },
  PopoverAnchor: (props: { virtualRef?: RefObject<unknown> }) => {
    capture.anchors.push(props)
    return null
  },
  PopoverContent: (props: ContentProps) => {
    capture.content.push(props)
    return (
      <div
        id={props.id}
        role={props.role}
        data-sidebar-keyboard-info=""
        data-slot="popover-content"
      >
        {props.children}
      </div>
    )
  },
}))

vi.mock('@/features/catalog/use-catalog', () => ({
  useModels: () => ({ data: [] }),
  useProviders: () => ({ data: [{ id: 'anthropic', name: 'Anthropic' }] }),
}))

vi.mock('@/features/git/use-git', () => ({
  useVcsSummary: () => git,
}))

const THREAD = {
  id: 'thread-1',
  title: 'Fix login redirect',
  harnessID: 'harness-1',
  model: { providerID: 'anthropic', id: 'claude-opus-5-6' },
  location: { directory: '/work/dogfood' },
  time: { created: 0, updated: 0 },
} as ClaraThread

function resetCapture() {
  capture.popover.length = 0
  capture.anchors.length = 0
  capture.content.length = 0
}

function seededStore() {
  const store = createSidebarInfoCardStore()
  store.open({
    threadID: THREAD.id,
    anchor: {} as HTMLElement,
    body: {
      thread: THREAD,
      harness: { label: 'Claude Code', kind: 'claude', host: 'goose' },
      projectName: 'clara',
      status: 'review',
      unread: true,
    },
  })
  return store
}

describe('SidebarInfoCardHost', () => {
  it('renders nothing while no row has requested a keyboard card', () => {
    resetCapture()
    const html = renderToStaticMarkup(
      <SidebarInfoCardHost store={createSidebarInfoCardStore()} docked />
    )

    expect(html).toBe('')
    expect(capture.popover).toHaveLength(0)
  })

  it('renders the shared body as a nonfocusable tooltip anchored to the row', () => {
    resetCapture()
    const html = renderToStaticMarkup(<SidebarInfoCardHost store={seededStore()} docked />)

    expect(capture.popover[0]?.open).toBe(true)
    expect(capture.popover[0]?.modal).toBe(false)
    expect(capture.anchors[0]?.virtualRef?.current).toBeDefined()
    expect(html).toContain('role="tooltip"')
    expect(html).toContain('Thread Complete')
    expect(html).toContain('clara')
    expect(html).toContain('Claude Code')
  })

  it('uses the desktop placement and prevents focus or pointer layering', () => {
    resetCapture()
    renderToStaticMarkup(<SidebarInfoCardHost store={seededStore()} docked />)
    const content = capture.content[0]

    expect(content?.side).toBe('right')
    expect(content?.align).toBe('start')
    expect(content?.sideOffset).toBe(-22)
    expect(content?.alignOffset).toBe(-4)
    expect(content?.collisionPadding).toEqual({ bottom: 8 })
    expect(content?.className).toContain('w-80')
    expect(content?.className).toContain('z-[60]')

    const focusEvent = { preventDefault: vi.fn() }
    content?.onOpenAutoFocus?.(focusEvent)
    content?.onCloseAutoFocus?.(focusEvent)
    content?.onFocusOutside?.(focusEvent)
    content?.onPointerDownOutside?.(focusEvent)
    expect(focusEvent.preventDefault).toHaveBeenCalledTimes(4)
  })

  it('uses drawer placement inside the viewport on narrow screens', () => {
    resetCapture()
    renderToStaticMarkup(<SidebarInfoCardHost store={seededStore()} docked={false} />)
    const content = capture.content[0]

    expect(content?.side).toBe('bottom')
    expect(content?.align).toBe('center')
    expect(content?.sideOffset).toBe(8)
    expect(content?.collisionPadding).toBe(8)
    expect(content?.className).toContain('max-w-[calc(100vw-1rem)]')
  })

  it('dismisses when Radix requests close', () => {
    resetCapture()
    const store = seededStore()
    renderToStaticMarkup(<SidebarInfoCardHost store={store} docked />)
    capture.popover[0]?.onOpenChange?.(false)

    expect(store.getSnapshot()).toBeNull()
  })
})
