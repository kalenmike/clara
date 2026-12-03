/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, type ReactNode } from 'react'
import { useSidebarWidth } from '@/hooks/use-sidebar-width'

export type SidebarWidthState = ReturnType<typeof useSidebarWidth>

const SidebarWidthContext = createContext<SidebarWidthState | null>(null)

/**
 * Shares the live sidebar width with the header so the chat column and its
 * session title move together while the splitter is dragged.
 */
export function SidebarWidthProvider({ children }: { children: ReactNode }) {
  const value = useSidebarWidth()
  return <SidebarWidthContext.Provider value={value}>{children}</SidebarWidthContext.Provider>
}

/** Optional for full-window surfaces that do not render a sidebar. */
export function useSidebarWidthState(): SidebarWidthState | null {
  return useContext(SidebarWidthContext)
}
