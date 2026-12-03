/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useState, type ReactNode } from 'react'
import { cn } from '@clara/ui/lib/utils'

type AppHeaderSlotContextValue = {
  node: HTMLDivElement | null
  setNode: (node: HTMLDivElement | null) => void
}

const AppHeaderSlotContext = createContext<AppHeaderSlotContextValue | null>(null)

/**
 * Shares the app header's content slot with the screen below it. Chat portals
 * the session title and its controls here so every surface keeps one header.
 */
export function AppHeaderSlotProvider({ children }: { children: ReactNode }) {
  const [node, setNode] = useState<HTMLDivElement | null>(null)
  return (
    <AppHeaderSlotContext.Provider value={{ node, setNode }}>
      {children}
    </AppHeaderSlotContext.Provider>
  )
}

/** The mount point beside the header logo. Empty on surfaces without content. */
export function AppHeaderSlot({ className }: { className?: string }) {
  const context = useContext(AppHeaderSlotContext)
  return (
    <div
      ref={context?.setNode}
      className={cn('flex min-w-0 flex-1 items-center', className)}
    />
  )
}

export function useAppHeaderSlot() {
  return useContext(AppHeaderSlotContext)
}
