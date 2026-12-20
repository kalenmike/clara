import { useMemo } from 'react'

import type { ClaraVcsFileStatus, ClaraVcsSummary } from '@clara/api-contract'
import { GitCommitList } from '@/components/layout/git-commit-list'
import { GitPanelMessage } from '@/components/layout/git-panel-parts'
import { Button } from '@clara/ui/components/button'
import { Separator } from '@clara/ui/components/separator'
import { Skeleton } from '@clara/ui/components/skeleton'
import { useGitChanges, useVcsSummary } from '@/features/git/use-git'
import { errorMessage } from '@/lib/errors'
import { formatCount } from '@/lib/format'
import { cn } from '@clara/ui/lib/utils'
import { useClaraConnection } from '@clara/sdk-react'
import { WarningCircleIcon, GitCommitIcon } from '@phosphor-icons/react'

const STATUS_COLOR: Record<ClaraVcsFileStatus['status'], string> = {
  added: 'text-emerald-600 dark:text-emerald-400',
  modified: 'text-amber-600 dark:text-amber-400',
  deleted: 'text-rose-600 dark:text-rose-400',
}

const STATUS_LABEL: Record<ClaraVcsFileStatus['status'], string> = {
  added: 'A',
  modified: 'M',
  deleted: 'D',
}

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
  const baseLabel = summary.base?.name ?? summary.branch.default
  const baseRef = summary.base?.ref ?? summary.branch.default
  const changesQuery = useGitChanges(directory, baseRef, harnessID)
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
  const maxChurn = useMemo(
    () => Math.max(1, ...files.map((file) => file.additions + file.deletions)),
    [files]
  )
  const rangeLabel = `${changesHead(summary)} ← ${baseLabel ?? 'HEAD'}`

  return (
    <div className="space-y-3">
      <p className="truncate font-mono text-[10px] text-muted-foreground" title={rangeLabel}>
        {rangeLabel}
      </p>

      <Separator />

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
        <div className="flex flex-col items-center gap-1.5 py-8 text-center text-muted-foreground">
          <GitCommitIcon className="size-5" />
          <p className="text-[10px]">No changes.</p>
        </div>
      ) : (
        <>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[10px]">
              <span className="text-muted-foreground">
                {formatCount(files.length)} file{files.length === 1 ? '' : 's'}
              </span>
              <span className="font-mono">
                <span className="text-emerald-600 dark:text-emerald-400">
                  +{formatCount(totals.additions)}
                </span>{' '}
                <span className="text-rose-600 dark:text-rose-400">
                  −{formatCount(totals.deletions)}
                </span>
              </span>
            </div>
            <div className="flex h-1.5 overflow-hidden rounded-full bg-muted">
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

          <ul className="space-y-2">
            {sorted.map((file) => (
              <FileRow key={file.file} file={file} maxChurn={maxChurn} />
            ))}
          </ul>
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

  return <GitCommitList directory={directory} harnessID={harnessID} baseRef={summary.base?.ref} />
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

function changesHead(summary: ClaraVcsSummary): string {
  if (summary.worktreeName) return summary.worktreeName
  if (summary.branch.current) return summary.branch.current
  if (summary.branch.detached) return `detached @${summary.branch.detached}`
  return 'no branch'
}

function FileRow({ file, maxChurn }: { file: ClaraVcsFileStatus; maxChurn: number }) {
  const slash = file.file.lastIndexOf('/')
  const directory = slash >= 0 ? file.file.slice(0, slash) : ''
  const name = slash >= 0 ? file.file.slice(slash + 1) : file.file
  const churn = file.additions + file.deletions

  return (
    <li className="space-y-1">
      <div className="flex items-start gap-1.5">
        <span
          className={cn(
            'mt-0.5 w-3 shrink-0 font-mono text-[10px] font-semibold',
            STATUS_COLOR[file.status]
          )}
          title={file.status}
        >
          {STATUS_LABEL[file.status]}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-1.5">
            <span className="truncate font-mono text-[10px]" title={file.file}>
              {name}
            </span>
            <span className="ml-auto shrink-0 font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
              +{formatCount(file.additions)}
            </span>
            <span className="shrink-0 font-mono text-[10px] text-rose-600 dark:text-rose-400">
              −{formatCount(file.deletions)}
            </span>
          </div>
          {directory && (
            <p className="truncate font-mono text-[9px] text-muted-foreground">{directory}</p>
          )}
        </div>
      </div>
      <div className="ml-[18px] h-0.5 overflow-hidden rounded-full bg-muted/60">
        <div className="flex h-full" style={{ width: `${Math.max(4, (churn / maxChurn) * 100)}%` }}>
          <div
            className="h-full bg-emerald-500/70"
            style={{ width: `${(file.additions / Math.max(1, churn)) * 100}%` }}
          />
          <div
            className="h-full bg-rose-500/70"
            style={{ width: `${(file.deletions / Math.max(1, churn)) * 100}%` }}
          />
        </div>
      </div>
    </li>
  )
}

function ChangeError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="space-y-2 rounded-lg border border-dashed p-2">
      <div className="flex items-start gap-1.5 text-[10px] text-muted-foreground">
        <WarningCircleIcon className="mt-0.5 size-3.5 shrink-0" />
        <div className="min-w-0 space-y-1">
          <p>Could not load changes.</p>
          <p className="truncate font-mono text-[9px]">{message}</p>
        </div>
      </div>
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
