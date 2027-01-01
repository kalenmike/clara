import {
  ArrowClockwiseIcon,
  ArrowsClockwiseIcon,
  CircleNotchIcon,
  DotsThreeIcon,
} from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import type { PanelHarness, PanelInstallInfo } from '@clara/shared-types'
import { formatMegabytes, formatRelative, formatTimestamp } from '../lib/format.ts'
import {
  adapterConnectionState,
  harnessTransportLabel,
  type HarnessAdapterRow,
} from '../lib/harness-adapters.ts'
import { harnessState } from '../lib/harness-state.ts'
import { harnessIsOnline } from '../lib/harness-lifecycle.ts'
import { adapterUpdate } from '../lib/install.ts'
import { usePeek } from '../lib/peek-context.tsx'
import { AdapterLifecycleButton, type AdapterForward } from './adapter-lifecycle-button.tsx'
import { HarnessLogo } from './harness-logo.tsx'
import { StatusBadge } from '@clara/ui/patterns/status-badge'
import { ListItem, Text } from '@clara/ui/components/typography'

const TRANSFER_MISSING =
  'Traffic counters are unavailable while traffic monitoring is off or the adapter is offline.'

export type AdapterMiniCardActions = {
  onSettings: (id: string) => void
  onTest: (connection: PanelHarness) => void
  onUpdate: (connection: PanelHarness, to: string) => void
  onStart: (forward: AdapterForward) => void
  onStop: (forward: AdapterForward) => void
  onLocalStart: (connection: PanelHarness) => void
  onLocalStop: (connection: PanelHarness) => void
}

/**
 * One paired adapter as a fixed-width card, so several sit side by side under
 * the device that runs them. The card carries identity, live traffic, last
 * sighting, and the lifecycle button; everything else lives in the settings
 * dialog behind the ellipsis.
 */
