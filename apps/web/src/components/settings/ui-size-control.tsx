import { Slider } from '@clara/ui/components/slider'
import { Text } from '@clara/ui/components/typography'
import { UI_SIZE_LABELS, UI_SIZES, uiSizeAt, uiSizeIndex } from '@clara/ui/lib/ui-size'
import { useUiSize } from '@/features/appearance/use-ui-size'

/** A five-stop whole-interface scale, centered on the default root size. */
export function UiSizeControl() {
  const { size, setSize } = useUiSize()
  const label = UI_SIZE_LABELS[size]

  return (
    <div id="setting-ui-size" className="space-y-2">
      <div>
        <Text weight="medium">Interface size</Text>
        <Text variant="caption" tone="muted" className="mt-0.5">
          Scale layout, spacing, text, and icons across the interface. Radius, borders, and shadows
          stay crisp. This device keeps its own setting.
        </Text>
      </div>
      <div>
        <Slider
          value={[uiSizeIndex(size)]}
          min={0}
          max={UI_SIZES.length - 1}
          step={1}
          onValueChange={([value]) => {
            if (typeof value === 'number') setSize(uiSizeAt(value))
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
    </div>
  )
}
