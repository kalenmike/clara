import type { ReactNode } from 'react'
import { Text } from '../components/typography'
import { cn } from '../lib/utils'

/** Compact dashed placeholder; every part is optional. */
export function EmptyState({
  title,
  description,
  icon,
  action,
  className,
  children,
}: {
  title?: ReactNode
  description?: ReactNode
  icon?: ReactNode
  action?: ReactNode
  className?: string
  children?: ReactNode
}) {
  return (
    <div
      data-slot="empty-state"
      className={cn(
        'flex flex-col items-center justify-center gap-0.5 rounded-popover border border-dashed border-border px-3 py-2 text-center text-caption text-muted-foreground',
        className
      )}
    >
      {icon || title ? (
        <div className="flex max-w-full items-center justify-center gap-1.5">
          {icon ? (
            <span className="shrink-0 [&_svg]:size-3.5" aria-hidden="true">
              {icon}
            </span>
          ) : null}
          {title ? (
            <Text
              as="div"
              variant="caption"
              weight="medium"
              className="min-w-0 break-words text-foreground"
            >
              {title}
            </Text>
          ) : null}
        </div>
      ) : null}
      {description ? (
        <Text as="div" variant="caption" tone="muted" className="max-w-full break-words">
          {description}
        </Text>
      ) : null}
      {children ? <div className="max-w-full">{children}</div> : null}
      {action ? <div className="mt-1.5">{action}</div> : null}
    </div>
  )
}
