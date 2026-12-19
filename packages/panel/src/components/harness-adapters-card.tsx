import { useState } from 'react'
import {
  ArrowClockwiseIcon,
  ArrowsClockwiseIcon,
  CircleNotchIcon,
  GearSixIcon,
  PlugsConnectedIcon,
} from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import type { PanelClientInfo, PanelHarness, PanelInstallInfo } from '@clara/shared-types'
import { formatMegabytes, formatRelative, formatTimestamp } from '../lib/format.ts'
import {
  adapterConnectionState,
  harnessAdapterRows,
  harnessTransportLabel,
  type HarnessAdapterRow,
} from '../lib/harness-adapters.ts'
import { harnessState } from '../lib/harness-state.ts'
import { adapterUpdate } from '../lib/install.ts'
import { useHarnessAdapters, type HarnessAdapterUpdate } from '../lib/use-harness-adapters.ts'
import { ConfirmDialog } from './confirm-dialog.tsx'
import { HarnessAdapterDialog } from './harness-adapter-dialog.tsx'
import { HarnessLogo } from './harness-logo.tsx'
import { Badge, CardBody, PanelCard, EmptyState, Notice } from './primitives.tsx'

const TRANSFER_MISSING =
  'Traffic counters are unavailable while traffic monitoring is off or the adapter is offline.'

export function HarnessAdaptersCard({
  harnesses,
  clients,
  enabled,
  onChanged,
  now,
  highlightedHarnessId,
  onHoverHarness,
}: {
  harnesses: PanelHarness[]
  clients: PanelClientInfo[]
  enabled: boolean
  onChanged: () => void
  now: number
  highlightedHarnessId?: string
  onHoverHarness?: (id: string | undefined) => void
}) {
  const adapters = useHarnessAdapters({ harnesses, enabled, onChanged })
  const rows = harnessAdapterRows(harnesses, clients)
  const [dialogId, setDialogId] = useState<string>()
  const [forgetId, setForgetId] = useState<string>()
  const [deleteId, setDeleteId] = useState<string>()

  const active = rows.filter((row) => !row.forgotten).length
  const forgotten = rows.length - active
  const dialogRow = rows.find((row) => row.harness.id === dialogId)
  const forgetHarness = harnesses.find((harness) => harness.id === forgetId)
  const deleteHarness = harnesses.find((harness) => harness.id === deleteId)

  return (
    <PanelCard
      title="Harness Adapters"
      description="Paired adapters and the live connection each one carries to the hub"
      icon={<PlugsConnectedIcon className="size-4" aria-hidden="true" />}
      action={
        <span className="inline-flex items-center gap-1">
          <Badge tone={active > 0 ? 'info' : 'neutral'}>{active} active</Badge>
          {forgotten > 0 ? <Badge tone="neutral">{forgotten} forgotten</Badge> : null}
        </span>
      }
    >
      <CardBody>
        {adapters.error ? <Notice tone="danger">{adapters.redact(adapters.error)}</Notice> : null}
        {adapters.update ? (
          <Notice tone="warning">
            {adapters.redact(
              `Updating ${adapters.update.kind} from v${adapters.update.from} to v${adapters.update.to}. The adapter will restart and reconnect.`
            )}
          </Notice>
        ) : null}
        {adapters.updateFailure ? (
          <Notice tone="danger">
            {adapters.redact(adapters.updateFailure.message)}
            {adapters.repair ? (
              <div className="mt-1 break-all font-mono text-[10px] text-foreground">
                {adapters.repair}
              </div>
            ) : null}
          </Notice>
        ) : null}
        {adapters.test ? (
          <Notice tone={adapters.test.ok ? 'warning' : 'danger'}>
            {adapters.test.ok ? (
              `Connection ok${adapters.test.version ? ` · ${adapters.test.version}` : ''} · ${adapters.test.latencyMs} ms`
            ) : adapters.testCopy ? (
              <>
                <div>{adapters.redact(adapters.testCopy.title)}</div>
                {adapters.testCopy.detail ? (
                  <div className="mt-0.5 font-mono text-[10px] text-foreground">
                    {adapters.redact(adapters.testCopy.detail)}
                  </div>
                ) : null}
              </>
            ) : (
              adapters.redact(`${adapters.test.message ?? adapters.test.code}`)
            )}
          </Notice>
        ) : null}

        {rows.length === 0 ? (
          <EmptyState>
            No harness adapter is paired yet. Use Pair Harness, then install the adapter on the
            machine that runs it.
          </EmptyState>
        ) : (
          <AdapterTable
            rows={rows}
            enabled={enabled}
            installInfo={adapters.installInfo}
            pending={adapters.pending}
            update={adapters.update}
            now={now}
            highlightedHarnessId={highlightedHarnessId}
            onHoverHarness={onHoverHarness}
            onTest={(connection) => void adapters.runTest(connection)}
            onUpdate={(connection, to) => adapters.setUpdateTarget({ connection, to })}
            onSettings={(id) => setDialogId(id)}
          />
        )}

        <HarnessAdapterDialog
          open={dialogRow != null}
          row={dialogRow}
          enabled={enabled}
          now={now}
          onClose={() => setDialogId(undefined)}
          onChanged={onChanged}
          onForget={(harness) => setForgetId(harness.id)}
          onDelete={(harness) => setDeleteId(harness.id)}
        />

        <ConfirmDialog
          open={forgetHarness != null}
          title={forgetHarness ? `Forget "${forgetHarness.label}"?` : ''}
          description="This revokes the adapter credential and disconnects it. Its identity and Clara metadata stay, so you can pair it again or delete it permanently."
          confirmLabel="Forget"
          pendingLabel="Forgetting…"
          pending={forgetHarness != null && adapters.pending === `forget:${forgetHarness.id}`}
          danger
          onOpenChange={(open) => {
            if (!open) setForgetId(undefined)
          }}
          onConfirm={() => {
            if (!forgetHarness) return
            void adapters.forget(forgetHarness).finally(() => setForgetId(undefined))
          }}
        />
        <ConfirmDialog
          open={deleteHarness != null}
          title={deleteHarness ? `Delete "${deleteHarness.label}"?` : ''}
          description="This permanently removes the forgotten adapter and its Clara metadata. Pair it again to reconnect."
          confirmLabel="Delete"
          pendingLabel="Deleting…"
          pending={deleteHarness != null && adapters.pending === `delete:${deleteHarness.id}`}
          danger
          onOpenChange={(open) => {
            if (!open) setDeleteId(undefined)
          }}
          onConfirm={() => {
            if (!deleteHarness) return
            void adapters.purge(deleteHarness).finally(() => setDeleteId(undefined))
          }}
        />
        <ConfirmDialog
          open={adapters.updateTarget != null}
          title={
            adapters.updateTarget
              ? `Update "${adapters.updateTarget.connection.label}" to v${adapters.updateTarget.to}?`
              : ''
          }
          description={
            adapters.updateTarget
              ? `The adapter restarts from v${adapters.updateTarget.connection.adapterVersion ?? 'unknown'} to v${adapters.updateTarget.to}. Active runs on Claude Code or Pi may be interrupted; OpenCode threads stay in the harness. The adapter must reconnect to the hub when it is done.`
              : ''
          }
          confirmLabel="Update"
          pendingLabel="Updating…"
          pending={
            adapters.updateTarget != null &&
            adapters.pending === `update:${adapters.updateTarget.connection.id}`
          }
          onOpenChange={(open) => {
            if (!open) adapters.setUpdateTarget(null)
          }}
          onConfirm={() => {
            if (adapters.updateTarget) void adapters.runUpdate(adapters.updateTarget.connection)
          }}
        />
      </CardBody>
    </PanelCard>
  )
}

