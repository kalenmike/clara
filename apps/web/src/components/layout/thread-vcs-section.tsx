import { Button } from '@clara/ui/components/button'
import { Skeleton } from '@clara/ui/components/skeleton'
import { GitBranchIcon } from '@phosphor-icons/react'
import { useVcsSummary } from '@/features/git/use-git'
import { errorMessage } from '@/lib/errors'
import { formatCount } from '@/lib/format'
import { pathBasename } from '@/lib/path'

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
          <Skeleton className="h-3 w-1/2" />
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

  const worktree = directory ? pathBasename(directory) : ''
  const branch = summary.branch.current || (worktree ? `${worktree} (detached)` : 'detached')
  const base = summary.base?.name ?? '—'
  const state = summary.dirty === true ? 'Dirty' : summary.dirty === false ? 'Clean' : '—'
  const commits = summary.ahead === null ? '—' : `${formatCount(summary.ahead)} ahead`

  return (
    <div className="space-y-2">
      <Heading label={providerLabel(summary.provider)} />
      <div className="space-y-1 text-[10px]">
        <Row label="branch" value={branch} />
        <Row label="base" value={base} />
        <Row label="state" value={state} />
        <Row label="commits" value={commits} />
      </div>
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

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-muted-foreground">{label}</span>
      <span className="truncate font-mono">{value}</span>
    </div>
  )
}

function providerLabel(provider: string): string {
  const trimmed = provider.trim()
  if (!trimmed) return 'Version Control'
  return `${trimmed.charAt(0).toUpperCase()}${trimmed.slice(1)}`
}
