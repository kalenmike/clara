const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })
const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })

export function formatCost(
  value: number | undefined,
  options: { estimated?: boolean } = {}
): string {
  const text = !value
    ? '$0.00'
    : value < 0.01
      ? `$${value.toFixed(4)}`
      : value < 1
        ? `$${value.toFixed(3)}`
        : `$${value.toFixed(2)}`
  return options.estimated ? `~${text}` : text
}

export function formatTokens(value: number | undefined): string {
  if (!value) return '0'
  return compact.format(value)
}

export function formatCount(value: number): string {
  return new Intl.NumberFormat('en').format(value)
}

export function formatRelativeTime(timestamp: number | undefined): string {
  if (!timestamp) return 'never'
  const delta = timestamp - Date.now()
  const minutes = Math.round(delta / 60_000)
  if (Math.abs(minutes) < 60) return relative.format(minutes, 'minute')
  const hours = Math.round(minutes / 60)
  if (Math.abs(hours) < 24) return relative.format(hours, 'hour')
  const days = Math.round(hours / 24)
  if (Math.abs(days) < 7) return relative.format(days, 'day')
  return new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

/** The shortest form of a past time, such as `2m` or `3h`, for folded rows. */
export function formatCompactAge(timestamp: number): string {
  const minutes = Math.round((Date.now() - timestamp) / 60_000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes}m`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}h`
  const days = Math.round(hours / 24)
  if (days < 7) return `${days}d`
  return formatRelativeTime(timestamp)
}

export function formatDateTime(timestamp: number | undefined): string {
  if (!timestamp) return 'unknown'
  return new Date(timestamp).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/** The complete local date and time, for tooltips behind a relative time. */
export function formatFullDateTime(timestamp: number): string {
  return new Date(timestamp).toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'short' })
}

/** Commit dates can be older than a year, so keep the year in view. */
export function formatCommitDate(value: string | undefined): string {
  if (!value) return 'unknown'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function formatDuration(start: number, end?: number): string {
  if (!end) return 'running'
  return formatDurationMs(Math.max(0, end - start))
}

export function formatDurationMs(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`
  if (ms < 3_600_000) return `${Math.floor(ms / 60_000)}m ${Math.floor((ms % 60_000) / 1000)}s`
  return `${Math.floor(ms / 3_600_000)}h ${Math.floor((ms % 3_600_000) / 60_000)}m`
}

export function contextPercent(used: number | undefined, limit: number | undefined): number {
  if (!used || !limit) return 0
  return Math.min(100, Math.round((used / limit) * 100))
}

/**
 * Keep the end of a path visible when it is too long for one row. The final
 * segment always survives, so `…/worktrees/feature-name` still says which
 * folder a thread moved to.
 */
export function truncatePathStart(value: string, max = 48): string {
  if (value.length <= max) return value
  const segments = value.split('/').filter((segment) => segment.length > 0)
  const last = segments[segments.length - 1]
  if (!last) return value
  if (last.length + 2 > max) return `…${last.slice(-(max - 1))}`

  let tail = last
  for (let index = segments.length - 2; index >= 0; index -= 1) {
    const candidate = `${segments[index]}/${tail}`
    if (candidate.length + 2 > max) break
    tail = candidate
  }
  return `…/${tail}`
}
