import { useMemo } from 'react'

import type { ClaraVcsFileStatus, ClaraVcsSummary } from '@clara/api-contract'
import { GitCommitList } from '@/components/layout/git-commit-list'
import { Churn, GitPanelMessage } from '@/components/layout/git-panel-parts'
import { Button } from '@clara/ui/components/button'
import { Skeleton } from '@clara/ui/components/skeleton'
import { FILE_STATUS_COLOR, FILE_STATUS_LABEL } from '@/features/git/file-status'
import { changesBaseRef, useGitChanges, useVcsSummary } from '@/features/git/use-git'
import { errorMessage } from '@/lib/errors'
import { cn } from '@clara/ui/lib/utils'
import { List, ListItem, Text } from '@clara/ui/components/typography'
import { useClaraConnection } from '@clara/sdk-react'
import { WarningCircleIcon, GitCommitIcon } from '@phosphor-icons/react'

export function GitChangesPanel({
  directory,
  harnessID,
}: {
  directory: string | undefined
  harnessID?: string
}) {
  const summaryQuery = useVcsSummary(directory, harnessID)

  if (!directory) {
    return (
      <GitPanelMessage
        title="No directory"
        description={`This thread is not attached to a project directory.`}
      />
    )
  }

  if (summaryQuery.isPending) return <GitLoading />

  if (summaryQuery.isError) {
    return <GitSummaryError onRetry={() => void summaryQuery.refetch()} />
  }

  const summary = summaryQuery.data
  if (!summary) return <NotGitRepository directory={directory} />

  return <GitChangesContent directory={directory} harnessID={harnessID} summary={summary} />
}

function GitChangesContent({
  directory,
  harnessID,
  summary,
}: {
  directory: string
  harnessID: string | undefined
  summary: ClaraVcsSummary
}) {
  const changesQuery = useGitChanges(directory, changesBaseRef(summary), harnessID)
  const files = useMemo(() => changesQuery.data ?? [], [changesQuery.data])
  const totals = useMemo(
    () =>
      files.reduce(
        (sum, file) => ({
          additions: sum.additions + file.additions,
          deletions: sum.deletions + file.deletions,
        }),
        { additions: 0, deletions: 0 }
      ),
    [files]
  )
  const sorted = useMemo(
    () =>
      [...files].sort(
        (left, right) => right.additions + right.deletions - (left.additions + left.deletions)
      ),
    [files]
  )

  return (
    <div className="space-y-2">
      {changesQuery.isPending ? (
        <div className="space-y-2">
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
        </div>
      ) : changesQuery.isError ? (
        <ChangeError
          message={errorMessage(changesQuery.error)}
          onRetry={() => void changesQuery.refetch()}
        />
      ) : files.length === 0 ? (
        <Text as="div" tone="muted" className="flex flex-col items-center gap-1.5 py-8 text-center">
          <GitCommitIcon className="size-5" />
          <Text size="micro" tone="inherit">
            No changes.
          </Text>
        </Text>
      ) : (
        <>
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

          <List plain className="space-y-1">
            {sorted.map((file) => (
              <FileRow key={file.file} file={file} />
            ))}
          </List>
        </>
      )}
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
        <Button
          variant="outline"
          size="sm"
          className="max-md:h-11 max-md:px-3 max-md:text-sm"
          onClick={onRetry}
        >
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

function FileRow({ file }: { file: ClaraVcsFileStatus }) {
  const slash = file.file.lastIndexOf('/')
  const directory = slash >= 0 ? file.file.slice(0, slash) : ''
  const name = file.file.slice(slash + 1)

  return (
    <ListItem className="flex items-baseline gap-1.5">
      <Text
        as="span"
        size="micro"
        font="mono"
        weight="semibold"
        className={cn('w-3 shrink-0', FILE_STATUS_COLOR[file.status])}
        title={file.status}
      >
        {FILE_STATUS_LABEL[file.status]}
      </Text>
      <span className="min-w-0 flex-1 truncate" title={file.file}>
        {name}
        {directory && (
          <Text as="span" size="micro" tone="muted">
            {' '}
            {directory}
          </Text>
        )}
      </span>
      <Churn additions={file.additions} deletions={file.deletions} />
    </ListItem>
  )
}

function ChangeError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="space-y-2 rounded-lg border border-dashed p-2">
      <Text as="div" size="micro" tone="muted" className="flex items-start gap-1.5">
        <WarningCircleIcon className="mt-0.5 size-3.5 shrink-0" />
        <div className="min-w-0 space-y-1">
          <Text as="p" size="inherit">
            Could not load changes.
          </Text>
          <Text as="p" size="inherit" font="mono" className="truncate text-[9px]">
            {message}
          </Text>
        </div>
      </Text>
      <Button
        variant="ghost"
        size="sm"
        className="h-6 px-2 text-[10px] max-md:h-11 max-md:px-3 max-md:text-sm"
        onClick={onRetry}
      >
        Retry
      </Button>
    </div>
  )
}
