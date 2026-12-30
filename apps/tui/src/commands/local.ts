import type { LocalCommand, LocalCommandName } from '../types.ts'

/** One Clara-owned command, shown in the palette and the help screen. */
export type LocalCommandSpec = {
  name: LocalCommandName
  usage: string
  description: string
}

/** The exact set of commands Clara handles itself, in palette order. */
export const LOCAL_COMMANDS: readonly LocalCommandSpec[] = [
  { name: 'spaces', usage: '/spaces', description: 'Switch or manage Spaces' },
  { name: 'projects', usage: '/projects', description: 'Choose a Project' },
  { name: 'harness', usage: '/harness', description: 'Choose the harness Location' },
  { name: 'models', usage: '/models', description: 'Choose a model' },
  { name: 'agents', usage: '/agents', description: 'Choose an agent' },
  { name: 'threads', usage: '/threads', description: 'Open a thread' },
  { name: 'new', usage: '/new', description: 'Start a new thread' },
  { name: 'archive', usage: '/archive', description: 'Archive the current thread' },
  { name: 'snooze', usage: '/snooze', description: 'Snooze or unsnooze the current thread' },
  { name: 'interrupt', usage: '/interrupt', description: 'Interrupt the running turn' },
  { name: 'permissions', usage: '/permissions', description: 'Review permission requests' },
  { name: 'yolo', usage: '/yolo', description: 'Turn automatic approval on or off' },
  { name: 'help', usage: '/help', description: 'Show keys and commands' },
  { name: 'quit', usage: '/quit', description: 'Quit Clara' },
]

const RESERVED: ReadonlySet<string> = new Set(LOCAL_COMMANDS.map((command) => command.name))

const BY_NAME: ReadonlyMap<string, LocalCommandName> = new Map(
  LOCAL_COMMANDS.map((command) => [command.name, command.name] as const)
)

/** Parse a reserved local command, or return `null` for anything else. */
export function parseLocalCommand(text: string): LocalCommand | null {
  const trimmed = text.trim()
  if (!trimmed.startsWith('/')) return null

  const parts = trimmed.slice(1).split(/\s+/)
  const name = BY_NAME.get((parts[0] ?? '').toLowerCase())
  if (!name) return null

  return { name, args: parts.slice(1).filter((part) => part.length > 0) }
}

/** True when `name` is a reserved Clara command. Accepts a leading slash. */
export function isReservedCommand(name: string): boolean {
  return RESERVED.has(normalizeName(name))
}

function normalizeName(name: string): string {
  const trimmed = name.trim().toLowerCase()
  return trimmed.startsWith('/') ? trimmed.slice(1) : trimmed
}
