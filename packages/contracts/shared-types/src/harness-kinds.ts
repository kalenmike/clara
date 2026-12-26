/** The harness adapters this release can pair, in the order pickers offer them. */
export const HARNESS_KINDS = [
  {
    kind: 'opencode',
    label: 'OpenCode',
    shortLabel: 'OpenCode',
    installUrl: 'https://opencode.ai/docs',
  },
  {
    kind: 'claude',
    label: 'Claude Code',
    shortLabel: 'Claude',
    installUrl: 'https://code.claude.com/docs/en/setup',
  },
  { kind: 'pi', label: 'Pi', shortLabel: 'Pi', installUrl: 'https://pi.dev' },
  {
    kind: 'antigravity',
    label: 'Antigravity',
    shortLabel: 'Antigravity',
    installUrl: 'https://antigravity.google',
  },
  {
    kind: 'codex',
    label: 'Codex',
    shortLabel: 'Codex',
    installUrl: 'https://developers.openai.com/codex/cli',
  },
] as const

export type HarnessKind = (typeof HARNESS_KINDS)[number]['kind']

export function harnessKindLabel(kind: string | undefined): string {
  return HARNESS_KINDS.find((item) => item.kind === kind)?.label ?? kind ?? ''
}

export function isHarnessKind(kind: string | undefined): kind is HarnessKind {
  return HARNESS_KINDS.some((item) => item.kind === kind)
}
