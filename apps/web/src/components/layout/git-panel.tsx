import type { ClaraVcsSummary } from '@clara/api-contract'
import { GitCommitList } from '@/components/layout/git-commit-list'
import { Churn, GitPanelMessage } from '@/components/layout/git-panel-parts'
import { Button } from '@clara/ui/components/button'
import { Skeleton } from '@clara/ui/components/skeleton'
import { Text } from '@clara/ui/components/typography'
import { changesBaseRef, useGitChanges, useVcsSummary } from '@/features/git/use-git'
import { errorMessage } from '@/lib/errors'
import { useClaraConnection } from '@clara/sdk-react'
import { WarningCircleIcon } from '@phosphor-icons/react'

/** The changes since base as one churn bar; the Files section lists the files. */
export function GitChangesTotal({
  directory,
  harnessID,
  summary,
}: {
  directory: string | undefined
  harnessID?: string
  summary: ClaraVcsSummary
}) {
  const changesQuery = useGitChanges(directory, changesBaseRef(summary), harnessID)

  if (changesQuery.isPending) return <Skeleton className="h-4 w-full" />

  if (changesQuery.isError) {
    return (
      <ChangesTotalError
        message={errorMessage(changesQuery.error)}
        onRetry={() => void changesQuery.refetch()}
      />
    )
  }

  const files = changesQuery.data ?? []
  const totals = files.reduce(
    (sum, file) => ({
      additions: sum.additions + file.additions,
      deletions: sum.deletions + file.deletions,
    }),
    { additions: 0, deletions: 0 }
  )
  if (files.length === 0) return null

  return (
    <div className="flex items-center gap-2">
      <Churn additions={totals.additions} deletions={totals.deletions} />
      <div className="flex h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
        <div
          className="h-full bg-emerald-500"
          style={{
            width: `${(totals.additions / Math.max(1, totals.additions + totals.deletions)) * 100}%`,
          }}
        />
        <div
          className="h-full bg-rose-500"
          style={{
            width: `${(totals.deletions / Math.max(1, totals.additions + totals.deletions)) * 100}%`,
          }}
        />
      </div>
    </div>
  )
}

export function GitCommitsPanel({
  directory,
  harnessID,
}: {
  directory: string | undefined
  harnessID?: string
}) {
  const { config } = useClaraConnection()
  const summaryQuery = useVcsSummary(directory, harnessID)

  if (!directory) {
    return (
      <GitPanelMessage
        title="No directory"
        description="This thread is not attached to a project directory."
      />
    )
  }

  if (summaryQuery.isPending) return <GitLoading />

  if (summaryQuery.isError) {
    return <GitSummaryError onRetry={() => void summaryQuery.refetch()} />
  }

  const summary = summaryQuery.data
  if (!summary) return <NotGitRepository directory={directory} />

  if (!config) {
    return (
      <GitPanelMessage
        title="Commit history is unavailable"
        description="Reconnect to the Clara hub to load commit history through its shell policy."
      />
    )
  }

  return (
    <GitCommitList
      directory={directory}
      harnessID={harnessID}
      baseRef={summary.base?.ref}
      total={summary.ahead}
    />
  )
}

function GitLoading() {
  return (
    <div className="space-y-3">
      <Skeleton className="h-4 w-2/3" />
      <Skeleton className="h-16 w-full" />
    </div>
  )
}

function GitSummaryError({ onRetry }: { onRetry: () => void }) {
  return (
    <GitPanelMessage
      title="Could not read git information"
      description="The server did not answer the git request."
      action={
        <Button variant="outline" size="sm" className="max-md:h-11 max-md:px-3" onClick={onRetry}>
          Retry
        </Button>
      }
    />
  )
}

function NotGitRepository({ directory }: { directory: string }) {
  return (
    <GitPanelMessage
      title="Not a git repository"
      description={`${directory} has no git repository.`}
    />
  )
}

function ChangesTotalError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex items-center gap-2">
      <WarningCircleIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      <Text variant="micro" tone="muted" className="min-w-0 flex-1 truncate" title={message}>
        Could not load changes.
      </Text>
      <Button
        variant="ghost"
        size="sm"
        className="h-6 px-2 max-md:h-11 max-md:px-3"
        onClick={onRetry}
      >
        Retry
      </Button>
    </div>
  )
}
