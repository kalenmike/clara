import { useEffect, useState } from 'react'

import type {
  ClaraModelRef,
  ClaraThreadMessageAssistant,
  ClaraThreadMessage,
  ClaraThreadMessageShell,
} from '@clara/api-contract'
import { Alert, AlertDescription, AlertTitle } from '@clara/ui/components/alert'
import { Badge } from '@clara/ui/components/badge'
import { Button } from '@clara/ui/components/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import { HighlightedText } from '@/components/chat/highlighted-text'
import { useFindHighlight, useFindReveal, useSegmentRanges } from '@/components/chat/find-highlight'
import { Markdown } from '@/components/chat/markdown'
import { MarkdownSelectionProvider } from '@/components/chat/markdown-selection'
import { MessageAvatar, MessageRow, type MessageItemActions } from '@/components/chat/message-row'
import { SystemRow } from '@/components/chat/system-event-row'
import { ToolCard } from '@/components/chat/tool-card'
import { isSyntheticMessage } from '@/features/chat/message-attribution'
import { transcriptSegmentIDs } from '@/features/chat/transcript-search'
import { firstLine } from '@/features/chat/message-preview'
import { assistantHasContent, assistantHasFailed } from '@/features/chat/message-visibility'
import { useUndoWindow } from '@/features/chat/undo-window'
import type { Verbosity } from '@/features/chat/verbosity'
import { formatUsageSummary, type UsageSummary } from '@/features/chat/usage-summary'
import type { DisplayCost } from '@/features/cost/estimate'
import { formatCost, formatTokens } from '@/lib/format'
import { cn } from '@clara/ui/lib/utils'
import {
  RobotIcon,
  BrainIcon,
  CaretRightIcon,
  WarningCircleIcon,
  FileTextIcon,
  InfoIcon,
  ArrowsClockwiseIcon,
  SparkleIcon,
  TerminalIcon,
  ArrowUUpLeftIcon,
} from '@phosphor-icons/react'

export function MessageItem({
  message,
  streaming,
  verbosity,
  usageSummary,
  displayCost,
  pending = false,
  collapsed = false,
  actions,
  onToggle,
  onUndo,
  undoPending = false,
  modelName,
}: {
  message: ClaraThreadMessage
  streaming: boolean
  verbosity: Verbosity
  usageSummary?: UsageSummary
  displayCost?: DisplayCost
  /** A sent prompt the agent has not written into the transcript yet. */
  pending?: boolean
  collapsed?: boolean
  actions?: MessageItemActions
  onToggle?: () => void
  /** Take a just-sent prompt back. Only the newest prompt receives this. */
  onUndo?: () => void
  undoPending?: boolean
  /** Resolve a message's model reference to its catalog display name. */
  modelName?: (model: ClaraModelRef) => string
}) {
  switch (message.type) {
    case 'user':
      return (
        <UserMessage
          message={message}
          pending={pending}
          collapsed={collapsed}
          actions={actions}
          onToggle={onToggle}
          onUndo={onUndo}
          undoPending={undoPending}
        />
      )
    case 'assistant':
      return (
        <AssistantMessage
          message={message}
          streaming={streaming}
          verbosity={verbosity}
          usageSummary={usageSummary}
          displayCost={displayCost}
          collapsed={collapsed}
          actions={actions}
          onToggle={onToggle}
          modelName={modelName}
        />
      )
    case 'shell':
      return <ShellMessage message={message} collapsed={collapsed} onToggle={onToggle} />
    case 'synthetic':
      return (
        <SystemRow
          title="Announcement"
          icon={InfoIcon}
          tone="muted"
          time={message.time.created}
          message={message.text}
        />
      )
    case 'skill':
      return (
        <SystemRow
          title="Skill"
          icon={SparkleIcon}
          tone="accent"
          time={message.time.created}
          message={`Skill ${message.name} activated`}
        />
      )
    case 'model-switched':
      return (
        <SystemRow
          title="Model"
          icon={RobotIcon}
          tone="muted"
          time={message.time.created}
          message={`Model switched to ${modelName?.(message.model) ?? message.model.id}`}
        />
      )
    case 'compaction':
      return (
        <SystemRow
          title="Compaction"
          icon={ArrowsClockwiseIcon}
          tone="muted"
          time={message.time.created}
          message={`Context compaction ${message.status}`}
          detail={message.status !== 'failed' ? message.summary : undefined}
        />
      )
    case 'agent-switched':
      return (
        <SystemRow
          title="Agent"
          icon={RobotIcon}
          tone="muted"
          time={message.time.created}
          message={`Agent switched to ${message.agent}`}
        />
      )
    case 'system':
    case 'idle':
      return null
    default:
      return null
  }
}

