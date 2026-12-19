import { DevicesIcon, PlugsIcon, WarningCircleIcon } from '@phosphor-icons/react'
import type { HostDiskMetrics, HostResourceMetrics, PanelHarness } from '@clara/shared-types'
import { formatBytes, formatPercent, formatRelative, formatTimestamp } from '../lib/format.ts'
import { groupHarnessDevices, type HarnessDevice } from '../lib/harness-devices.ts'
import { PEEK_MASK } from '../lib/peek.ts'
import { usePeek } from '../lib/peek-context.tsx'
import type { SshLinksState } from '../lib/use-ssh-links.ts'
import { HarnessLogo } from './harness-logo.tsx'
import { HostForward } from './host-forward.tsx'
import { Badge, CardBody, PanelCard, EmptyState, Notice, type Tone } from './primitives.tsx'

const BAR_TONES: Record<Tone, string> = {
  neutral: 'bg-muted-foreground',
  success: 'bg-emerald-500',
  warning: 'bg-amber-500',
  danger: 'bg-red-500',
  info: 'bg-sky-500',
}

const ROW_GRID = 'grid grid-cols-[3rem_minmax(0,1fr)_minmax(4rem,1.4fr)_2.75rem] items-center gap-2'

export function HarnessDevicesCard({
  harnesses,
  sshLinks,
  now,
  highlightedHarnessId,
  onHoverHarness,
}: {
  harnesses: PanelHarness[]
  sshLinks: SshLinksState
  now: number
  highlightedHarnessId?: string
  onHoverHarness?: (id: string | undefined) => void
}) {
  const { masked, redact } = usePeek()
  const devices = groupHarnessDevices(harnesses, sshLinks.links ?? [])
  const online = devices.filter((device) => device.status === 'online').length
  const noun = devices.length === 1 ? 'host' : 'hosts'

  return (
    <PanelCard
      title="Hosts"
      description="CPU, memory, and disk on the machine or container running each adapter"
      icon={<DevicesIcon className="size-4" aria-hidden="true" />}
      action={
        <Badge tone={online > 0 ? 'info' : 'neutral'}>
          {devices.length} {noun}
          {devices.length > 0 ? ` · ${online} online` : ''}
        </Badge>
      }
    >
      <CardBody>
        {sshLinks.error ? <Notice tone="danger">{redact(sshLinks.error)}</Notice> : null}
        {devices.length === 0 ? (
          <EmptyState>
            Hosts appear once a harness adapter is paired. Each card follows the machine or
            container the adapter runs on.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-border">
            {devices.map((device) => (
              <DeviceRow
                key={device.key}
                device={device}
                sshLinks={sshLinks}
                masked={masked}
                now={now}
                highlightedHarnessId={highlightedHarnessId}
                onHoverHarness={onHoverHarness}
              />
            ))}
          </ul>
        )}
      </CardBody>
    </PanelCard>
  )
}

function DeviceRow({
  device,
  sshLinks,
  masked,
  now,
  highlightedHarnessId,
  onHoverHarness,
}: {
  device: HarnessDevice
  sshLinks: SshLinksState
  masked: boolean
  now: number
  highlightedHarnessId?: string
  onHoverHarness?: (id: string | undefined) => void
}) {
  const sample = device.resources
  const container =
    sample !== undefined && (sample.cpu.source === 'cgroup' || sample.memory.source === 'cgroup')
  const sampleAge = sample
    ? `${formatRelative(sample.sampledAt, now)} · ${formatTimestamp(sample.sampledAt)}`
    : undefined

  return (
    <li className="py-3 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-2" title={sampleAge}>
        <span className="text-sm font-medium break-all">{device.hostname}</span>
        <Badge tone="neutral">{device.connectionType}</Badge>
        {container ? <Badge tone="info">container</Badge> : null}
      </div>

      {device.status === 'online' && sample ? (
        <DeviceStats resources={sample} masked={masked} />
      ) : (
        <DeviceFailure status={device.status === 'offline' ? 'offline' : 'error'} />
      )}

      {device.forwards.map((link) => (
        <HostForward
          key={link.id}
          link={link}
          pending={sshLinks.pending}
          onOpen={() => void sshLinks.open(link)}
          onClose={() => void sshLinks.close(link)}
          onRefresh={() => void sshLinks.refresh(link)}
          onRemove={() => void sshLinks.remove(link)}
          onStartAdapter={(harnessId) => void sshLinks.startAdapter(link, harnessId)}
          onStopAdapter={(harnessId) => void sshLinks.stopAdapter(link, harnessId)}
        />
      ))}

      <HarnessLogos
        harnesses={device.harnesses}
        highlightedHarnessId={highlightedHarnessId}
        onHoverHarness={onHoverHarness}
      />
    </li>
  )
}

