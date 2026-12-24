export type ComposerToken = {
  kind: 'command' | 'mention'
  query: string
  /** Index of the `/` or `@` trigger in the composer text. */
  start: number
}

export type PaletteItem = {
  id: string
  label: string
  description?: string
  kind: 'command' | 'file' | 'agent' | 'skill' | 'reference'
}

export type PaletteGroup = {
  heading: string
  items: PaletteItem[]
}

/**
 * The command or mention being typed at the end of the text. Mentions may hold
 * a slash because they name paths; a second slash ends a command so an absolute
 * path stays plain text.
 */
export function composerToken(text: string): ComposerToken | null {
  const match = /(^|\s)(?:\/([^\s/@]*)|@([^\s@]*))$/.exec(text)
  if (!match) return null
  const start = match.index + match[1].length
  return match[2] !== undefined
    ? { kind: 'command', query: match[2], start }
    : { kind: 'mention', query: match[3] ?? '', start }
}

/**
 * The token whose trigger this edit just typed. A restored draft, a handoff, or
 * deleting back to a trigger must not open a palette over the screen.
 */
export function openedToken(previous: string, next: string): ComposerToken | null {
  if (next.length <= previous.length) return null
  const token = composerToken(next)
  return token?.query === '' ? token : null
}

export function replaceTokenQuery(text: string, token: ComposerToken, query: string): string {
  return text.slice(0, token.start + 1) + query
}

export function removeToken(text: string, token: ComposerToken): string {
  return text.slice(0, token.start)
}

export function insertPaletteItem(text: string, token: ComposerToken, item: PaletteItem): string {
  return `${text.slice(0, token.start)}${item.label} `
}

export function buildPaletteGroups({
  token,
  commands,
  files,
  agents,
  skills,
  references,
}: {
  token: ComposerToken
  commands: readonly { name: string; description?: string }[]
  /** Paths the harness already matched against the query. */
  files: readonly { path: string }[]
  agents: readonly { id: string; name: string; description?: string }[]
  skills: readonly { id: string; name: string; description?: string }[]
  references: readonly { name: string; path: string }[]
}): PaletteGroup[] {
  const query = token.query.toLowerCase()
  const matches = (value: string | undefined) => value?.toLowerCase().includes(query) ?? false

  if (token.kind === 'command') {
    const byName = commands.filter((command) => matches(command.name))
    const byDescription = commands.filter(
      (command) => !matches(command.name) && matches(command.description)
    )
    return withItems([
      {
        heading: 'Commands',
        items: [...byName, ...byDescription].map((command) => ({
          id: `command:${command.name}`,
          label: `/${command.name}`,
          description: command.description,
          kind: 'command',
        })),
      },
    ])
  }

  return withItems([
    {
      heading: 'Files',
      items: files.map((file) => ({
        id: `file:${file.path}`,
        label: `@${file.path}`,
        kind: 'file',
      })),
    },
    {
      heading: 'Agents',
      items: agents
        .filter((agent) => matches(agent.id) || matches(agent.name))
        .map((agent) => ({
          id: `agent:${agent.id}`,
          label: `@${agent.id}`,
          description: agent.description,
          kind: 'agent',
        })),
    },
    {
      heading: 'Skills',
      items: skills
        .filter((skill) => matches(skill.name))
        .map((skill) => ({
          id: `skill:${skill.id}`,
          label: `@${skill.name}`,
          description: skill.description,
          kind: 'skill',
        })),
    },
    {
      heading: 'References',
      items: references
        .filter((reference) => matches(reference.name))
        .map((reference) => ({
          id: `reference:${reference.path}`,
          label: `@${reference.name}`,
          description: reference.path,
          kind: 'reference',
        })),
    },
  ])
}

function withItems(groups: PaletteGroup[]): PaletteGroup[] {
  return groups.filter((group) => group.items.length > 0)
}