function UserMessage({
  message,
  pending,
  collapsed,
  actions,
  onToggle,
  onUndo,
  undoPending,
}: {
  message: Extract<ClaraThreadMessage, { type: 'user' }>
  pending: boolean
  collapsed: boolean
  actions?: MessageItemActions
  onToggle?: () => void
  onUndo?: () => void
  undoPending: boolean
}) {
  const automation = isSyntheticMessage(message)
  const undoWindowOpen = useUndoWindow(message.time.created, Boolean(onUndo))
  const showUndo = Boolean(onUndo) && !automation && undoWindowOpen

  return (
    <MessageRow
      avatar={<MessageAvatar role={automation ? 'automation' : 'user'} />}
      sender={automation ? 'Automation' : 'You'}
      senderAction={
        showUndo ? (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="h-5 gap-1 px-1.5 text-[10px] font-medium text-muted-foreground"
            onClick={onUndo}
            disabled={undoPending}
            title="Undo sending this message"
          >
            <ArrowUUpLeftIcon className="size-3" />
            Undo
          </Button>
        ) : undefined
      }
      timestamp={message.time.created}
      pending={pending}
      collapsed={collapsed}
      preview={userPreview(message)}
      actions={actions}
      onToggle={onToggle}
    >
      <Markdown breaks segmentPrefix={transcriptSegmentIDs.userText(message.id)}>
        {message.text}
      </Markdown>
      {(message.files?.length ?? 0) > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {message.files?.map((file, index) => {
            const name = file.name ?? 'file'
            return (
              <Badge
                key={index}
                variant="secondary"
                title={name}
                className="max-w-full gap-1 text-[10px]"
              >
                <FileTextIcon className="size-3" />
                <span className="min-w-0 truncate">{name}</span>
              </Badge>
            )
          })}
        </div>
      )}
      {message.agents?.map((agent, index) => (
        <Badge
          key={index}
          variant="secondary"
          title={`@${agent.name}`}
          className="mt-2 mr-1 max-w-full text-[10px]"
        >
          <span className="min-w-0 truncate">@{agent.name}</span>
        </Badge>
      ))}
    </MessageRow>
  )
}

