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
      title="Show sensitive data"
      icon={<EyeIcon className="size-4" aria-hidden="true" />}
      control={<Toggle checked={!masked} onChange={toggle} label="Show sensitive data" />}
    >
      <Text variant="caption" tone="muted">
        IDs, fingerprints, paths, endpoints, and relay rooms. Applies to this browser only.
      </Text>
    </SectionCard>
  )
}
