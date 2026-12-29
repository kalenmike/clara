import { useState, type ReactNode } from 'react'
import { WarningCircleIcon, GlobeIcon, RadioIcon, WifiHighIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import type { PanelSnapshot } from '@clara/shared-types'
import { sourceLabel } from '../../lib/format.ts'
import { findFeature } from '../../lib/feature-control.ts'
import { getPanelHubClient } from '../../lib/hub-api.ts'
import type { SetupPath, SetupState } from '../../lib/onboarding.ts'
import { usePeek } from '../../lib/peek-context.tsx'
import { ConfigEditorRow, RelayCard } from '../overview-cards.tsx'
import { Notice } from '@clara/ui/patterns/notice'
import { StatusBadge } from '@clara/ui/patterns/status-badge'
import { Heading, InlineCode, Text } from '@clara/ui/components/typography'

export function ConnectionStep({
  snapshot,
  setup,
  now,
  onChanged,
  onPathChange,
}: {
  snapshot: PanelSnapshot
  setup: SetupState
  now: number
  onChanged: () => void
  onPathChange: (path: SetupPath) => void
}) {
  const { redact } = usePeek()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string>()
  const webUrl = snapshot.config.pairingBaseUrl.value.replace(/\/+$/, '')
  const relayConfigured = snapshot.relay.configured
  const relayOnline = setup.relayReady
  const relayFeature = findFeature(snapshot.controls, 'relay')
  const localFeature = findFeature(snapshot.controls, 'local')

  const goOnline = async () => {
    setPending(true)
    setError(undefined)
    try {
      await getPanelHubClient().controls.setStopped({ stopped: false })
      onChanged()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setPending(false)
    }
  }

  const choose = (path: SetupPath) => {
    onPathChange(path)
  }

  return (
    <div className="space-y-4">
      <div>
        <Heading level={3} variant="body" className="leading-normal">
          Where will you use Clara?
        </Heading>
        <Text variant="caption" tone="muted" className="mt-1">
          Choose how your phone and other computers reach this hub. You can change it later in
          Settings.
        </Text>
      </div>

      {snapshot.controls.stopped ? (
        <Text
          as="div"
          variant="caption"
          className="flex flex-wrap items-center justify-between gap-3 rounded-popover border border-amber-200 bg-amber-50 p-3 text-amber-800 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-300"
        >
          <span className="flex items-start gap-2">
            <WarningCircleIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            External connections are off, so the relay cannot come online.
          </span>
          <Button
            type="button"
            variant="outline"
            onClick={() => void goOnline()}
            disabled={pending}
          >
            {pending ? 'Starting…' : 'Turn connections on'}
          </Button>
        </Text>
      ) : null}

      {error ? <Notice tone="danger">{redact(error)}</Notice> : null}

      <div role="radiogroup" aria-label="Connection path" className="grid gap-3 md:grid-cols-2">
        <PathChoice
          active={setup.path === 'local'}
          onSelect={() => choose('local')}
          icon={<WifiHighIcon className="size-4" aria-hidden="true" />}
          title="Local only"
          description="On this computer or its network. Nothing else to set up."
          badge={relayConfigured ? 'Relay stays available but unused' : undefined}
        />
        <PathChoice
          active={setup.path === 'relay'}
          onSelect={() => choose('relay')}
          icon={<RadioIcon className="size-4" aria-hidden="true" />}
          title="Remote via relay"
          description="From anywhere, through a relay you set up."
          badge={
            relayConfigured ? (relayOnline ? 'Relay online' : 'Relay configured') : 'Set up below'
          }
        />
      </div>

      {setup.path === 'local' && !localFeature.effective ? (
        <Notice>
          Local transport is off. Turn it on from Network before pairing a local client.
        </Notice>
      ) : null}

      {setup.path === 'relay' ? (
        <div className="space-y-3">
          {!relayFeature.desired ? (
            <Notice>
              Relay is off. Turn it on with the switch in the Relay card below, then save the URL
              and hub token.
            </Notice>
          ) : null}
          <Text
            as="div"
            variant="caption"
            className="flex flex-wrap items-center gap-2 rounded-popover border border-border bg-muted px-3 py-2"
          >
            <RadioIcon
              className="size-3.5 shrink-0 text-sky-600 dark:text-sky-400"
              aria-hidden="true"
            />
            <Text as="span" variant="inherit" weight="medium">
              Relay setup
            </Text>
            <StatusBadge tone={relayOnline ? 'success' : relayConfigured ? 'warning' : 'neutral'}>
              {relayOnline ? 'Online' : relayConfigured ? 'Not connected' : 'Not configured'}
            </StatusBadge>
            <Text as="span" variant="inherit" tone="muted">
              Save the URL and hub token. The room is generated by the hub.
            </Text>
          </Text>
          <RelayCard
            relay={snapshot.relay}
            controls={snapshot.controls}
            onChanged={onChanged}
            now={now}
          />
        </div>
      ) : null}

      <div className="rounded-popover border border-border p-3">
        <div className="flex items-start gap-2">
          <GlobeIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <Heading level={3} variant="caption" className="leading-normal">
              Pairing link preview
            </Heading>
            <Text variant="caption" tone="muted" className="mt-0.5">
              {setup.path === 'relay'
                ? 'Remote clients open this URL. Use the public HTTPS address of hosted or self-hosted client.'
                : 'Local clients open this URL. Use this machine’s address if another device on the network should open Clara.'}
            </Text>
            <InlineCode className="mt-2 block break-all px-2 py-1.5">{webUrl}/#pair=…</InlineCode>
          </div>
        </div>
        {setup.path === 'relay' && !setup.webUrlReady ? (
          <div className="mt-2">
            <Notice tone="danger">
              Use a public HTTPS Web URL that remote devices can reach, not localhost.
            </Notice>
          </div>
        ) : null}
        <div className="mt-3 border-t border-border pt-3">
          <ConfigEditorRow
            id="setup-web-url"
            label="Web URL"
            field="pairingBaseUrl"
            value={snapshot.config.pairingBaseUrl.value}
            source={snapshot.config.pairingBaseUrl.source}
            sourceText={sourceLabel(snapshot.config.pairingBaseUrl.source)}
            hint="Pairing links open this URL."
            savedHint="Saved in server.json."
            defaultHint="Using the local default."
            envHint="Set by CLARA_PAIRING_BASE_URL. Remove it and restart the hub service to edit here."
            placeholder="https://clara.example"
            mono
            onChanged={onChanged}
          />
        </div>
      </div>

      {setup.path === undefined ? (
        <Text variant="caption" tone="muted">
          Choose Local only or Remote via relay to continue. This choice is saved on this browser.
        </Text>
      ) : null}
    </div>
  )
}

function PathChoice({
  active,
  onSelect,
  icon,
  title,
  description,
  badge,
}: {
  active: boolean
  onSelect: () => void
  icon: ReactNode
  title: string
  description: string
  badge?: string
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      role="radio"
      aria-checked={active}
      onClick={onSelect}
      className={`block h-auto w-full rounded-control border p-3 text-left font-normal whitespace-normal transition active:translate-y-0 ${
        active ? 'border-primary bg-primary/10' : 'border-border hover:border-border'
      }`}
    >
      <Text as="span" variant="caption" weight="semibold" className="flex items-center gap-2">
        <span className="text-muted-foreground">{icon}</span>
        {title}
        {badge ? <StatusBadge tone={active ? 'info' : 'neutral'}>{badge}</StatusBadge> : null}
      </Text>
      <Text as="span" variant="caption" tone="muted" className="mt-1 block">
        {description}
      </Text>
    </Button>
  )
}
