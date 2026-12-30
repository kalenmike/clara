import { cn } from '../lib/utils'
import { hoverCardSurfaceClass } from '../lib/surface-skins'
import { Button } from './button'
import { HoverCard, HoverCardContent, HoverCardTrigger } from './hover-card'

function HoverCardOpenState() {
  return (
    <div data-slot="hover-card-content" className={cn(hoverCardSurfaceClass, 'w-full max-w-64')}>
      <div className="space-y-1">
        <p className="text-body font-medium">Clara</p>
        <p className="text-body text-muted-foreground">
          Local-first client for agent harnesses over an encrypted connection.
        </p>
      </div>
    </div>
  )
}

function HoverCardDemo() {
  return (
    <HoverCard>
      <HoverCardTrigger asChild>
        <Button variant="link">@clara</Button>
      </HoverCardTrigger>
      <HoverCardContent side="bottom" align="start">
        <div className="space-y-1">
          <p className="text-body font-medium">Clara</p>
          <p className="text-body text-muted-foreground">
            Local-first client for agent harnesses over an encrypted connection.
          </p>
        </div>
      </HoverCardContent>
    </HoverCard>
  )
}

export default Object.assign(HoverCardDemo, {
  states: [{ label: 'Open', render: HoverCardOpenState }],
})