function AdapterTable({
  rows,
  enabled,
  installInfo,
  pending,
  update,
  now,
  highlightedHarnessId,
  onHoverHarness,
  onTest,
  onUpdate,
  onSettings,
}: {
  rows: HarnessAdapterRow[]
  enabled: boolean
  installInfo?: PanelInstallInfo
  pending?: string
  update?: HarnessAdapterUpdate
  now: number
  highlightedHarnessId?: string
  onHoverHarness?: (id: string | undefined) => void
  onTest: (connection: PanelHarness) => void
  onUpdate: (connection: PanelHarness, to: string) => void
  onSettings: (id: string) => void
}) {
  return (
    <div className="-mx-1 overflow-x-auto">
      <table className="w-full min-w-[760px] border-collapse text-left text-xs">
        <thead>
          <tr className="text-[10px] uppercase tracking-wide text-muted-foreground">
            <th scope="col" colSpan={2} className="px-1 py-2 font-medium">
              Harness adapter
            </th>
            <th scope="col" className="px-1 py-2 font-medium">
              Connection
            </th>
            <th scope="col" className="px-1 py-2 text-center font-medium">
              Last seen
            </th>
            <th scope="col" className="px-1 py-2 text-right font-medium">
              Requests
            </th>
            <th scope="col" className="py-2 pl-4 pr-1 font-medium">
              Data transfer
            </th>
            <th scope="col" className="px-1 py-2 text-right font-medium">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <AdapterRowPair
              key={row.harness.id}
              row={row}
              enabled={enabled}
              installInfo={installInfo}
              pending={pending}
              update={update}
              now={now}
              highlightedHarnessId={highlightedHarnessId}
              onHoverHarness={onHoverHarness}
              onTest={onTest}
              onUpdate={onUpdate}
              onSettings={onSettings}
            />
          ))}
        </tbody>
      </table>
    </div>
  )
}

