import type { ReactNode } from 'react'

import { HoverCard, HoverCardContent, HoverCardTrigger } from '@clara/ui/components/hover-card'
import { Text } from '@clara/ui/components/typography'

/** Wrap an attachment chip so embedded images preview when hovered or focused. */
export function ImageAttachmentHover({
  source,
  name,
  children,
}: {
  source: string | undefined
  name: string
  children: ReactNode
}) {
  if (!source) return <>{children}</>
  return (
    <HoverCard openDelay={250} closeDelay={100}>
      <HoverCardTrigger asChild>{children}</HoverCardTrigger>
      <HoverCardContent side="top" align="start" sideOffset={6} className="w-auto max-w-64 p-1.5">
        <div className="flex w-fit max-w-full flex-col gap-1.5">
          <img
            src={source}
            alt={name}
            decoding="async"
            className="block max-h-64 max-w-full rounded-control object-contain"
          />
          <Text as="span" variant="micro" tone="muted" className="max-w-64 truncate">
            {name}
          </Text>
        </div>
      </HoverCardContent>
    </HoverCard>
  )
}
