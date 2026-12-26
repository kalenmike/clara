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
import { useMatrixRain } from '@/features/background/use-matrix-rain'
import { useColorTheme, useColorThemes } from '@/features/theme/use-color-theme'
import type { ColorThemeOption } from '@/features/theme/color-theme'
import { CustomThemeDialog } from './custom-theme-dialog'
import { MessageTextSizeControl } from './message-text-size-control'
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
        <CardTitle className="flex items-center gap-2 text-sm">
          <PaletteIcon className="size-4" /> Appearance
        </CardTitle>
        <CardDescription>
          Choose a color theme, light or dark mode, whether the background is animated, and how
          large message text appears.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ThemeModePicker />

        <Separator />

        <div id="setting-color-theme" className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-medium">
              <SwatchesIcon className="size-3.5 text-muted-foreground" /> Color theme
            </div>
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

        <p className="text-[11px] text-muted-foreground">
          Every color theme has a light and dark variant. System follows your device setting. Custom
          themes are stored on this device; with Theme sync on, your hub stores them for your other
          devices.
        </p>

        <Separator />

        <div id="setting-animated-background" className="flex items-center justify-between gap-4">
          <div>
            <div className="text-sm">Use animated background</div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Show falling glyphs behind the start view and threads on this device.
            </p>
          </div>
          <Switch
            checked={matrixRain.enabled}
            onCheckedChange={matrixRain.setEnabled}
            aria-label="Use animated background"
          />
        </div>

        <Separator />

        <MessageTextSizeControl />
      </CardContent>

      <CustomThemeDialog open={importOpen} onOpenChange={setImportOpen} />
      <ThemeGalleryDialog open={galleryOpen} onOpenChange={setGalleryOpen} />
      <ThemeRemoveDialog theme={removing} onClose={() => setRemoving(null)} />
    </Card>
  )
}
