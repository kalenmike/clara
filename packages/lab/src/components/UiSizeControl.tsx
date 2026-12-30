import { useSyncExternalStore } from 'react'
import { Slider } from '@clara/ui/components/slider'
import { Heading, Text } from '@clara/ui/components/typography'
import { StatusBadge } from '@clara/ui/patterns/status-badge'
import {
  UI_SIZE_LABELS,
  UI_SIZES,
  readUiSize,
  saveUiSize,
  subscribeUiSize,
  uiSizeAt,
  uiSizeIndex,
} from '@clara/ui/lib/ui-size'

/** A five-stop interface scale, stored per device and applied to the document root. */
export function UiSizeControl() {
  const size = useSyncExternalStore(subscribeUiSize, readUiSize, readUiSize)
  const label = UI_SIZE_LABELS[size]

  return (
    <section id="setting-ui-size" className="settings-section">
      <div className="section-head">
        <div>
          <Heading level={2}>Interface size</Heading>
          <Text as="p" variant="inherit" tone="muted">
            Scale text, controls, spacing, and icons across the interface. Corners, borders, and
            shadows stay crisp. This device keeps its own setting.
          </Text>
        </div>
        <StatusBadge tone="neutral">{label}</StatusBadge>
      </div>
      <div className="space-y-2">
        <Slider
          value={[uiSizeIndex(size)]}
          min={0}
          max={UI_SIZES.length - 1}
          step={1}
          onValueChange={([value]) => {
            if (typeof value === 'number') saveUiSize(uiSizeAt(value))
          }}
          aria-label={`Interface size: ${label}`}
        />
        <Text
          as="div"
          variant="caption"
          tone="muted"
          className="mt-2 flex items-center justify-between"
        >
          <span>Smaller</span>
          <Text
            as="span"
            variant="inherit"
            weight="medium"
            className="text-foreground"
            aria-live="polite"
          >
            {label}
          </Text>
          <span>Larger</span>
        </Text>
      </div>
    </section>
  )
}
