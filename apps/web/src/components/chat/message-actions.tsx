import { Button } from '@clara/ui/components/button'
import { Separator } from '@clara/ui/components/separator'
import { cn } from '@clara/ui/lib/utils'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@clara/ui/components/dropdown-menu'
import {
  DotsThreeOutlineIcon,
  PencilIcon,
  ArrowBendRightUpIcon,
  CaretRightIcon,
  GitForkIcon,
  CursorTextIcon,
  StarIcon,
  SpeakerHighIcon,
  StopIcon,
} from '@phosphor-icons/react'
import type { ReactNode } from 'react'
import { useIsTouchDevice } from '@/hooks/use-is-touch-device'

export type MessageItemActions = {
  onFork: () => void
  onForward: () => void
  onEdit?: () => void
  onSelect?: () => void
  onForwardSelection?: (text: string) => void
  onAddSelection?: (text: string) => void
  canFork: boolean
  canForward: boolean
  canEdit?: boolean
  canSelect?: boolean
  selecting?: boolean
  disabled?: boolean
}

/** Starring applies to every row, including those with no other action. */
export type MessageStar = {
  starred: boolean
  onToggle: () => void
}

/** Reading an assistant reply aloud, when voice output can speak it. */
export type MessageSpeech = {
  speaking: boolean
  onToggle: () => void
  /** Optional action label; defaults to Speak message. */
  label?: string
}

const starLabel = (starred: boolean) => (starred ? 'Unstar message' : 'Star message')
const speechLabel = (speech: MessageSpeech) =>
  speech.speaking ? 'Stop speaking' : (speech.label ?? 'Speak message')

/** Filled in the accent color when starred, and an outline otherwise. */
export function StarStateIcon({ starred, className }: { starred: boolean; className?: string }) {
  return (
    <StarIcon
      aria-hidden="true"
      weight={starred ? 'fill' : 'regular'}
      className={cn(starred && 'text-primary', className)}
    />
  )
}

/**
 * Keeps a row's actions reachable while the row continues below the transcript.
 * The layer spans the row without taking flow space, so it does not change the
 * virtualizer's measurements. Its child strip sits at the row's bottom while
 * that bottom is visible, then sticks to the transcript's bottom edge, which is
 * directly above the composer, until the row's bottom arrives. The row bounds
 * keep the strip from showing for a row that is offscreen.
 */
export function MessageActionLayer({ children }: { children: ReactNode }) {
  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-end">
      <div className="sticky bottom-0 flex justify-end px-2 pb-2 sm:px-4">{children}</div>
    </div>
  )
}

/**
 * The hover controls in a message's bottom-right corner: its actions, then the
 * fold caret. They sit at one fixed offset above the row's bottom edge, folded
 * or open, so they never touch the divider between messages. When the bottom
 * is below the transcript, the action layer pins them above the composer at
 * the same horizontal position. They float over the detail line rather than
 * taking a column, so the reply keeps its full width.
 *
 * Focus reveals it only when `:focus-visible`, so a clicked control does not
 * hold the rail open after the pointer leaves. Touch layouts use the actions
 * menu instead, because there is no hover to reveal the rail.
 */
export function MessageRail({
  actions,
  star,
  speech,
  collapsed,
  onToggle,
}: {
  actions?: MessageItemActions
  star?: MessageStar
  speech?: MessageSpeech
  collapsed: boolean
  /** Omitted for rows that cannot fold. */
  onToggle?: () => void
}) {
  const touch = useIsTouchDevice()
  if (touch || (!actions && !star && !speech && !onToggle)) return null

  return (
    <div className="pointer-events-none hidden md:block">
      <div className="flex items-center gap-px rounded-popover border border-border/60 bg-background/95 opacity-0 shadow-sm backdrop-blur-sm transition-opacity group-hover/row:pointer-events-auto group-hover/row:opacity-100 has-focus-visible:pointer-events-auto has-focus-visible:opacity-100">
        {speech ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={speech.onToggle}
            title={speechLabel(speech)}
            aria-pressed={speech.speaking}
            className="size-8"
          >
            {speech.speaking ? (
              <StopIcon weight="fill" className="size-3.5" />
            ) : (
              <SpeakerHighIcon className="size-3.5" />
            )}
            <span className="sr-only">{speechLabel(speech)}</span>
          </Button>
        ) : null}
        {star ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={star.onToggle}
            title={starLabel(star.starred)}
            className="size-8"
          >
            <StarStateIcon starred={star.starred} className="size-3.5" />
            <span className="sr-only">{starLabel(star.starred)}</span>
          </Button>
        ) : null}
        {actions ? <RailActions {...actions} /> : null}
        {(actions || star || speech) && onToggle ? (
          <Separator orientation="vertical" className="mx-0.5 my-1.5" />
        ) : null}
        {onToggle ? (
          // The row header is the labelled fold control for keyboards and screen
          // readers; this is its pointer shortcut.
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onToggle}
            title={collapsed ? 'Expand message' : 'Collapse message'}
            aria-hidden="true"
            tabIndex={-1}
            className="size-8"
          >
            <CaretRightIcon
              className={cn('size-3.5 transition-transform', !collapsed && '-rotate-90')}
            />
          </Button>
        ) : null}
      </div>
    </div>
  )
}

