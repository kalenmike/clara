import type { FormEvent } from 'react'

import type { PairingPayload } from '@clara/shared-types'
import { Alert, AlertDescription, AlertTitle } from '@clara/ui/components/alert'
import { Button } from '@clara/ui/components/button'
import { Input } from '@clara/ui/components/input'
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
    <form onSubmit={onSubmit} className="space-y-4 rounded-xl border bg-card p-5">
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
            <span className="text-[11px] tracking-wide text-muted-foreground uppercase">
              or paste a code
            </span>
            <span className="h-px flex-1 bg-border" />
          </div>
        </>
      )}

      <div className="space-y-2">
        <label htmlFor="pairCode" className="text-xs font-medium">
          Pairing code or link
        </label>
        <Input
          id="pairCode"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder="clara1_… or a #pair=… link"
          autoComplete="off"
          spellCheck={false}
        />
        <p className="text-[11px] text-muted-foreground">
          Paste the code printed by <code>clara clients pair</code>. Adapter codes from the hub
          panel install on the harness machine instead. The key never leaves this browser.
        </p>
      </div>

      {pairing && (
        <div className="rounded-lg bg-muted px-3 py-2 text-[11px] text-muted-foreground">
          Key fingerprint <span className="font-mono text-foreground">{pairing.fingerprint}</span>
          {relayStatus ? ` · relay ${relayStatus.state}` : null}
        </div>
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
