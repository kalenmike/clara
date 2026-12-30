import { Fragment, memo, useEffect, useMemo, useState } from 'react'

import type {
  ClaraModelRef,
  ClaraThreadMessageAssistant,
  ClaraThreadMessage,
  ClaraThreadMessageShell,
} from '@clara/api-contract'
import { messageOrigin, messageOriginName, readCommand } from '@clara/shared-types'
import { Alert, AlertDescription, AlertTitle } from '@clara/ui/components/alert'
import { Badge } from '@clara/ui/components/badge'
import { Button } from '@clara/ui/components/button'
import { CodeBlock as KitCodeBlock, Text } from '@clara/ui/components/typography'
import { ActivityDisclosure } from '@/components/chat/activity-disclosure'
import { GuardianDecision, GuardianRequest } from '@/components/chat/codex-guardian'
import { CommandMessage, CommandPreview } from '@/components/chat/command-message'
import { HighlightedText } from '@/components/chat/highlighted-text'
import { ImageAttachmentHover } from '@/components/chat/image-attachment-hover'
import { useFindHighlight, useFindReveal, useSegmentRanges } from '@/components/chat/find-highlight'
import { InlineMarkdown, Markdown } from '@/components/chat/markdown'
import { MarkdownSelectionProvider } from '@/components/chat/markdown-selection'
import type {
  MessageItemActions,
  MessageSpeech,
  MessageStar,
} from '@/components/chat/message-actions'
import { MessageRow } from '@/components/chat/message-row'
import { SystemRow } from '@/components/chat/system-event-row'
import { ToolCard } from '@/components/chat/tool-card'
import { useCodeTokens } from '@/components/code/use-code-tokens'
import { messageFileImageSource } from '@/features/chat/attachment-image'
import { guardianDecision, guardianRequest, isCodexGuardian } from '@/features/chat/codex-guardian'
import { transcriptSegmentIDs } from '@/features/chat/transcript-search'
import {
  assistantPreview,
  endsWithEllipsis,
  firstLinePreview,
  THINKING_VERB,
  userPreview,
  type MessagePreview,
  type VerbCount,
} from '@/features/chat/message-preview'
import { assistantHasContent, assistantHasFailed } from '@/features/chat/message-visibility'
import { TOOL_TONE_CLASSES, toolTone } from '@/features/chat/tool-tone'
import { stripAnsi } from '@/features/chat/tool-view'
import type { PendingPromptState } from '@/features/chat/pending-prompts'
import { useUndoWindow } from '@/features/chat/undo-window'
import type { Verbosity } from '@/features/chat/verbosity'
import { speechPlanForMessage } from '@/features/voice-output/message-speech'
import {
  formatTokenUsage,
  formatUsageSummary,
  summarizeSteps,
  type UsageSummary,
} from '@/features/chat/usage-summary'
import type { DisplayCost } from '@/features/cost/estimate'
import { formatCost } from '@/lib/format'
import { cn } from '@clara/ui/lib/utils'
import {
  RobotIcon,
  WarningCircleIcon,
  FileTextIcon,
  InfoIcon,
  ArrowsClockwiseIcon,
  SparkleIcon,
  TerminalIcon,
  ArrowUUpLeftIcon,
} from '@phosphor-icons/react'

/**
 * Memoized: a transcript row renders again only when its own props change, so a
 * token streaming into one reply leaves the others alone. Callers must pass
 * values that keep their identity between renders.
 */
