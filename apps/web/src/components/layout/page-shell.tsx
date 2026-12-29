import type { ReactNode } from 'react'
import { cn } from '@clara/ui/lib/utils'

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
              {breadcrumb && <div className="text-xs text-muted-foreground">{breadcrumb}</div>}
              {eyebrow && (
                <div
                  className={cn(
                    'flex items-center gap-2 text-xs text-muted-foreground',
                    breadcrumb && 'mt-2'
                  )}
                >
                  {eyebrow}
                </div>
              )}
              {title && (
                <h1
                  className={cn(
                    'text-xl font-semibold tracking-tight',
                    (eyebrow || breadcrumb) && 'mt-1'
                  )}
                >
                  {title}
                </h1>
              )}
              {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
            </div>
            {actions && <div className="shrink-0">{actions}</div>}
          </div>
        </header>
        {children}
      </div>
    </div>
  )
}
