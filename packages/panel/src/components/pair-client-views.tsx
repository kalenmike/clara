import { CheckIcon, CircleNotchIcon, QrCodeIcon, XIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { QRCodeSVG } from 'qrcode.react'
import type { PanelDevicePairing } from '@clara/shared-types'
import type { BrowserPairingConnection } from '../lib/browser-pairing.ts'
import { formatRelative } from '../lib/format.ts'
import { usePeek } from '../lib/peek-context.tsx'
import type { ClientPairingFlow } from '../lib/use-client-pairing.ts'
import { CopyButton } from '@clara/ui/patterns/copy-button'
import { Notice } from '@clara/ui/patterns/notice'
import { Heading, Text, TextLink } from '@clara/ui/components/typography'

export function PairClientHeader({
  pending,
  onClose,
}: {
  pending: ClientPairingFlow['pending']
  onClose: () => void
}) {
  return (
    <header className="panel-setup-head">
      <div className="min-w-0">
        <Text as="div" variant="micro" tone="muted" weight="semibold" overline>
          Clients
        </Text>
        <Heading level={2} id="panel-pair-title" variant="reading" className="mt-0.5 leading-snug">
          Pair a client
        </Heading>
        <Text variant="caption" tone="muted" className="mt-1">
          Create a one-time link, code, or QR for a browser or installed app
        </Text>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={onClose}
        aria-label="Close pairing dialog"
        disabled={pending !== undefined}
        className="shrink-0"
      >
        {pending === 'close' ? (
          <CircleNotchIcon className="size-4 animate-spin" aria-hidden="true" />
        ) : (
          <XIcon className="size-4" aria-hidden="true" />
        )}
      </Button>
    </header>
  )
}

function PairClientSetupView({ flow }: { flow: ClientPairingFlow }) {
  return (
    <div className="space-y-4">
      {flow.notice ? <Notice>{flow.notice}</Notice> : null}
      <div>
        <div
          className="inline-flex rounded-control border border-border p-0.5"
          role="group"
          aria-label="Connection type"
        >
          <TransportButton
            active={flow.transport === 'relay'}
            disabled={!flow.relayUsable}
            onClick={() => flow.setTransport('relay')}
          >
            Relay
          </TransportButton>
          <TransportButton
            active={flow.transport === 'local'}
            disabled={!flow.localAvailable}
            onClick={() => flow.setTransport('local')}
          >
            Local
          </TransportButton>
        </div>
        <Text variant="caption" tone="muted" className="mt-2">
          {flow.helper}
        </Text>
      </div>
    </div>
  )
}

export function PairClientContent({ flow, now }: { flow: ClientPairingFlow; now: number }) {
  const { redact } = usePeek()

  return (
    <div className="space-y-3">
      {flow.error ? <Notice tone="danger">{redact(flow.error)}</Notice> : null}
      {flow.pairing ? (
        <PairClientPairingView
          pairing={flow.pairing}
          connection={flow.connection}
          expired={flow.expired}
          now={now}
        />
      ) : (
        <PairClientSetupView flow={flow} />
      )}
    </div>
  )
}

function PairClientPairingView({
  pairing,
  connection,
  expired,
  now,
}: {
  pairing: PanelDevicePairing
  connection?: BrowserPairingConnection
  expired: boolean
  now: number
}) {
  if (expired) {
    return <Notice>This pairing link expired. Create a new one to enroll a client.</Notice>
  }

  return (
    <div className="flex flex-col items-center gap-3 text-center">
      <div className="w-fit max-w-full rounded-popover bg-white p-3">
        <QRCodeSVG
          value={pairing.link}
          size={288}
          level="L"
          marginSize={2}
          className="h-auto max-w-full"
          title="Clara browser pairing QR code"
        />
      </div>
      <Text as="span" variant="caption">
        <TextLink href={pairing.link} target="_blank" rel="noreferrer" variant="quiet">
          Open Link
        </TextLink>
      </Text>
      <Text variant="caption" tone="muted">
        Expires {formatRelative(pairing.expiresAt, now)}. It enrolls one client.
      </Text>
      <Text
        variant="caption"
        weight={connection ? 'medium' : 'normal'}
        className={`flex items-center gap-1.5 ${
          connection ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground'
        }`}
      >
        {connection ? (
          <>
            <CheckIcon className="size-3.5" aria-hidden="true" />
            Connected
            {connection.label ? ` · ${connection.label}` : null}
          </>
        ) : (
          <>
            <CircleNotchIcon className="size-3.5 animate-spin" aria-hidden="true" />
            Waiting to connect…
          </>
        )}
      </Text>
    </div>
  )
}

export function PairClientFooter({ flow }: { flow: ClientPairingFlow }) {
  if (flow.pairing) {
    if (flow.connection || flow.expired) {
      return (
        <footer className="panel-setup-foot">
          <div className="flex w-full items-center justify-end gap-2">
            {flow.expired ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => void flow.startOver()}
                disabled={flow.pending !== undefined}
              >
                Create new link
              </Button>
            ) : null}
            <Button
              type="button"
              onClick={() => void flow.close()}
              disabled={flow.pending !== undefined}
            >
              {flow.pending === 'close' ? (
                <CircleNotchIcon className="size-3.5 animate-spin" aria-hidden="true" />
              ) : null}
              {flow.expired ? 'Close' : 'Done'}
            </Button>
          </div>
        </footer>
      )
    }

    return (
      <footer className="panel-setup-foot">
        <div className="grid w-full grid-cols-2 gap-2">
          <CopyButton
            value={flow.pairing.code}
            label="Copy code"
            variant="block"
            onError={flow.reportError}
          />
          <CopyButton
            value={flow.pairing.link}
            label="Copy link"
            variant="block"
            onError={flow.reportError}
          />
        </div>
      </footer>
    )
  }

  return (
    <footer className="panel-setup-foot">
      <div className="flex w-full justify-end">
        <Button
          type="button"
          onClick={() => void flow.create()}
          disabled={!flow.canPair || flow.pending !== undefined}
        >
          {flow.pending === 'create' ? (
            <CircleNotchIcon className="size-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <QrCodeIcon className="size-3.5" aria-hidden="true" />
          )}
          {flow.pending === 'create' ? 'Preparing…' : 'Create pairing link'}
        </Button>
      </div>
    </footer>
  )
}

function TransportButton({
  active,
  disabled,
  onClick,
  children,
}: {
  active: boolean
  disabled: boolean
  onClick: () => void
  children: string
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={`h-auto rounded-control px-2.5 py-1 font-medium transition active:translate-y-0 ${
        active
          ? 'bg-primary text-primary-foreground'
          : 'text-foreground enabled:cursor-pointer enabled:hover:state-hover'
      } disabled:cursor-not-allowed disabled:opacity-40`}
    >
      {children}
    </Button>
  )
}
