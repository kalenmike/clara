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
}: {
  directory: string | undefined
  harnessID?: string
}) {
  const summaryQuery = useVcsSummary(directory, harnessID)

  if (!directory) {
    return <NoVersionControl />
  }

  if (summaryQuery.isPending) {
    return (
      <div className="space-y-2" aria-busy="true">
        <Heading label="Version Control" />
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
        <Heading label="Version Control" />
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
    return <NoVersionControl />
  }

  return (
    <div className="space-y-2">
      <Heading label={providerLabel(summary.provider)} />
      <div className="space-y-1 text-[10px]">
        <RemoteLines remote={summary.remote} />
        <BranchLine summary={summary} />
        <StatusLine summary={summary} />
      </div>
    </div>
  )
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
    <div className="flex min-w-0 items-center gap-1.5" title={label ? `${label} ${url}` : url}>
      {label && <span className="w-7 shrink-0 text-muted-foreground">{label}</span>}
      <span className="truncate font-mono">{url}</span>
    </div>
  )
}

function BranchLine({ summary }: { summary: ClaraVcsSummary }) {
  const branch = summary.branch
  const head = branch.current
    ? branch.current
    : branch.detached
      ? `detached @${branch.detached}`
      : 'no branch'
  const base = summary.base?.name ?? branch.default
  const relation = base ? `${head} ← ${base}` : head
  const text = summary.worktreeName ? `${relation} · ${summary.worktreeName}` : relation
  return (
    <div className="truncate font-mono" title={text}>
      {text}
    </div>
  )
}

function StatusLine({ summary }: { summary: ClaraVcsSummary }) {
  const hasHead = Boolean(summary.branch.current || summary.branch.detached)
  const commits =
    summary.ahead === null
      ? hasHead
        ? '—'
        : 'no commits'
      : summary.ahead === 0
        ? 'no commits'
        : `+${formatCount(summary.ahead)} ${summary.ahead === 1 ? 'commit' : 'commits'}`
  const changed = summary.changedFiles

  return (
    <div className="flex min-w-0 items-center gap-1.5">
      {summary.dirty === true ? (
        <span className="inline-flex items-center gap-1">
          <XIcon className="size-3 shrink-0 text-destructive" aria-hidden />
          <span>{changed && changed > 0 ? `${formatCount(changed)} dirty` : 'dirty'}</span>
        </span>
      ) : summary.dirty === false ? (
        <span className="inline-flex items-center gap-1">
          <CheckIcon
            className="size-3 shrink-0 text-emerald-600 dark:text-emerald-400"
            aria-hidden
          />
          <span>Clean</span>
        </span>
      ) : (
        <span className="text-muted-foreground">—</span>
      )}
      <span className="text-muted-foreground" aria-hidden>
        ·
      </span>
      <span className="truncate text-muted-foreground">{commits}</span>
    </div>
  )
}

function NoVersionControl() {
  return (
    <div className="space-y-2">
      <Heading label="Version Control" />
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
