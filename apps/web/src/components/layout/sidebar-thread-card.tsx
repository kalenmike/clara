/* eslint-disable react-refresh/only-export-components */
import type { CSSProperties } from 'react'
import type { ClaraThread } from '@clara/api-contract'
import { GitBranchIcon } from '@phosphor-icons/react'
import { Badge } from '@clara/ui/components/badge'
import { HoverCardContent } from '@clara/ui/components/hover-card'
import { Skeleton } from '@clara/ui/components/skeleton'
import { Text } from '@clara/ui/components/typography'
import { HarnessIcon } from '@/components/harness/harness-icon'
import { BranchStateLabel } from '@/components/layout/branch-state-label'
import { ThreadModeIcon } from '@/components/threads/thread-mode-icon'
import { ThreadStatusIcon } from '@/components/threads/thread-status-icon'
import { useModels, useProviders } from '@/features/catalog/use-catalog'
import { threadModeOf } from '@/features/chat/thread-mode'
import { branchHeadLabel } from '@/features/git/branch-state'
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

/** Docked sidebar placement, overlapping the row so the status mark stays put. */
export const SIDEBAR_THREAD_CARD_DOCKED = {
  side: 'right',
  align: 'start',
  sideOffset: SIDE_OFFSET,
  alignOffset: ALIGN_OFFSET,
  collisionPadding: { bottom: 8 },
} as const

/**
 * The same docked position measured from the status button, which sits 2px in
 * from the row's end and 4px below its top.
 */
export const SIDEBAR_THREAD_CARD_HOVER_DOCKED = {
  ...SIDEBAR_THREAD_CARD_DOCKED,
  sideOffset: SIDE_OFFSET + 2,
  alignOffset: ALIGN_OFFSET - 4,
} as const

/** Drawer/mobile placement: flip above or below the row and stay in the viewport. */
export const SIDEBAR_THREAD_CARD_MOBILE = {
  side: 'bottom',
  align: 'center',
  sideOffset: 8,
  alignOffset: 0,
  collisionPadding: 8,
} as const

export const SIDEBAR_THREAD_CARD_CLASS = 'w-80 py-2.5 pr-3 pl-1.5'
export const SIDEBAR_THREAD_CARD_MOBILE_CLASS = 'max-w-[calc(100vw-1rem)] z-[60]'

/** Fade in place. The shared zoom and slide would make the mark appear to jump. */
export const SIDEBAR_THREAD_CARD_FADE_STYLE = {
  '--tw-enter-scale': '1',
  '--tw-enter-translate-x': '0',
  '--tw-enter-translate-y': '0',
  '--tw-exit-scale': '1',
} as CSSProperties

export type SidebarThreadCardBodyProps = {
  thread: ClaraThread
  harness?: SidebarThreadHarness
  projectName?: string
  status: ThreadStatusKind
  unread?: boolean
  waiting?: boolean
}

/**
 * The rich preview content for a sidebar thread, shared by the desktop hover
 * card and the tap-opened popover. The model catalog and git summary load only
 * while a host mounts this body.
 */
export function SidebarThreadCardBody({
  thread,
  harness,
  projectName,
  status,
  unread = false,
  waiting = false,
}: SidebarThreadCardBodyProps) {
  const mode = threadModeOf(thread)

  return (
    <Text as="div" variant="caption">
      <Text as="div" variant="caption" weight="medium" className="flex h-4 items-center gap-1.5">
        <ThreadStatusIcon status={status} unread={unread} size="sm" waiting={waiting} />
        <span className="truncate">{THREAD_STATUS_LABELS[status]}</span>
        <span
          role="img"
          aria-label={`${mode.label} mode`}
          title={`${mode.label} mode`}
          className="inline-flex shrink-0"
        >
          <ThreadModeIcon kind={mode.kind} className="size-3" />
        </span>
      </Text>

      <div className="mt-2 space-y-2 pl-3.5">
        <div className="space-y-1">
          {projectName && (
            <Text variant="body" weight="semibold" className="truncate" title={projectName}>
              {projectName}
            </Text>
          )}
          <BranchLine thread={thread} />
        </div>
        <div className="space-y-1.5 border-t border-border/60 pt-2">
          <ModelLine thread={thread} />
          {harness && <HarnessLine harness={harness} />}
        </div>
      </div>
    </Text>
  )
}

/**
 * The rich preview for a sidebar thread. It opens over the row's status mark,
 * so the mark reads as one dot that gains its label. The model catalog and git
 * summary load only while the card is open.
 */
export function SidebarThreadCard(props: SidebarThreadCardBodyProps) {
  return (
    <HoverCardContent
      {...SIDEBAR_THREAD_CARD_DOCKED}
      style={SIDEBAR_THREAD_CARD_FADE_STYLE}
      className={SIDEBAR_THREAD_CARD_CLASS}
    >
      <SidebarThreadCardBody {...props} />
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

  return (
    <div className="flex h-4 min-w-0 items-center gap-1.5">
      <GitBranchIcon className="size-3 shrink-0 text-muted-foreground" aria-hidden />
      <Text
        as="span"
        variant="inherit"
        font="mono"
        className="min-w-0 truncate"
        title={`${head}\n${directory}`}
      >
        {head}
      </Text>
      <BranchStateLabel summary={summary} />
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
        {provider && (
          <Text as="span" variant="inherit" tone="muted">
            {provider} ·{' '}
          </Text>
        )}
        <Text as="span" variant="inherit" weight="medium">
          {model?.id ?? 'Default model'}
        </Text>
        {model?.variant && (
          <Text as="span" variant="inherit" tone="muted">
            {' '}
            · {model.variant}
          </Text>
        )}
      </span>
      <Badge
        variant="outline"
        size="micro"
        className="h-4 max-w-24 shrink-0 px-1.5"
        title={`Agent: ${agent}`}
      >
        <span className="truncate">{agent}</span>
      </Badge>
    </div>
  )
}

function HarnessLine({ harness }: { harness: SidebarThreadHarness }) {
  return (
    <Text
      as="div"
      variant="inherit"
      tone="muted"
      className="flex min-w-0 items-center gap-1.5"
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
    </Text>
  )
}
