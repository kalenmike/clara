/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useState, type ReactNode } from 'react'
import { cn } from '@clara/ui/lib/utils'

type MessageNavSlotContextValue = {
  node: HTMLDivElement | null
  setNode: (node: HTMLDivElement | null) => void
}

const MessageNavSlotContext = createContext<MessageNavSlotContextValue | null>(null)

/**
 * Shares the composer header's message-navigation slot with the transcript.
 * The message list portals its up/down step controls here so the header owns
 * the control bar without lifting the scroll and double-press state.
 */
export function MessageNavSlotProvider({ children }: { children: ReactNode }) {
  const [node, setNode] = useState<HTMLDivElement | null>(null)
  return (
    <MessageNavSlotContext.Provider value={{ node, setNode }}>
      {children}
    </MessageNavSlotContext.Provider>
  )
}

/** The mount point in the composer header, before the pin or collapse control. */
export function MessageNavSlot({ className }: { className?: string }) {
  const context = useContext(MessageNavSlotContext)
  return <div ref={context?.setNode} className={cn('flex items-center', className)} />
}

export function useMessageNavSlot() {
  return useContext(MessageNavSlotContext)
}
