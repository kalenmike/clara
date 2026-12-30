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
import { useSidebarWidth } from '@/hooks/use-sidebar-width'

export type SidebarWidthState = ReturnType<typeof useSidebarWidth> & {
  /** Whether the desktop sidebar is expanded. Mobile uses its drawer instead. */
  open: boolean
  toggle: () => void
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
    if (!next) {
      const pane = document.querySelector('[data-sidebar-pane]')
      if (pane?.contains(document.activeElement)) {
        document.getElementById('toggle-sidebar-pane')?.focus()
      }
    }
    setOpen(next)
  }, [])

  const value = useMemo(() => ({ ...width, open, toggle }), [width, open, toggle])
  return <SidebarWidthContext.Provider value={value}>{children}</SidebarWidthContext.Provider>
}

/** Optional for full-window surfaces that do not render a sidebar. */
export function useSidebarWidthState(): SidebarWidthState | null {
  return useContext(SidebarWidthContext)
}
