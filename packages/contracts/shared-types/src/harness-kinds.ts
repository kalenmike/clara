/** The harness adapters this release can pair, in the order pickers offer them. */
export const HARNESS_KINDS = [
  { kind: 'opencode', label: 'OpenCode', shortLabel: 'OpenCode' },
  { kind: 'claude', label: 'Claude Code', shortLabel: 'Claude' },
  { kind: 'pi', label: 'Pi', shortLabel: 'Pi' },
] as const

export type HarnessKind = (typeof HARNESS_KINDS)[number]['kind']

export function harnessKindLabel(kind: string | undefined): string {
  return HARNESS_KINDS.find((item) => item.kind === kind)?.label ?? kind ?? ''
}

export function harnessShortLabel(kind: string | undefined): string {
  return HARNESS_KINDS.find((item) => item.kind === kind)?.shortLabel ?? kind ?? ''
}

export function isHarnessKind(kind: string | undefined): kind is HarnessKind {
  return HARNESS_KINDS.some((item) => item.kind === kind)
}
