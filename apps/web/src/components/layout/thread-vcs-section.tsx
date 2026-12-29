import { Button } from '@clara/ui/components/button'
import { Skeleton } from '@clara/ui/components/skeleton'
import { Text } from '@clara/ui/components/typography'
import type { ClaraVcsSummary } from '@clara/api-contract'
import { BranchStateLabel } from '@/components/layout/branch-state-label'
import { InfoSection, type InfoFact } from '@/components/layout/thread-info-parts'
import { branchHeadLabel } from '@/features/git/branch-state'
import { remoteName } from '@/features/git/remote-name'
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
      <div className="space-y-1.5" aria-busy="true">
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-2/3" />
      </div>
    )
  }

  if (summaryQuery.isError) {
    return (
      <div className="space-y-2">
        <Text size="inherit" tone="muted" className="break-words">
          Could not load version control. {errorMessage(summaryQuery.error)}
        </Text>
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

  return <SummaryContent summary={summary} />
}

function SummaryContent({ summary }: { summary: ClaraVcsSummary }) {
  const { base, behind, branch, remote, worktreeName } = summary
  const head = branchHeadLabel(summary)
  const baseName = base?.name ?? branch.default
  const context = [
    baseName && baseName !== head && `← ${baseName}`,
    behind ? `↓${formatCount(behind)} behind` : undefined,
    worktreeName,
  ].filter(Boolean)
  const sameRemote = remote?.fetch === remote?.push

  const facts: InfoFact[] = [
    { label: 'Branch', value: head },
    ...(baseName ? [{ label: 'Base', value: baseName }] : []),
    ...(worktreeName ? [{ label: 'Worktree', value: worktreeName }] : []),
    ...(remote
      ? sameRemote
        ? [{ label: 'Remote', value: remote.fetch }]
        : [
            { label: 'Fetch', value: remote.fetch },
            { label: 'Push', value: remote.push },
          ]
      : []),
  ]

  return (
    <InfoSection label="Branch details" facts={facts} className="space-y-1">
      {/* The state wraps below a branch name that leaves it no room. */}
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
        <Text as="span" size="sm" weight="semibold" className="max-w-full min-w-0 truncate">
          {head}
        </Text>
        <BranchStateLabel summary={summary} />
      </div>
      {context.length > 0 && (
        <Text size="inherit" tone="muted" className="truncate tabular-nums">
          {context.join(' · ')}
        </Text>
      )}
      {remote && (
        <Text size="inherit" tone="muted" className="truncate">
          {remoteName(remote.fetch)}
        </Text>
      )}
    </InfoSection>
  )
}

function NoVersionControl() {
  return (
    <Text size="inherit" tone="muted">
      No version control exists.
    </Text>
  )
}
