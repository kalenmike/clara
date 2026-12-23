import { Avatar, AvatarFallback } from '@clara/ui/components/avatar'
import { Badge } from '@clara/ui/components/badge'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import { Tooltip, TooltipContent, TooltipTrigger } from '@clara/ui/components/tooltip'
import {
  MessageActionMenu,
  MessageRail,
  type MessageItemActions,
} from '@/components/chat/message-actions'
import { UserAvatar } from '@/components/profile/user-avatar'
import { HarnessIcon } from '@/components/harness/harness-icon'
import { useHarnessKind } from '@/features/harness/harness-scope'
import { useUserProfile } from '@/features/profile/use-user-profile'
import { formatFullDateTime, formatRelativeTime } from '@/lib/format'
import { cn } from '@clara/ui/lib/utils'
import { RobotIcon, CaretRightIcon, InfoIcon, LightningIcon } from '@phosphor-icons/react'

/**
 * The transcript chrome shared by messages and system rows: an avatar, a
 * sender, a timestamp, a fold trigger, and an optional one-line preview.
 */
export function MessageRow({
  avatar,
  sender,
  senderSuffix,
  senderAction,
  timestamp,
  meta,
  pending = false,
  collapsed,
  preview,
  summaryPrefix,
  collapsible = true,
  actions,
  onToggle,
  children,
}: {
  avatar: React.ReactNode
  sender: string
  senderSuffix?: React.ReactNode
  /** A control beside the sender name, such as undo on a just-sent prompt. */
  senderAction?: React.ReactNode
  timestamp: number
  meta?: string
  /** A prompt this client sent that the agent has not picked up yet. */
  pending?: boolean
  collapsed: boolean
  preview: string
  /** Category or attribution shown before the compact summary while folded. */
  summaryPrefix?: React.ReactNode
  /** Static rows keep their preview visible without a fold control. */
  collapsible?: boolean
  actions?: MessageItemActions
  onToggle?: () => void
  children: React.ReactNode
}) {
  const compact = collapsed

  const time = (
    <Tooltip>
      <TooltipTrigger asChild>
        {/* The header ignores the pointer so clicks reach the fold trigger behind
            it. The time opts back in for hover, so it folds the row itself. */}
        <time
          className="pointer-events-auto w-fit text-xs text-foreground/80"
          dateTime={new Date(timestamp).toISOString()}
          onClick={collapsible ? onToggle : undefined}
        >
          {formatRelativeTime(timestamp)}
        </time>
      </TooltipTrigger>
      <TooltipContent>{formatFullDateTime(timestamp)}</TooltipContent>
    </Tooltip>
  )

  // Wide layouts show the caret in the rail. This one serves narrow layouts: it
  // hides until hover with a mouse and stays visible on touch, which has no hover.
  const caret = collapsible ? (
    <CaretRightIcon
      aria-hidden="true"
      className={cn(
        'mt-1 size-4 shrink-0 text-muted-foreground transition md:hidden',
        '[@media(hover:hover)]:[article:not(:hover)_&]:opacity-0',
        !collapsed && 'rotate-90'
      )}
    />
  ) : null

  const header = compact ? (
    <div className="flex w-full items-start gap-3">
      {avatar}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {time}
        {summaryPrefix || preview ? (
          <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            {summaryPrefix}
            {preview ? <span className="min-w-0 truncate">{preview}</span> : null}
          </p>
        ) : null}
      </div>
      {caret}
    </div>
  ) : (
    <>
      <div className="flex w-full items-start gap-3">
        {avatar}
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-sm font-medium">{sender}</span>
            {senderSuffix}
            {senderAction ? (
              <span className="pointer-events-auto relative z-10">{senderAction}</span>
            ) : null}
          </div>
          {time}
        </div>
        {caret}
      </div>

      {collapsed && preview ? (
        <p className="w-full truncate pl-12 text-xs text-muted-foreground">{preview}</p>
      ) : null}
    </>
  )

  const headerClassName = cn(
    // A button sizes to its content even when it is a flex container, so ask
    // for the row explicitly; otherwise the header and the collapsed hover tint
    // shrink-wrap short messages.
    'flex w-full min-w-0 flex-col rounded-lg pl-2 text-left',
    compact ? 'gap-1 py-2' : 'gap-1.5 py-3',
    collapsible &&
      'pr-12 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:pr-2',
    collapsible && collapsed && 'hover:bg-accent/40',
    !collapsible && 'pr-2'
  )

  return (
    <Collapsible
      open={!collapsed}
      onOpenChange={(open) => {
        if (collapsible && open === collapsed) onToggle?.()
      }}
    >
      <article
        aria-busy={pending || undefined}
        className={cn('group/row relative px-2 py-1 sm:px-4', pending && 'clara-pending-message')}
      >
        <div className="min-w-0">
          {collapsible ? (
            // The trigger sits behind the header so the whole row stays
            // clickable while an inline control beside the sender can receive
            // its own clicks. A button cannot legally wrap another button.
            <div className="relative">
              <CollapsibleTrigger asChild>
                <button
                  type="button"
                  aria-label={collapsed ? `Expand ${sender} message` : `Collapse ${sender} message`}
                  className={cn(headerClassName, 'absolute inset-0 z-0')}
                />
              </CollapsibleTrigger>
              <div className={cn(headerClassName, 'pointer-events-none relative z-10')}>
                {header}
              </div>
            </div>
          ) : (
            <div className={headerClassName}>{header}</div>
          )}

          {collapsible ? (
            <CollapsibleContent>
              <div className="pr-2 pb-3 pl-14 text-sm leading-relaxed">{children}</div>

              {meta ? (
                <div className="pr-2 pb-3 pl-14 text-[11px] text-muted-foreground">{meta}</div>
              ) : null}
            </CollapsibleContent>
          ) : null}
        </div>

        <MessageRail
          actions={actions}
          collapsed={collapsed}
          onToggle={collapsible ? onToggle : undefined}
        />
        {actions ? <MessageActionMenu {...actions} /> : null}
      </article>
    </Collapsible>
  )
}

/** A compact label chip shown in a message header or collapsed summary. */
export function MessageChip({ children, title }: { children: React.ReactNode; title?: string }) {
  return (
    <Badge
      variant="secondary"
      className="h-4 max-w-40 shrink-0 gap-1 px-1.5 text-[10px] font-normal text-muted-foreground"
      title={title}
    >
      {children}
    </Badge>
  )
}

export function MessageAvatar({ role }: { role: 'user' | 'agent' | 'automation' | 'system' }) {
  const harnessKind = useHarnessKind()
  const profile = useUserProfile()

  if (role === 'user') {
    return <UserAvatar avatar={profile.avatar} color={profile.color} className="size-9" />
  }

  return (
    <Avatar aria-hidden="true" className="size-9">
      <AvatarFallback
        className={cn(
          'font-medium',
          role === 'system' ? 'bg-muted text-muted-foreground' : 'bg-muted text-foreground'
        )}
      >
        {role === 'automation' ? (
          <LightningIcon className="size-4" aria-hidden="true" />
        ) : role === 'system' ? (
          <InfoIcon className="size-4" aria-hidden="true" />
        ) : harnessKind ? (
          <HarnessIcon kind={harnessKind} className="size-5" />
        ) : (
          <RobotIcon className="size-4" aria-hidden="true" />
        )}
      </AvatarFallback>
    </Avatar>
  )
}
