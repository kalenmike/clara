import type { QueryClient } from '@tanstack/react-query'
import type { ClaraThread, ClaraVcsSummary } from '@clara/api-contract'
import { queryKeys, type ClaraClient } from '@clara/sdk'
import { threadGitDirectory } from '@/features/git/thread-git-directory'
import { harnessLocation } from '@/features/harness/harness-scope'
import { formatCount } from '@/lib/format'

/** How long Archive waits for the harness before archiving without a check. */
const ARCHIVE_CHECK_TIMEOUT_MS = 2_500

function lastPathSegment(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path
}

/**
 * What is still unfinished in a thread about to be archived, as short lines for
 * the confirmation. Only known facts count: a value the harness could not read
 * adds nothing, so an empty list means "archive without asking".
 */
export function archiveFindings(input: {
  thread: ClaraThread
  summary: ClaraVcsSummary | null | undefined
  running: boolean
}): string[] {
  const { thread, summary, running } = input
  const findings: string[] = []

  if (running) findings.push('The agent is still working')

  if (summary?.dirty) {
    const changed = summary.changedFiles
    findings.push(
      changed
        ? `${formatCount(changed)} ${changed === 1 ? 'file' : 'files'} not committed`
        : 'Uncommitted changes'
    )
  }

  if (summary?.ahead) {
    const base = summary.base?.name ?? summary.branch.default ?? 'the base branch'
    findings.push(
      `${formatCount(summary.ahead)} ${summary.ahead === 1 ? 'commit' : 'commits'} not in ${base}`
    )
  }

  if (thread.worktree) {
    const name = summary?.worktreeName ?? lastPathSegment(thread.worktree.directory)
    findings.push(`Worktree ${name} still exists`)
  }

  return findings
}

/**
 * Read the thread's Git state and report what is unfinished. A harness that is
 * offline, slow, or has no repository yields no Git findings, so the archive is
 * never held up by a check that cannot answer.
 */
export async function loadArchiveFindings(
  client: ClaraClient,
  queryClient: QueryClient,
  thread: ClaraThread
): Promise<string[]> {
  const directory = threadGitDirectory(thread)
  const active = queryClient.getQueryData<Record<string, unknown>>(queryKeys.activeThreads)
  const running = Boolean(active?.[thread.id])

  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ARCHIVE_CHECK_TIMEOUT_MS)
  })
  const summary = queryClient
    .fetchQuery({
      queryKey: queryKeys.vcsSummary(directory, thread.harnessID),
      queryFn: () => client.vcs.summary(harnessLocation(directory, thread.harnessID)),
      // Fresher than the panel's cache: the answer decides whether to ask.
      staleTime: 2_000,
    })
    .then((result) => result.data)
    .catch(() => null)

  try {
    return archiveFindings({ thread, summary: await Promise.race([summary, timeout]), running })
  } finally {
    clearTimeout(timer)
  }
}
