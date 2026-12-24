import { Alert, AlertDescription } from '@clara/ui/components/alert'
import { Button } from '@clara/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import { hubInstallCommand } from '@/lib/desktop-onboarding'
import { CommandLine } from './command-line'

/** Shown when this computer has no hub. Closing it leaves the code form. */
export function InstallHubDialog({
  busy,
  error,
  onCheck,
  onUseCode,
}: {
  busy: boolean
  error: string | null
  onCheck: () => void
  onUseCode: () => void
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onUseCode()}>
      <DialogContent className="sm:max-w-md" data-clara-desktop-onboarding="install">
        <DialogHeader>
          <DialogTitle>Install the hub first</DialogTitle>
          <DialogDescription>
            Clara needs a hub, the service that runs your agents. There is none on this computer. To
            install it here, run this in a terminal, then check again.
          </DialogDescription>
        </DialogHeader>
        <CommandLine command={hubInstallCommand()} />
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <div className="space-y-2">
          <Button className="w-full" disabled={busy} onClick={onCheck}>
            {busy ? 'Checking…' : 'Check again'}
          </Button>
          <Button variant="outline" className="w-full" onClick={onUseCode}>
            My hub is on another computer
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
