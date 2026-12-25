import { useQuery } from '@tanstack/react-query'
import type { ClaraFileDiff, ClaraVcsFileStatus, ClaraVcsSummary } from '@clara/api-contract'
import { diffStatus } from '@/features/git/file-status'
import { ClaraApiError } from '@clara/api-client'
import { harnessLocation, useHarnessScope } from '@/features/harness/harness-scope'
import { queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'

export type GitCommit = {
  hash: string
  authorName: string
  authorEmail: string
  authoredAt: string
  subject: string
  body: string
}

export type GitCoAuthor = {
  name: string
  email: string
}

export type ConventionalHeader = {
  type: string
  scope: string | undefined
  breaking: boolean
  description: string
}

export function useVcsSummary(directory: string | undefined, harnessID?: string) {
  const { client } = useClaraConnection()
  const scope = useHarnessScope()
  const target = harnessID ?? scope
  return useQuery({
    queryKey: queryKeys.vcsSummary(directory, target),
    queryFn: () => client!.vcs.summary(harnessLocation(directory, target)),
    enabled: Boolean(client && directory),
    select: (result) => result.data,
    staleTime: 15_000,
  })
}

/** The commit Changes compares with; undefined compares with HEAD. */
export function changesBaseRef(summary: ClaraVcsSummary): string | undefined {
  return summary.base?.ref ?? summary.branch.default
}

/**
 * Changes from the base commit to the working tree. With a base ref, the hub
 * diffs the branch plus staged, unstaged, and untracked files against that
 * commit; without one, the hub reports working-tree changes against HEAD.
 */
export function useGitChanges(
  directory: string | undefined,
  base: string | undefined,
  harnessID?: string,
  { enabled = true }: { enabled?: boolean } = {}
) {
  const { client } = useClaraConnection()
  const scope = useHarnessScope()
  const target = harnessID ?? scope
  const range = base ? 'branch' : 'working'
  return useQuery({
    queryKey: queryKeys.vcsChanges(directory, range, base, target),
    queryFn: async (): Promise<ClaraVcsFileStatus[]> => {
      if (!base) {
        const result = await client!.vcs.status(harnessLocation(directory, target))
        return result.data
      }

      const result = await client!.vcs.diff({
        ...harnessLocation(directory, target),
        mode: 'branch',
        base,
        context: 0,
      })
      return result.data.map((entry) => ({
        file: entry.file,
        additions: entry.additions,
        deletions: entry.deletions,
        status: diffStatus(entry),
      }))
    },
    enabled: Boolean(enabled && client && directory),
    staleTime: 10_000,
  })
}

/**
 * One file's patch from the same comparison as `useGitChanges`, or null when the
 * file has no change. The hub cannot diff a single file, so every open file
 * reads from one cached response.
 */
export function useFileDiff(
  directory: string | undefined,
  path: string,
  base: string | undefined,
  { enabled = true }: { enabled?: boolean } = {}
) {
  const { client } = useClaraConnection()
  const target = useHarnessScope()
  const range = base ? 'branch' : 'working'
  return useQuery({
    queryKey: queryKeys.vcsDiff(directory, range, base, target),
    queryFn: () =>
      client!.vcs.diff({
        ...harnessLocation(directory, target),
        mode: range,
        ...(base ? { base } : {}),
        context: 3,
      }),
    enabled: Boolean(enabled && client && directory),
    select: (result): ClaraFileDiff | null => {
      const entry = result.data.find((candidate) => candidate.file === path)
      return entry ? { ...entry, status: diffStatus(entry) } : null
    },
    staleTime: 10_000,
  })
}

/**
 * Commits from the base commit to HEAD in the directory. The hub builds the
 * fixed `git log` command from the base ref, so the browser never sends a shell
 * command.
 */
export function useGitCommits(
  directory: string | undefined,
  base: string | undefined,
  harnessID?: string
) {
  const { client } = useClaraConnection()
  const scope = useHarnessScope()
  const target = harnessID ?? scope
  return useQuery({
    queryKey: queryKeys.gitCommits(directory, base, target),
    queryFn: ({ signal }) => {
      if (!client) throw new Error('No Clara client')
      if (!directory) throw new Error('No directory')
      if (!base) throw new Error('No base commit')
      return client.git.log(
        {
          directory,
          base,
          ...(target ? { harnessID: target } : {}),
        },
        { signal }
      )
    },
    enabled: Boolean(client && directory && base),
    staleTime: 15_000,
    retry: false,
  })
}

export type GitHistoryFailure = 'disabled' | 'unconfigured' | 'other'

/** Map API failures to the copy the Git panel should show. */
export function gitHistoryFailure(error: unknown): GitHistoryFailure {
  if (error instanceof ClaraApiError) {
    if (error.code === 'disabled') return 'disabled'
    if (error.code === 'harness_unconfigured') return 'unconfigured'
  }
  return 'other'
}

const CONVENTIONAL_HEADER = /^([a-z]+)(?:\(([^()]+)\))?(!)?:\s+(.+)$/i
const CO_AUTHOR_TRAILER = /^co-authored-by:\s*(.*?)\s*<([^<>]+)>\s*$/i

/** Split `fix(web): subject` into its conventional parts when it has them. */
export function parseConventionalHeader(subject: string): ConventionalHeader | undefined {
  const match = CONVENTIONAL_HEADER.exec(subject.trim())
  if (!match?.[1] || !match[4]) return undefined
  return {
    type: match[1].toLowerCase(),
    scope: match[2],
    breaking: Boolean(match[3]),
    description: match[4].trim(),
  }
}

/**
 * Co-author trailers are shown on their own, so remove those lines from the
 * message body. Every other trailer stays with the message.
 */
export function splitCommitBody(body: string): { message: string; coAuthors: GitCoAuthor[] } {
  const coAuthors: GitCoAuthor[] = []
  const message: string[] = []

  for (const line of body.split('\n')) {
    const match = CO_AUTHOR_TRAILER.exec(line.trim())
    if (match?.[2]) {
      const email = match[2].trim()
      coAuthors.push({ name: match[1]?.trim() || email, email })
      continue
    }
    message.push(line)
  }

  return { message: message.join('\n').trim(), coAuthors }
}
