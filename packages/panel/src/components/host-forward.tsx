import { useState } from 'react'
import { ArrowsClockwiseIcon, CircleNotchIcon, TrashIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import type { PanelSshLink, PanelSshLinkAdapter } from '@clara/shared-types'
import { usePeek } from '../lib/peek-context.tsx'
import {
  sshLinkAdapterStateLabel,
  sshLinkAdapterStateTone,
  sshLinkStateLabel,
  sshLinkStateTone,
  sshLinkTargetLabel,
  sshLinkUnreachable,
} from '../lib/ssh-links.ts'
import { ConfirmDialog } from './confirm-dialog.tsx'
import { Badge, Notice } from './primitives.tsx'
import { SshLinkLogs } from './ssh-link-logs.tsx'

export type HostForwardActions = {
  pending?: string
  onOpen: () => void
  onClose: () => void
  onRefresh: () => void
  onRemove: () => void
  onStartAdapter: (harnessId: string) => void
  onStopAdapter: (harnessId: string) => void
}

export function HostForward({
  link,
  pending,
  onOpen,
  onClose,
  onRefresh,
  onRemove,
  onStartAdapter,
  onStopAdapter,
}: { link: PanelSshLink } & HostForwardActions) {
  const { redact } = usePeek()
  const [logsOpen, setLogsOpen] = useState(false)
  const [removing, setRemoving] = useState(false)
  const busy = pending !== undefined
  const up = link.state === 'open' || link.state === 'running' || link.state === 'connecting'
  const opening = pending === `open:${link.id}`
  const closing = pending === `close:${link.id}`
  const refreshing = pending === `refresh:${link.id}`
  const removingLink = pending === `remove:${link.id}`

  return (
    <div
      className="mt-2 rounded-md border border-border bg-muted/20 px-2.5 py-2 text-[11px]"
      aria-label={`Reverse forward ${sshLinkTargetLabel(link)}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">
              Reverse forward
            </span>
            <Badge tone={sshLinkStateTone(link.state)}>{sshLinkStateLabel(link.state)}</Badge>
            {sshLinkUnreachable(link) ? <Badge tone="warning">Not reachable</Badge> : null}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[10px] text-muted-foreground">
            <span>{sshLinkTargetLabel(link)}</span>
            <span>remote port {link.remotePort}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={onOpen}
            disabled={busy || up}
            title="Start the reverse forward and attached adapters."
          >
            {opening ? (
              <CircleNotchIcon className="size-3 animate-spin" aria-hidden="true" />
            ) : null}
            {opening ? 'Starting…' : 'Start forward'}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={onClose}
            disabled={busy || (!up && link.desired !== 'up')}
            title="Stop attached adapters first, then close the reverse forward."
          >
            {closing ? (
              <CircleNotchIcon className="size-3 animate-spin" aria-hidden="true" />
            ) : null}
            {closing ? 'Stopping…' : 'Stop forward'}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon-xs"
            onClick={onRefresh}
            disabled={busy}
            aria-label={`Refresh forward on ${sshLinkTargetLabel(link)}`}
            title="Refresh forward status"
          >
            {refreshing ? (
              <CircleNotchIcon className="size-3 animate-spin" aria-hidden="true" />
            ) : (
              <ArrowsClockwiseIcon className="size-3" aria-hidden="true" />
            )}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => setLogsOpen((open) => !open)}
            aria-expanded={logsOpen}
          >
            {logsOpen ? 'Hide logs' : 'Logs'}
          </Button>
          <Button
            type="button"
            variant="destructive"
            size="icon-xs"
            onClick={() => setRemoving(true)}
            disabled={busy}
            aria-label={`Remove forward on ${sshLinkTargetLabel(link)}`}
            title="Remove reverse forward"
          >
            {removingLink ? (
              <CircleNotchIcon className="size-3 animate-spin" aria-hidden="true" />
            ) : (
              <TrashIcon className="size-3" aria-hidden="true" />
            )}
          </Button>
        </div>
      </div>

      {link.error ? (
        <div className="mt-2">
          <Notice tone={link.state === 'error' ? 'danger' : 'warning'}>{redact(link.error)}</Notice>
        </div>
      ) : null}

      {link.adapters.length > 0 ? (
        <div className="mt-2 space-y-1">
          {link.adapters.map((adapter) => (
            <HostForwardAdapter
              key={adapter.harnessId}
              linkId={link.id}
              adapter={adapter}
              pending={pending}
              onStart={() => onStartAdapter(adapter.harnessId)}
              onStop={() => onStopAdapter(adapter.harnessId)}
            />
          ))}
        </div>
      ) : null}

      {logsOpen ? (
        <div className="mt-2">
          <SshLinkLogs link={link} />
        </div>
      ) : null}

      <ConfirmDialog
        open={removing}
        title={`Remove forward on ${sshLinkTargetLabel(link)}?`}
        description="This stops attached adapters, closes the reverse forward, and removes the link from the hub."
        confirmLabel="Remove"
        pendingLabel="Removing…"
        pending={removingLink}
        danger
        onOpenChange={(open) => {
          if (!open) setRemoving(false)
        }}
        onConfirm={() => {
          onRemove()
          setRemoving(false)
        }}
      />
    </div>
  )
}

function HostForwardAdapter({
  linkId,
  adapter,
  pending,
  onStart,
  onStop,
}: {
  linkId: string
  adapter: PanelSshLinkAdapter
  pending?: string
  onStart: () => void
  onStop: () => void
}) {
  const { redact } = usePeek()
  const busy = pending !== undefined
  const starting = pending === `start:${linkId}:${adapter.harnessId}`
  const stopping = pending === `stop:${linkId}:${adapter.harnessId}`
  const canStart =
    adapter.state !== 'running' && adapter.state !== 'starting' && adapter.state !== 'stopping'
  const canStop = adapter.state !== 'stopped' && adapter.state !== 'stopping'

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-border/70 px-2 py-1.5">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-medium text-foreground">{adapter.label}</span>
          <span className="font-mono text-[10px] text-muted-foreground">{adapter.kind}</span>
          <Badge tone={sshLinkAdapterStateTone(adapter.state)}>
            {sshLinkAdapterStateLabel(adapter.state)}
          </Badge>
          <Badge tone={adapter.online ? 'success' : 'neutral'}>
            {adapter.online ? 'Online' : 'Offline'}
          </Badge>
        </div>
        {adapter.error ? (
          <p className="mt-0.5 text-[10px] text-red-700 dark:text-red-300">
            {redact(adapter.error)}
          </p>
        ) : null}
      </div>
      <div className="flex items-center gap-1">
        <Button
          type="button"
          variant="outline"
          size="xs"
          onClick={onStart}
          disabled={busy || !canStart}
        >
          {starting ? <CircleNotchIcon className="size-3 animate-spin" aria-hidden="true" /> : null}
          {starting ? 'Starting…' : 'Start'}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="xs"
          onClick={onStop}
          disabled={busy || !canStop}
          title="Stop this adapter only. The reverse forward stays open."
        >
          {stopping ? <CircleNotchIcon className="size-3 animate-spin" aria-hidden="true" /> : null}
          {stopping ? 'Stopping…' : 'Stop'}
        </Button>
      </div>
    </div>
  )
}
