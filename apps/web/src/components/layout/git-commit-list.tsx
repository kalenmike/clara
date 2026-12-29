import { Button } from '@clara/ui/components/button'
import { Skeleton } from '@clara/ui/components/skeleton'
import { List, Text } from '@clara/ui/components/typography'
import { gitHistoryFailure, useGitCommits } from '@/features/git/use-git'
import { errorMessage } from '@/lib/errors'
import { GitCommitRow } from './git-commit-row'
import { GitPanelMessage } from './git-panel-parts'
import { WarningCircleIcon, GitCommitIcon } from '@phosphor-icons/react'

const MAX_COMMITS = 10

/** Recent commits between the base commit and HEAD. */
export function GitCommitList({
  directory,
  harnessID,
  baseRef,
  total,
}: {
  directory: string
  harnessID?: string
  /** Base commit ref; absent when the branch has no resolvable base. */
  baseRef: string | undefined
  /** Commits ahead of the base, which can exceed the listed ones. */
  total?: number | null
}) {
  const query = useGitCommits(directory, baseRef, harnessID)
  const commits = (query.data ?? []).slice(0, MAX_COMMITS)
  const empty = (
    <Text as="div" tone="muted" className="flex flex-col items-center gap-1.5 py-8 text-center">
      <GitCommitIcon className="size-5" />
      <Text size="micro" tone="inherit">
        No commits since base.
      </Text>
    </Text>
  )

  return (
    <div className="space-y-2">
      {!baseRef ? (
        <GitPanelMessage
          title="Commit history is unavailable"
          description="No base commit is known for this branch."
        />
      ) : query.isPending ? (
        <div className="space-y-2">
          <Skeleton className="h-3 w-2/3" />
          <Skeleton className="h-3 w-5/6" />
          <Skeleton className="h-3 w-1/2" />
        </div>
      ) : query.isError ? (
        <CommitError query={query} />
      ) : commits.length === 0 ? (
        empty
      ) : (
        <>
          <List plain>
            {commits.map((commit) => (
              <GitCommitRow key={commit.hash} commit={commit} />
            ))}
          </List>
          {total && total > commits.length ? (
            <Text size="inherit" tone="muted">
              Showing the newest {commits.length}.
            </Text>
          ) : null}
        </>
      )}
    </div>
  )
}

function CommitError({ query }: { query: ReturnType<typeof useGitCommits> }) {
  const failure = gitHistoryFailure(query.error)
  const retry = (
    <Button
      variant="outline"
      size="sm"
      className="h-6 px-2 text-[10px] max-md:h-11 max-md:px-3 max-md:text-sm"
      onClick={() => void query.refetch()}
    >
      Retry
    </Button>
  )

  if (failure === 'disabled') {
    return (
      <GitPanelMessage
        title="Commit history is disabled"
        description="An admin disabled harness access on the Clara hub. Enable it in the hub panel."
      />
    )
  }

  if (failure === 'unconfigured') {
    return (
      <GitPanelMessage
        title="Commit history is unavailable"
        description="No harness is configured. Set one up in the hub panel."
      />
    )
  }

  return (
    <div className="space-y-2 rounded-lg border border-dashed p-2">
      <Text as="div" size="micro" tone="muted" className="flex items-start gap-1.5">
        <WarningCircleIcon className="mt-0.5 size-3.5 shrink-0" />
        <div className="min-w-0 space-y-1">
          <Text as="p" size="inherit">
            Could not read commit history.
          </Text>
          <Text as="p" size="inherit" font="mono" className="truncate text-[9px]">
            {errorMessage(query.error)}
          </Text>
        </div>
      </Text>
      {retry}
    </div>
  )
}
