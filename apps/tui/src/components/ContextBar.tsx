import { Box, Text } from 'ink'
import stringWidth from 'string-width'
import type { ClaraProject, ClaraProjectLocation, ClaraSpace } from '@clara/sdk'
import { THREAD_STATUS_LABELS, threadStatusColor } from '../state/thread-status.ts'
import type { ThreadStatusKind } from '../types.ts'

export type ContextBarProps = {
  space?: ClaraSpace
  project?: ClaraProject
  location?: ClaraProjectLocation
  threadTitle: string
  threadStatus?: ThreadStatusKind
  width: number
}

/**
 * The breadcrumb under the Space slots: the Space, Project, and open thread.
 * The thread's state sits at the right edge of the same row. Harness, model,
 * agent, and provider live in the details line under the composer.
 */
export function ContextBar({
  space,
  project,
  location,
  threadTitle,
  threadStatus,
  width,
}: ContextBarProps) {
  const title = threadTitle.trim() || 'New thread'
  const line = [spaceLabel(space), projectLabel(project, location), title].join(' › ')
  const statusLabel = threadStatus ? `● ${THREAD_STATUS_LABELS[threadStatus]}` : undefined
  const statusWidth = statusLabel ? stringWidth(statusLabel) : 0
  const lineWidth = Math.max(0, width - statusWidth - (statusLabel ? 1 : 0))

  return (
    <Box width={width} justifyContent="space-between">
      <Text dimColor>{truncateToWidth(line, lineWidth)}</Text>
      {threadStatus ? (
        <Text color={threadStatusColor(threadStatus)}>● {THREAD_STATUS_LABELS[threadStatus]}</Text>
      ) : null}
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
