import type { AttentionKind } from './types.ts'

/**
 * Terminal colors. The logo uses the same violet-to-teal range as the web
 * badge; attention colors mirror `apps/web/src/features/notifications/attention-tone.ts`
 * so a TUI badge means the same thing as a web badge.
 */
export const COLORS = {
  brandFrom: '#a21fd0',
  brandTo: '#0f8f96',
  brand: '#c084fc',
  userBackground: '#312a4d',
  userText: '#f4f1ff',
  assistant: '#e7e4f6',
  muted: '#8b8b9a',
  faint: '#5b5b6b',
  error: '#f87171',
  success: '#34d399',
  warning: '#fbbf24',
  question: '#a78bfa',
  plan: '#60a5fa',
  review: '#fbbf24',
  running: '#34d399',
  idle: '#6b7280',
  info: '#38bdf8',
} as const

export const ATTENTION_COLORS: Record<AttentionKind, string> = {
  question: COLORS.question,
  error: COLORS.error,
  plan: COLORS.plan,
  review: COLORS.review,
}

export const ATTENTION_LABELS: Record<AttentionKind, string> = {
  question: 'Needs input',
  error: 'Error',
  plan: 'Plan ready',
  review: 'Review',
}

/** A row state wins in the same order the web client uses for its space badge. */
export const ATTENTION_PRIORITY: readonly AttentionKind[] = ['question', 'error', 'plan', 'review']

export function attentionColor(kind: AttentionKind | null | undefined): string | undefined {
  return kind ? ATTENTION_COLORS[kind] : undefined
}

export function attentionLabel(kind: AttentionKind | null | undefined): string | undefined {
  return kind ? ATTENTION_LABELS[kind] : undefined
}

/** The color of one Space slot: attention, then running, then idle. */
export function slotColor(kind: AttentionKind | null, running: number, active: boolean): string {
  if (kind) return ATTENTION_COLORS[kind]
  if (running > 0) return COLORS.running
  return active ? COLORS.assistant : COLORS.faint
}

export function threadColor(
  kind: AttentionKind | null,
  running: boolean,
  group: 'inbox' | 'drafts' | 'outbox' | 'snoozed'
): string {
  if (group === 'snoozed') return COLORS.faint
  if (kind) return ATTENTION_COLORS[kind]
  if (running) return COLORS.running
  if (group === 'drafts') return COLORS.faint
  return COLORS.idle
}

/** Brand gradient for logo cells. */
export function brandGradient(column: number, columns: number): string {
  const t = columns <= 1 ? 0 : Math.max(0, Math.min(1, column / (columns - 1)))
  return mixHex(COLORS.brandFrom, COLORS.brandTo, t)
}

export function mixHex(from: string, to: string, t: number): string {
  const a = parseHex(from)
  const b = parseHex(to)
  const channel = (left: number, right: number) =>
    Math.round(left + (right - left) * t)
      .toString(16)
      .padStart(2, '0')
  return `#${channel(a[0], b[0])}${channel(a[1], b[1])}${channel(a[2], b[2])}`
}

function parseHex(value: string): [number, number, number] {
  const hex = value.replace(/^#/, '')
  return [
    Number.parseInt(hex.slice(0, 2), 16),
    Number.parseInt(hex.slice(2, 4), 16),
    Number.parseInt(hex.slice(4, 6), 16),
  ]
}
