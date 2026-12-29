import { useState } from 'react'
import { Navigate, useLocation } from 'react-router'
import { ClaraMark } from '@/components/brand/clara-mark'
import { ClaraWordmark } from '@/components/brand/clara-wordmark'
import { ConnectionSplash } from '@/components/connect/connection-splash'
import { PairForm } from '@/components/connect/pair-form'
import { QrScanDialog } from '@/components/connect/qr-scan-dialog'
import { AppFooter } from '@/components/pwa/app-footer'
import { Alert, AlertDescription, AlertTitle } from '@clara/ui/components/alert'
import { Text } from '@clara/ui/components/typography'
import { DesktopOnboarding } from '@/components/desktop-onboarding/desktop-onboarding'
import { usePairingForm } from '@/features/pairing/use-pairing-form'
import { isCameraScanningAvailable } from '@/lib/qr-scan'
import { useClaraConnection } from '@clara/sdk-react'

export function ConnectPage() {
  const location = useLocation()
  const { status, error, attempt, booting, bootSource, relayStatus } = useClaraConnection()
  const form = usePairingForm()
  // Desktop setup keeps this page after connecting, to add a first harness.
  const [held, setHeld] = useState(false)

  const target = (location.state as { from?: string } | null)?.from ?? '/'
  const connecting = status === 'connecting'
  const canScan = isCameraScanningAvailable()

  if (status === 'connected' && !held) return <Navigate to={target} replace />

  if (booting) {
    const label = bootSource === 'pairing-link' || attempt ? 'Connecting…' : 'Checking connection…'
    return <ConnectionSplash label={label} />
  }

  return (
    <div className="h-full overflow-y-auto overscroll-none bg-background text-foreground">
      <div className="flex min-h-full flex-col">
        <div className="flex flex-1 items-center justify-center px-4 py-10">
          <div className="w-full max-w-lg space-y-6">
            <div className="flex items-center gap-3">
              <ClaraMark className="size-10" />
              <div>
                <Text as="span" variant="display">
                  <ClaraWordmark />
                </Text>
                <Text as="p" variant="caption" tone="muted">
                  Clarity and order, wherever you work.
                </Text>
              </div>
            </div>

            <DesktopOnboarding fresh={bootSource === null && !error} onHold={setHeld}>
              {error && (
                <Alert variant="destructive">
                  <AlertTitle>Connection failed</AlertTitle>
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}

              <PairForm
                value={form.value}
                onChange={form.changeValue}
                error={form.error}
                pairing={form.pairing}
                relayStatus={relayStatus}
                connecting={connecting}
                canScan={canScan}
                onScan={form.openScanner}
                onSubmit={form.submit}
              />
            </DesktopOnboarding>

            <QrScanDialog
              open={form.scanOpen}
              onOpenChange={form.setScanOpen}
              onDetected={form.scan}
              scanError={form.scanError}
              onScanRetry={form.resetScanError}
            />

            <Text as="p" variant="caption" tone="muted" className="text-center">
              The relay only sees encrypted frames. Your harness credentials never leave the home
              server.
            </Text>
          </div>
        </div>

        <AppFooter />
      </div>
    </div>
  )
}