export const MessageItem = memo(function MessageItem({
  message,
  streaming,
  verbosity,
  usageSummary,
  displayCost,
  pending,
  collapsed = false,
  actions,
  star,
  speech,
  onToggle,
  onUndo,
  undoPending = false,
  modelName,
  directory,
  revealToolID,
}: {
  message: ClaraThreadMessage
  streaming: boolean
  verbosity: Verbosity
  usageSummary?: UsageSummary
  displayCost?: DisplayCost
  /** A prompt the harness has not accepted yet. */
  pending?: PendingPromptState
  collapsed?: boolean
  actions?: MessageItemActions
  star?: MessageStar
  speech?: MessageSpeech
  onToggle?: () => void
  /** Take a just-sent prompt back. Only the newest prompt receives this. */
  onUndo?: () => void
  undoPending?: boolean
  /** Resolve a message's model reference to its catalog display name. */
  modelName?: (model: ClaraModelRef) => string
  /** The thread directory used to shorten tool paths in collapsed summaries. */
  directory?: string
  /** The tool call being revealed, so its card opens. */
  revealToolID?: string
}) {
  switch (message.type) {
    case 'user':
      return (
        <UserMessage
          message={message}
          pending={pending}
          collapsed={collapsed}
          actions={actions}
          star={star}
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
          star={star}
          speech={speech}
          onToggle={onToggle}
          modelName={modelName}
          directory={directory}
          revealToolID={revealToolID}
        />
      )
    case 'shell':
      return (
        <ShellMessage message={message} collapsed={collapsed} star={star} onToggle={onToggle} />
      )
    case 'synthetic':
      return (
        <SystemRow
          title="Announcement"
          icon={InfoIcon}
          tone="muted"
          time={message.time.created}
          star={star}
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
          star={star}
          message={`Skill ${message.name} activated`}
          detail={message.text.trim() ? <Markdown>{message.text}</Markdown> : undefined}
        />
      )
    case 'model-switched':
      return (
        <SystemRow
          title="Model"
          icon={RobotIcon}
          tone="muted"
          time={message.time.created}
          star={star}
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
          star={star}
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
          star={star}
          message={`Agent switched to ${message.agent}`}
        />
      )
    case 'system':
    case 'idle':
      return null
    default:
      return null
  }
})

interface RenderedPreview {
  content: React.ReactNode
  more: boolean
  after?: React.ReactNode
}

function renderPreview(preview: MessagePreview): RenderedPreview {
  switch (preview.kind) {
    case 'markdown':
      return {
        content: <InlineMarkdown>{preview.text}</InlineMarkdown>,
        more: preview.omitted && !endsWithEllipsis(preview.text),
        ...(preview.verbs ? { after: <ActivityVerbs verbs={preview.verbs} /> } : {}),
      }
    case 'verbs':
      return { content: <ActivityVerbs verbs={preview.verbs} />, more: false }
    case 'call':
      return {
        content: (
          <ActivityLine>
            <ToolName name={preview.name} /> {preview.detail}
          </ActivityLine>
        ),
        more: false,
      }
    case 'command':
      return {
        content: <CommandPreview name={preview.name} text={preview.text} />,
        more: preview.omitted && !endsWithEllipsis(preview.text),
      }
    case 'text':
      return {
        content: preview.text,
        more: preview.omitted && !endsWithEllipsis(preview.text),
      }
  }
}

