import { useState } from 'react'
import { Button } from '@clara/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import { Text } from '@clara/ui/components/typography'
import { removeCustomTheme, type ColorThemeOption } from '@/features/theme/color-theme'

type ThemeRemoveDialogProps = {
  theme: ColorThemeOption | null
  onClose: () => void
}

export function ThemeRemoveDialog({ theme, onClose }: ThemeRemoveDialogProps) {
  const [error, setError] = useState<string | null>(null)

  function close() {
    setError(null)
    onClose()
  }

  async function confirm() {
    if (!theme) return
    if (!(await removeCustomTheme(theme.value))) {
      setError('Clara could not remove this theme file from the config folder.')
      return
    }
    close()
  }

  return (
    <Dialog
      open={theme !== null}
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Remove {theme?.label ?? 'this theme'}?</DialogTitle>
          <DialogDescription>
            Clara deletes this theme file from this device's config folder. Other devices keep their
            own copies, and the shared active theme switches to Clara if this was the active theme.
          </DialogDescription>
        </DialogHeader>
        {error && (
          <Text role="alert" variant="caption" tone="destructive">
            {error}
          </Text>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button type="button" variant="destructive" onClick={() => void confirm()}>
            Remove
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
