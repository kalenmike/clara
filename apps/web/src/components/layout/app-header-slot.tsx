/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useState, type ReactNode } from 'react'
import { cn } from '@clara/ui/lib/utils'

type AppHeaderSlotContextValue = {
  node: HTMLDivElement | null
  setNode: (node: HTMLDivElement | null) => void
  actionsNode: HTMLDivElement | null
  setActionsNode: (node: HTMLDivElement | null) => void
  panelTabsNode: HTMLDivElement | null
  setPanelTabsNode: (node: HTMLDivElement | null) => void
  panelActionsNode: HTMLDivElement | null
  setPanelActionsNode: (node: HTMLDivElement | null) => void
}

const AppHeaderSlotContext = createContext<AppHeaderSlotContextValue | null>(null)

/**
 * Shares the app header's content slots with the screen below it. Chat portals
 * the thread title into the content slot and its compact actions into the
 * right-hand slot so every surface keeps one header.
 */
export function AppHeaderSlotProvider({ children }: { children: ReactNode }) {
  const [node, setNode] = useState<HTMLDivElement | null>(null)
  const [actionsNode, setActionsNode] = useState<HTMLDivElement | null>(null)
  const [panelTabsNode, setPanelTabsNode] = useState<HTMLDivElement | null>(null)
  const [panelActionsNode, setPanelActionsNode] = useState<HTMLDivElement | null>(null)
  return (
    <AppHeaderSlotContext.Provider
      value={{
        node,
        setNode,
        actionsNode,
        setActionsNode,
        panelTabsNode,
        setPanelTabsNode,
        panelActionsNode,
        setPanelActionsNode,
      }}
    >
      {children}
    </AppHeaderSlotContext.Provider>
  )
}

/** The mount point beside the header logo. Empty on surfaces without content. */
export function AppHeaderSlot({ className }: { className?: string }) {
  const context = useContext(AppHeaderSlotContext)
  return (
    <div ref={context?.setNode} className={cn('flex min-w-0 flex-1 items-center', className)} />
  )
}

/** Mobile-only actions at the far right of the header. */
export function AppHeaderActionsSlot({ className }: { className?: string }) {
  const context = useContext(AppHeaderSlotContext)
  return <div ref={context?.setActionsNode} className={cn('flex items-center', className)} />
}

/** The docked right panel's tabs, in the same row as its toggle. */
export function AppHeaderPanelTabsSlot({ className }: { className?: string }) {
  const context = useContext(AppHeaderSlotContext)
  return (
    <div
      ref={context?.setPanelTabsNode}
      data-region="side-panel-tabs"
      className={cn('flex min-w-0 flex-1 items-center self-stretch', className)}
    />
  )
}

/** Right-panel controls at the far right of a docked thread header. */
export function AppHeaderPanelActionsSlot({ className }: { className?: string }) {
  const context = useContext(AppHeaderSlotContext)
  return <div ref={context?.setPanelActionsNode} className={cn('flex items-center', className)} />
}

export function useAppHeaderSlot() {
  return useContext(AppHeaderSlotContext)
}