function AdapterRowPair({
  row,
  enabled,
  installInfo,
  pending,
  update,
  now,
  highlightedHarnessId,
  onHoverHarness,
  onTest,
  onUpdate,
  onSettings,
}: {
  row: HarnessAdapterRow
  enabled: boolean
  installInfo?: PanelInstallInfo
  pending?: string
  update?: HarnessAdapterUpdate
  now: number
  highlightedHarnessId?: string
  onHoverHarness?: (id: string | undefined) => void
  onTest: (connection: PanelHarness) => void
  onUpdate: (connection: PanelHarness, to: string) => void
  onSettings: (id: string) => void
}) {
  const { harness, forgotten } = row
  const status = harnessState(harness, enabled)
  const connectionState = adapterConnectionState(harness)
  const highlighted = highlightedHarnessId === harness.id
  const published = adapterUpdate(installInfo, harness)
  const latest = published.latest
  const updating = update?.id === harness.id
  const updateAvailable =
    enabled &&
    installInfo?.available === true &&
    harness.online &&
    !forgotten &&
    published.available
  const busy = pending !== undefined || updating
  const testing = pending === `test:${harness.id}`
  const name = harness.label?.trim() || harness.kind
  const total =
    row.bytesIn !== undefined && row.bytesOut !== undefined ? row.bytesIn + row.bytesOut : undefined
  const adapterVersion = harness.adapterVersion ? `v${harness.adapterVersion}` : 'version unknown'
  const title = `${name}${harness.harnessVersion ? ` · ${harness.harnessVersion}` : ''}`
  const rowTone = forgotten ? 'text-muted-foreground' : ''
  const rowHighlight = highlighted ? 'bg-muted/50' : ''
  const hover = {
    onMouseEnter: () => onHoverHarness?.(harness.id),
    onMouseLeave: () => onHoverHarness?.(undefined),
  }

  return (
    <>
      <tr className={`border-t border-border align-top ${rowTone} ${rowHighlight}`} {...hover}>
        <td rowSpan={2} className="w-7 py-2 pl-1 pr-1 align-top">
          <HarnessLogo kind={harness.kind} className="size-5" />
        </td>
        <td className="pt-2 pl-0">
          <span className="block truncate font-medium" title={title}>
            {title}
          </span>
        </td>
        <td rowSpan={2} className="px-1 py-2 align-middle">
          <Badge
            tone={
              row.transport === 'local'
                ? 'info'
                : row.transport === 'forward'
                  ? 'success'
                  : 'neutral'
            }
          >
            {harnessTransportLabel(row.transport)}
          </Badge>
        </td>
        <td
          className="px-1 pt-2 text-center"
          title={row.lastSeenAt ? formatTimestamp(row.lastSeenAt) : undefined}
        >
          {row.lastSeenAt ? formatRelative(row.lastSeenAt, now) : 'Never'}
        </td>
        {connectionState === 'online' ? (
          <>
            <td className="px-1 pt-2 text-right tabular-nums">{row.requests ?? '—'}</td>
            <td className="py-2 pl-4 pr-1">
              <TransferBar label="IN" bytes={row.bytesIn} total={total} />
            </td>
          </>
        ) : (
          <td colSpan={2} rowSpan={2} className="px-1 py-2 text-center align-middle">
            <Badge tone={connectionState === 'error' ? 'warning' : 'neutral'}>
              {connectionState === 'error'
                ? 'Error'
                : connectionState === 'forgotten'
                  ? 'Forgotten'
                  : 'Offline'}
            </Badge>
          </td>
        )}
        <td rowSpan={2} className="px-1 py-2 text-right align-top">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Settings for ${name}`}
            onClick={() => onSettings(harness.id)}
          >
            <GearSixIcon className="size-4" aria-hidden="true" />
          </Button>
        </td>
      </tr>
      <tr className={`border-b border-border ${rowTone} ${rowHighlight}`} {...hover}>
        <td className="pb-2 pt-1 pl-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-[10px] text-muted-foreground">{adapterVersion}</span>
            {harness.outdated && !forgotten ? <Badge tone="warning">Outdated</Badge> : null}
            {!forgotten && updating ? (
              <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
                <CircleNotchIcon className="size-3 animate-spin" aria-hidden="true" />
                Updating…
              </span>
            ) : !forgotten && updateAvailable && latest ? (
              <Button
                type="button"
                variant="outline"
                size="xs"
                className="h-5 px-1.5 text-[10px] text-muted-foreground hover:text-foreground"
                onClick={() => onUpdate(harness, latest)}
                disabled={busy}
              >
                <ArrowsClockwiseIcon className="size-3" aria-hidden="true" />
                Update
              </Button>
            ) : null}
          </div>
          {harness.outdated && !forgotten && !updateAvailable ? (
            <div className="mt-0.5 font-mono text-[10px] text-amber-700 dark:text-amber-300">
              {`clara adapters upgrade ${harness.kind}`}
            </div>
          ) : null}
        </td>
        <td className="px-1 pb-2 pt-1 text-center">
          {!forgotten ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="text-muted-foreground"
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
        </td>
        {connectionState === 'online' ? (
          <>
            <td className="px-1 pb-2 pt-1" aria-hidden="true" />
            <td className="pb-2 pl-4 pr-1 pt-1">
              <TransferBar label="OUT" bytes={row.bytesOut} total={total} />
            </td>
          </>
        ) : null}
      </tr>
    </>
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
      <span className="w-5 shrink-0 font-mono text-[9px] uppercase tracking-wide text-muted-foreground">
        {label}
      </span>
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
      <span className="w-14 shrink-0 text-right font-mono text-[10px] tabular-nums">{text}</span>
    </div>
  )
}
