import type { ReactNode } from 'react'
import { Text, TextLink } from '@clara/ui/components/typography'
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
    return <TextLink className={className}>{children}</TextLink>
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <TextLink href={href} target="_blank" rel="noreferrer" className={className}>
          {children}
        </TextLink>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={6} className="max-w-sm">
        <Text as="span" variant="caption" font="mono" className="break-all">
          {href}
        </Text>
      </TooltipContent>
    </Tooltip>
  )
}
