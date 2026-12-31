import { useEffect, useRef, useState, type ReactElement } from 'react'
import { createPortal } from 'react-dom'
import { HoverCard, HoverCardContent } from '@clara/ui/components/hover-card'
import { Popover, PopoverAnchor, PopoverContent } from '@clara/ui/components/popover'
import { cn } from '@clara/ui/lib/utils'
import {
  SidebarThreadCardBody,
  SIDEBAR_THREAD_CARD_CLASS,
  SIDEBAR_THREAD_CARD_DOCKED,
  SIDEBAR_THREAD_CARD_FADE_STYLE,
  SIDEBAR_THREAD_CARD_HOVER_DOCKED,
  SIDEBAR_THREAD_CARD_MOBILE,
  SIDEBAR_THREAD_CARD_MOBILE_CLASS,
  type SidebarThreadCardBodyProps,
} from '@/components/layout/sidebar-thread-card'
import { useSidebarInfoCardStore } from '@/components/layout/sidebar-info-card'

// Match the quick archive reveal: the status card opens on pointer entry.
const HOVER_OPEN_DELAY = 0
const HOVER_CLOSE_DELAY = 80

export type SidebarThreadInfoProps = SidebarThreadCardBodyProps & {
  /** Whether the current input supports hover. */
  supportsHover: boolean
  /** True when the sidebar is docked at the desktop breakpoint. */
  docked: boolean
  /** Controlled open state for the tap/click popover. */
  open: boolean
  /** Requests from the popover's own dismissal (outside tap, Escape). */
  onOpenChange: (open: boolean) => void
  /**
   * The row markup, including the status button that toggles `open`. On hover
   * devices that button must also be the `HoverCardTrigger`.
   */
  children: ReactElement
}

/**
 * Hosts the sidebar thread preview for hovering or tapping the row's status
 * button. Hover anchors to that button, so the rest of the row never opens the
 * card. The controlled Popover anchors to the row and renders the same body
 * without stealing focus.
 */
export function SidebarThreadInfo({
  thread,
  harness,
  projectName,
  status,
  unread,
  waiting,
  supportsHover,
  docked,
  open,
  onOpenChange,
  children,
}: SidebarThreadInfoProps) {
  const [hoverOpen, setHoverOpen] = useState(false)
  const [hoverSuppressed, setHoverSuppressed] = useState(false)
  const infoCardStore = useSidebarInfoCardStore()
  const hoverEnabled = supportsHover && !open && !hoverSuppressed
  const hoverEnabledRef = useRef(hoverEnabled)
  hoverEnabledRef.current = hoverEnabled

  // Opening the controlled surface suppresses hover, and closing it clears any
  // stale hover state so desktop hover starts fresh on the next pointer entry.
  useEffect(() => {
    setHoverOpen(false)
  }, [open, supportsHover])

  // Only the one visible hover card watches for a keyboard-opened card. A
  // subscription is not installed on the other rows or while hovering is idle.
  useEffect(() => {
    if (!hoverOpen || !infoCardStore) return
    return infoCardStore.subscribe(() => {
      if (!infoCardStore.getSnapshot()) return
      setHoverSuppressed(true)
      setHoverOpen(false)
    })
  }, [hoverOpen, infoCardStore])

  const hoverCardOpen = hoverEnabled && hoverOpen
  const placement = docked ? SIDEBAR_THREAD_CARD_DOCKED : SIDEBAR_THREAD_CARD_MOBILE
  const hoverPlacement = docked ? SIDEBAR_THREAD_CARD_HOVER_DOCKED : SIDEBAR_THREAD_CARD_MOBILE
  const cardClass = cn(SIDEBAR_THREAD_CARD_CLASS, !docked && SIDEBAR_THREAD_CARD_MOBILE_CLASS)
  const bodyProps: SidebarThreadCardBodyProps = {
    thread,
    harness,
    projectName,
    status,
    unread,
    waiting,
  }

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <HoverCard
        open={hoverCardOpen}
        onOpenChange={(next) => {
          if (!hoverEnabledRef.current) return
          if (next) infoCardStore?.dismiss()
          else setHoverSuppressed(false)
          setHoverOpen(next)
        }}
        openDelay={HOVER_OPEN_DELAY}
        closeDelay={HOVER_CLOSE_DELAY}
      >
        <PopoverAnchor asChild>
          <div
            data-navigation-item=""
            data-navigation-info=""
            onPointerLeave={() => setHoverSuppressed(false)}
          >
            {children}
          </div>
        </PopoverAnchor>
        {supportsHover && (
          <HoverCardContent
            {...hoverPlacement}
            style={SIDEBAR_THREAD_CARD_FADE_STYLE}
            className={cardClass}
          >
            <SidebarThreadCardBody {...bodyProps} />
          </HoverCardContent>
        )}
      </HoverCard>
      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            aria-hidden="true"
            className="fixed inset-0 z-[55] touch-none"
            onClick={() => onOpenChange(false)}
            onWheel={() => onOpenChange(false)}
            onTouchMove={() => onOpenChange(false)}
          />,
          document.body
        )}
      <PopoverContent
        {...placement}
        style={SIDEBAR_THREAD_CARD_FADE_STYLE}
        className={cn('z-[60] gap-0', cardClass)}
        aria-label="Thread info"
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
      >
        <SidebarThreadCardBody {...bodyProps} />
      </PopoverContent>
    </Popover>
  )
}