export function AdapterMiniCard({
  row,
  forward,
  local = false,
  enabled,
  installInfo,
  pending,
  forwardPending,
  updating,
  now,
  onSettings,
  onTest,
  onUpdate,
  onStart,
  onStop,
  onLocalStart,
  onLocalStop,
}: {
  row: HarnessAdapterRow
  forward?: AdapterForward
  /** Whether this adapter runs on the hub machine. */
  local?: boolean
  enabled: boolean
  installInfo?: PanelInstallInfo
  /** Pending action from the adapter hook (`test:<id>`, `update:<id>`, …). */
  pending?: string
  /** Pending action from the SSH link hook (`start:<link>:<harness>`, …). */
  forwardPending?: string
  updating: boolean
  now: number
} & AdapterMiniCardActions) {
  const { redact } = usePeek()
  const { harness, forgotten } = row
  const name = harness.label?.trim() || harness.kind
  const title = `${name}${harness.harnessVersion ? ` · ${harness.harnessVersion}` : ''}`
  const transport = harnessTransportLabel(row.transport)
  const adapterVersion = harness.adapterVersion ? `v${harness.adapterVersion}` : 'version unknown'
  const connectionState = adapterConnectionState(harness)
  const status = harnessState(harness, enabled)
  const published = adapterUpdate(installInfo, harness)
  const latest = published.latest
  const updateAvailable =
    enabled &&
    installInfo?.available === true &&
    harnessIsOnline(harness) &&
    !forgotten &&
    published.available
  const busy = pending !== undefined || updating
  const testing = pending === `test:${harness.id}`
  const total =
    row.bytesIn !== undefined && row.bytesOut !== undefined ? row.bytesIn + row.bytesOut : undefined

  return (
    <ListItem
      className={`flex w-full shrink-0 flex-col sm:w-[17rem] gap-2 rounded-popover border border-border bg-muted/20 p-2.5 ${
        forgotten ? 'text-muted-foreground' : ''
      }`}
      aria-label={`${name} adapter`}
    >
      <div className="flex items-start gap-2">
        <HarnessLogo kind={harness.kind} className="mt-0.5 size-5 shrink-0" />
        <div className="min-w-0 flex-1">
          <Text
            as="span"
            variant="caption"
            weight="medium"
            className="block truncate"
            title={title}
          >
            {title}
          </Text>
          <div
            className="mt-0.5 flex min-w-0 items-center gap-1.5"
            title={`${transport} · ${adapterVersion}`}
          >
            <Text as="span" variant="micro" tone="muted" className="shrink-0 capitalize">
              {transport}
            </Text>
            <Text as="span" variant="micro" font="mono" tone="muted" className="truncate">
              {adapterVersion}
            </Text>
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="-mr-1 -mt-0.5 shrink-0 text-muted-foreground"
          aria-label={`Settings for ${name}`}
          title="Adapter settings"
          onClick={() => onSettings(harness.id)}
        >
          <DotsThreeIcon className="size-4" weight="bold" aria-hidden="true" />
        </Button>
      </div>

      {!forgotten && (harness.outdated || updating || (updateAvailable && latest)) ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {harness.outdated ? <StatusBadge tone="warning">Outdated</StatusBadge> : null}
          {updating ? (
            <Text as="span" variant="micro" tone="muted" className="inline-flex items-center gap-1">
              <CircleNotchIcon className="size-3 animate-spin" aria-hidden="true" />
              Updating…
            </Text>
          ) : updateAvailable && latest ? (
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="h-5 px-1.5 text-muted-foreground hover:text-foreground"
              onClick={() => onUpdate(harness, latest)}
              disabled={busy}
            >
              <ArrowsClockwiseIcon className="size-3" aria-hidden="true" />
              Update to v{latest}
            </Button>
          ) : (
            <Text
              as="span"
              variant="micro"
              font="mono"
              className="truncate text-amber-700 dark:text-amber-300"
            >
              {`clara adapters upgrade ${harness.kind}`}
            </Text>
          )}
        </div>
      ) : null}

      {connectionState === 'online' ? (
        <div
          className="space-y-1"
          title={row.requests !== undefined ? `${row.requests} requests` : undefined}
        >
          <TransferBar label="IN" bytes={row.bytesIn} total={total} />
          <TransferBar label="OUT" bytes={row.bytesOut} total={total} />
        </div>
      ) : (
        <div className="flex min-h-[2.125rem] items-center justify-center rounded-control bg-muted/40 px-2 py-1">
          <StatusBadge
            tone={
              connectionState === 'error'
                ? 'danger'
                : connectionState === 'starting' || connectionState === 'stopping'
                  ? 'info'
                  : 'neutral'
            }
          >
            {connectionState === 'error'
              ? 'Error'
              : connectionState === 'starting'
                ? 'Starting…'
                : connectionState === 'stopping'
                  ? 'Stopping…'
                  : connectionState === 'forgotten'
                    ? 'Forgotten'
                    : 'Offline'}
          </StatusBadge>
        </div>
      )}

      {connectionState === 'error' && status.detail ? (
        <Text variant="micro" className="text-red-700 dark:text-red-300">
          {redact(status.detail)}
        </Text>
      ) : null}

      <Text
        as="div"
        variant="caption"
        tone="muted"
        className="flex items-center justify-between gap-2"
      >
        <span
          className="truncate"
          title={row.lastSeenAt ? formatTimestamp(row.lastSeenAt) : undefined}
        >
          Last seen · {row.lastSeenAt ? formatRelative(row.lastSeenAt, now) : 'Never'}
        </span>
        {!forgotten ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="shrink-0 text-muted-foreground"
            title={
              status.key === 'unreachable'
                ? 'Retry the harness check'
                : 'Test the harness connection'
            }
            aria-label={
              status.key === 'unreachable'
                ? `Retry the harness check for ${name}`
                : `Test the harness connection for ${name}`
            }
            onClick={() => onTest(harness)}
            disabled={busy}
          >
            {testing ? (
              <CircleNotchIcon className="size-3 animate-spin" aria-hidden="true" />
            ) : (
              <ArrowClockwiseIcon className="size-3" aria-hidden="true" />
            )}
          </Button>
        ) : null}
      </Text>

      {forward?.adapter.error ? (
        <Text variant="micro" className="text-red-700 dark:text-red-300">
          {redact(forward.adapter.error)}
        </Text>
      ) : null}

      {!forgotten ? (
        <AdapterLifecycleButton
          harness={harness}
          name={name}
          forward={forward}
          local={local}
          pending={forwardPending}
          localPending={pending}
          onStart={onStart}
          onStop={onStop}
          onLocalStart={() => onLocalStart(harness)}
          onLocalStop={() => onLocalStop(harness)}
        />
      ) : null}
    </ListItem>
  )
}

function TransferBar({
  label,
  bytes,
  total,
}: {
  label: 'IN' | 'OUT'
  bytes?: number
  total?: number
}) {
  const available = bytes !== undefined && total !== undefined
  const percent =
    bytes !== undefined && total !== undefined && total > 0
      ? Math.min(100, Math.max(0, (bytes / total) * 100))
      : 0
  const text = bytes !== undefined && total !== undefined ? formatMegabytes(bytes) : '—'
  const tone = label === 'IN' ? 'bg-sky-500' : 'bg-emerald-500'

  return (
    <div className="flex items-center gap-2" title={available ? undefined : TRANSFER_MISSING}>
      <Text
        as="span"
        variant="micro"
        font="mono"
        tone="muted"
        overline
        className="w-6 shrink-0 tracking-wide"
      >
        {label}
      </Text>
      <div
        className="h-1.5 min-w-8 flex-1 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-label={`${label} data transfer`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(percent)}
        aria-valuetext={available ? text : 'Not available'}
      >
        <div className={`h-full rounded-full ${tone}`} style={{ width: `${percent}%` }} />
      </div>
      <Text as="span" variant="micro" font="mono" className="w-14 shrink-0 text-right tabular-nums">
        {text}
      </Text>
    </div>
  )
}
