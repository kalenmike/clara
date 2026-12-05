import { Box, Text } from 'ink'
import stringWidth from 'string-width'
import type { ClaraProject, ClaraProjectLocation, ClaraSpace } from '@clara/sdk'

export type ContextBarProps = {
  space?: ClaraSpace
  project?: ClaraProject
  location?: ClaraProjectLocation
  sessionTitle: string
  width: number
}

/**
 * The breadcrumb under the Space slots: the Space, Project, and open thread.
 * Harness, model, agent, and provider live in the details line under the
 * composer.
 */
export function ContextBar({ space, project, location, sessionTitle, width }: ContextBarProps) {
  const title = sessionTitle.trim() || 'New thread'
  const line = [spaceLabel(space), projectLabel(project, location), title].join(' › ')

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
