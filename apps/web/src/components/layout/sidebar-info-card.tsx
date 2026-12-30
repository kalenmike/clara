/* eslint-disable react-refresh/only-export-components */
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { Popover, PopoverAnchor, PopoverContent } from '@clara/ui/components/popover'
import { cn } from '@clara/ui/lib/utils'
import {
  SidebarThreadCardBody,
  SIDEBAR_THREAD_CARD_CLASS,
  SIDEBAR_THREAD_CARD_DOCKED,
  SIDEBAR_THREAD_CARD_FADE_STYLE,
  SIDEBAR_THREAD_CARD_MOBILE,
  SIDEBAR_THREAD_CARD_MOBILE_CLASS,
} from '@/components/layout/sidebar-thread-card'
import type { SidebarInfoCardStore } from '@/components/layout/sidebar-info-card-store'

const SidebarInfoCardStoreContext = createContext<SidebarInfoCardStore | null>(null)

export function SidebarInfoCardStoreProvider({
  store,
  children,
}: {
  store: SidebarInfoCardStore
  children: ReactNode
}) {
  return (
    <SidebarInfoCardStoreContext.Provider value={store}>
      {children}
    </SidebarInfoCardStoreContext.Provider>
  )
}

export function useSidebarInfoCardStore(): SidebarInfoCardStore | null {
  return useContext(SidebarInfoCardStoreContext)
}

/**
 * One persistent keyboard-opened info card per sidebar instance. The store
 * keeps opening isolated from the sidebar and row list; only this host
 * subscribes and renders the shared card body next to the focused row.
 */
export function SidebarInfoCardHost({
  store,
  docked,
}: {
  store: SidebarInfoCardStore
  docked: boolean
}) {
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  const metadata = useId()
  const cardID = `sidebar-thread-info-${metadata}`
  const anchorRef = useRef<HTMLElement | null>(null)
  anchorRef.current = state?.anchor ?? null

  // Keep assistive technology pointed at the nonfocusable card while open, and
  // dismiss if focus or a pointer lands on anything outside the row or card.
  useEffect(() => {
    if (!state) return
    const anchor = state.anchor
    if (!anchor.isConnected) {
      store.dismiss()
      return
    }

    const described = describeFocusedRow(anchor, cardID)
    const restoreDescribed = described?.set ?? (() => undefined)

    const isInside = (target: EventTarget | null) => {
      if (!(target instanceof Node)) return false
      if (anchor.contains(target)) return true
      return document.getElementById(cardID)?.contains(target) ?? false
    }
    const handleFocusIn = (event: FocusEvent) => {
      if (!isInside(event.target)) store.dismiss()
    }
    const handlePointerDown = (event: PointerEvent) => {
      if (!isInside(event.target)) store.dismiss()
    }

    document.addEventListener('focusin', handleFocusIn)
    document.addEventListener('pointerdown', handlePointerDown, true)
    return () => {
      document.removeEventListener('focusin', handleFocusIn)
      document.removeEventListener('pointerdown', handlePointerDown, true)
      restoreDescribed()
    }
  }, [cardID, state, store])

  if (!state) return null

  const placement = docked ? SIDEBAR_THREAD_CARD_DOCKED : SIDEBAR_THREAD_CARD_MOBILE
  const cardClass = cn(SIDEBAR_THREAD_CARD_CLASS, !docked && SIDEBAR_THREAD_CARD_MOBILE_CLASS)

  return (
    <Popover
      open
      modal={false}
      onOpenChange={(open) => {
        if (!open) store.dismiss()
      }}
    >
      <PopoverAnchor virtualRef={anchorRef} />
      <PopoverContent
        {...placement}
        id={cardID}
        role="tooltip"
        aria-label="Thread info"
        data-sidebar-keyboard-info=""
        style={SIDEBAR_THREAD_CARD_FADE_STYLE}
        className={cn('z-[60] gap-0', cardClass)}
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onPointerDownOutside={(event) => event.preventDefault()}
        onFocusOutside={(event) => event.preventDefault()}
        onInteractOutside={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => event.preventDefault()}
      >
        <SidebarThreadCardBody {...state.body} />
      </PopoverContent>
    </Popover>
  )
}

function describeFocusedRow(anchor: HTMLElement, cardID: string): { set: () => void } | null {
  const active = document.activeElement
  const target =
    active instanceof HTMLElement && anchor.contains(active)
      ? active
      : anchor.querySelector<HTMLElement>('[data-sidebar-thread-id]')
  if (!target) return null

  const previous = target.getAttribute('aria-describedby')
  const next = previous ? `${previous} ${cardID}` : cardID
  target.setAttribute('aria-describedby', next)
  return {
    set: () => {
      if (previous) target.setAttribute('aria-describedby', previous)
      else target.removeAttribute('aria-describedby')
    },
  }
}
