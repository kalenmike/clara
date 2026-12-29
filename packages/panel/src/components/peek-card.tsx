import { EyeIcon } from '@phosphor-icons/react'
import { usePeek } from '../lib/peek-context.tsx'
import { Toggle } from './panel-widgets.tsx'
import { SectionCard } from '@clara/ui/patterns/section-card'
import { Text } from '@clara/ui/components/typography'

export function PeekCard() {
  const { masked, toggle } = usePeek()

  return (
    <SectionCard
      as="section"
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
      <div className="space-y-1">
        <Text variant="caption" tone="muted">
          Device IDs and fingerprints, config and storage paths, local and relay endpoints, relay
          rooms, and session IDs are shown unless you hide them. This browser remembers the choice,
          and the hub snapshot itself is never changed.
        </Text>
      </div>
    </SectionCard>
  )
}
