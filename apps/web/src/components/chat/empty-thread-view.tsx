import type { ReactNode } from 'react'
import { Button } from '@clara/ui/components/button'
import { cn } from '@clara/ui/lib/utils'
import { ClaraMark } from '@/components/brand/clara-mark'
import { SpinnerIcon } from '@phosphor-icons/react'

export function EmptyThreadView({
  title,
  description,
  actionLabel,
  actionIcon,
  onAction,
  actionPending = false,
  secondaryAction,
  footer,
  background,
  corner,
}: {
  title: string
  description: string
  actionLabel?: string
  actionIcon?: ReactNode
  onAction?: () => void
  actionPending?: boolean
  /** An extra control shown beside the primary action. */
  secondaryAction?: ReactNode
  footer?: ReactNode
  /** A full-bleed decoration painted behind the placeholder content. */
  background?: ReactNode
  /** A control pinned to the bottom-right corner, reserving space for it. */
  corner?: ReactNode
}) {
  return (
    <div
      className={cn(
        'relative flex h-full flex-col items-center justify-center p-8 text-center',
        corner && 'pb-20'
      )}
    >
      {background}
      <div className="relative z-10 flex w-full flex-col items-center justify-center gap-4">
        <ClaraMark className="size-12" />
        <div className="max-w-sm">
          <p className="text-sm font-medium">{title}</p>
          <p className="mt-1 text-xs text-muted-foreground">{description}</p>
        </div>
        {((actionLabel && onAction) || secondaryAction) && (
          <div className="flex items-center gap-2">
            {actionLabel && onAction && (
              <Button
                type="button"
                size="sm"
                className="max-md:h-11 max-md:px-4 max-md:text-sm"
                onClick={onAction}
                disabled={actionPending}
              >
                {actionPending ? (
                  <SpinnerIcon className="size-4 animate-spin max-md:size-5" />
                ) : (
                  actionIcon
                )}
                {actionLabel}
              </Button>
            )}
            {secondaryAction}
          </div>
        )}
        {footer}
      </div>
      {corner}
    </div>
  )
}
