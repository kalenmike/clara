import type { ReactNode } from 'react'
import { Button } from '@clara/ui/components/button'
import { Text } from '@clara/ui/components/typography'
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
}: {
  title: string
  description?: string
  actionLabel?: string
  actionIcon?: ReactNode
  onAction?: () => void
  actionPending?: boolean
  /** An extra control shown beside the primary action. */
  secondaryAction?: ReactNode
  footer?: ReactNode
}) {
  return (
    <div className="relative flex h-full flex-col items-center justify-center p-8 text-center">
      <div
        data-rain="swipe"
        className="relative z-10 flex w-full max-w-sm flex-col items-center justify-center gap-4"
      >
        <ClaraMark className="size-12" />
        <div className="max-w-sm">
          <Text as="p" weight="medium">
            {title}
          </Text>
          {description && (
            <Text as="p" variant="caption" tone="muted" className="mt-1">
              {description}
            </Text>
          )}
        </div>
        {((actionLabel && onAction) || secondaryAction) && (
          <div className="flex items-center gap-2">
            {actionLabel && onAction && (
              <Button
                type="button"
                size="sm"
                className="max-md:h-11 max-md:px-4"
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
    </div>
  )
}
