import { EyeIcon } from '@phosphor-icons/react'
import { usePeek } from '../lib/peek-context.tsx'
import { CardBody, CollapsibleCard, Toggle } from './primitives.tsx'

export function PeekCard() {
  const { masked, toggle } = usePeek()

  return (
    <CollapsibleCard
      title="Sensitive data"
      description="Control whether ids, paths, endpoints, and rooms are masked"
      icon={<EyeIcon className="size-4" aria-hidden="true" />}
      defaultExpanded
      control={
        <Toggle
          checked={!masked}
          onChange={toggle}
          label="Reveal sensitive data"
          title={masked ? 'Reveal sensitive data' : 'Hide sensitive data'}
        />
      }
    >
      <CardBody>
        <p className="text-xs text-muted-foreground">
          Device IDs and fingerprints, config and storage paths, local and relay endpoints, relay
          rooms, and session IDs stay masked until you reveal them. The choice lasts for this tab,
          and the hub snapshot itself is never changed.
        </p>
      </CardBody>
    </CollapsibleCard>
  )
}
