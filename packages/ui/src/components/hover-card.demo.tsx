import { Button } from './button'
import { HoverCard, HoverCardContent, HoverCardTrigger } from './hover-card'

export default function HoverCardDemo() {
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
