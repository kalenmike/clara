import { memo, useCallback, useMemo } from 'react'
import type { ClaraModelRef, ClaraThreadMessage } from '@clara/api-contract'
import { HiddenActivityRow } from '@/components/chat/hidden-activity-row'
import type { MessageItemActions, MessageStar } from '@/components/chat/message-actions'
import { MessageItem } from '@/components/chat/message-item'
import { SystemEventRow } from '@/components/chat/system-event-row'
import type { PendingPromptState } from '@/features/chat/pending-prompts'
import { starID } from '@/features/chat/starred-timeline'
import type { TimelineItem } from '@/features/chat/timeline'
import type { Verbosity } from '@/features/chat/verbosity'
import { canForwardMessage } from '@/features/threads/forward'
import { messageSpeechFor } from '@/features/voice-output/message-speech'

/**
 * What a row can ask the list to do. The list keeps one of these for its whole
 * life, so a handler changing upstream never makes a row render again.
 */
export type TimelineRowHandlers = {
  toggleMessage: (id: string) => void
  forkMessage: (message: ClaraThreadMessage) => void
  forwardMessage: (message: ClaraThreadMessage, text?: string) => void
  addSelection: (text: string) => void
  editMessage: (message: ClaraThreadMessage) => void
  undoMessage: (message: ClaraThreadMessage) => void
  toggleStar: (id: string) => void
  toggleSpeech: (message: ClaraThreadMessage) => void
  toggleSelecting: (id: string) => void
}

type TimelineRowProps = {
  entry: TimelineItem
  handlers: TimelineRowHandlers
  streaming: boolean
  verbosity: Verbosity
  pending?: PendingPromptState
  collapsed: boolean
  /** The newest prompt, when the harness can take a send back. */
  undoable: boolean
  undoPending: boolean
  modelName?: (model: ClaraModelRef) => string
  directory?: string
  /** Omitted for a row that cannot be starred. */
  starred?: boolean
  speechEnabled: boolean
  speaking: boolean
  revealToolID?: string
  /** The transcript owns this message, so it can be forked, forwarded or edited. */
  actionable: boolean
  canFork: boolean
  canEdit: boolean
  selecting: boolean
  actionsDisabled: boolean
}

/**
 * One transcript row. Every prop is a value, an unchanged timeline entry, or
 * the list's lasting handlers, so a row renders again only when what it shows
 * changes. While a reply streams, that is the row being written and no other.
 */
export const TimelineRow = memo(function TimelineRow({
  entry,
  handlers,
  streaming,
  verbosity,
  pending,
  collapsed,
  undoable,
  undoPending,
  modelName,
  directory,
  starred,
  speechEnabled,
  speaking,
  revealToolID,
  actionable,
  canFork,
  canEdit,
  selecting,
  actionsDisabled,
}: TimelineRowProps) {
  const message = entry.type === 'message' ? entry.message : undefined
  const messageID = message?.id
  const starTarget = starID(entry)

  const star = useMemo<MessageStar | undefined>(
    () =>
      starred === undefined || !starTarget
        ? undefined
        : { starred, onToggle: () => handlers.toggleStar(starTarget) },
    [handlers, starTarget, starred]
  )

  const speech = useMemo(
    () =>
      speechEnabled && message
        ? messageSpeechFor({
            message,
            available: true,
            speakingMessageID: speaking ? message.id : null,
            onToggle: handlers.toggleSpeech,
          })
        : undefined,
    [handlers, message, speaking, speechEnabled]
  )

  const actions = useMemo<MessageItemActions | undefined>(() => {
    if (!message || !actionable) return undefined
    const canForward = canForwardMessage(message)
    return {
      onFork: () => handlers.forkMessage(message),
      onForward: () => handlers.forwardMessage(message),
      onEdit: () => handlers.editMessage(message),
      onForwardSelection: (text) => handlers.forwardMessage(message, text),
      onAddSelection: handlers.addSelection,
      onSelect: () => handlers.toggleSelecting(message.id),
      canFork,
      canForward,
      canEdit,
      canSelect: message.type === 'assistant' && !collapsed && canForward,
      selecting,
      // A running thread never blocks the rail. Forking and forwarding leave
      // the source untouched, and editing already interrupts the run when
      // needed.
      disabled: actionsDisabled,
    }
  }, [actionable, actionsDisabled, canEdit, canFork, collapsed, handlers, message, selecting])

  const toggle = useCallback(() => {
    if (messageID) handlers.toggleMessage(messageID)
  }, [handlers, messageID])

  const undo = useMemo(
    () => (undoable && message ? () => handlers.undoMessage(message) : undefined),
    [handlers, message, undoable]
  )

  if (entry.type === 'hidden-activity') {
    return <HiddenActivityRow usageSummary={entry.usageSummary} />
  }
  if (entry.type === 'event') return <SystemEventRow event={entry.event} star={star} />

  return (
    <MessageItem
      message={entry.message}
      streaming={streaming}
      verbosity={verbosity}
      usageSummary={entry.usageSummary}
      displayCost={entry.displayCost}
      pending={pending}
      collapsed={collapsed}
      onUndo={undo}
      undoPending={undoPending}
      modelName={modelName}
      directory={directory}
      star={star}
      speech={speech}
      revealToolID={revealToolID}
      actions={actions}
      onToggle={toggle}
    />
  )
})
