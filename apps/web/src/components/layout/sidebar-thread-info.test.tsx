import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraThread, ClaraVcsSummary } from '@clara/api-contract'
import type { SidebarThreadHarness } from '@/components/layout/sidebar-thread-card'
import { SidebarThreadInfo } from '@/components/layout/sidebar-thread-info'
import type { ThreadStatusKind } from '@/features/threads/thread-status'

type HostProps = {
  open?: boolean
  onOpenChange?: (open: boolean) => void
  openDelay?: number
  closeDelay?: number
  children?: ReactNode
}

type ContentProps = {
  side?: string
  align?: string
  sideOffset?: number
  alignOffset?: number
  collisionPadding?: number | Record<string, number>
  className?: string
  children?: ReactNode
  onOpenAutoFocus?: (event: { preventDefault: () => void }) => void
  onCloseAutoFocus?: (event: { preventDefault: () => void }) => void
}

type TriggerProps = {
  asChild?: boolean
  children?: ReactNode
}

const capture = vi.hoisted(() => ({
  hoverCard: [] as HostProps[],
  hoverTrigger: [] as TriggerProps[],
  hoverContent: [] as ContentProps[],
  popover: [] as HostProps[],
  popoverAnchor: [] as TriggerProps[],
  popoverContent: [] as ContentProps[],
}))

const git = vi.hoisted(() => ({
  data: undefined as ClaraVcsSummary | null | undefined,
  isPending: false,
}))

vi.mock('@clara/ui/components/hover-card', () => ({
  HoverCard: (props: HostProps) => {
    capture.hoverCard.push(props)
    return <div data-slot="hover-card">{props.children}</div>
  },
  HoverCardTrigger: (props: TriggerProps) => {
    capture.hoverTrigger.push(props)
    return <span data-slot="hover-card-trigger">{props.children}</span>
  },
  HoverCardContent: (props: ContentProps) => {
    capture.hoverContent.push(props)
    return <div data-slot="hover-card-content">{props.children}</div>
  },
}))

