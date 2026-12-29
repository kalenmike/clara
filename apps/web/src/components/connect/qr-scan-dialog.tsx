import { Alert, AlertDescription, AlertTitle } from '@clara/ui/components/alert'
import { Button } from '@clara/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import { InlineCode, Text } from '@clara/ui/components/typography'
import { useQrScanner } from '@/features/connect/use-qr-scanner'
import type { QrScanStage } from '@/lib/qr-scan'
import { SpinnerIcon, ArrowsClockwiseIcon, QrCodeIcon } from '@phosphor-icons/react'

const STARTING_LABEL: Record<QrScanStage, string> = {
  camera: 'Requesting camera access…',
  preview: 'Starting the camera preview…',
  decoder: 'Preparing the scanner…',
}

export function QrScanDialog({
  open,
  onOpenChange,
  onDetected,
  scanError,
  onScanRetry,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onDetected: (value: string) => boolean
  scanError: string | null
  onScanRetry: () => void
}) {
  const { videoRef, status, stage, error, retry, attempt } = useQrScanner({
    active: open,
    onDetected,
  })

  const retryScan = () => {
    onScanRetry()
    retry()
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto p-0 sm:max-w-md">
        <DialogHeader className="p-4 pb-2">
          <DialogTitle className="flex items-center gap-2">
            <QrCodeIcon className="size-4" />
            Scan pairing QR
          </DialogTitle>
          <DialogDescription>
            Point the camera at the QR code printed by <InlineCode>clara clients pair</InlineCode>.
            The code is decoded on this device and never uploaded.
          </DialogDescription>
        </DialogHeader>

        <div className="relative aspect-[4/3] w-full overflow-hidden bg-black">
          <video
            key={attempt}
            ref={videoRef}
            aria-hidden
            className="size-full object-cover"
            muted
            playsInline
            autoPlay
          />

          <div aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center">
            <div className="aspect-square w-3/5 rounded-popover border-2 border-white/80 shadow-[0_0_0_999px_rgba(0,0,0,0.35)]" />
          </div>

          {status === 'starting' && (
            <div className="absolute inset-0 grid place-items-center bg-black/40">
              <Text as="span" variant="caption" className="flex items-center gap-2 text-white">
                <SpinnerIcon className="size-4 animate-spin" />
                {STARTING_LABEL[stage ?? 'camera']}
              </Text>
            </div>
          )}

          {status === 'error' && (
            <Text
              as="div"
              variant="caption"
              className="absolute inset-0 grid place-items-center bg-black/75 p-6 text-center text-white"
            >
              {error}
            </Text>
          )}
        </div>

        <div aria-live="polite" className="px-4">
          {status === 'error' ? (
            <Text as="p" variant="caption" tone="muted" className="text-center">
              Camera scanning is unavailable right now.
            </Text>
          ) : scanError ? (
            <Alert variant="destructive">
              <AlertTitle>Pairing code</AlertTitle>
              <AlertDescription>{scanError}</AlertDescription>
            </Alert>
          ) : (
            <Text as="p" variant="caption" tone="muted" className="text-center">
              {status === 'scanning'
                ? 'Looking for a browser pairing code…'
                : 'Allow the camera prompt if iPhone asks.'}
            </Text>
          )}
        </div>

        <DialogFooter className="p-4 pt-0">
          {status === 'error' && (
            <Button type="button" variant="outline" className="max-md:h-11" onClick={retryScan}>
              <ArrowsClockwiseIcon className="size-4" />
              Try again
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            className="max-md:h-11"
            onClick={() => onOpenChange(false)}
          >
            Paste a code instead
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
