import { Fragment, useState } from 'react'
import { Button } from '@clara/ui/components/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import { Tooltip, TooltipContent, TooltipTrigger } from '@clara/ui/components/tooltip'
import { Text } from '@clara/ui/components/typography'
import {
  MessageActionLayer,
  MessageActionMenu,
  MessageRail,
  StarStateIcon,
  type MessageItemActions,
  type MessageSpeech,
  type MessageStar,
} from '@/components/chat/message-actions'
import { canOpenMessageActions } from '@/components/chat/message-tap'
import type { PendingPromptState } from '@/features/chat/pending-prompts'
import { useIsTouchDevice } from '@/hooks/use-is-touch-device'
import { formatCompactAge, formatFullDateTime, formatRelativeTime } from '@/lib/format'
import { cn } from '@clara/ui/lib/utils'
import { CaretRightIcon } from '@phosphor-icons/react'

/**
 * The transcript chrome shared by messages and system rows: the content, or a
 * one-line preview while folded, above a muted line naming the sender, its
 * details, and the time. Folded, the line keeps only the sender and a short
 * time. It is also the fold trigger.
 */
export function MessageRow({
  sender,
  senderIcon,
  details = [],
  footerAction,
  fromUser = false,
  timestamp,
  pending,
  collapsed,
  preview,
  previewMore = false,
  previewAfter,
  collapsible = true,
  actions,
  star,
  speech,
  onToggle,
  children,
}: {
  sender: string
  /** A small category mark before the sender of a system row. */
  senderIcon?: React.ReactNode
  /** Facts between the sender and the time, such as the agent and token usage. */
  details?: Array<string | undefined>
  /** A control after the time, such as undo on a just-sent prompt. */
  footerAction?: React.ReactNode
  /** Marks what the person said or chose with the theme accent. */
  fromUser?: boolean
  timestamp: number
  /** A prompt the harness has not accepted yet. */
  pending?: PendingPromptState
  collapsed: boolean
  preview: React.ReactNode
  /** The preview shows the start of longer text, so it ends with an ellipsis. */
  previewMore?: boolean
  /** A second preview line, such as the activity that came with a reply. */
  previewAfter?: React.ReactNode
  /** Static rows keep their preview visible without a fold control. */
  collapsible?: boolean
  actions?: MessageItemActions
  star?: MessageStar
  speech?: MessageSpeech
  onToggle?: () => void
  children: React.ReactNode
}) {
  const awaitingAgent = pending === 'waiting' || pending === 'queued'
  const hasRail = Boolean(actions || star || speech)
  const touch = useIsTouchDevice()
  const [menuOpen, setMenuOpen] = useState(false)
  const tapOpensMenu = touch && hasRail && !actions?.selecting
  const openMenuFromTap = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!tapOpensMenu || event.defaultPrevented) return
    if (!(event.target instanceof Element)) return
    if (!canOpenMessageActions(event.target, window.getSelection())) return
    setMenuOpen(true)
  }

  return (
    <Collapsible
      open={!collapsed}
      onOpenChange={(open) => {
        if (collapsible && open === collapsed) onToggle?.()
      }}
    >
      <article
        aria-busy={awaitingAgent || undefined}
        className="group/row relative px-2 py-3 sm:px-4"
      >
        {/* Every row reserves the border so all text shares one left edge. */}
        <div
          className={cn(
            'min-w-0 border-l-[3px] pl-3',
            fromUser ? 'border-primary' : 'border-transparent',
            awaitingAgent && 'clara-pending-bar'
          )}
        >
          {collapsible ? (
            <CollapsibleContent>
              <Text
                as="div"
                variant="body"
                className={cn(
                  'thread-message-content pb-3 leading-relaxed',
                  pending && 'clara-pending-content'
                )}
                onClick={tapOpensMenu ? openMenuFromTap : undefined}
              >
                {children}
              </Text>
            </CollapsibleContent>
          ) : null}

          {/* The trigger sits behind the line so all of it stays clickable while
              the time and an inline control receive the pointer themselves. A
              button cannot legally wrap another button. */}
          <div className="relative">
            {collapsible ? (
              <CollapsibleTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={collapsed ? `Expand ${sender} message` : `Collapse ${sender} message`}
                  className={cn(
                    'absolute -inset-x-2 -inset-y-1 h-auto w-auto rounded-control p-0 transition-colors hover:bg-none! aria-expanded:bg-none! focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                    collapsed && 'group-hover/row:state-hover'
                  )}
                />
              </CollapsibleTrigger>
            ) : null}
            <div
              className={cn(
                'relative flex items-end gap-2',
                collapsible && 'pointer-events-none',
                hasRail && 'max-md:pr-12'
              )}
            >
              <div className="min-w-0 flex-1">
                {collapsed && preview ? (
                  <div
                    className={cn(
                      'thread-message-content',
                      // On touch, the preview opens the actions menu instead of
                      // falling through to the fold trigger behind it.
                      tapOpensMenu && 'pointer-events-auto'
                    )}
                    onClick={tapOpensMenu ? openMenuFromTap : undefined}
                  >
                    <Text
                      as="p"
                      className={cn(
                        'truncate pb-1.5 text-foreground/80',
                        pending && 'clara-pending-content'
                      )}
                    >
                      {preview}
                      {previewMore ? <span aria-hidden="true">…</span> : null}
                    </Text>
                    {previewAfter}
                  </div>
                ) : null}
                <Text
                  as="div"
                  variant="caption"
                  className={cn(
                    'leading-5 break-words text-muted-foreground/80',
                    collapsed && 'lowercase',
                    // Keep the line clear of the rail in the same corner.
                    actions
                      ? speech
                        ? 'md:pr-52'
                        : 'md:pr-44'
                      : speech
                        ? star
                          ? collapsible
                            ? 'md:pr-30'
                            : 'md:pr-20'
                          : collapsible
                            ? 'md:pr-20'
                            : 'md:pr-12'
                        : star
                          ? collapsible
                            ? 'md:pr-22'
                            : 'md:pr-12'
                          : collapsible && 'md:pr-10'
                  )}
                >
                  {senderIcon}
                  <span>{sender}</span>
                  {collapsed
                    ? null
                    : details
                        .filter(Boolean)
                        .map((detail, index) => <Fragment key={index}> · {detail}</Fragment>)}
                  {pending ? (
                    <PendingLabel state={pending} />
                  ) : (
                    <>
                      {' · '}
                      <MessageTime
                        timestamp={timestamp}
                        compact={collapsed}
                        onClick={collapsible ? onToggle : undefined}
                      />
                    </>
                  )}
                  {star?.starred ? <StarredMark /> : null}
                  {footerAction ? (
                    <span className="pointer-events-auto ml-1.5">{footerAction}</span>
                  ) : null}
                </Text>
              </div>
              {/* Wide layouts show the caret in the rail. This one serves narrow
                  layouts: it hides until hover with a mouse and stays visible on
                  touch, which has no hover. */}
              {collapsible ? (
                <CaretRightIcon
                  aria-hidden="true"
                  className={cn(
                    'mb-0.5 size-4 shrink-0 text-muted-foreground transition md:hidden',
                    '[@media(hover:hover)]:[article:not(:hover)_&]:opacity-0',
                    // The line sits below the content, so folding pulls it up.
                    !collapsed && '-rotate-90'
                  )}
                />
              ) : null}
            </div>
          </div>
        </div>

        <MessageActionLayer>
          <MessageRail
            actions={actions}
            star={star}
            speech={speech}
            collapsed={collapsed}
            onToggle={collapsible ? onToggle : undefined}
          />
          <MessageActionMenu
            actions={actions}
            star={star}
            speech={speech}
            open={menuOpen}
            onOpenChange={setMenuOpen}
          />
        </MessageActionLayer>
      </article>
    </Collapsible>
  )
}