function DeviceStats({ resources, masked }: { resources: HostResourceMetrics; masked: boolean }) {
  const usedMemory = Math.max(0, resources.memory.totalBytes - resources.memory.freeBytes)
  const cpuTitle =
    resources.cpu.load1 !== undefined
      ? `Load ${resources.cpu.load1} · ${resources.cpu.load5} · ${resources.cpu.load15}`
      : undefined
  const memoryTitle =
    resources.memory.hostTotalBytes !== undefined
      ? `Host memory ${formatBytes(resources.memory.hostTotalBytes)}`
      : undefined

  return (
    <div className="mt-2 space-y-1.5 py-2">
      <UsageRow
        label="CPU"
        detail={coresLabel(resources)}
        percent={resources.cpu.usagePercent}
        title={cpuTitle}
      />
      <UsageRow
        label="Memory"
        detail={`${formatBytes(usedMemory)} / ${formatBytes(resources.memory.totalBytes)}`}
        percent={resources.memory.usedPercent}
        title={memoryTitle}
      />
      <DiskRow disks={resources.disks} masked={masked} />
    </div>
  )
}

function DiskRow({ disks, masked }: { disks: HostDiskMetrics[]; masked: boolean }) {
  if (disks.length === 0) {
    return (
      <div className={ROW_GRID}>
        <span className="text-[11px] text-muted-foreground">Disk</span>
        <span className="col-span-3 text-[11px] text-muted-foreground">
          No adapter filesystem was readable.
        </span>
      </div>
    )
  }

  let usedBytes = 0
  let totalBytes = 0
  for (const disk of disks) {
    totalBytes += disk.totalBytes
    usedBytes += Math.max(0, disk.totalBytes - disk.freeBytes)
  }
  const percent = totalBytes > 0 ? (usedBytes / totalBytes) * 100 : undefined
  const title = disks
    .map(
      (disk) =>
        `${disk.label}: ${masked ? PEEK_MASK : disk.path} (${formatPercent(disk.usedPercent)})`
    )
    .join(' · ')

  return (
    <UsageRow
      label="Disk"
      detail={`${formatBytes(usedBytes)} / ${formatBytes(totalBytes)}`}
      percent={percent}
      title={title}
    />
  )
}

function UsageRow({
  label,
  detail,
  percent,
  title,
}: {
  label: string
  detail: string
  percent?: number
  title?: string
}) {
  const value = percent === undefined ? undefined : Math.min(100, Math.max(0, percent))
  return (
    <div className={ROW_GRID} title={title}>
      <span className="text-[11px] text-muted-foreground">{label}</span>
      <span className="min-w-0 truncate text-[11px] tabular-nums text-foreground">{detail}</span>
      <div
        className="h-1.5 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value ?? 0}
        aria-valuetext={detail}
      >
        <div
          className={`h-full rounded-full transition-[width] duration-500 ${BAR_TONES[usageTone(value)]}`}
          style={{ width: `${value ?? 0}%` }}
        />
      </div>
      <span className="text-right text-[11px] tabular-nums text-foreground">
        {formatPercent(percent)}
      </span>
    </div>
  )
}

function DeviceFailure({ status }: { status: 'offline' | 'error' }) {
  const offline = status === 'offline'
  return (
    <div className="mt-2 inline-flex w-fit max-w-full items-start gap-2 rounded-md border border-border bg-muted/40 px-2 py-2">
      {offline ? (
        <PlugsIcon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      ) : (
        <WarningCircleIcon className="mt-0.5 size-3.5 shrink-0 text-amber-500" aria-hidden="true" />
      )}
      <div className="min-w-0 text-[11px] leading-5">
        <span className="font-medium text-foreground">{offline ? 'Offline' : 'Error'}</span>{' '}
        <span className="text-muted-foreground">
          {offline
            ? 'No adapter on this host is connected.'
            : 'An adapter is online but has not reported a resource sample.'}
        </span>
      </div>
    </div>
  )
}

function HarnessLogos({
  harnesses,
  highlightedHarnessId,
  onHoverHarness,
}: {
  harnesses: PanelHarness[]
  highlightedHarnessId?: string
  onHoverHarness?: (id: string | undefined) => void
}) {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5">
      {harnesses.map((harness) => (
        <span
          key={harness.harnessId}
          className={`inline-flex items-center rounded-md border bg-muted/40 p-1 ${
            highlightedHarnessId === harness.id
              ? 'border-primary ring-1 ring-primary'
              : 'border-border'
          }`}
          title={`${harness.label} · ${harness.kind}${harness.online ? '' : ' · offline'}`}
          onMouseEnter={() => onHoverHarness?.(harness.id)}
          onMouseLeave={() => onHoverHarness?.(undefined)}
        >
          <HarnessLogo kind={harness.kind} />
        </span>
      ))}
    </div>
  )
}

function coresLabel(resources: HostResourceMetrics): string {
  const { cores, hostCores } = resources.cpu
  if (cores === hostCores) return `${cores} core${cores === 1 ? '' : 's'}`
  return `${cores} of ${hostCores} cores`
}

function usageTone(percent: number | undefined): Tone {
  if (percent === undefined) return 'neutral'
  if (percent >= 90) return 'danger'
  if (percent >= 75) return 'warning'
  return 'success'
}