function AssistantMessage({
  message,
  streaming,
  verbosity,
  usageSummary,
  displayCost,
  collapsed,
  actions,
  onToggle,
  modelName,
}: {
  message: ClaraThreadMessageAssistant
  streaming: boolean
  verbosity: Verbosity
  usageSummary?: UsageSummary
  displayCost?: DisplayCost
  collapsed: boolean
  actions?: MessageItemActions
  onToggle?: () => void
  modelName?: (model: ClaraModelRef) => string
}) {
  const hasContent = assistantHasContent(message, verbosity)
  const thinking = !hasContent && streaming
  const selecting = Boolean(actions?.selecting)
  const exitSelection = actions?.onSelect
  const errorSegmentID = transcriptSegmentIDs.assistantError(message.id)
  const errorHintSegmentID = transcriptSegmentIDs.assistantErrorHint(message.id)
  const errorRanges = useSegmentRanges(errorSegmentID)
  const errorHintRanges = useSegmentRanges(errorHintSegmentID)
  const hint = message.error ? errorHint(message.error.type) : null

  // Selection needs the rendered blocks, so it ends when the message folds or
  // stops being actionable (a new run started or the thread changed).
  useEffect(() => {
    if (selecting && (collapsed || actions?.disabled)) exitSelection?.()
  }, [actions?.disabled, collapsed, exitSelection, selecting])

  const costValue = displayCost ? displayCost.value : message.cost
  const costEstimated = displayCost?.estimated ?? false
  const ownUsage = [
    message.tokens
      ? `${formatTokens(message.tokens.input)} in · ${formatTokens(message.tokens.output)} out`
      : null,
    costValue ? formatCost(costValue, { estimated: costEstimated }) : null,
  ]
    .filter(Boolean)
    .join(' · ')
  const usage = usageSummary ? formatUsageSummary(usageSummary) : ownUsage

  // A visible question-only step can still be waiting for text. Keep usage
  // inline so streaming token counts do not add and remove a footer row, which
  // would jolt the scroll position.
  const inlineUsage = thinking && !verbosity.activity && !usageSummary ? usage : ''

  return (
    <MessageRow
      avatar={<MessageAvatar role="agent" />}
      sender={modelName?.(message.model) ?? message.model.id}
      senderSuffix={
        message.agent ? (
          <Badge
            variant="secondary"
            className="h-4 shrink-0 gap-1 px-1.5 text-[10px] font-normal text-muted-foreground"
            title={`Agent ${message.agent}`}
          >
            <RobotIcon className="size-3" />
            {message.agent}
          </Badge>
        ) : undefined
      }
      timestamp={message.time.created}
      meta={inlineUsage ? '' : usage}
      collapsed={collapsed && !assistantHasFailed(message)}
      preview={assistantPreview(message, verbosity)}
      actions={actions}
      onToggle={onToggle}
    >
      {message.error && (
        <Alert variant="destructive" className="mb-3">
          <WarningCircleIcon className="size-4" />
          <AlertTitle>
            {message.error.type}
            {message.error.status ? ` · HTTP ${message.error.status}` : ''}
          </AlertTitle>
          <AlertDescription>
            <p>
              <HighlightedText
                text={message.error.message}
                ranges={errorRanges}
                segmentID={errorSegmentID}
              />
            </p>
            {hint && (
              <p className="mt-1 text-xs opacity-80">
                <HighlightedText
                  text={hint}
                  ranges={errorHintRanges}
                  segmentID={errorHintSegmentID}
                />
              </p>
            )}
          </AlertDescription>
        </Alert>
      )}

      {thinking && (
        <div className="flex items-center gap-2 py-1 text-xs text-muted-foreground">
          <span className="size-1.5 animate-pulse rounded-full bg-foreground/50" />
          <span>Thinking…</span>
          {inlineUsage ? <span>{inlineUsage}</span> : null}
        </div>
      )}

      <MarkdownSelectionProvider
        active={Boolean(selecting) && !actions?.disabled}
        onExit={() => actions?.onSelect?.()}
        onForward={(text) => actions?.onForwardSelection?.(text)}
        onInsert={(text) => actions?.onAddSelection?.(text)}
      >
        <div className={cn('space-y-2', streaming && 'min-h-4')}>
          {message.content.map((part, index) => {
            if (part.type === 'text') {
              if (!part.text.trim()) return null
              return (
                <Markdown
                  key={`text-${index}`}
                  partIndex={textPartIndex(message, index)}
                  segmentPrefix={transcriptSegmentIDs.assistantText(message.id, index)}
                >
                  {part.text}
                </Markdown>
              )
            }
            if (part.type === 'reasoning') {
              if (!verbosity.activity || !part.text.trim()) return null
              return (
                <ReasoningPart
                  key={`reasoning-${index}`}
                  messageID={message.id}
                  contentIndex={index}
                  text={part.text}
                />
              )
            }
            if (part.type === 'tool') {
              if (!verbosity.activity) return null
              return (
                <ToolCard key={`tool-${part.id}-${index}`} tool={part} messageID={message.id} />
              )
            }
            return null
          })}
        </div>
      </MarkdownSelectionProvider>
    </MessageRow>
  )
}

