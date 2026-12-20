import { Button } from '@clara/ui/components/button'
import { Skeleton } from '@clara/ui/components/skeleton'
import type { ClaraVcsSummary } from '@clara/api-contract'
import { CheckIcon, GitBranchIcon, XIcon } from '@phosphor-icons/react'
import { useVcsSummary } from '@/features/git/use-git'
import { errorMessage } from '@/lib/errors'
import { formatCount } from '@/lib/format'

export function ThreadVcsSection({
  directory,
  harnessID,
  showHeading = true,
}: {
  directory: string | undefined
  harnessID?: string
  showHeading?: boolean
}) {
  const summaryQuery = useVcsSummary(directory, harnessID)

  if (!directory) {
    return <NoVersionControl showHeading={showHeading} />
  }

  if (summaryQuery.isPending) {
    return (
      <div className="space-y-2" aria-busy="true">
        {showHeading && <Heading label="Version Control" />}
        <div className="space-y-1.5">
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-2/3" />
        </div>
      </div>
    )
  }

  if (summaryQuery.isError) {
    return (
      <div className="space-y-2">
        {showHeading && <Heading label="Version Control" />}
        <p className="break-words text-[10px] text-muted-foreground">
          Could not load version control. {errorMessage(summaryQuery.error)}
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 text-[11px] max-md:h-11 max-md:text-sm"
          onClick={() => void summaryQuery.refetch()}
        >
          Retry
        </Button>
      </div>
    )
  }

  const summary = summaryQuery.data
  if (!summary) {
    return <NoVersionControl showHeading={showHeading} />
  }

  return (
    <div className="space-y-2">
      {showHeading && <Heading label={providerLabel(summary.provider)} />}
      <div className="space-y-1 text-[10px]">
        <SummaryLine summary={summary} />
        <RemoteLines remote={summary.remote} />
      </div>
    </div>
  )
}

function SummaryLine({ summary }: { summary: ClaraVcsSummary }) {
  const branch = summary.branch
  const head = branch.current
    ? branch.current
    : branch.detached
      ? `detached @${branch.detached}`
      : 'no branch'
  const base = summary.base?.name ?? branch.default
  const worktree = summary.worktreeName
  const commits =
    summary.ahead !== null && summary.ahead > 0
      ? `+${formatCount(summary.ahead)} ${summary.ahead === 1 ? 'commit' : 'commits'}`
      : 'no commits'
  const title = [base ? `${head} ← ${base}` : head, worktree, commits].filter(Boolean).join(' · ')

  return (
    <div className="flex min-w-0 items-center gap-1.5" title={title}>
      <StatusIcon summary={summary} />
      <div className="truncate font-mono">
        <span>{head}</span>
        {base && <span className="text-muted-foreground"> ← {base}</span>}
        {worktree && (
          <>
            <span className="text-muted-foreground"> · </span>
            <span>{worktree}</span>
          </>
        )}
        <span className="text-muted-foreground"> · </span>
        <span>{commits}</span>
      </div>
    </div>
  )
}

function StatusIcon({ summary }: { summary: ClaraVcsSummary }) {
  if (summary.dirty === false) {
    return (
      <span
        role="img"
        aria-label="Clean"
        title="Clean"
        className="inline-flex shrink-0 text-emerald-600 dark:text-emerald-400"
      >
        <CheckIcon className="size-3" aria-hidden />
      </span>
    )
  }
  if (summary.dirty === true) {
    const changed = summary.changedFiles
    const label = changed && changed > 0 ? `${formatCount(changed)} dirty` : 'Dirty'
    return (
      <span
        role="img"
        aria-label={label}
        title={label}
        className="inline-flex shrink-0 text-destructive"
      >
        <XIcon className="size-3" aria-hidden />
      </span>
    )
  }
  return null
}

function RemoteLines({ remote }: { remote: ClaraVcsSummary['remote'] }) {
  if (!remote) return null
  if (remote.fetch === remote.push) {
    return <RemoteLine url={remote.fetch} />
  }
  return (
    <>
      <RemoteLine label="fetch" url={remote.fetch} />
      <RemoteLine label="push" url={remote.push} />
    </>
  )
}

function RemoteLine({ label, url }: { label?: string; url: string }) {
  return (
    <div
      className="flex min-w-0 items-center gap-1.5 text-muted-foreground"
      title={label ? `${label} ${url}` : url}
    >
      {label && <span className="w-7 shrink-0">{label}</span>}
      <span className="truncate font-mono">{url}</span>
    </div>
  )
}

function NoVersionControl({ showHeading = true }: { showHeading?: boolean }) {
  return (
    <div className="space-y-2">
      {showHeading && <Heading label="Version Control" />}
      <p className="text-[10px] text-muted-foreground">No version control exists.</p>
    </div>
  )
}

function Heading({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-1.5 text-muted-foreground">
      <GitBranchIcon className="size-3.5" /> {label}
    </div>
  )
}

function providerLabel(provider: string): string {
  const trimmed = provider.trim()
  if (!trimmed) return 'Version Control'
  return `${trimmed.charAt(0).toUpperCase()}${trimmed.slice(1)}`
}
