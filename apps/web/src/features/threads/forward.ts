import type {
  ClaraProject,
  ClaraProjectLocation,
  ClaraSpace,
  ClaraThread,
  ClaraThreadMessageAssistant,
  ClaraThreadMessage,
} from '@clara/api-contract'
import type { PromptFile } from '@/features/chat/use-chat'
import { selectionTitle } from '@/features/chat/markdown-blocks'
import { isForkableMessage } from '@/features/threads/fork'
import { draftTitleFromText } from '@/features/threads/draft-title'
import { isLocationStartable } from '@/features/projects/project-locations'
import { visibleProjects, type ProjectFilter } from '@/features/spaces/project-filter'
import { samePath } from '@/lib/path'

/** The text Clara can carry into a new draft from a message. */
export function forwardText(message: ClaraThreadMessage): string {
  if (message.type === 'user') return message.text
  if (message.type !== 'assistant') return ''
  return assistantText(message)
}

/** User attachments mapped to the reply window's file shape. */
export function forwardFiles(message: ClaraThreadMessage): PromptFile[] {
  if (message.type !== 'user') return []
  return (message.files ?? []).flatMap((file) => {
    const uri = file.source.type === 'uri' ? file.source.uri : inlineFileURL(file.data, file.mime)
    return uri ? [{ uri, name: file.name }] : []
  })
}

export function canForwardMessage(message: ClaraThreadMessage): boolean {
  if (!isForkableMessage(message)) return false
  return forwardText(message).trim().length > 0 || forwardFiles(message).length > 0
}

/** A short draft title derived from the forwarded content. */
export function forwardTitle(message: ClaraThreadMessage): string {
  const text = forwardText(message)
  return draftTitleFromText(text) || forwardFiles(message)[0]?.name || 'Forwarded message'
}

/** A short draft title for a selected slice of a reply. */
export function forwardTitleFromText(text: string): string {
  return draftTitleFromText(selectionTitle(text)) || 'Forwarded selection'
}

export type ForwardPayload = {
  text: string
  files: PromptFile[]
  title: string
}

/** The editable draft content carried into the new forwarded thread. */
export function forwardPayload(message: ClaraThreadMessage, selected?: string): ForwardPayload {
  const selection = selected?.trim() ?? ''
  const text = selection || forwardText(message)
  const files = selection ? [] : forwardFiles(message)
  if (text.trim().length === 0 && files.length === 0) {
    throw new Error('This message has nothing to forward')
  }
  return {
    text,
    files,
    title: selection ? forwardTitleFromText(selection) : forwardTitle(message),
  }
}

export type ForwardSourceThread = Pick<ClaraThread, 'projectID' | 'harnessID' | 'location'>

/**
 * The source agent and model belong to the source harness, so they carry into
 * the new thread only when the target Location runs the same harness.
 */
export function forwardInheritsSourceSettings(
  sourceHarnessID: string | undefined,
  targetHarnessID: string
): boolean {
  return Boolean(sourceHarnessID) && sourceHarnessID === targetHarnessID
}

export type ForwardTarget = {
  project: ClaraProject
  location: ClaraProjectLocation
}

/**
 * Projects in the space that are visible under the active sidebar Project
 * filter and have a linked, online location that can start a thread.
 */
export function forwardProjectCandidates(
  space: ClaraSpace | null | undefined,
  filter: ProjectFilter
): ClaraProject[] {
  if (!space) return []
  return visibleProjects(space.projects, filter).filter((project) =>
    project.locations.some(isLocationStartable)
  )
}

/**
 * The Project preselected in the forward selector: the source thread's Project
 * when it is a candidate, then the space's last-used Project, its default
 * Project, and finally the first active Project.
 */
export function defaultForwardProject(
  space: ClaraSpace | null | undefined,
  candidates: readonly ClaraProject[],
  options: { sourceProjectID?: string | null; lastProjectID?: string | null } = {}
): ClaraProject | undefined {
  const byID = (id: string | null | undefined): ClaraProject | undefined =>
    id ? candidates.find((project) => project.id === id) : undefined
  return (
    byID(options.sourceProjectID) ??
    byID(options.lastProjectID) ??
    byID(space?.defaultProjectID) ??
    candidates[0]
  )
}

function belongsToLocation(
  source: ForwardSourceThread | null | undefined,
  project: ClaraProject,
  location: ClaraProjectLocation
): boolean {
  if (!source) return false
  if (source.projectID && source.projectID !== project.id) return false
  if (source.harnessID && location.harnessID !== source.harnessID) return false
  return samePath(location.canonical ?? location.directory, source.location.directory)
}

/**
 * The target location for a forwarded thread in the chosen Project. The source
 * thread's own location wins when it belongs to that Project; otherwise the
 * Project's last, default, or online location is used, preferring the source
 * harness when it has a startable location.
 */
export function resolveForwardLocation(
  project: ClaraProject,
  source: ForwardSourceThread | null | undefined,
  options: { lastLocationID?: string | null } = {}
): ClaraProjectLocation | undefined {
  const startable = project.locations.filter(isLocationStartable)
  if (startable.length === 0) return undefined

  const sourceLocation = startable.find((location) => belongsToLocation(source, project, location))
  if (sourceLocation) return sourceLocation

  const onSourceHarness = startable.filter(
    (location) => !source?.harnessID || location.harnessID === source.harnessID
  )
  const preferred = onSourceHarness.length > 0 ? onSourceHarness : startable
  return (
    preferred.find((location) => location.id === options.lastLocationID) ??
    preferred.find((location) => location.id === project.defaultLocationID) ??
    preferred.find((location) => location.online) ??
    preferred[0]
  )
}

/**
 * Fallback target when no filtered Project can start a thread: the source
 * thread's own Project when the space still has a startable location for it.
 */
export function resolveSourceForwardTarget(
  space: ClaraSpace | null | undefined,
  source: ForwardSourceThread | null | undefined,
  lastLocationForProject?: (projectID: string) => string | null
): ForwardTarget | undefined {
  if (!space || !source) return undefined
  const sourceProject = source.projectID
    ? space.projects.find((project) => project.id === source.projectID)
    : undefined
  const matchedProject =
    sourceProject ??
    space.projects.find((project) =>
      project.locations.some((location) => belongsToLocation(source, project, location))
    )
  if (!matchedProject) return undefined
  const location = resolveForwardLocation(matchedProject, source, {
    lastLocationID: lastLocationForProject?.(matchedProject.id) ?? null,
  })
  return location ? { project: matchedProject, location } : undefined
}

function assistantText(message: ClaraThreadMessageAssistant): string {
  return message.content
    .filter((part) => part.type === 'text')
    .map((part) => part.text)
    .join('\n\n')
    .trim()
}

function inlineFileURL(data: string, mime: string): string {
  if (data.startsWith('data:')) return data
  return `data:${mime};base64,${data}`
}
