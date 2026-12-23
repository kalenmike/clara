import { EyeIcon } from '@phosphor-icons/react'
import { usePeek } from '../lib/peek-context.tsx'
import { CardBody, PanelCard, Toggle } from './primitives.tsx'

export function PeekCard() {
  const { masked, toggle } = usePeek()

  return (
    <PanelCard
      title="Sensitive data"
      description="Control whether ids, paths, endpoints, and rooms are masked"
      icon={<EyeIcon className="size-4" aria-hidden="true" />}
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
          rooms, and session IDs are shown unless you hide them. This browser remembers the choice,
          and the hub snapshot itself is never changed.
        </p>
      </CardBody>
    </PanelCard>
  )
}
