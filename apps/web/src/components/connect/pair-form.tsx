import type { FormEvent } from 'react'

import type { PairingPayload } from '@clara/shared-types'
import { Alert, AlertDescription, AlertTitle } from '@clara/ui/components/alert'
import { Button } from '@clara/ui/components/button'
import { Input } from '@clara/ui/components/input'
import { Label } from '@clara/ui/components/label'
import { InlineCode, Text } from '@clara/ui/components/typography'
import type { RelayTransportStatus } from '@clara/sdk'
import { SpinnerIcon, LinkIcon, QrCodeIcon } from '@phosphor-icons/react'

export function PairForm({
  value,
  onChange,
  error,
  pairing,
  relayStatus,
  connecting,
  canScan,
  onScan,
  onSubmit,
}: {
  value: string
  onChange: (value: string) => void
  error: string | null
  pairing: PairingPayload | null
  relayStatus: RelayTransportStatus | null
  connecting: boolean
  canScan: boolean
  onScan: () => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
}) {
  return (
    <form onSubmit={onSubmit} className="space-y-4 rounded-popover border bg-card p-5">
      {canScan && (
        <>
          <Button
            type="button"
            variant="outline"
            className="w-full max-md:h-11"
            onClick={onScan}
            disabled={connecting}
          >
            <QrCodeIcon className="size-4" />
            Scan QR code
          </Button>

          <div className="flex items-center gap-3">
            <span className="h-px flex-1 bg-border" />
            <Text as="span" variant="caption" tone="muted" overline className="tracking-wide">
              or paste a code
            </Text>
            <span className="h-px flex-1 bg-border" />
          </div>
        </>
      )}

      <div className="space-y-2">
        <Label htmlFor="pairCode" variant="caption" className="leading-4">
          Pairing code or link
        </Label>
        <Input
          id="pairCode"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder="clara1_… or a #pair=… link"
          autoComplete="off"
          spellCheck={false}
        />
        <Text as="p" variant="caption" tone="muted">
          Paste the code printed by <InlineCode>clara clients pair</InlineCode>. Adapter codes from
          the hub panel install on the harness machine instead. The key never leaves this browser.
        </Text>
      </div>

      {pairing && (
        <Text
          as="div"
          variant="caption"
          tone="muted"
          className="rounded-popover bg-muted px-3 py-2"
        >
          Key fingerprint{' '}
          <Text as="span" variant="inherit" font="mono" className="text-foreground">
            {pairing.fingerprint}
          </Text>
          {relayStatus ? ` · relay ${relayStatus.state}` : null}
        </Text>
      )}

      {error && (
        <Alert variant="destructive">
          <AlertTitle>Pairing code</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <Button type="submit" className="w-full" disabled={connecting}>
        {connecting ? (
          <SpinnerIcon className="size-4 animate-spin" />
        ) : (
          <LinkIcon className="size-4" />
        )}
        Pair with your hub
      </Button>
    </form>
  )
}