/** Shows a star without hovering, so starred rows stand out while scrolling. */
export function StarredMark() {
  return (
    <span className="ml-1.5 inline-flex align-[-0.0625rem]">
      <StarStateIcon starred className="size-3" />
      <span className="sr-only">Starred</span>
    </span>
  )
}

const PENDING_LABELS: Record<PendingPromptState, string> = {
  waiting: 'Waiting for agent',
  queued: 'Queued',
  draft: 'Draft',
}

/** Stands in for the time until the harness accepts the prompt. */
function PendingLabel({ state }: { state: PendingPromptState }) {
  return (
    <span className="clara-pending-label whitespace-nowrap">
      {' · '}
      <Text as="span" variant="inherit" weight="medium" tone="primary">
        {PENDING_LABELS[state]}
      </Text>
      {state === 'draft' ? null : (
        <span aria-hidden="true" className="ml-1.5 inline-flex items-center gap-0.5 align-middle">
          {[0, 1, 2].map((index) => (
            <span
              key={index}
              className="clara-typing-dot size-1 rounded-full bg-primary"
              style={{ animationDelay: `${index * 150}ms` }}
            />
          ))}
        </span>
      )}
    </span>
  )
}

/**
 * How long ago a message was sent, with the full date on hover. The line around
 * it ignores the pointer, so it opts back in and folds the row itself.
 */
function MessageTime({
  timestamp,
  compact,
  onClick,
}: {
  timestamp: number
  compact: boolean
  onClick?: () => void
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <time
          className="pointer-events-auto whitespace-nowrap text-muted-foreground"
          dateTime={new Date(timestamp).toISOString()}
          onClick={onClick}
        >
          {compact ? formatCompactAge(timestamp) : formatRelativeTime(timestamp)}
        </time>
      </TooltipTrigger>
      <TooltipContent>{formatFullDateTime(timestamp)}</TooltipContent>
    </Tooltip>
  )
}
