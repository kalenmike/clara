import { useState } from 'react'
import { CircleNotchIcon, TrashIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { Checkbox } from '@clara/ui/components/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import type { PanelHarness } from '@clara/shared-types'
import { formatRelative, formatTimestamp } from '../lib/format.ts'
import { harnessState } from '../lib/harness-state.ts'
import type { HarnessAdapterRow } from '../lib/harness-adapters.ts'
import { getPanelHubClient } from '../lib/hub-api.ts'
import { PEEK_MASK } from '../lib/peek.ts'
import { usePeek } from '../lib/peek-context.tsx'
import { HarnessLogo } from './harness-logo.tsx'
import { KeyValue } from '@clara/ui/patterns/key-value'
import { Notice } from '@clara/ui/patterns/notice'
import { StatusBadge } from '@clara/ui/patterns/status-badge'
import { Label } from '@clara/ui/components/label'
import { Text } from '@clara/ui/components/typography'

/**
 * Settings for one paired adapter. The table owns the confirm flows, so Forget
 * and Delete here only close this dialog and ask the parent to open its
 * existing confirmation.
 */
export function HarnessAdapterDialog({
  open,
  row,
  enabled,
  now,
  onClose,
  onChanged,
  onForget,
  onDelete,
}: {
  open: boolean
  row?: HarnessAdapterRow
  enabled: boolean
  now: number
  onClose: () => void
  onChanged: () => void
  onForget: (harness: PanelHarness) => void
  onDelete: (harness: PanelHarness) => void
}) {
  return (
    <Dialog
      open={open && row != null}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      {row ? (
        <AdapterDialogContent
          row={row}
          enabled={enabled}
          now={now}
          onClose={onClose}
          onChanged={onChanged}
          onForget={onForget}
          onDelete={onDelete}
        />
      ) : null}
    </Dialog>
  )
}

function AdapterDialogContent({
  row,
  enabled,
  now,
  onClose,
  onChanged,
  onForget,
  onDelete,
}: {
  row: HarnessAdapterRow
  enabled: boolean
  now: number
  onClose: () => void
  onChanged: () => void
  onForget: (harness: PanelHarness) => void
  onDelete: (harness: PanelHarness) => void
}) {
  const { masked, redact } = usePeek()
  const { harness } = row
  const forgotten = Boolean(harness.forgottenAt)
  const status = harnessState(harness, enabled)
  const initialAlerts = !forgotten && harness.notifyWhenOffline !== false
  const [alerts, setAlerts] = useState(initialAlerts)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()

  const name = harness.label?.trim() || harness.kind
  const device =
    harness.host?.hostname?.trim() || (harness.host?.container ? 'container' : 'unknown device')
  const connectionType = harness.host?.installMethod ?? 'local'
  const adapterVersion = harness.adapterVersion ? `v${harness.adapterVersion}` : 'version unknown'
  const fingerprint = harness.fingerprint ? (masked ? PEEK_MASK : harness.fingerprint) : '—'
  const protocol = `protocol ${harness.protocolVersion ?? 'unknown'} · needs ${harness.requiredProtocolVersion}`
  const registry =
    harness.registryId || harness.provider
      ? `${harness.provider ?? 'clara'} · ${harness.registryId ?? 'unknown source'}`
      : '—'
  const dirty = !forgotten && alerts !== initialAlerts

  const save = async () => {
    if (forgotten || !dirty || saving) return
    setSaving(true)
    setError(undefined)
    try {
      await getPanelHubClient().harness.setOfflineAlerts({ id: harness.id, enabled: alerts })
      onChanged()
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
      setSaving(false)
    }
  }

  return (
    <DialogContent className="sm:max-w-lg">
      <DialogHeader>
        <div className="flex items-start gap-3 pr-6">
          <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-control border border-border bg-muted/30">
            <HarnessLogo kind={harness.kind} className="size-5" />
          </span>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <DialogTitle className="break-words">
                {name}
                {harness.harnessVersion ? ` · ${harness.harnessVersion}` : ''}
              </DialogTitle>
              <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
              {harness.outdated && !forgotten ? (
                <StatusBadge tone="warning">Outdated</StatusBadge>
              ) : null}
            </div>
            <DialogDescription>
              <span className="block">{adapterVersion}</span>
              <span className="block">{`${device} · ${connectionType}`}</span>
            </DialogDescription>
          </div>
        </div>
      </DialogHeader>

      {error ? <Notice tone="danger">{redact(error)}</Notice> : null}

      {status.detail ? (
        <Notice tone="danger" title="Adapter error">
          {redact(status.detail)}
        </Notice>
      ) : null}

      <div className="min-w-0">
        <KeyValue
          label="Connected"
          title={row.connectedAt ? formatTimestamp(row.connectedAt) : undefined}
        >
          {row.connectedAt ? formatRelative(row.connectedAt, now) : 'Not connected'}
        </KeyValue>
        <KeyValue label="Added" title={formatTimestamp(harness.createdAt)}>
          {formatRelative(harness.createdAt, now)}
        </KeyValue>
        <KeyValue
          label="Last seen"
          title={row.lastSeenAt ? formatTimestamp(row.lastSeenAt) : undefined}
        >
          {row.lastSeenAt ? formatRelative(row.lastSeenAt, now) : 'Never'}
        </KeyValue>
        <KeyValue label="Fingerprint" mono title={masked ? undefined : harness.fingerprint}>
          {fingerprint}
        </KeyValue>
        <KeyValue label="Protocol">{protocol}</KeyValue>
        <KeyValue label="Registry" title={harness.sourceUrl}>
          {registry}
        </KeyValue>
      </div>

      {harness.harnessError ? (
        <Notice tone="warning" title="Harness unreachable">
          <Text as="div" variant="micro" font="mono" className="break-words">
            {redact(harness.harnessError)}
          </Text>
          {harness.harnessCheckedAt ? (
            <Text as="div" variant="micro" tone="muted" className="mt-1">
              Last checked {formatRelative(harness.harnessCheckedAt, now)}
            </Text>
          ) : null}
        </Notice>
      ) : null}

      <Label className="flex items-start gap-2 rounded-control border border-border px-3 py-2 leading-normal font-normal">
        <Checkbox
          checked={forgotten ? false : alerts}
          onCheckedChange={(checked) => setAlerts(checked === true)}
          disabled={forgotten || saving}
          aria-label="Warn when offline"
        />
        <span className="min-w-0">
          <Text as="span" variant="body" weight="medium" className="block">
            Warn when offline
          </Text>
          <Text as="span" variant="caption" tone="muted" className="block">
            {forgotten
              ? 'Forgotten adapters do not raise offline alerts.'
              : 'Raise a panel alert while this adapter is disconnected from the hub.'}
          </Text>
        </span>
      </Label>

      <DialogFooter>
        {forgotten ? (
          <Button
            type="button"
            variant="destructive"
            onClick={() => {
              onClose()
              onDelete(harness)
            }}
          >
            <TrashIcon className="size-3.5" aria-hidden="true" />
            Delete
          </Button>
        ) : (
          <>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                onClose()
                onForget(harness)
              }}
              disabled={saving}
            >
              Forget
            </Button>
            <Button type="button" onClick={() => void save()} disabled={!dirty || saving}>
              {saving ? (
                <CircleNotchIcon className="size-3.5 animate-spin" aria-hidden="true" />
              ) : null}
              {saving ? 'Saving…' : 'Save'}
            </Button>
          </>
        )}
      </DialogFooter>
    </DialogContent>
  )
}
