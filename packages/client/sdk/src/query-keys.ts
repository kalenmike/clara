import type { ClaraCaseView } from '@clara/api-contract'

/** A stable key segment for a harness. Nothing is fetched without one. */
export function harnessKey(harnessID?: string): string {
  return harnessID ?? 'none'
}

export const queryKeys = {
  spaces: ['spaces'] as const,
  archivedSpaces: ['spaces', 'archived'] as const,
  harnesses: ['harnesses'] as const,
  spaceAvailable: (spaceID: string, harnessID?: string) =>
    ['space-available', spaceID, harnessKey(harnessID)] as const,
  threads: (spaceID: string | null) => ['threads', spaceID ?? 'all'] as const,
  threadsForProject: (spaceID: string | null, projectID: string | null) =>
    ['threads', spaceID ?? 'all', projectID ?? 'all'] as const,
  /**
   * Archived lists use their own root: chat activity, views, and metadata
   * invalidate the active list on every turn and must not refetch loaded
   * archived pages.
   */
  archivedThreadsRoot: ['archived-threads'] as const,
  archivedThreads: (spaceID: string | null) => ['archived-threads', spaceID ?? 'all'] as const,
  archivedThreadsForProject: (spaceID: string | null, projectID: string | null) =>
    ['archived-threads', spaceID ?? 'all', projectID ?? 'all'] as const,
  spacePresence: (spaceID: string) => ['space-presence', spaceID] as const,
  spaceStats: (spaceID: string | null) => ['space-stats', spaceID ?? 'all', 'space'] as const,
  activeThreads: ['threads', 'active'] as const,
  waitingThreads: ['threads', 'waiting'] as const,
  activityThreads: ['activity', 'threads'] as const,
  activitySpaceThreads: (spaceID: string | null) =>
    ['activity', 'threads', spaceID ?? 'all'] as const,
  runningToolsRoot: ['activity', 'running-tools'] as const,
  runningTools: (spaceIDs: readonly string[]) =>
    ['activity', 'running-tools', [...new Set(spaceIDs)].sort().join(',') || 'all'] as const,
  /** Prefix for invalidating every loaded Case list. */
  casesRoot: ['cases'] as const,
  cases: (spaceID: string | null, view: ClaraCaseView = 'open') =>
    ['cases', spaceID ?? 'all', view] as const,
  case: (caseID: string) => ['case', caseID] as const,
  thread: (threadID: string) => ['thread', threadID] as const,
  messages: (threadID: string) => ['messages', threadID] as const,
  historyThreadsRoot: ['history', 'threads'] as const,
  historyThreads: (
    filters: {
      status?: string
      space?: string
      project?: string
      harnessID?: string
    } = {}
  ) =>
    [
      'history',
      'threads',
      filters.status ?? 'all',
      filters.space ?? 'all',
      filters.project ?? 'all',
      filters.harnessID ?? 'all',
    ] as const,
  threadInbox: (threadID: string) => ['thread-inbox', threadID] as const,
  threadMailbox: (threadID: string) => ['thread-mailbox', threadID] as const,
  agents: (harnessID?: string) => ['agents', harnessKey(harnessID)] as const,
  models: (harnessID?: string) => ['models', harnessKey(harnessID)] as const,
  modelFavorites: ['model-favorites'] as const,
  providers: (harnessID?: string) => ['providers', harnessKey(harnessID)] as const,
  commands: (harnessID?: string) => ['commands', harnessKey(harnessID)] as const,
  skills: (directory: string | undefined, harnessID?: string) =>
    ['skills', directory ?? 'global', harnessKey(harnessID)] as const,
  references: (directory: string | undefined, harnessID?: string) =>
    ['references', directory ?? 'global', harnessKey(harnessID)] as const,
  planUsageRoot: ['plan-usage'] as const,
  planUsage: (directory: string | undefined, harnessID?: string) =>
    ['plan-usage', directory ?? 'global', harnessKey(harnessID)] as const,
  vcsInfo: (directory: string | undefined, harnessID?: string) =>
    ['vcs', 'info', directory ?? 'global', harnessKey(harnessID)] as const,
  vcsBase: (directory: string | undefined, harnessID?: string) =>
    ['vcs', 'base', directory ?? 'global', harnessKey(harnessID)] as const,
  vcsSummary: (directory: string | undefined, harnessID?: string) =>
    ['vcs', 'summary', directory ?? 'global', harnessKey(harnessID)] as const,
  vcsChanges: (
    directory: string | undefined,
    range: string,
    base: string | undefined,
    harnessID?: string
  ) => ['vcs', 'changes', directory ?? 'global', range, base ?? '', harnessKey(harnessID)] as const,
  vcsDiff: (
    directory: string | undefined,
    range: string,
    base: string | undefined,
    harnessID?: string
  ) => ['vcs', 'diff', directory ?? 'global', range, base ?? '', harnessKey(harnessID)] as const,
  /**
   * Git history uses its own root. Invalidating `vcs` on every file write must
   * not spawn a `git log` shell job.
   */
  gitCommits: (directory: string | undefined, base: string | undefined, harnessID?: string) =>
    ['git', 'commits', directory ?? 'global', base ?? '', harnessKey(harnessID)] as const,
  /** Prefix for invalidating every loaded host directory list. */
  directories: ['directories'] as const,
  directoryList: (harnessID: string | undefined, path: string | undefined) =>
    ['directories', 'list', harnessKey(harnessID), path ?? ''] as const,
  /** Prefix for invalidating every loaded directory and file. */
  files: ['files'] as const,
  fileList: (directory: string | undefined, path: string, harnessID?: string) =>
    ['files', 'list', directory ?? 'global', path, harnessKey(harnessID)] as const,
  fileRead: (directory: string | undefined, path: string, harnessID?: string) =>
    ['files', 'read', directory ?? 'global', path, harnessKey(harnessID)] as const,
  fileFind: (directory: string | undefined, query: string, harnessID?: string) =>
    ['file-find', directory ?? 'global', harnessKey(harnessID), query] as const,
  /** Prefix for invalidating pending permissions across every harness. */
  permissions: ['permissions'] as const,
  permissionsFor: (directory: string | undefined, harnessID?: string) =>
    ['permissions', directory ?? 'global', harnessKey(harnessID)] as const,
  /** Prefix for one thread's artifact list and every artifact read from it. */
  artifacts: (threadID: string) => ['artifacts', threadID] as const,
  artifactRead: (threadID: string, artifactID: string) =>
    ['artifacts', threadID, 'read', artifactID] as const,
  /** Hub-wide snooze length. */
  snoozeSettings: ['snooze-settings'] as const,
  /** Hub-wide automatic permission approval. */
  yoloSettings: ['yolo-settings'] as const,
  /** Hub-wide choice to resume threads cut off by an outage. */
  threadResumeSettings: ['thread-resume-settings'] as const,
  threadNotes: (threadID: string) => ['thread-notes', threadID] as const,
  threadStars: (threadID: string) => ['thread-stars', threadID] as const,
  forms: (threadID: string) => ['forms', threadID] as const,
}
