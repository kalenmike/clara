import type { ReactNode } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@clara/ui/components/tooltip'

/** An external link whose custom tooltip shows the full destination on hover. */
export function ExternalLink({
  href,
  className,
  children,
}: {
  href?: string
  className?: string
  children: ReactNode
}) {
  if (!href) {
    return <a className={className}>{children}</a>
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <a href={href} target="_blank" rel="noreferrer" className={className}>
          {children}
        </a>
      </TooltipTrigger>
      <TooltipContent
        side="top"
        sideOffset={6}
        className="max-w-sm font-mono text-[11px] break-all"
      >
        {href}
      </TooltipContent>
    </Tooltip>
  )
}
