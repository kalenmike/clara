import { useState } from 'react'
import {
  ArrowsClockwiseIcon,
  CaretRightIcon,
  CircleNotchIcon,
  DotsThreeIcon,
  TrashIcon,
} from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@clara/ui/components/dropdown-menu'
import type { PanelSshLink } from '@clara/shared-types'
import { usePeek } from '../lib/peek-context.tsx'
import {
  sshLinkStateLabel,
  sshLinkStateTone,
  sshLinkTargetLabel,
  sshLinkUnreachable,
} from '../lib/ssh-links.ts'
import { ConfirmDialog } from '@clara/ui/patterns/confirm-dialog'
import { SshLinkLogs } from './ssh-link-logs.tsx'
import { Notice } from '@clara/ui/patterns/notice'
import { StatusBadge } from '@clara/ui/patterns/status-badge'
import { Text } from '@clara/ui/components/typography'

export type HostForwardActions = {
  pending?: string
  onOpen: () => void
  onClose: () => void
  onRefresh: () => void
  onRemove: () => void
}

/**
 * One reverse forward on a device: state, target, a single start/stop toggle,
 * refresh, a Logs accordion, and an overflow menu that holds Remove.
 */
export function HostForward({
  link,
  pending,
  onOpen,
  onClose,
  onRefresh,
  onRemove,
}: { link: PanelSshLink } & HostForwardActions) {
  const { redact } = usePeek()
  const [removing, setRemoving] = useState(false)
  const busy = pending !== undefined
  const target = sshLinkTargetLabel(link)
  const removingLink = pending === `remove:${link.id}`

  return (
    <Text
      as="div"
      variant="caption"
      className="mt-2 rounded-popover border border-border bg-muted/20 px-2.5 py-2"
      aria-label={`Reverse forward ${target}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <Text
              as="span"
              variant="micro"
              weight="semibold"
              tone="muted"
              overline
              className="tracking-wide"
            >
              Reverse forward
            </Text>
            <StatusBadge tone={sshLinkStateTone(link.state)}>
              {sshLinkStateLabel(link.state)}
            </StatusBadge>
            {sshLinkUnreachable(link) ? (
              <StatusBadge tone="warning">Not reachable</StatusBadge>
            ) : null}
          </div>
          <Text
            as="div"
            variant="micro"
            font="mono"
            tone="muted"
            className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5"
          >
            <span>{target}</span>
            <span>remote port {link.remotePort}</span>
          </Text>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <ForwardToggle link={link} pending={pending} onOpen={onOpen} onClose={onClose} />
          <Button
            type="button"
            variant="outline"
            size="icon-xs"
            onClick={onRefresh}
            disabled={busy}
            aria-label={`Refresh forward on ${target}`}
            title="Refresh forward status"
          >
            {pending === `refresh:${link.id}` ? (
              <CircleNotchIcon className="size-3 animate-spin" aria-hidden="true" />
            ) : (
              <ArrowsClockwiseIcon className="size-3" aria-hidden="true" />
            )}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="-mr-1 text-muted-foreground"
                aria-label={`More actions for forward on ${target}`}
                title="More actions"
              >
                {removingLink ? (
                  <CircleNotchIcon className="size-3 animate-spin" aria-hidden="true" />
                ) : (
                  <DotsThreeIcon className="size-4" weight="bold" aria-hidden="true" />
                )}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                variant="destructive"
                disabled={busy}
                onSelect={() => setRemoving(true)}
              >
                <TrashIcon aria-hidden="true" />
                Remove forward…
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {link.error ? (
        <div className="mt-2">
          <Notice tone={link.state === 'error' ? 'danger' : 'warning'}>{redact(link.error)}</Notice>
        </div>
      ) : null}

      <ForwardLogs link={link} />

      <ConfirmDialog
        open={removing}
        title={`Remove forward on ${target}?`}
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
    </Text>
  )
}

/** One button that starts a down forward or stops one that is up or wanted up. */
function ForwardToggle({
  link,
  pending,
  onOpen,
  onClose,
}: {
  link: PanelSshLink
  pending?: string
  onOpen: () => void
  onClose: () => void
}) {
  const up = link.state === 'open' || link.state === 'running' || link.state === 'connecting'
  const opening = pending === `open:${link.id}`
  const closing = pending === `close:${link.id}`
  const stopNext = closing || (!opening && (up || link.desired === 'up'))
  const label = opening
    ? 'Starting…'
    : closing
      ? 'Stopping…'
      : stopNext
        ? 'Stop forward'
        : 'Start forward'

  return (
    <Button
      type="button"
      variant="outline"
      size="xs"
      onClick={stopNext ? onClose : onOpen}
      disabled={pending !== undefined}
      aria-busy={opening || closing}
      title={
        stopNext
          ? 'Stop attached adapters first, then close the reverse forward.'
          : 'Start the reverse forward and attached adapters.'
      }
    >
      {opening || closing ? (
        <CircleNotchIcon className="size-3 animate-spin" aria-hidden="true" />
      ) : null}
      {label}
    </Button>
  )
}

/** Collapsed log viewer; the logs load only while it is open. */
function ForwardLogs({ link }: { link: PanelSshLink }) {
  const [open, setOpen] = useState(false)
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="mt-2">
      <CollapsibleTrigger className="group inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">
        <CaretRightIcon
          className="size-3 transition-transform group-data-[state=open]:rotate-90"
          aria-hidden="true"
        />
        <Text as="span" variant="micro" weight="semibold" overline className="tracking-wide">
          Logs
        </Text>
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-2">
        {open ? <SshLinkLogs link={link} /> : null}
      </CollapsibleContent>
    </Collapsible>
  )
}
