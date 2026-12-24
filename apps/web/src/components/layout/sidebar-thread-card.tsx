import type { CSSProperties } from 'react'
import type { ClaraThread } from '@clara/api-contract'
import { CheckIcon, GitBranchIcon, XIcon } from '@phosphor-icons/react'
import { Badge } from '@clara/ui/components/badge'
import { HoverCardContent } from '@clara/ui/components/hover-card'
import { Skeleton } from '@clara/ui/components/skeleton'
import { HarnessIcon } from '@/components/harness/harness-icon'
import { ThreadStatusIcon } from '@/components/threads/thread-status-icon'
import { useModels, useProviders } from '@/features/catalog/use-catalog'
import { branchHeadLabel, branchState } from '@/features/git/branch-state'
import { threadGitDirectory } from '@/features/git/thread-git-directory'
import { useVcsSummary } from '@/features/git/use-git'
import { resolveCatalogModel } from '@/features/models/model-resolution'
import { providerDisplayName } from '@/features/models/visibility'
import { THREAD_STATUS_LABELS, type ThreadStatusKind } from '@/features/threads/thread-status'

export type SidebarThreadHarness = {
  label: string
  kind?: string
  host?: string
  /** The unambiguous name, for harnesses that share a label and host. */
  title?: string
}

/**
 * Offsets that put the card's status mark exactly over the row's own mark: the
 * row's 8px end padding, the 8px mark, and the card's 6px start padding; then
 * the 4px of extra top padding the card has over the row.
 */
const SIDE_OFFSET = -22
const ALIGN_OFFSET = -4

/** Fade in place. The shared zoom and slide would make the mark appear to jump. */
const FADE_ONLY = {
  '--tw-enter-scale': '1',
  '--tw-enter-translate-x': '0',
  '--tw-enter-translate-y': '0',
  '--tw-exit-scale': '1',
} as CSSProperties

/**
 * The rich preview for a sidebar thread. It opens over the row's status mark,
 * so the mark reads as one dot that gains its label. The model catalog and git
 * summary load only while the card is open.
 */
export function SidebarThreadCard({
  thread,
  harness,
  projectName,
  status,
  unread = false,
  subagentsRunning = false,
}: {
  thread: ClaraThread
  harness?: SidebarThreadHarness
  projectName?: string
  status: ThreadStatusKind
  unread?: boolean
  subagentsRunning?: boolean
}) {
  return (
    <HoverCardContent
      sideOffset={SIDE_OFFSET}
      alignOffset={ALIGN_OFFSET}
      collisionPadding={{ bottom: 8 }}
      style={FADE_ONLY}
      className="w-80 py-2.5 pr-3 pl-1.5 text-[11px]"
    >
      <div className="flex h-4 items-center gap-1.5 text-xs font-medium">
        <ThreadStatusIcon
          status={status}
          unread={unread}
          size="sm"
          subagentsRunning={subagentsRunning}
        />
        <span className="truncate">{THREAD_STATUS_LABELS[status]}</span>
      </div>

      <div className="mt-2 space-y-2 pl-3.5">
        <div className="space-y-1">
          {projectName && (
            <p className="truncate text-sm font-semibold" title={projectName}>
              {projectName}
            </p>
          )}
          <BranchLine thread={thread} />
        </div>
        <div className="space-y-1.5 border-t border-border/60 pt-2">
          <ModelLine thread={thread} />
          {harness && <HarnessLine harness={harness} />}
        </div>
      </div>
    </HoverCardContent>
  )
}

function BranchLine({ thread }: { thread: ClaraThread }) {
  const directory = threadGitDirectory(thread)
  const query = useVcsSummary(directory, thread.harnessID)

  if (query.isPending) {
    return (
      <div aria-busy="true" aria-label="Loading branch" className="flex h-4 items-center">
        <Skeleton className="h-3 w-2/3" />
      </div>
    )
  }

  const summary = query.data
  if (!summary) return null

  const head = branchHeadLabel(summary)
  const state = branchState(summary)

  return (
    <div className="flex h-4 min-w-0 items-center gap-1.5">
      <GitBranchIcon className="size-3 shrink-0 text-muted-foreground" aria-hidden />
      <span className="min-w-0 truncate font-mono" title={`${head}\n${directory}`}>
        {head}
      </span>
      {state.kind === 'landed' && (
        <span className="inline-flex shrink-0 items-center gap-1 text-emerald-600 dark:text-emerald-400">
          <CheckIcon className="size-3" weight="bold" aria-hidden />
          {state.label}
        </span>
      )}
      {state.kind === 'pending' && (
        <span className="inline-flex shrink-0 items-center gap-1 text-destructive">
          <XIcon className="size-3" weight="bold" aria-hidden />
          {state.label}
        </span>
      )}
    </div>
  )
}

function ModelLine({ thread }: { thread: ClaraThread }) {
  const models = useModels(thread.harnessID)
  const providers = useProviders(thread.harnessID)
  const model = thread.model
  const catalogName = model ? resolveCatalogModel(models.data, model)?.name : undefined
  const provider = model
    ? providerDisplayName(
        model.providerID,
        providers.data?.find((item) => item.id === model.providerID)?.name
      )
    : undefined
  const agent = thread.agent || 'default'

  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <span className="min-w-0 truncate" title={catalogName ?? model?.id}>
        {provider && <span className="text-muted-foreground">{provider} · </span>}
        <span className="font-medium">{model?.id ?? 'Default model'}</span>
        {model?.variant && <span className="text-muted-foreground"> · {model.variant}</span>}
      </span>
      <Badge
        variant="outline"
        className="h-4 max-w-24 shrink-0 px-1.5 text-[10px]"
        title={`Agent: ${agent}`}
      >
        <span className="truncate">{agent}</span>
      </Badge>
    </div>
  )
}

function HarnessLine({ harness }: { harness: SidebarThreadHarness }) {
  return (
    <div
      className="flex min-w-0 items-center gap-1.5 text-muted-foreground"
      title={harness.title ?? harness.label}
    >
      <HarnessIcon kind={harness.kind} className="size-3" />
      <span className="min-w-0 truncate">{harness.label}</span>
      {harness.host && (
        <>
          <span aria-hidden="true" className="h-3 w-px shrink-0 bg-border" />
          <span className="min-w-0 truncate">{harness.host}</span>
        </>
      )}
    </div>
  )
}
