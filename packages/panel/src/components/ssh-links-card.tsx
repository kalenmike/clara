import { useState } from 'react'
import {
  ArrowsClockwiseIcon,
  ArrowsLeftRightIcon,
  CircleNotchIcon,
  PlusIcon,
  TrashIcon,
} from '@phosphor-icons/react'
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
import { useSshLinks } from '../lib/use-ssh-links.ts'
import { ConfirmDialog } from './confirm-dialog.tsx'
import { Badge, EmptyState, Notice, PanelCard } from './primitives.tsx'
import { SshLinkForm } from './ssh-link-form.tsx'
import { SshLinkLogs } from './ssh-link-logs.tsx'

export function SshLinksCard({ active }: { active: boolean }) {
  const links = useSshLinks({ active })
  const { redact } = usePeek()
  const [formOpen, setFormOpen] = useState(false)
  const [removing, setRemoving] = useState<PanelSshLink>()
  const list = links.links ?? []

  return (
    <PanelCard
      title="SSH host links"
      description="Reverse forwards the hub opens to remote SSH hosts for adapters"
      icon={<ArrowsLeftRightIcon className="size-4" aria-hidden="true" />}
      action={
        <Badge tone={list.length > 0 ? 'info' : 'neutral'}>
          {list.length} {list.length === 1 ? 'link' : 'links'}
        </Badge>
      }
    >
      <div className="space-y-3">
        {links.error ? <Notice tone="danger">{redact(links.error)}</Notice> : null}
        <p className="text-[11px] text-muted-foreground">
          Open a link to start its SSH forward. Closing a link stops every adapter attached to it
          and closes the forward. Stopping one adapter leaves the link open.
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => setFormOpen((open) => !open)}
            aria-expanded={formOpen}
          >
            <PlusIcon className="size-3" aria-hidden="true" />
            {formOpen ? 'Cancel add' : 'Add link'}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={links.reload}
            disabled={links.loading}
            aria-busy={links.loading}
          >
            <ArrowsClockwiseIcon
              className={`size-3 ${links.loading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            {links.loading ? 'Loading…' : 'Reload links'}
          </Button>
        </div>

        {formOpen ? (
          <SshLinkForm
            onSubmit={async (input) => {
              const created = await links.create(input)
              if (created) setFormOpen(false)
              return created
            }}
            onCancel={() => setFormOpen(false)}
          />
        ) : null}

        {links.links === undefined ? (
          links.error ? null : (
            <p role="status" className="text-[11px] text-muted-foreground">
              Loading SSH host links…
            </p>
          )
        ) : list.length === 0 ? (
          <EmptyState>
            No SSH host links are configured. Add one to forward adapter traffic to a remote SSH
            host, then pair a harness through it from Hosts.
          </EmptyState>
        ) : (
          <div className="space-y-2">
            {list.map((link) => (
              <SshLinkItem
                key={link.id}
                link={link}
                pending={links.pending}
                onOpen={() => void links.open(link)}
                onClose={() => void links.close(link)}
                onRefresh={() => void links.refresh(link)}
                onRemove={() => setRemoving(link)}
                onStartAdapter={(harnessId) => void links.startAdapter(link, harnessId)}
                onStopAdapter={(harnessId) => void links.stopAdapter(link, harnessId)}
              />
            ))}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={removing !== undefined}
        title={removing ? `Remove "${removing.name}"?` : ''}
        description="This closes the SSH forward and stops every adapter attached through it. The link is removed from the hub."
        confirmLabel="Remove"
        pendingLabel="Removing…"
        pending={removing !== undefined && links.pending === `remove:${removing.id}`}
        danger
        onOpenChange={(open) => {
          if (!open) setRemoving(undefined)
        }}
        onConfirm={() => {
          if (!removing) return
          void links.remove(removing).finally(() => setRemoving(undefined))
        }}
      />
    </PanelCard>
  )
}

function SshLinkItem({
  link,
  pending,
  onOpen,
  onClose,
  onRefresh,
  onRemove,
  onStartAdapter,
  onStopAdapter,
}: {
  link: PanelSshLink
  pending?: string
  onOpen: () => void
  onClose: () => void
  onRefresh: () => void
  onRemove: () => void
  onStartAdapter: (harnessId: string) => void
  onStopAdapter: (harnessId: string) => void
}) {
  const { redact } = usePeek()
  const [logsOpen, setLogsOpen] = useState(false)
  const busy = pending !== undefined
  const up = link.state === 'open' || link.state === 'running'
  const opening = pending === `open:${link.id}`
  const closing = pending === `close:${link.id}`
  const refreshing = pending === `refresh:${link.id}`

  return (
    <section
      className="rounded-md border border-border px-2.5 py-2 text-[11px]"
      aria-label={`SSH host link ${link.name}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold text-foreground">{link.name}</span>
            <Badge tone={sshLinkStateTone(link.state)}>{sshLinkStateLabel(link.state)}</Badge>
            {sshLinkUnreachable(link) ? <Badge tone="warning">Not reachable</Badge> : null}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[10px] text-muted-foreground">
            <span>{sshLinkTargetLabel(link)}</span>
            <span>remote port {link.remotePort}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <Button type="button" variant="outline" size="xs" onClick={onOpen} disabled={busy || up}>
            {opening ? (
              <CircleNotchIcon className="size-3 animate-spin" aria-hidden="true" />
            ) : null}
            {opening ? 'Opening…' : 'Open'}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={onClose}
            disabled={busy || (!up && link.desired !== 'up')}
            title="Closing stops every adapter on this link and the SSH forward."
          >
            {closing ? (
              <CircleNotchIcon className="size-3 animate-spin" aria-hidden="true" />
            ) : null}
            {closing ? 'Closing…' : 'Close'}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon-xs"
            onClick={onRefresh}
            disabled={busy}
            aria-label={`Refresh ${link.name}`}
            title="Refresh link status"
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
            onClick={onRemove}
            disabled={busy}
            aria-label={`Remove ${link.name}`}
            title="Remove link"
          >
            <TrashIcon className="size-3" aria-hidden="true" />
          </Button>
        </div>
      </div>

      {link.error ? (
        <div className="mt-2">
          <Notice tone={link.state === 'error' ? 'danger' : 'warning'}>{redact(link.error)}</Notice>
        </div>
      ) : null}

      <div className="mt-2 space-y-1">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">
            Attached adapters
          </p>
          <span className="text-[10px] text-muted-foreground">{link.adapters.length}</span>
        </div>
        {link.adapters.length === 0 ? (
          <p className="text-[10px] text-muted-foreground">
            No adapters are attached yet. Pair a harness over SSH from Hosts to attach one.
          </p>
        ) : (
          <div className="space-y-1">
            {link.adapters.map((adapter) => (
              <SshLinkAdapterRow
                key={adapter.harnessId}
                linkId={link.id}
                adapter={adapter}
                pending={pending}
                onStart={() => onStartAdapter(adapter.harnessId)}
                onStop={() => onStopAdapter(adapter.harnessId)}
              />
            ))}
          </div>
        )}
      </div>

      {logsOpen ? (
        <div className="mt-2">
          <SshLinkLogs link={link} />
        </div>
      ) : null}
    </section>
  )
}

function SshLinkAdapterRow({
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
          title="Stop this adapter only. The SSH link stays open."
        >
          {stopping ? <CircleNotchIcon className="size-3 animate-spin" aria-hidden="true" /> : null}
          {stopping ? 'Stopping…' : 'Stop'}
        </Button>
      </div>
    </div>
  )
}