function RailActions({
  disabled,
  canFork,
  canForward,
  canEdit,
  canSelect,
  selecting,
  onFork,
  onForward,
  onEdit,
  onSelect,
}: MessageItemActions) {
  const forwardDisabled = disabled || !canForward

  return (
    <>
      {canEdit ? (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onEdit}
          disabled={disabled}
          title="Edit and resend"
          className="size-8"
        >
          <PencilIcon className="size-3.5" />
          <span className="sr-only">Edit and resend</span>
        </Button>
      ) : null}
      {canSelect ? (
        <Button
          type="button"
          variant={selecting ? 'secondary' : 'ghost'}
          size="icon"
          onClick={onSelect}
          disabled={disabled}
          title={selecting ? 'Stop selecting parts' : 'Select part of this reply'}
          aria-pressed={selecting}
          className="size-8"
        >
          <CursorTextIcon className="size-3.5" />
          <span className="sr-only">
            {selecting ? 'Stop selecting parts' : 'Select part of this reply'}
          </span>
        </Button>
      ) : null}
      {canFork && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onFork}
          disabled={disabled}
          title="Fork from this message"
          className="size-8"
        >
          <GitForkIcon className="size-3.5" />
          <span className="sr-only">Fork from this message</span>
        </Button>
      )}
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={onForward}
        disabled={forwardDisabled}
        title="Forward this message to a new thread"
        className="size-8"
      >
        <ArrowBendRightUpIcon className="size-3.5" />
        <span className="sr-only">Forward this message to a new thread</span>
      </Button>
    </>
  )
}

/**
 * The same actions behind an overflow menu on narrow layouts. Touch layouts
 * keep the trigger at every width, and tapping the message opens this menu.
 */
export function MessageActionMenu({
  actions,
  star,
  speech,
  open,
  onOpenChange,
}: {
  actions?: MessageItemActions
  star?: MessageStar
  speech?: MessageSpeech
  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const touch = useIsTouchDevice()
  if (!actions && !star && !speech) return null

  return (
    <div className={cn('pointer-events-auto', !touch && 'md:hidden')}>
      <DropdownMenu open={open} onOpenChange={onOpenChange}>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-11"
            aria-label="Message actions"
          >
            <DotsThreeOutlineIcon className="size-5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {speech ? (
            <DropdownMenuItem onSelect={speech.onToggle}>
              {speech.speaking ? (
                <StopIcon weight="fill" className="size-3.5" />
              ) : (
                <SpeakerHighIcon className="size-3.5" />
              )}
              {speechLabel(speech)}
            </DropdownMenuItem>
          ) : null}
          {star ? (
            <DropdownMenuItem onSelect={star.onToggle}>
              <StarStateIcon starred={star.starred} className="size-3.5" />
              {starLabel(star.starred)}
            </DropdownMenuItem>
          ) : null}
          {actions ? <MenuActions {...actions} /> : null}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

function MenuActions({
  disabled,
  canFork,
  canForward,
  canEdit,
  canSelect,
  selecting,
  onFork,
  onForward,
  onEdit,
  onSelect,
}: MessageItemActions) {
  return (
    <>
      {canEdit ? (
        <DropdownMenuItem onSelect={onEdit} disabled={disabled}>
          <PencilIcon className="size-3.5" /> Edit and resend
        </DropdownMenuItem>
      ) : null}
      {canSelect ? (
        <DropdownMenuItem onSelect={onSelect} disabled={disabled}>
          <CursorTextIcon className="size-3.5" />
          {selecting ? 'Stop selecting' : 'Select part'}
        </DropdownMenuItem>
      ) : null}
      {canFork && (
        <DropdownMenuItem onSelect={onFork} disabled={disabled}>
          <GitForkIcon className="size-3.5" /> Fork from here
        </DropdownMenuItem>
      )}
      <DropdownMenuItem onSelect={onForward} disabled={disabled || !canForward}>
        <ArrowBendRightUpIcon className="size-3.5" /> Forward to new thread
      </DropdownMenuItem>
    </>
  )
}
