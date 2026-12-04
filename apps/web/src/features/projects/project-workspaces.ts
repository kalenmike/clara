import type { ClaraProject, ClaraProjectWorkspace, ClaraSession } from '@clara/api-contract'
import { harnessHostSummary } from '@clara/shared-types'
import { latestSessionInDirectory } from '@/features/sessions/session-workspace'
import { pathBasename, samePath } from '@/lib/path'

/**
 * Workspaces on a project that can hold sessions, across every harness. Offline
 * workspaces stay in the list so the picker can show them disabled instead of
 * silently dropping a location.
 */
export function projectSessionWorkspaces(
  project: ClaraProject | null | undefined
): ClaraProjectWorkspace[] {
  if (!project) return []
  return project.workspaces.filter((workspace) => workspace.linked)
}

/** A session can only start where the harness has linked and is reachable. */
export function isWorkspaceStartable(workspace: ClaraProjectWorkspace): boolean {
  return workspace.linked && workspace.online
}

/**
 * The project workspace a session came from. Its own workspace id wins, then
 * the harness and directory pair, and finally the harness alone so older
 * payloads still resolve a label.
 */
export function sessionWorkspace(
  session: ClaraSession,
  workspaces: readonly ClaraProjectWorkspace[]
): ClaraProjectWorkspace | undefined {
  const workspaceID = session.workspaceID ?? session.location.workspaceID
  if (workspaceID) {
    const match = workspaces.find((workspace) => workspace.id === workspaceID)
    if (match) return match
  }

  const sameDirectory = workspaces.find(
    (workspace) =>
      workspace.harnessID === session.harnessID &&
      samePath(workspace.canonical ?? workspace.directory, session.location.directory)
  )
  if (sameDirectory) return sameDirectory

  return workspaces.find((workspace) => workspace.harnessID === session.harnessID)
}

/**
 * The directory name a sidebar row can show for a session. A session in a draft
 * may not know its directory yet, so an empty location yields no label. The
 * workspace label wins over the folder name, matching the New thread menu.
 */
export function sessionDirectoryLabel(
  session: ClaraSession,
  workspaces: readonly ClaraProjectWorkspace[]
): string | undefined {
  const directory = session.location.directory.trim()
  if (!directory) return undefined

  const workspaceID = session.workspaceID ?? session.location.workspaceID
  const match =
    (workspaceID ? workspaces.find((workspace) => workspace.id === workspaceID) : undefined) ??
    workspaces.find((workspace) => samePath(workspace.canonical ?? workspace.directory, directory))
  const label = match?.label?.trim()
  return label || pathBasename(directory) || directory
}

export type WorkspaceDirectory = {
  /** One row per directory, even when several harnesses can open it. */
  key: string
  directory: string
  /** The workspace this directory used last, when one was used before. */
  lastUsed: ClaraProjectWorkspace | undefined
  /** The row's display workspace: the last-used one, else the first. */
  preferred: ClaraProjectWorkspace
  workspaces: ClaraProjectWorkspace[]
}

/**
 * Collapse workspaces to one row per directory. The same path can exist on
 * several harnesses; the New thread menu lists the directory once and lets the
 * harness picker choose the adapter. Settings adds unlinked rows so a workspace
 * can still be fixed before its harness resolves the path.
 */
export function uniqueWorkspaceDirectories(
  workspaces: readonly ClaraProjectWorkspace[],
  preferredWorkspaceID?: string | null,
  options: { includeUnlinked?: boolean } = {}
): WorkspaceDirectory[] {
  const groups = new Map<string, WorkspaceDirectory>()
  for (const workspace of workspaces) {
    if (!workspace.linked && !options.includeUnlinked) continue
    const directory = workspace.canonical ?? workspace.directory
    const key = directory.trim() || workspace.id
    const group = groups.get(key)
    if (group) {
      group.workspaces.push(workspace)
      continue
    }
    groups.set(key, {
      key,
      directory,
      lastUsed: undefined,
      preferred: workspace,
      workspaces: [workspace],
    })
  }

  return [...groups.values()].map((group) => {
    const lastUsed = group.workspaces.find((workspace) => workspace.id === preferredWorkspaceID)
    return { ...group, lastUsed, preferred: lastUsed ?? group.workspaces[0] }
  })
}

/**
 * The directory title shown in the New thread menu. A workspace label wins when
 * one was set; otherwise the final path segment keeps the row compact.
 */
export function directoryDisplayName(directory: WorkspaceDirectory): string {
  const label = directory.workspaces
    .map((workspace) => workspace.label?.trim())
    .find((value): value is string => Boolean(value))
  if (label) return label
  return pathBasename(directory.directory) || directory.directory
}

/** The VCS chip a directory row shows, e.g. GIT, when a workspace reports one. */
export function directoryVcsLabel(directory: WorkspaceDirectory): string | undefined {
  const vcs = [directory.preferred.vcs, ...directory.workspaces.map((workspace) => workspace.vcs)]
    .map((value) => value?.trim())
    .find(Boolean)
  return vcs ? vcs.toUpperCase() : undefined
}

