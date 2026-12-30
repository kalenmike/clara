import { useState } from 'react'

import { Button } from '@clara/ui/components/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@clara/ui/components/card'
import { Separator } from '@clara/ui/components/separator'
import { Switch } from '@clara/ui/components/switch'
import { Text } from '@clara/ui/components/typography'
import { useMatrixRain } from '@/features/background/use-matrix-rain'
import { useColorTheme, useColorThemes } from '@/features/theme/use-color-theme'
import type { ColorThemeOption } from '@/features/theme/color-theme'
import { CustomThemeDialog } from './custom-theme-dialog'
import { MessageTextSizeControl } from './message-text-size-control'
import { UiSizeControl } from './ui-size-control'
import { ThemeGalleryDialog } from './theme-gallery-dialog'
import { ThemeModePicker } from './theme-mode-picker'
import { ThemeOptionGrid } from './theme-option-grid'
import { ThemeRemoveDialog } from './theme-remove-dialog'
import { PaletteIcon, StorefrontIcon, SwatchesIcon, UploadIcon } from '@phosphor-icons/react'

export function ThemeCard() {
  const { theme, setTheme } = useColorTheme()
  const themes = useColorThemes()
  const matrixRain = useMatrixRain()
  const [importOpen, setImportOpen] = useState(false)
  const [galleryOpen, setGalleryOpen] = useState(false)
  const [removing, setRemoving] = useState<ColorThemeOption | null>(null)

  return (
    <Card>
      <CardHeader>
        <CardTitle variant="body" className="flex items-center gap-2">
          <PaletteIcon className="size-4" /> Appearance
        </CardTitle>
        <CardDescription>
          Choose a color theme, light or dark mode, whether the background is animated, and how
          large the interface and message text appear.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ThemeModePicker />

        <Separator />

        <div id="setting-color-theme" className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Text as="div" variant="caption" weight="medium" className="flex items-center gap-2">
              <SwatchesIcon className="size-3.5 text-muted-foreground" /> Color theme
            </Text>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => setGalleryOpen(true)}>
                <StorefrontIcon className="size-3.5" />
                Browse themes
              </Button>
              <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}>
                <UploadIcon className="size-3.5" />
                Import theme
              </Button>
            </div>
          </div>
          <ThemeOptionGrid
            themes={themes}
            selected={theme}
            onSelect={setTheme}
            onRemove={setRemoving}
          />
        </div>

        <Text variant="caption" tone="muted">
          Every color theme has a light and dark variant. System follows your device setting. Custom
          themes are stored on this device; with Theme sync on, your hub stores them for your other
          devices.
        </Text>

        <Separator />

        <div id="setting-animated-background" className="flex items-center justify-between gap-4">
          <div>
            <Text>Use animated background</Text>
            <Text variant="caption" tone="muted" className="mt-0.5">
              Show falling glyphs behind the start view and threads on this device.
            </Text>
          </div>
          <Switch
            checked={matrixRain.enabled}
            onCheckedChange={matrixRain.setEnabled}
            aria-label="Use animated background"
          />
        </div>

        <Separator />

        <MessageTextSizeControl />

        <Separator />

        <UiSizeControl />
      </CardContent>

      <CustomThemeDialog open={importOpen} onOpenChange={setImportOpen} />
      <ThemeGalleryDialog open={galleryOpen} onOpenChange={setGalleryOpen} />
      <ThemeRemoveDialog theme={removing} onClose={() => setRemoving(null)} />
    </Card>
  )
}
