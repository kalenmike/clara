import { useState } from 'react'
import { PencilIcon, ShieldSlashIcon, DeviceMobileIcon, TrashIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { Input } from '@clara/ui/components/input'
import { MAX_DEVICE_ALIAS_LENGTH, type PanelDeviceInfo } from '@clara/shared-types'
import { formatRelative, formatTimestamp, shortId } from '../lib/format.ts'
import { getPanelHubClient } from '../lib/hub-api.ts'
import { PEEK_MASK } from '../lib/peek.ts'
import { usePeek } from '../lib/peek-context.tsx'
import { ConfirmDialog } from '@clara/ui/patterns/confirm-dialog'
import { EmptyState } from '@clara/ui/patterns/empty-state'
import { StatusBadge } from '@clara/ui/patterns/status-badge'
import { SectionCard } from '@clara/ui/patterns/section-card'
import { InlineCode, Strong, Text } from '@clara/ui/components/typography'
import {
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
} from '@clara/ui/components/table'

export function DevicesCard({
  devices,
  now,
  onChanged,
}: {
  devices: PanelDeviceInfo[]
  now: number
  onChanged: () => void
}) {
  const { masked } = usePeek()
  const [pending, setPending] = useState<string | null>(null)
  const [revokeTarget, setRevokeTarget] = useState<PanelDeviceInfo | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string>()
  const active = devices.filter((device) => !device.revokedAt)
  const revoked = devices.filter((device) => device.revokedAt)

  const startEdit = (device: PanelDeviceInfo) => {
    setEditing(device.id)
    setDraft(device.alias ?? '')
    setError(undefined)
  }

  const cancelEdit = () => {
    setEditing(null)
    setDraft('')
  }

  const saveAlias = async (device: PanelDeviceInfo) => {
    setPending(device.id)
    setError(undefined)
    try {
      await getPanelHubClient().devices.setAlias({ id: device.id, alias: draft.trim() || null })
      cancelEdit()
      onChanged()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setPending(null)
    }
  }

  const revoke = async (device: PanelDeviceInfo) => {
    setPending(device.id)
    setError(undefined)
    try {
      await getPanelHubClient().devices.revoke({ id: device.id })
      onChanged()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setPending(null)
      setRevokeTarget(null)
    }
  }

  const purge = async (device: PanelDeviceInfo) => {
    setPending(device.id)
    setError(undefined)
    try {
      await getPanelHubClient().devices.purge({ id: device.id })
      onChanged()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setPending(null)
    }
  }

  return (
    <SectionCard
      as="section"
      title="Paired devices"
      description="Devices enrolled with their own revocable key"
      icon={<DeviceMobileIcon className="size-4" aria-hidden="true" />}
      action={
        <StatusBadge tone={active.length > 0 ? 'info' : 'neutral'}>
          {active.length} active
        </StatusBadge>
      }
    >
      <div className="space-y-1">
        {devices.length === 0 ? (
          <EmptyState>
            No devices are paired. Use <Strong>Pair a browser</Strong> above to create a one-time
            enrollment link, or run <InlineCode>clara clients pair</InlineCode> on the host.
          </EmptyState>
        ) : (
          <TableContainer className="-mx-1 overflow-x-auto">
            <Table size="caption" className="min-w-[47.5rem] border-collapse text-left">
              <TableHeader>
                <TableRow className="uppercase tracking-wide text-muted-foreground">
                  <TableHead scope="col" className="px-1 py-2">
                    Device
                  </TableHead>
                  <TableHead scope="col" className="px-1 py-2">
                    Fingerprint
                  </TableHead>
                  <TableHead scope="col" className="px-1 py-2">
                    Added
                  </TableHead>
                  <TableHead scope="col" className="px-1 py-2">
                    Last seen
                  </TableHead>
                  <TableHead scope="col" className="px-1 py-2 text-right">
                    Live
                  </TableHead>
                  <TableHead scope="col" className="px-1 py-2" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...active, ...revoked].map((device) => (
                  <TableRow
                    key={device.id}
                    className={`border-t border-border border-border ${
                      device.revokedAt ? 'text-muted-foreground' : ''
                    }`}
                  >
                    <TableCell className="px-1 py-2">
                      {editing === device.id ? (
                        <>
                          <Input
                            type="text"
                            value={draft}
                            onChange={(event) => setDraft(event.target.value)}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter') {
                                event.preventDefault()
                                void saveAlias(device)
                              } else if (event.key === 'Escape') {
                                cancelEdit()
                              }
                            }}
                            maxLength={MAX_DEVICE_ALIAS_LENGTH}
                            placeholder={device.label}
                            aria-label={`Alias for ${device.label}`}
                            autoFocus
                            className="min-w-40"
                          />
                          <Text as="div" variant="micro" font="mono" tone="muted" className="mt-1">
                            {masked ? PEEK_MASK : shortId(device.id)}
                          </Text>
                        </>
                      ) : (
                        <>
                          <Text as="div" variant="inherit" weight="medium">
                            {device.alias ?? device.label}
                          </Text>
                          {device.alias ? (
                            <Text as="div" variant="micro" tone="muted">
                              Enrolled as {device.label}
                            </Text>
                          ) : null}
                          <Text as="div" variant="micro" font="mono" tone="muted">
                            {masked ? PEEK_MASK : shortId(device.id)}
                          </Text>
                        </>
                      )}
                    </TableCell>
                    <TableCell className="px-1 py-2">
                      <Text as="span" variant="inherit" font="mono">
                        {masked ? PEEK_MASK : device.fingerprint}
                      </Text>
                    </TableCell>
                    <TableCell className="px-1 py-2" title={formatTimestamp(device.createdAt)}>
                      {formatRelative(device.createdAt, now)}
                    </TableCell>
                    <TableCell
                      className="px-1 py-2"
                      title={device.lastSeenAt ? formatTimestamp(device.lastSeenAt) : undefined}
                    >
                      {device.lastSeenAt ? formatRelative(device.lastSeenAt, now) : 'Never'}
                    </TableCell>
                    <TableCell className="px-1 py-2 text-right tabular-nums">
                      {device.revokedAt ? (
                        <StatusBadge tone="neutral">Revoked</StatusBadge>
                      ) : device.liveSessions > 1 ? (
                        <StatusBadge tone="warning">{device.liveSessions}</StatusBadge>
                      ) : (
                        device.liveSessions
                      )}
                    </TableCell>
                    <TableCell className="px-1 py-2 text-right">
                      {device.revokedAt ? (
                        <Button
                          type="button"
                          variant="destructive"
                          size="xs"
                          disabled={pending === device.id}
                          onClick={() => void purge(device)}
                        >
                          <TrashIcon className="size-3" aria-hidden="true" />
                          {pending === device.id ? 'Deleting…' : 'Delete'}
                        </Button>
                      ) : editing === device.id ? (
                        <div className="inline-flex items-center gap-1">
                          <Button
                            type="button"
                            variant="outline"
                            size="xs"
                            disabled={pending === device.id}
                            onClick={() => void saveAlias(device)}
                          >
                            {pending === device.id ? 'Saving…' : 'Save'}
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="xs"
                            disabled={pending === device.id}
                            onClick={cancelEdit}
                          >
                            Cancel
                          </Button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1">
                          <Button
                            type="button"
                            variant="outline"
                            size="xs"
                            disabled={pending === device.id}
                            onClick={() => startEdit(device)}
                          >
                            <PencilIcon className="size-3" aria-hidden="true" />
                            Edit
                          </Button>
                          <Button
                            type="button"
                            variant="destructive"
                            size="xs"
                            disabled={pending === device.id}
                            onClick={() => setRevokeTarget(device)}
                          >
                            <ShieldSlashIcon className="size-3" aria-hidden="true" />
                            {pending === device.id ? 'Revoking…' : 'Revoke'}
                          </Button>
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
        {error ? (
          <Text variant="caption" role="alert" className="pt-2 text-red-600 dark:text-red-400">
            {error}
          </Text>
        ) : null}
        <Text variant="caption" tone="muted" className="pt-2">
          An alias changes only the name shown here; the enrolled label stays with the device
          record. Each device has its own key. Revoking one does not affect the others. Delete a
          revoked device to remove its record. Multiple live sessions on one device are usually tabs
          of the same browser.
        </Text>
        <ConfirmDialog
          open={revokeTarget != null}
          title={`Revoke ${revokeTarget?.alias ?? revokeTarget?.label ?? 'device'}?`}
          description="Its key is deleted and live sessions are disconnected."
          confirmLabel="Revoke"
          pendingLabel="Revoking…"
          pending={revokeTarget != null && pending === revokeTarget.id}
          danger
          onOpenChange={(open) => {
            if (!open) setRevokeTarget(null)
          }}
          onConfirm={() => {
            if (revokeTarget) void revoke(revokeTarget)
          }}
        />
      </div>
    </SectionCard>
  )
}