function UserMessage({
  message,
  pending,
  collapsed,
  actions,
  star,
  onToggle,
  onUndo,
  undoPending,
}: {
  message: Extract<ClaraThreadMessage, { type: 'user' }>
  pending?: PendingPromptState
  collapsed: boolean
  actions?: MessageItemActions
  star?: MessageStar
  onToggle?: () => void
  onUndo?: () => void
  undoPending: boolean
}) {
  const origin = messageOrigin(message) ?? { kind: 'user' as const }
  const fromUser = origin.kind === 'user'
  const undoWindowOpen = useUndoWindow(message.time.created, Boolean(onUndo))
  const showUndo = Boolean(onUndo) && fromUser && undoWindowOpen
  const request = isCodexGuardian(message) ? guardianRequest(message.text) : undefined
  const command = readCommand(message)
  const preview = renderPreview(
    request ? { kind: 'text', ...firstLinePreview(request.summary) } : userPreview(message)
  )

  return (
    <MessageRow
      sender={messageOriginName(origin)}
      details={[origin.label]}
      fromUser={fromUser}
      footerAction={
        showUndo ? (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="h-5 gap-1 px-1.5 font-medium text-muted-foreground"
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
      preview={preview.content}
      previewMore={preview.more}
      previewAfter={preview.after}
      actions={actions}
      star={star}
      onToggle={onToggle}
    >
      {request ? (
        <GuardianRequest request={request} segmentID={transcriptSegmentIDs.userText(message.id)} />
      ) : command ? (
        <CommandMessage command={command} messageID={message.id} />
      ) : (
        <Markdown breaks segmentPrefix={transcriptSegmentIDs.userText(message.id)}>
          {message.text}
        </Markdown>
      )}
      {(message.files?.length ?? 0) > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {message.files?.map((file, index) => {
            const name = file.name ?? 'file'
            const image = messageFileImageSource(file)
            return (
              <ImageAttachmentHover key={index} source={image} name={name}>
                <Badge
                  variant="secondary"
                  size="micro"
                  title={image ? undefined : name}
                  className="max-w-full gap-1"
                >
                  <FileTextIcon className="size-3" />
                  <span className="min-w-0 truncate">{name}</span>
                </Badge>
              </ImageAttachmentHover>
            )
          })}
        </div>
      )}
      {message.agents?.map((agent, index) => (
        <Badge
          key={index}
          variant="secondary"
          size="micro"
          title={`@${agent.name}`}
          className="mt-2 mr-1 max-w-full"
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
  star,
  speech,
  onToggle,
  modelName,
  directory,
  revealToolID,
}: {
  message: ClaraThreadMessageAssistant
  streaming: boolean
  verbosity: Verbosity
  usageSummary?: UsageSummary
  displayCost?: DisplayCost
  collapsed: boolean
  actions?: MessageItemActions
  star?: MessageStar
  speech?: MessageSpeech
  onToggle?: () => void
  modelName?: (model: ClaraModelRef) => string
  directory?: string
  /** The tool call being revealed, so its card opens. */
  revealToolID?: string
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
  const speechPlan = useMemo(
    () => (speech?.speaking ? speechPlanForMessage(message) : null),
    [message, speech?.speaking]
  )

  // Selection needs the rendered blocks, so it ends when the message folds or
  // stops being actionable (a new run started or the thread changed).
  useEffect(() => {
    if (selecting && (collapsed || actions?.disabled)) exitSelection?.()
  }, [actions?.disabled, collapsed, exitSelection, selecting])

  const costText =
    displayCost?.status === 'unavailable'
      ? null
      : displayCost?.status === 'estimated'
        ? formatCost(displayCost.value, { estimated: true })
        : (message.cost ?? 0) > 0
          ? formatCost(message.cost)
          : null
  const ownUsage = [message.tokens ? formatTokenUsage(summarizeSteps([message])) : null, costText]
    .filter(Boolean)
    .join(' · ')
  const usage = usageSummary ? formatUsageSummary(usageSummary) : ownUsage
  const guardian = isCodexGuardian(message)
  const model = modelName?.(message.model) ?? message.model.id
  const preview = renderPreview(assistantPreview(message, verbosity, directory))

  return (
    <MessageRow
      sender={guardian ? 'Guardian review' : model}
      details={[guardian ? model : message.agent, usage]}
      timestamp={message.time.created}
      collapsed={collapsed && !assistantHasFailed(message)}
      preview={preview.content}
      previewMore={preview.more}
      previewAfter={preview.after}
      actions={actions}
      star={star}
      speech={speech}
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
            <Text as="p">
              <HighlightedText
                text={message.error.message}
                ranges={errorRanges}
                segmentID={errorSegmentID}
              />
            </Text>
            {hint && (
              <Text as="p" variant="caption" className="mt-1 opacity-80">
                <HighlightedText
                  text={hint}
                  ranges={errorHintRanges}
                  segmentID={errorHintSegmentID}
                />
              </Text>
            )}
          </AlertDescription>
        </Alert>
      )}

      {thinking && (
        <Text as="div" variant="caption" tone="muted" className="flex items-center gap-2 py-1">
          <span className="size-1.5 animate-pulse rounded-full bg-foreground/50" />
          <span>Thinking…</span>
        </Text>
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
              const decision = guardian ? guardianDecision(part.text) : undefined
              if (decision) {
                return (
                  <GuardianDecision
                    key={`text-${index}`}
                    decision={decision}
                    segmentID={transcriptSegmentIDs.assistantText(message.id, index)}
                  />
                )
              }
              return (
                <Markdown
                  key={`text-${index}`}
                  partIndex={textPartIndex(message, index)}
                  segmentPrefix={transcriptSegmentIDs.assistantText(message.id, index)}
                  speechPlan={speechPlan ?? undefined}
                  contentIndex={index}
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
                <ToolCard
                  key={`tool-${part.id}-${index}`}
                  tool={part}
                  messageID={message.id}
                  directory={directory}
                  revealed={part.id === revealToolID}
                />
              )
            }
            return null
          })}
        </div>
      </MarkdownSelectionProvider>
    </MessageRow>
  )
}

/** What a collapsed reply did, in the colors its expanded activity uses. */
function ActivityVerbs({ verbs }: { verbs: readonly VerbCount[] }) {
  return (
    <ActivityLine>
      {verbs.map(({ verb, count }, index) => (
        <Fragment key={verb}>
          {index > 0 ? ', ' : null}
          <ToolName name={verb} count={count} />
        </Fragment>
      ))}
    </ActivityLine>
  )
}

/** Tool activity in a folded row, kept quieter than the prose around it. */
function ActivityLine({ children }: { children: React.ReactNode }) {
  return (
    <Text as="span" variant="caption" className="block truncate leading-5 text-muted-foreground/60">
      {children}
    </Text>
  )
}

function ToolName({ name, count = 1 }: { name: string; count?: number }) {
  return (
    <span className={cn('opacity-80', TOOL_TONE_CLASSES[toolTone(name)])}>
      {count > 1 ? `${name} ×${count}` : name}
    </span>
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
    <ActivityDisclosure
      open={open}
      onOpenChange={setOpen}
      label={
        <>
          <span className={TOOL_TONE_CLASSES.think}>{THINKING_VERB}</span>
          <span className="text-muted-foreground/60">({text.length.toLocaleString()} chars)</span>
        </>
      }
    >
      <Markdown variant="caption" segmentPrefix={segmentPrefix}>
        {text}
      </Markdown>
    </ActivityDisclosure>
  )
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
  star,
  onToggle,
}: {
  message: ClaraThreadMessageShell
  collapsed: boolean
  star?: MessageStar
  onToggle?: () => void
}) {
  const commandSegmentID = transcriptSegmentIDs.shellCommand(message.id)
  const outputSegmentID = transcriptSegmentIDs.shellOutput(message.id)
  const commandRanges = useSegmentRanges(commandSegmentID)
  const outputRanges = useSegmentRanges(outputSegmentID)
  const commandTokens = useCodeTokens(message.command, { name: 'bash' })
  const output = stripAnsi(message.output?.output ?? '')
  const preview = firstLinePreview(message.command)

  return (
    <MessageRow
      sender="Shell"
      timestamp={message.time.created}
      collapsed={collapsed}
      preview={preview.text}
      previewMore={preview.omitted && !endsWithEllipsis(preview.text)}
      star={star}
      onToggle={onToggle}
    >
      <div className="overflow-hidden rounded-popover border bg-card">
        <Text as="div" variant="caption" className="flex items-start gap-2 border-b px-3 py-1.5">
          <TerminalIcon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
          <Text
            as="span"
            variant="inherit"
            font="mono"
            className="min-w-0 break-words whitespace-pre-wrap"
          >
            <HighlightedText
              text={message.command}
              ranges={commandRanges}
              segmentID={commandSegmentID}
              tokens={commandTokens}
            />
          </Text>
          <span className="ml-auto text-muted-foreground">{message.status}</span>
        </Text>
        {output.trim() && (
          <KitCodeBlock
            className="max-h-64 overflow-auto rounded-none border-0 bg-transparent"
            preClassName="overflow-visible whitespace-pre-wrap p-2 font-mono leading-normal"
          >
            <HighlightedText text={output} ranges={outputRanges} segmentID={outputSegmentID} />
          </KitCodeBlock>
        )}
      </div>
    </MessageRow>
  )
}
