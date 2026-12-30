import { useState } from 'react'
import { GearIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import { Heading, Text } from '@clara/ui/components/typography'
import type { UiSize } from '@clara/ui/lib/ui-size'
import { KitSettingsFields } from './kit-settings-fields'
import type { KitRadius } from './use-kit-theme'

type KitHeaderProps = {
  total: number
  visible: number
  missingDemos: number
  view?: string
  themeId: string
  themes: readonly { id: string; name: string }[]
  onThemeChange: (themeId: string) => void
  radius: KitRadius
  radii: readonly { id: KitRadius; label: string }[]
  onRadiusChange: (radius: string) => void
  uiSize: UiSize
  onUiSizeChange: (size: string) => void
  dark: boolean
  onModeChange: (mode: 'light' | 'dark') => void
}

export function KitHeader(props: KitHeaderProps) {
  const { total, visible, missingDemos, view, ...settings } = props
  const [settingsOpen, setSettingsOpen] = useState(false)

  return (
    <header className="shrink-0 border-b border-border bg-background px-6 py-4">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
        <div>
          <Text as="p" variant="micro" tone="muted" weight="semibold" overline>
            Dev only
          </Text>
          <Heading level={1} variant="title" className="tracking-normal">
            Clara UI kit
          </Heading>
          <Text as="p" variant="caption" tone="muted" className="mt-0.5">
            {view ? (
              <>{view} · rendered with the active theme</>
            ) : (
              <>
                Auto-discovered from packages/ui ·{' '}
                {visible === total ? `${total} modules` : `${visible} of ${total} modules`} ·{' '}
                {missingDemos === 0 ? 'all demos present' : `${missingDemos} missing demos`}
              </>
            )}
          </Text>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Open UI kit settings"
          title="UI kit settings"
          onClick={() => setSettingsOpen(true)}
        >
          <GearIcon className="size-4" aria-hidden="true" />
        </Button>
      </div>
      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>UI kit settings</DialogTitle>
            <DialogDescription>
              Preview the palette, mode, corner radius, and interface size. These choices stay local
              to the dev UI kit.
            </DialogDescription>
          </DialogHeader>
          <KitSettingsFields {...settings} />
          <DialogFooter showCloseButton />
        </DialogContent>
      </Dialog>
    </header>
  )
}
