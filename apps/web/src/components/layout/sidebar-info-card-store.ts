import type { SidebarThreadCardBodyProps } from '@/components/layout/sidebar-thread-card'

/** The one keyboard-opened info card a sidebar may show at a time. */
export type SidebarInfoCardState = {
  threadID: string
  anchor: HTMLElement
  body: SidebarThreadCardBodyProps
}

export type SidebarInfoCardStore = {
  subscribe: (listener: () => void) => () => void
  getSnapshot: () => SidebarInfoCardState | null
  open: (state: SidebarInfoCardState) => void
  /** Returns true only when an open card was closed. */
  dismiss: () => boolean
}

/**
 * Card state lives outside React so opening or closing it never rerenders the
 * sidebar or its thread rows. Only the host subscribes.
 */
export function createSidebarInfoCardStore(): SidebarInfoCardStore {
  let snapshot: SidebarInfoCardState | null = null
  const listeners = new Set<() => void>()

  const emit = () => {
    for (const listener of [...listeners]) listener()
  }

  return {
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    getSnapshot: () => snapshot,
    open: (next) => {
      snapshot = next
      emit()
    },
    dismiss: () => {
      if (!snapshot) return false
      snapshot = null
      emit()
      return true
    },
  }
}
