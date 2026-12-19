import type { ReactNode } from 'react'
import { PlugsIcon, WarningCircleIcon } from '@phosphor-icons/react'
import { cn } from '../lib/utils'
import { StatusBadge, type StatusTone } from './status-badge'

/**
 * Host resource sample shapes, structurally compatible with the wire types in
 * `@clara/shared-types`. Keeping the mirror here avoids a data-contract
 * dependency in `@clara/ui` while letting every surface pass its sample
 * records directly.
 */
export type HostResourceSource = 'host' | 'cgroup'

export type HostCpuMetrics = {
  /** Effective cores: the cgroup quota when one exists, otherwise host cores. */
  cores: number
  /** Logical cores the adapter machine exposes, regardless of a cgroup quota. */
  hostCores: number
  /** Utilization of the effective cores over the last sampling window. */
  usagePercent?: number
  source: HostResourceSource
  /** Unix host load averages; absent on Windows and when cgroup-scoped. */
  load1?: number
  load5?: number
  load15?: number
}

export type HostMemoryMetrics = {
  /** Effective memory limit, or host memory when no cgroup limit applies. */
  totalBytes: number
  freeBytes: number
  usedPercent: number
  source: HostResourceSource
  /** Host memory when a cgroup limit narrows the effective total. */
  hostTotalBytes?: number
  /** Resident memory of the adapter process itself. */
  processRssBytes?: number
}

export type HostDiskMetrics = {
  /** Which adapter directory the filesystem serves. */
  label: string
  path: string
  totalBytes: number
  freeBytes: number
  usedPercent: number
}

export type HostResourceMetrics = {
  sampledAt: string
  platform: string
  arch: string
  cpu: HostCpuMetrics
  memory: HostMemoryMetrics
  disks: HostDiskMetrics[]
}

export type HostResourceStatus = 'online' | 'offline' | 'error'

const DEFAULT_MASK = '••••••'

const BAR_TONES: Record<StatusTone, string> = {
  neutral: 'bg-muted-foreground',
  success: 'bg-status-success',
  warning: 'bg-status-warning',
  danger: 'bg-status-danger',
  info: 'bg-status-info',
}

const ROW_GRID = 'grid grid-cols-[3rem_minmax(0,1fr)_minmax(4rem,1.4fr)_2.75rem] items-center gap-2'

export function HostResourceDevice({
  hostname,
  connectionType,
  status,
  resources,
  now,
  masked = false,
  mask = DEFAULT_MASK,
  formatDiskPath,
  formatSampleAge,
  children,
}: {
  hostname: string
  connectionType: string
  status: HostResourceStatus
  resources?: HostResourceMetrics
  now: number
  /** Hide disk paths in tooltips; the panel peek mode passes its preference. */
  masked?: boolean
  /** Replacement text for hidden disk paths. */
  mask?: string
  /** Override how a disk path appears in the tooltip. */
  formatDiskPath?: (disk: HostDiskMetrics) => string
  /** Override the header's sample-age title built from `sampledAt` and `now`. */
  formatSampleAge?: (sampledAt: string, now: number) => string
  /** Surface-specific rows rendered below the resource section. */
  children?: ReactNode
}) {
  const container =
    resources !== undefined &&
    (resources.cpu.source === 'cgroup' || resources.memory.source === 'cgroup')
  const sampleAge = resources
    ? formatSampleAge
      ? formatSampleAge(resources.sampledAt, now)
      : `${formatRelative(resources.sampledAt, now)} · ${formatTimestamp(resources.sampledAt)}`
    : undefined

  return (
    <>
      <div className="flex flex-wrap items-center gap-2" title={sampleAge}>
        <span className="text-sm font-medium break-all">{hostname}</span>
        <StatusBadge tone="neutral">{connectionType}</StatusBadge>
        {container ? <StatusBadge tone="info">container</StatusBadge> : null}
      </div>

      {status === 'online' && resources ? (
        <HostResourceStats
          resources={resources}
          masked={masked}
          mask={mask}
          formatDiskPath={formatDiskPath}
        />
      ) : (
        <HostResourceFailure status={status === 'offline' ? 'offline' : 'error'} />
      )}

      {children}
    </>
  )
}

function HostResourceStats({
  resources,
  masked,
  mask,
  formatDiskPath,
}: {
  resources: HostResourceMetrics
  masked: boolean
  mask: string
  formatDiskPath?: (disk: HostDiskMetrics) => string
}) {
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
      <DiskRow
        disks={resources.disks}
        masked={masked}
        mask={mask}
        formatDiskPath={formatDiskPath}
      />
    </div>
  )
}

function DiskRow({
  disks,
  masked,
  mask,
  formatDiskPath,
}: {
  disks: HostDiskMetrics[]
  masked: boolean
  mask: string
  formatDiskPath?: (disk: HostDiskMetrics) => string
}) {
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
    .map((disk) => {
      const path = formatDiskPath ? formatDiskPath(disk) : masked ? mask : disk.path
      return `${disk.label}: ${path} (${formatPercent(disk.usedPercent)})`
    })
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
          className={cn(
            'h-full rounded-full transition-[width] duration-500',
            BAR_TONES[usageTone(value)]
          )}
          style={{ width: `${value ?? 0}%` }}
        />
      </div>
      <span className="text-right text-[11px] tabular-nums text-foreground">
        {formatPercent(percent)}
      </span>
    </div>
  )
}

function HostResourceFailure({ status }: { status: 'offline' | 'error' }) {
  const offline = status === 'offline'
  return (
    <div className="mt-2 inline-flex w-fit max-w-full items-start gap-2 rounded-md border border-border bg-muted/40 px-2 py-2">
      {offline ? (
        <PlugsIcon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      ) : (
        <WarningCircleIcon
          className="mt-0.5 size-3.5 shrink-0 text-status-warning"
          aria-hidden="true"
        />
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

function coresLabel(resources: HostResourceMetrics): string {
  const { cores, hostCores } = resources.cpu
  if (cores === hostCores) return `${cores} core${cores === 1 ? '' : 's'}`
  return `${cores} of ${hostCores} cores`
}

function usageTone(percent: number | undefined): StatusTone {
  if (percent === undefined) return 'neutral'
  if (percent >= 90) return 'danger'
  if (percent >= 75) return 'warning'
  return 'success'
}

function formatBytes(bytes: number | undefined): string {
  if (bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes < 1_024) return `${Math.floor(bytes)} B`
  const units = ['KB', 'MB', 'GB']
  let value = bytes / 1_024
  let unit = units[0]
  for (let index = 1; index < units.length && value >= 1_024; index += 1) {
    value /= 1_024
    unit = units[index]
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${unit}`
}

function formatPercent(value: number | undefined, digits = 0): string {
  if (value === undefined || !Number.isFinite(value) || value < 0) return '—'
  return `${value.toFixed(digits)}%`
}

function formatTimestamp(iso: string | undefined): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

function formatRelative(iso: string | undefined, now: number): string {
  if (!iso) return '—'
  const time = new Date(iso).getTime()
  if (Number.isNaN(time)) return '—'

  const delta = time - now
  const absolute = Math.abs(delta)
  const formatter = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })
  if (absolute < 60_000) return formatter.format(Math.round(delta / 1_000), 'second')
  if (absolute < 3_600_000) return formatter.format(Math.round(delta / 60_000), 'minute')
  if (absolute < 86_400_000) return formatter.format(Math.round(delta / 3_600_000), 'hour')
  return formatter.format(Math.round(delta / 86_400_000), 'day')
}
