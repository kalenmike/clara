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
} from '@phosphor-icons/react'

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

/**
 * The hover controls in a message's top-right corner: its actions, then the
 * fold caret. They float over the message rather than taking a column, so the
 * reply keeps its full width, and straddle the top edge so they clear the first
 * line. The rail is sticky inside a box that spans this
 * message only: it stays just below the page header while the message scrolls,
 * then travels out with its bottom edge.
 *
 * Focus reveals it only when `:focus-visible`, so a clicked control does not
 * hold the rail open after the pointer leaves.
 */
export function MessageRail({
  actions,
  collapsed,
  onToggle,
}: {
  actions?: MessageItemActions
  collapsed: boolean
  /** Omitted for rows that cannot fold. */
  onToggle?: () => void
}) {
  if (!actions && !onToggle) return null

  return (
    <div className="pointer-events-none absolute -top-5 bottom-0 right-2 z-10 hidden sm:right-4 md:block">
      <div className="sticky top-2 flex items-center gap-px rounded-lg border border-border/60 bg-background/95 opacity-0 shadow-sm backdrop-blur-sm transition-opacity group-hover/row:pointer-events-auto group-hover/row:opacity-100 has-focus-visible:pointer-events-auto has-focus-visible:opacity-100">
        {actions ? <RailActions {...actions} /> : null}
        {actions && onToggle ? (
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

/** The same actions behind an overflow menu on narrow layouts. */
export function MessageActionMenu({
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
    <div className="absolute right-2 bottom-0 z-10 md:hidden sm:right-4">
      <DropdownMenu>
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
          <DropdownMenuItem onSelect={onForward} disabled={forwardDisabled}>
            <ArrowBendRightUpIcon className="size-3.5" /> Forward to new thread
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