function ReasoningPart({
  messageID,
  contentIndex,
  text,
}: {
  messageID: string
  contentIndex: number
  text: string
}) {
  const [open, setOpen] = useState(false)
  const segmentPrefix = transcriptSegmentIDs.assistantReasoning(messageID, contentIndex)
  const revealActive = useFindReveal(segmentPrefix)
  const reveal = useFindHighlight()?.reveal ?? null
  const revealMatchID = reveal?.matchID ?? null
  const revealSegmentID = reveal?.segmentID ?? null

  useEffect(() => {
    if (revealActive) setOpen(true)
  }, [revealActive, revealMatchID, revealSegmentID, segmentPrefix])

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="my-1">
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className="flex items-center gap-1.5 rounded-md px-1.5 py-1 text-[11px] text-muted-foreground transition-colors hover:text-foreground"
        >
          <CaretRightIcon className={cn('size-3 transition-transform', open && 'rotate-90')} />
          <BrainIcon className="size-3" />
          Thinking
          <span className="text-muted-foreground/60">({text.length.toLocaleString()} chars)</span>
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="ml-5 border-l pl-3 text-[11px] leading-relaxed text-muted-foreground">
          <Markdown className="text-xs" segmentPrefix={segmentPrefix}>
            {text}
          </Markdown>
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

function userPreview(message: Extract<ClaraThreadMessage, { type: 'user' }>): string {
  const text = firstLine(message.text)
  if (text) return text
  const files = message.files?.length ?? 0
  if (files > 0) return `${files} attachment${files === 1 ? '' : 's'}`
  return ''
}

function assistantPreview(message: ClaraThreadMessageAssistant, verbosity: Verbosity): string {
  let reasoning = ''
  for (const part of message.content) {
    if (part.type === 'text') {
      const text = firstLine(part.text)
      if (text) return text
    } else if (part.type === 'tool') {
      if (verbosity.activity) return part.name
    } else if (verbosity.activity && !reasoning) {
      reasoning = firstLine(part.text)
    }
  }
  if (reasoning) return reasoning
  if (message.error) return firstLine(message.error.message)
  return ''
}

/** The part index used by the inspector: text parts only, in render order. */
function textPartIndex(message: ClaraThreadMessageAssistant, index: number): number {
  let count = 0
  for (let position = 0; position < index; position += 1) {
    if (message.content[position]?.type === 'text') count += 1
  }
  return count
}

/** Plain-language next step for the provider failures the harness reports most often. */
function errorHint(type: string): string | null {
  if (type === 'provider.auth') {
    return 'Check this provider’s credentials, or switch to another model.'
  }
  if (type === 'provider.quota') {
    return 'This provider account has no available credit. Top up the account or switch models.'
  }
  return null
}

function ShellMessage({
  message,
  collapsed,
  onToggle,
}: {
  message: ClaraThreadMessageShell
  collapsed: boolean
  onToggle?: () => void
}) {
  const commandSegmentID = transcriptSegmentIDs.shellCommand(message.id)
  const outputSegmentID = transcriptSegmentIDs.shellOutput(message.id)
  const commandRanges = useSegmentRanges(commandSegmentID)
  const outputRanges = useSegmentRanges(outputSegmentID)
  const output = message.output?.output

  return (
    <MessageRow
      avatar={<MessageAvatar role="agent" />}
      sender="Shell"
      timestamp={message.time.created}
      collapsed={collapsed}
      preview={firstLine(message.command)}
      onToggle={onToggle}
    >
      <div className="overflow-hidden rounded-lg border bg-card">
        <div className="flex items-center gap-2 border-b px-3 py-1.5 text-[11px]">
          <TerminalIcon className="size-3.5 text-muted-foreground" />
          <span className="font-mono">
            <HighlightedText
              text={message.command}
              ranges={commandRanges}
              segmentID={commandSegmentID}
            />
          </span>
          <span className="ml-auto text-muted-foreground">{message.status}</span>
        </div>
        {output && (
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap p-2 font-mono text-[11px]">
            <HighlightedText text={output} ranges={outputRanges} segmentID={outputSegmentID} />
          </pre>
        )}
      </div>
    </MessageRow>
  )
}