/**
 * The machines a directory row can start on, one label per host. The host is
 * enough to separate identical harness kinds; without a host report the harness
 * label keeps the row identifiable.
 */
export function directoryMachineLabels(directory: WorkspaceDirectory): string[] {
  const hosts = directory.workspaces
    .map((workspace) => harnessHostSummary(workspace.harnessHost))
    .filter((label): label is string => Boolean(label))
  if (hosts.length > 0) return [...new Set(hosts)]
  const labels = directory.workspaces
    .map((workspace) => workspace.harnessLabel.trim())
    .filter(Boolean)
  return [...new Set(labels)]
}

/** A workspace that can open a directory right now. */
export function directoryStartableWorkspaces(
  project: ClaraProject | null | undefined,
  directory: string | null | undefined
): ClaraProjectWorkspace[] {
  if (!project || !directory) return []
  return projectSessionWorkspaces(project).filter(
    (workspace) =>
      isWorkspaceStartable(workspace) && (workspace.canonical ?? workspace.directory) === directory
  )
}

/**
 * The workspace a new thread should use when a directory has more than one
 * harness. The newest session in that directory wins, then the workspace last
 * started for the project when it belongs to the directory. A remembered
 * harness that is offline is never swapped silently: the picker takes over.
 */
export function preferredDirectoryWorkspace(
  directory: WorkspaceDirectory,
  sessions: readonly ClaraSession[]
): ClaraProjectWorkspace | undefined {
  const startable = directory.workspaces.filter((workspace) => isWorkspaceStartable(workspace))
  if (startable.length === 0) return undefined

  const latest = latestSessionInDirectory(sessions, directory.workspaces)
  if (latest) {
    const match =
      directory.workspaces.find((workspace) => workspace.id === latest.workspaceID) ??
      directory.workspaces.find((workspace) => workspace.harnessID === latest.harnessID)
    return match && isWorkspaceStartable(match) ? match : undefined
  }

  return directory.lastUsed && isWorkspaceStartable(directory.lastUsed)
    ? directory.lastUsed
    : undefined
}

export type ProjectWorkspaceTarget = {
  /** The workspace to show, even when it is offline so the choice stays visible. */
  workspace: ClaraProjectWorkspace | null
  /** Whether work can start in the target workspace right now. */
  startable: boolean
}

/**
 * Pick the workspace a project's next action should use:
 *
 * 1. the workspace last used for this project,
 * 2. the first online workspace,
 * 3. the first linked workspace, even when offline.
 *
 * Passing `harnessID` restricts the search to one harness so moving an existing
 * session can never land in a workspace that belongs to a different harness.
 */
export function resolveProjectWorkspaceTarget(
  project: ClaraProject | null | undefined,
  lastUsedWorkspaceID?: string | null,
  options: { harnessID?: string | null } = {}
): ProjectWorkspaceTarget {
  const linked = projectSessionWorkspaces(project)
  const workspaces = options.harnessID
    ? linked.filter((workspace) => workspace.harnessID === options.harnessID)
    : linked

  if (workspaces.length === 0) return { workspace: null, startable: false }

  const lastUsed = lastUsedWorkspaceID
    ? workspaces.find((workspace) => workspace.id === lastUsedWorkspaceID)
    : undefined
  const firstOnline = workspaces.find((workspace) => workspace.online)
  const workspace = lastUsed ?? firstOnline ?? workspaces[0] ?? null

  return {
    workspace,
    startable: workspace ? isWorkspaceStartable(workspace) : false,
  }
}

/** Whether a project's workspaces live on more than one paired harness. */
export function projectSpansHarnesses(project: ClaraProject | null | undefined): boolean {
  if (!project) return false
  return new Set(project.workspaces.map((workspace) => workspace.harnessID)).size > 1
}

function shortHarnessID(harnessID: string): string {
  const trimmed = harnessID.trim()
  return trimmed.length > 6 ? trimmed.slice(-6) : trimmed
}

/**
 * Harness labels keyed by workspace id. The host the adapter reports is enough
 * to tell two machines apart; a short harness id stays as the fallback when no
 * host is known yet.
 */
export function workspaceHarnessLabels(
  workspaces: readonly ClaraProjectWorkspace[]
): Map<string, string> {
  const describe = (workspace: ClaraProjectWorkspace): string => {
    const label = workspace.harnessLabel.trim() || workspace.harnessID
    const host = harnessHostSummary(workspace.harnessHost)
    return host ? `${label} · ${host}` : label
  }

  const harnessesByLabel = new Map<string, Set<string>>()
  for (const workspace of workspaces) {
    const label = describe(workspace)
    const harnesses = harnessesByLabel.get(label) ?? new Set<string>()
    harnesses.add(workspace.harnessID)
    harnessesByLabel.set(label, harnesses)
  }

  const labels = new Map<string, string>()
  for (const workspace of workspaces) {
    const label = describe(workspace)
    const duplicate = (harnessesByLabel.get(label)?.size ?? 0) > 1
    labels.set(
      workspace.id,
      duplicate ? `${label} (${shortHarnessID(workspace.harnessID)})` : label
    )
  }
  return labels
}
