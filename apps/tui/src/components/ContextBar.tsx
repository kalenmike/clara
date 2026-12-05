import { Box, Text } from 'ink'
import stringWidth from 'string-width'
import type { ClaraProject, ClaraProjectLocation, ClaraSpace, StreamState } from '@clara/sdk'

export type ContextBarProps = {
  space?: ClaraSpace
  project?: ClaraProject
  location?: ClaraProjectLocation
  agent?: string
  model?: string
  stream: StreamState
  width: number
}

/**
 * One dim line naming where the next prompt goes: Space, Project, and the
 * harness location, followed by the agent and model when the session has them.
 */
export function ContextBar({
  space,
  project,
  location,
  agent,
  model,
  stream,
  width,
}: ContextBarProps) {
  const trail = [spaceLabel(space), projectLabel(project, location), harnessLabel(location)]
  const extras = [agent, model].filter((value): value is string => Boolean(value?.trim()))
  let line = trail.join(' › ')
  if (extras.length > 0) line += ` · ${extras.map((value) => value.trim()).join(' · ')}`
  if (stream !== 'live') line += ` · ${stream}`

  return (
    <Box>
      <Text dimColor>{truncateToWidth(line, width)}</Text>
    </Box>
  )
}

function spaceLabel(space: ClaraSpace | undefined): string {
  return space?.name?.trim() || 'No Space'
}

function projectLabel(
  project: ClaraProject | undefined,
  location: ClaraProjectLocation | undefined
): string {
  return (
    project?.name?.trim() ||
    location?.label?.trim() ||
    baseName(project?.canonical ?? location?.canonical) ||
    'No project'
  )
}

function harnessLabel(location: ClaraProjectLocation | undefined): string {
  return location?.harnessLabel?.trim() || location?.harnessKind?.trim() || 'No harness'
}

function baseName(path: string | undefined): string | undefined {
  if (!path) return undefined
  return path.split(/[\\/]/).filter(Boolean).at(-1) ?? path
}

/** Truncate by display width, keeping room for a single ellipsis. */
export function truncateToWidth(text: string, width: number): string {
  if (width <= 0) return ''
  if (stringWidth(text) <= width) return text
  const limit = width - 1
  let result = ''
  for (const character of text) {
    if (stringWidth(result + character) > limit) break
    result += character
  }
  return `${result}…`
}