vi.mock('@clara/ui/components/popover', () => ({
  Popover: (props: HostProps) => {
    capture.popover.push(props)
    return <div data-slot="popover">{props.children}</div>
  },
  PopoverAnchor: (props: TriggerProps) => {
    capture.popoverAnchor.push(props)
    return <span data-slot="popover-anchor">{props.children}</span>
  },
  PopoverContent: (props: ContentProps) => {
    capture.popoverContent.push(props)
    return <div data-slot="popover-content">{props.children}</div>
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
  cost: 1.25,
  model: { providerID: 'anthropic', id: 'claude-opus-5-6' },
  location: { directory: '/work/doggyfood' },
  time: { created: 0, updated: 0 },
} as ClaraThread

type RenderOptions = {
  supportsHover?: boolean
  docked?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
  status?: ThreadStatusKind
  harness?: SidebarThreadHarness
}

function resetCapture() {
  capture.hoverCard.length = 0
  capture.hoverTrigger.length = 0
  capture.hoverContent.length = 0
  capture.popover.length = 0
  capture.popoverAnchor.length = 0
  capture.popoverContent.length = 0
}

function renderInfo({
  supportsHover = true,
  docked = true,
  open = false,
  onOpenChange = vi.fn(),
  status = 'idle',
  harness = { label: 'Claude Code', kind: 'claude', host: 'goose' },
}: RenderOptions = {}) {
  resetCapture()
  const html = renderToStaticMarkup(
    <SidebarThreadInfo
      thread={THREAD}
      harness={harness}
      projectName="clara"
      status={status}
      unread={false}
      waiting={false}
      supportsHover={supportsHover}
      docked={docked}
      open={open}
      onOpenChange={onOpenChange}
    >
      <div className="group/thread">
        <button type="button" aria-label="Thread status" aria-expanded={open}>
          Status
        </button>
      </div>
    </SidebarThreadInfo>
  )
  return { html, onOpenChange }
}

beforeEach(() => {
  git.data = undefined
  git.isPending = false
})

describe('SidebarThreadInfo', () => {
  it('renders the same thread body in both hosts around the row anchor', () => {
    const { html } = renderInfo({ status: 'review' })

    expect(html).toContain('aria-label="Thread status"')
    expect(html).toContain('Status')
    expect(html).toContain('data-navigation-info=""')
    expect(html).toContain('data-navigation-item=""')
    expect(capture.hoverTrigger).toHaveLength(1)
    expect(capture.popoverAnchor).toHaveLength(1)
    expect(capture.hoverContent).toHaveLength(1)
    expect(capture.popoverContent).toHaveLength(1)

    const hoverBody = capture.hoverContent[0]?.children as {
      type?: unknown
      props?: unknown
    }
    const popoverBody = capture.popoverContent[0]?.children as {
      type?: unknown
      props?: unknown
    }
    expect(hoverBody.type).toBe(popoverBody.type)
    expect(hoverBody.props).toEqual(popoverBody.props)
    expect(html).toContain('Thread Complete')
    expect(html.match(/title="clara"/g)).toHaveLength(2)
    expect(html).toContain('Claude Code')
  })

  it('keeps the desktop hover delays while the controlled surface is closed', () => {
    renderInfo({ open: false })

    expect(capture.hoverCard[0]?.open).toBe(false)
    expect(capture.hoverCard[0]?.openDelay).toBe(350)
    expect(capture.hoverCard[0]?.closeDelay).toBe(80)
    expect(capture.popover[0]?.open).toBe(false)
  })

  it('keeps the hover card closed while the controlled popover is open', () => {
    const onOpenChange = vi.fn()
    renderInfo({ open: true, onOpenChange })

    expect(capture.popover[0]?.open).toBe(true)
    expect(capture.hoverCard[0]?.open).toBe(false)
    expect(capture.popover[0]?.onOpenChange).toBe(onOpenChange)
  })

  it('leaves touch layouts without a hover trigger or hover card', () => {
    renderInfo({ supportsHover: false })

    expect(capture.hoverTrigger).toHaveLength(0)
    expect(capture.hoverContent).toHaveLength(0)
    expect(capture.popoverAnchor).toHaveLength(1)
    expect(capture.popoverContent).toHaveLength(1)
  })
})

describe('SidebarThreadInfo placement', () => {
  it('uses the desktop overlay placement when docked', () => {
    renderInfo({ docked: true, open: true })

    for (const content of [capture.hoverContent[0], capture.popoverContent[0]]) {
      expect(content?.side).toBe('right')
      expect(content?.align).toBe('start')
      expect(content?.sideOffset).toBe(-22)
      expect(content?.alignOffset).toBe(-4)
      expect(content?.collisionPadding).toEqual({ bottom: 8 })
      expect(content?.className).toContain('w-80')
      expect(content?.className).not.toContain('max-w-[calc(100vw-1rem)]')
    }
    expect(capture.hoverContent[0]?.className).not.toContain('z-[60]')
    expect(capture.popoverContent[0]?.className).toContain('z-[60]')
  })

  it('keeps drawer placement inside the viewport above the mobile sheet', () => {
    renderInfo({ docked: false, open: true })

    for (const content of [capture.hoverContent[0], capture.popoverContent[0]]) {
      expect(content?.side).toBe('bottom')
      expect(content?.align).toBe('center')
      expect(content?.sideOffset).toBe(8)
      expect(content?.alignOffset).toBe(0)
      expect(content?.collisionPadding).toBe(8)
      expect(content?.className).toContain('max-w-[calc(100vw-1rem)]')
      expect(content?.className).toContain('z-[60]')
    }
  })

  it('prevents the popover from taking focus on open or close', () => {
    renderInfo({ open: true })
    const content = capture.popoverContent[0]

    const openEvent = { preventDefault: vi.fn() }
    content?.onOpenAutoFocus?.(openEvent)
    expect(openEvent.preventDefault).toHaveBeenCalledTimes(1)

    const closeEvent = { preventDefault: vi.fn() }
    content?.onCloseAutoFocus?.(closeEvent)
    expect(closeEvent.preventDefault).toHaveBeenCalledTimes(1)
  })
})
