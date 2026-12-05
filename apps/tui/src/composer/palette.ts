import { isReservedCommand, LOCAL_COMMANDS } from '../commands/local.ts'
import type { LocalCommandSpec } from '../commands/local.ts'
import type { PickerItem } from '../types.ts'
import type { Token } from './token.ts'

/** A palette row plus the text it inserts into the composer. */
export type PaletteItem = PickerItem & {
  value: string
}

export type PaletteCommand = {
  name: string
  description?: string
}

export type PaletteNamed = {
  name: string
  description?: string
}

export type PaletteInput = {
  token: Token | null
  localCommands?: readonly LocalCommandSpec[]
  harnessCommands?: readonly PaletteCommand[]
  files?: readonly string[]
  references?: readonly PaletteNamed[]
  skills?: readonly PaletteNamed[]
  agents?: readonly PaletteNamed[]
  harnessKind?: string
}

const MAX_ITEMS = 12
const CLARA_GROUP = 'Clara commands'
const HARNESS_GROUP = 'Harness commands'
const FILE_GROUP = 'Files'
const AGENT_GROUP = 'Agents'
const SKILL_GROUP = 'Skills'
const REFERENCE_GROUP = 'References'

/**
 * Build the composer palette for the active token. Local commands come first,
 * then harness commands, then mentions (files, agents, skills, references).
 * Command names that Clara reserves never appear as harness entries because
 * dispatch would always route them locally.
 */
export function buildPalette(input: PaletteInput): PaletteItem[] {
  const { token } = input
  if (!token) return []

  const query = token.query.trim().toLowerCase()
  const candidates = token.kind === 'command' ? commandItems(input) : mentionItems(input)
  return candidates.filter((item) => matches(item, query)).slice(0, MAX_ITEMS)
}

function commandItems(input: PaletteInput): PaletteItem[] {
  const localCommands = input.localCommands ?? LOCAL_COMMANDS
  const local = localCommands.map((command) => ({
    id: `local:${command.name}`,
    label: `/${command.name}`,
    description: command.description,
    group: CLARA_GROUP,
    badge: 'clara',
    value: `/${command.name} `,
  }))

  const harnessKind = input.harnessKind
  const harness = (input.harnessCommands ?? [])
    .filter((command) => !isReservedCommand(command.name))
    .map((command) => ({
      id: `harness:${command.name}`,
      label: `/${command.name}`,
      description: command.description,
      group: harnessKind ? `${harnessKind} commands` : HARNESS_GROUP,
      badge: harnessKind ?? 'harness',
      value: `/${command.name} `,
    }))

  return [...local, ...harness]
}

function mentionItems(input: PaletteInput): PaletteItem[] {
  const files = (input.files ?? []).map((path) => ({
    id: `file:${path}`,
    label: `@${path}`,
    group: FILE_GROUP,
    value: `@${path} `,
  }))
  const agents = namedItems(input.agents, 'agent', AGENT_GROUP)
  const skills = namedItems(input.skills, 'skill', SKILL_GROUP)
  const references = namedItems(input.references, 'reference', REFERENCE_GROUP)
  return [...files, ...agents, ...skills, ...references]
}

function namedItems(
  items: readonly PaletteNamed[] | undefined,
  prefix: string,
  group: string
): PaletteItem[] {
  return (items ?? []).map((item) => ({
    id: `${prefix}:${item.name}`,
    label: `@${item.name}`,
    description: item.description,
    group,
    value: `@${item.name} `,
  }))
}

function matches(item: PaletteItem, query: string): boolean {
  if (query.length === 0) return true
  if (item.label.toLowerCase().includes(query)) return true
  return item.description?.toLowerCase().includes(query) ?? false
}
