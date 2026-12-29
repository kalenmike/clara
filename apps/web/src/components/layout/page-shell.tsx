import type { ReactNode } from 'react'
import { cn } from '@clara/ui/lib/utils'
import { Heading, Text } from '@clara/ui/components/typography'

type PageShellProps = {
  title?: string
  /** Navigation trail shown above the title, or in place of it on detail pages. */
  breadcrumb?: ReactNode
  description?: ReactNode
  eyebrow?: ReactNode
  actions?: ReactNode
  /** Extra classes for the centered content column, such as a wider max width. */
  contentClassName?: string
  children: ReactNode
}

export function PageShell({
  title,
  breadcrumb,
  description,
  eyebrow,
  actions,
  contentClassName,
  children,
}: PageShellProps) {
  return (
    <div className="h-full overflow-auto overscroll-none">
      <div className={cn('mx-auto max-w-5xl space-y-6 p-6', contentClassName)}>
        <header>
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              {breadcrumb && (
                <Text as="div" variant="caption" tone="muted">
                  {breadcrumb}
                </Text>
              )}
              {eyebrow && (
                <Text
                  as="div"
                  variant="caption"
                  tone="muted"
                  className={cn('flex items-center gap-2', breadcrumb && 'mt-2')}
                >
                  {eyebrow}
                </Text>
              )}
              {title && (
                <Heading level={1} className={cn((eyebrow || breadcrumb) && 'mt-1')}>
                  {title}
                </Heading>
              )}
              {description && (
                <Text tone="muted" className="mt-1">
                  {description}
                </Text>
              )}
            </div>
            {actions && <div className="shrink-0">{actions}</div>}
          </div>
        </header>
        {children}
      </div>
    </div>
  )
}
