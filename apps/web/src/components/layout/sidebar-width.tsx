/* eslint-disable react-refresh/only-export-components */
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { flushSync } from 'react-dom'
import { useSidebarWidth } from '@/hooks/use-sidebar-width'

export type SidebarWidthState = ReturnType<typeof useSidebarWidth> & {
  /** Whether the desktop sidebar is expanded. Mobile uses its drawer instead. */
  open: boolean
  toggle: () => void
}

/** Header controls that swap places: one hides the sidebar, the other shows it. */
export const HIDE_SIDEBAR_ID = 'hide-sidebar-pane'
export const SHOW_SIDEBAR_ID = 'show-sidebar-pane'

/**
 * Toggling removes the control that was used, and hiding removes the pane, so
 * focus inside either must move to the control that replaces them. A pointer
 * click leaves focus alone, which keeps the logo tooltip from opening.
 */
function shouldMoveFocus(hiding: boolean): boolean {
  const active = document.activeElement
  if (!active) return false
  if (hiding && document.querySelector('[data-sidebar-pane]')?.contains(active)) return true
  return (
    active.id === (hiding ? HIDE_SIDEBAR_ID : SHOW_SIDEBAR_ID) && active.matches(':focus-visible')
  )
}

const SidebarWidthContext = createContext<SidebarWidthState | null>(null)

/**
 * Shares the live sidebar width with the header so the chat column and its
 * thread title move together while the splitter is dragged.
 */
export function SidebarWidthProvider({ children }: { children: ReactNode }) {
  const width = useSidebarWidth()
  const [open, setOpen] = useState(true)
  const openRef = useRef(open)
  openRef.current = open

  const toggle = useCallback(() => {
    const next = !openRef.current
    openRef.current = next
    const moveFocus = shouldMoveFocus(!next)
    flushSync(() => setOpen(next))
    if (moveFocus) document.getElementById(next ? HIDE_SIDEBAR_ID : SHOW_SIDEBAR_ID)?.focus()
  }, [])

  const value = useMemo(() => ({ ...width, open, toggle }), [width, open, toggle])
  return <SidebarWidthContext.Provider value={value}>{children}</SidebarWidthContext.Provider>
}

/** Optional for full-window surfaces that do not render a sidebar. */
export function useSidebarWidthState(): SidebarWidthState | null {
  return useContext(SidebarWidthContext)
}
