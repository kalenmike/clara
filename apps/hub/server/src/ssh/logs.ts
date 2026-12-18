import type { PanelSshLinkLogEntry, PanelSshLinkLogSource } from '@clara/shared-types'

const LINK_LOG_MAX_ENTRIES = 500
const LINK_LOG_MAX_LINE_LENGTH = 2_000
export const ADAPTER_LOG_MAX_LINES = 500
const ADAPTER_LOG_MAX_BYTES = 64 * 1024

/** Clip one log line so a huge process output cannot bloat memory or the API. */
export function clipLogLine(line: string, max = LINK_LOG_MAX_LINE_LENGTH): string {
  const normalized = line.replace(/\r$/, '')
  if (normalized.length <= max) return normalized
  return `${normalized.slice(0, max - 1)}…`
}

/** Timestamped, fixed-size ring used for link stdout/stderr and lifecycle notes. */
export class LinkLogRing {
  readonly maxEntries: number
  private items: PanelSshLinkLogEntry[] = []
  private dropped = false

  constructor(maxEntries = LINK_LOG_MAX_ENTRIES) {
    this.maxEntries = Math.max(1, maxEntries)
  }

  add(at: string, line: string, source: PanelSshLinkLogSource = 'link'): void {
    this.items.push({ at, source, line: clipLogLine(line) })
    while (this.items.length > this.maxEntries) {
      this.items.shift()
      this.dropped = true
    }
  }

  entries(): PanelSshLinkLogEntry[] {
    return [...this.items]
  }

  get truncated(): boolean {
    return this.dropped
  }
}

/** Bound adapter log lines from the end, by both line count and UTF-8 bytes. */
export function boundAdapterLines(
  lines: readonly string[],
  maxLines = ADAPTER_LOG_MAX_LINES,
  maxBytes = ADAPTER_LOG_MAX_BYTES
): { lines: string[]; truncated: boolean } {
  let truncated = lines.length > maxLines
  const selected = lines.slice(-maxLines).map((line) => clipLogLine(line))
  const kept: string[] = []
  let bytes = 0
  for (let index = selected.length - 1; index >= 0; index -= 1) {
    const line = selected[index] ?? ''
    const separator = kept.length > 0 ? 1 : 0
    const size = Buffer.byteLength(line, 'utf8') + separator
    if (bytes + size > maxBytes) {
      if (kept.length === 0) kept.unshift(clipUtf8(line, maxBytes))
      truncated = true
      break
    }
    kept.unshift(line)
    bytes += size
  }
  return { lines: kept, truncated }
}

function clipUtf8(value: string, maxBytes: number): string {
  const buffer = Buffer.from(value, 'utf8')
  if (buffer.byteLength <= maxBytes) return value
  const clipped = buffer.subarray(0, maxBytes).toString('utf8')
  return clipped.endsWith('\uFFFD') ? clipped.slice(0, -1) : clipped
}
