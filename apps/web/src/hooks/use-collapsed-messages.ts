import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ClaraThreadMessage } from '@clara/api-contract'
import { assistantHasReply } from '@/features/chat/message-visibility'

type CollapsibleMessage = Extract<ClaraThreadMessage, { type: 'user' | 'assistant' | 'shell' }>

function isCollapsibleMessage(message: ClaraThreadMessage): message is CollapsibleMessage {
  return message.type === 'user' || message.type === 'assistant' || message.type === 'shell'
}

/** Whether a message can take over as the newest expanded message. */
function canBeAnchor(message: CollapsibleMessage): boolean {
  return message.type !== 'assistant' || assistantHasReply(message)
}

/**
 * Whether every collapsible message is folded. The all-messages button shows
 * its expand action only in this state; any open message means collapse.
 */
function isAllCollapsed(
  collapsibleIDs: readonly string[],
  collapsed: ReadonlySet<string>
): boolean {
  return collapsibleIDs.length > 0 && collapsibleIDs.every((id) => collapsed.has(id))
}

/**
 * The fold state the all-messages button produces. It folds every message
 * unless they are already all folded, in which case it expands them again. Rows
 * that are not listed, such as those a filter hides, keep their state.
 */
export function toggledCollapseState(
  collapsibleIDs: readonly string[],
  collapsed: ReadonlySet<string>
): Set<string> {
  const next = new Set(collapsed)
  const expand = isAllCollapsed(collapsibleIDs, collapsed)
  for (const id of collapsibleIDs) {
    if (expand) next.delete(id)
    else next.add(id)
  }
  return next
}

/** Reveal one message without touching the fold state of any other row. */
export function expandedMessageState(
  collapsed: ReadonlySet<string>,
  id: string
): ReadonlySet<string> {
  if (!collapsed.has(id)) return collapsed
  const next = new Set(collapsed)
  next.delete(id)
  return next
}

/**
 * Keeps collapse state for the current thread in memory.
 *
 * The newest prompt or reply starts expanded and every earlier reply starts
 * collapsed. An assistant step without text yet (thinking or tool calls) does
 * not take over the anchor, so the prompt that started the run stays open until
 * the agent actually replies. When the anchor moves, the previous one collapses
 * again unless the person expanded or collapsed it explicitly.
 *
 * The all-messages button folds every message unless they are already all
 * folded; only that fully collapsed state expands them again. It acts on `shown`,
 * which a temporary filter can narrow without moving the anchor.
 */
export function useCollapsedMessages(
  threadID: string,
  messages: ClaraThreadMessage[],
  shown: ClaraThreadMessage[] = messages
) {
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set())
  const manual = useRef(new Set<string>())
  const autoExpanded = useRef<string | null>(null)
  const initialized = useRef(false)
  const currentThread = useRef<string | null>(null)

  const collapsible = useMemo(() => messages.filter(isCollapsibleMessage), [messages])
  const collapsibleIDs = useMemo(
    () => shown.filter(isCollapsibleMessage).map((message) => message.id),
    [shown]
  )
  const anchorID = useMemo(() => {
    for (let index = collapsible.length - 1; index >= 0; index -= 1) {
      const message = collapsible[index]
      if (message && canBeAnchor(message)) return message.id
    }
    return null
  }, [collapsible])

  useEffect(() => {
    if (currentThread.current !== threadID) {
      currentThread.current = threadID
      initialized.current = false
      manual.current = new Set()
      autoExpanded.current = null
      setCollapsed(new Set())
    }

    if (!anchorID) return

    if (!initialized.current) {
      initialized.current = true
      autoExpanded.current = anchorID
      setCollapsed(
        new Set(
          collapsible
            .filter((message) => message.id !== anchorID && canBeAnchor(message))
            .map((message) => message.id)
        )
      )
      return
    }

    const previous = autoExpanded.current
    if (previous === anchorID) return
    autoExpanded.current = anchorID
    setCollapsed((current) => {
      const next = new Set(current)
      if (previous && !manual.current.has(previous)) next.add(previous)
      if (!manual.current.has(anchorID)) next.delete(anchorID)
      return next
    })
  }, [anchorID, collapsible, threadID])

  const allCollapsed = isAllCollapsed(collapsibleIDs, collapsed)

  const toggleMessage = useCallback((id: string) => {
    manual.current.add(id)
    setCollapsed((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const toggleAll = useCallback(() => {
    if (collapsibleIDs.length === 0) return
    for (const id of collapsibleIDs) manual.current.add(id)
    setCollapsed((current) => toggledCollapseState(collapsibleIDs, current))
  }, [collapsibleIDs])

  /** Find treats a folded match like a manual reveal, so the anchor cannot fold it back. */
  const expandMessage = useCallback((id: string) => {
    manual.current.add(id)
    setCollapsed((current) => {
      const next = expandedMessageState(current, id)
      return next === current ? current : new Set(next)
    })
  }, [])

  return {
    collapsedIDs: collapsed,
    allCollapsed,
    canToggleAll: collapsibleIDs.length > 0,
    toggleMessage,
    toggleAll,
    expandMessage,
  }
}
