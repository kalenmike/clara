/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useState, type ReactNode } from 'react'
import { cn } from '@clara/ui/lib/utils'

type SlotContextValue = {
  node: HTMLDivElement | null
  setNode: (node: HTMLDivElement | null) => void
}

const MessageNavSlotContext = createContext<SlotContextValue | null>(null)
const ChatToolsSlotContext = createContext<SlotContextValue | null>(null)

/**
 * Shares the composer header's control slots with the surfaces above it. The
 * transcript portals its up/down step controls here and the session header
 * portals the thread's verbosity and collapse-all controls, so the bottom bar
 * owns the controls without lifting their state.
 */
export function ComposerHeaderSlotProvider({ children }: { children: ReactNode }) {
  const [messageNavNode, setMessageNavNode] = useState<HTMLDivElement | null>(null)
  const [chatToolsNode, setChatToolsNode] = useState<HTMLDivElement | null>(null)
  return (
    <MessageNavSlotContext.Provider value={{ node: messageNavNode, setNode: setMessageNavNode }}>
      <ChatToolsSlotContext.Provider value={{ node: chatToolsNode, setNode: setChatToolsNode }}>
        {children}
      </ChatToolsSlotContext.Provider>
    </MessageNavSlotContext.Provider>
  )
}

/** The transcript step controls, before the thread tools and pin controls. */
export function MessageNavSlot({ className }: { className?: string }) {
  const context = useContext(MessageNavSlotContext)
  return <div ref={context?.setNode} className={cn('flex items-center', className)} />
}

/** The visible thread's verbosity and collapse-all controls, before the pin. */
export function ChatToolsSlot({ className }: { className?: string }) {
  const context = useContext(ChatToolsSlotContext)
  return <div ref={context?.setNode} className={cn('flex items-center', className)} />
}

export function useMessageNavSlot() {
  return useContext(MessageNavSlotContext)
}

export function useChatToolsSlot() {
  return useContext(ChatToolsSlotContext)
}
