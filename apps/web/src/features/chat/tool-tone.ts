/**
 * What a tool can do, from most to least consequential. Warm tones change
 * something; cool tones only look.
 */
export type ToolTone = 'command' | 'change' | 'reach' | 'look' | 'think' | 'neutral'

/** Tools that run a shell command, by normalized name. */
export const COMMAND_TOOLS: ReadonlySet<string> = new Set(['bash', 'shell', 'terminal'])

const TOOLS: Record<Exclude<ToolTone, 'neutral'>, readonly string[]> = {
  command: ['bash', 'shell', 'terminal', 'killshell', 'killbash', 'monitor'],
  change: ['write', 'edit', 'multiedit', 'notebookedit', 'patch', 'applypatch'],
  reach: ['webfetch', 'websearch', 'task', 'agent', 'subagent'],
  look: ['read', 'grep', 'glob', 'find', 'ls', 'list', 'lsp', 'bashoutput', 'toolsearch'],
  think: ['thinking', 'todowrite', 'todoread', 'skill', 'question', 'askuserquestion'],
}

const TONE_BY_TOOL = new Map(
  Object.entries(TOOLS).flatMap(([tone, names]) =>
    names.map((name) => [name, tone as ToolTone] as const)
  )
)

/** Harnesses spell the same tool differently, such as `Bash` and `bash`. */
export function normalizeToolName(name: string): string {
  const lower = name.toLowerCase()
  return lower.startsWith('mcp__') ? lower : lower.replace(/[_-]/g, '')
}

export function toolTone(name: string): ToolTone {
  const normalized = normalizeToolName(name)
  if (normalized.startsWith('mcp__')) return 'reach'
  return TONE_BY_TOOL.get(normalized) ?? 'neutral'
}

/** Theme accents mixed into the muted text color, so the names stay quiet. */
export const TOOL_TONE_CLASSES: Record<ToolTone, string> = {
  command:
    'text-[color-mix(in_oklab,color-mix(in_oklab,var(--status-warning),var(--destructive))_60%,var(--muted-foreground))]',
  change: 'text-[color-mix(in_oklab,var(--status-warning)_55%,var(--muted-foreground))]',
  reach: 'text-[color-mix(in_oklab,var(--status-info)_45%,var(--muted-foreground))]',
  look: 'text-[color-mix(in_oklab,var(--status-success)_35%,var(--muted-foreground))]',
  think: 'text-[color-mix(in_oklab,var(--color-violet-500)_35%,var(--muted-foreground))]',
  neutral: 'text-muted-foreground',
}
