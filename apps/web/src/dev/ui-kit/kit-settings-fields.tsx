import { MoonIcon, SunIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@clara/ui/components/select'
import { Slider } from '@clara/ui/components/slider'
import { Text } from '@clara/ui/components/typography'
import { UI_SIZE_LABELS, UI_SIZES, uiSizeAt, uiSizeIndex, type UiSize } from '@clara/ui/lib/ui-size'
import type { KitRadius } from './use-kit-theme'

export type KitSettingsFieldsProps = {
  dark: boolean
  onModeChange: (mode: 'light' | 'dark') => void
  themeId: string
  themes: readonly { id: string; name: string }[]
  onThemeChange: (themeId: string) => void
  radius: KitRadius
  radii: readonly { id: KitRadius; label: string }[]
  onRadiusChange: (radius: string) => void
  uiSize: UiSize
  onUiSizeChange: (size: string) => void
}

/** All dev-only preview controls in one form. */
export function KitSettingsFields({
  dark,
  onModeChange,
  themeId,
  themes,
  onThemeChange,
  radius,
  radii,
  onRadiusChange,
  uiSize,
  onUiSizeChange,
}: KitSettingsFieldsProps) {
  const sizeLabel = UI_SIZE_LABELS[uiSize]

  return (
    <div className="grid gap-4">
      <div className="grid gap-2">
        <Text weight="medium">Mode</Text>
        <div role="group" aria-label="Mode" className="grid grid-cols-2 gap-2">
          <Button
            type="button"
            variant={dark ? 'outline' : 'default'}
            size="sm"
            onClick={() => onModeChange('light')}
          >
            <SunIcon className="size-3.5" aria-hidden="true" />
            Light
          </Button>
          <Button
            type="button"
            variant={dark ? 'default' : 'outline'}
            size="sm"
            onClick={() => onModeChange('dark')}
          >
            <MoonIcon className="size-3.5" aria-hidden="true" />
            Dark
          </Button>
        </div>
      </div>

      <div className="grid gap-2">
        <Text weight="medium">Color theme</Text>
        <Select value={themeId} onValueChange={onThemeChange}>
          <SelectTrigger size="sm" aria-label="Color theme" className="w-full">
            <SelectValue placeholder="Theme" />
          </SelectTrigger>
          <SelectContent>
            {themes.map((theme) => (
              <SelectItem key={theme.id} value={theme.id}>
                {theme.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="grid gap-2">
        <Text weight="medium">Corner radius</Text>
        <Select value={radius} onValueChange={onRadiusChange}>
          <SelectTrigger size="sm" aria-label="Corner radius" className="w-full">
            <SelectValue placeholder="Radius" />
          </SelectTrigger>
          <SelectContent>
            {radii.map((option) => (
              <SelectItem key={option.id} value={option.id}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="grid gap-2">
        <Text weight="medium">Interface size</Text>
        <Slider
          value={[uiSizeIndex(uiSize)]}
          min={0}
          max={UI_SIZES.length - 1}
          step={1}
          onValueChange={([value]) => {
            if (typeof value === 'number') onUiSizeChange(uiSizeAt(value))
          }}
          aria-label={`Interface size: ${sizeLabel}`}
        />
        <Text as="div" variant="caption" tone="muted" className="flex items-center justify-between">
          <span>Smaller</span>
          <Text
            as="span"
            variant="inherit"
            weight="medium"
            className="text-foreground"
            aria-live="polite"
          >
            {sizeLabel}
          </Text>
          <span>Larger</span>
        </Text>
      </div>
    </div>
  )
}
