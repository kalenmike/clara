/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from 'react'
import { useSidePanelWidth } from '@/hooks/use-side-panel-width'

export type SidePanelWidthState = ReturnType<typeof useSidePanelWidth> & {
  /** True while the thread page docks the panel beside the transcript. */
  docked: boolean
  setDocked: (docked: boolean) => void
}

const SidePanelWidthContext = createContext<SidePanelWidthState | null>(null)

/**
 * Shares the live right-panel width and docked state with the header so its
 * edge follows the panel while it is resized and the thread's more menu stays
 * inside the thread column.
 */
export function SidePanelWidthProvider({ children }: { children: ReactNode }) {
  const width = useSidePanelWidth()
  const [docked, setDocked] = useState(false)
  return (
    <SidePanelWidthContext.Provider value={{ ...width, docked, setDocked }}>
      {children}
    </SidePanelWidthContext.Provider>
  )
}

/** Optional for full-window surfaces that do not render the right panel. */
export function useSidePanelWidthState(): SidePanelWidthState | null {
  return useContext(SidePanelWidthContext)
}

/** Reports whether the current route docks the right panel beside the thread. */
export function useReportDockedSidePanel(docked: boolean) {
  const setDocked = useContext(SidePanelWidthContext)?.setDocked
  useLayoutEffect(() => {
    setDocked?.(docked)
    return () => setDocked?.(false)
  }, [docked, setDocked])
}
