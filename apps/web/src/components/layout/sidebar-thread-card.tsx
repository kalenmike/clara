import type { ClaraThread } from '@clara/api-contract'
import { toast } from 'sonner'
import { Button } from '@clara/ui/components/button'
import { HoverCardContent } from '@clara/ui/components/hover-card'
import { ThreadStatusIcon } from '@/components/threads/thread-status-icon'
import { useModels, useProviders } from '@/features/catalog/use-catalog'
import { threadGitDirectory } from '@/features/git/thread-git-directory'
import { useGitInfo } from '@/features/git/use-git'
import { resolveCatalogModel } from '@/features/models/model-resolution'
import { providerDisplayName } from '@/features/models/visibility'
import { isArchivedThread } from '@/features/threads/thread-archive'
import { THREAD_STATUS_LABELS, type ThreadStatusKind } from '@/features/threads/thread-status'
import { usePendingArchives } from '@/features/threads/pending-archive'
import { useArchiveThread, useReopenThread } from '@/features/threads/use-threads'
import { formatCost } from '@/lib/format'
import { pathBasename, samePath } from '@/lib/path'
import { ArchiveIcon, SpinnerIcon } from '@phosphor-icons/react'

/**
 * The rich preview for a sidebar thread. It loads its model catalog and git
 * branch only while the card is open, then lets the person archive the thread
 * without leaving the list. The status line repeats the row's mark so the
 * preview names the same state the sidebar shows.
 */
export function SidebarThreadCard({
  thread,
  harnessLabel,
  canonicalDirectory,
  status,
  unread = false,
  subagentsRunning = false,
}: {
  thread: ClaraThread
  harnessLabel?: string
  canonicalDirectory?: string
  status: ThreadStatusKind
  unread?: boolean
  subagentsRunning?: boolean
}) {
  const archived = isArchivedThread(thread)
  const archive = useArchiveThread(thread.id)
  const reopen = useReopenThread()
  const archiving = usePendingArchives().has(thread.id)
  const directory = threadGitDirectory(thread)
  const git = useGitInfo(directory, thread.harnessID)
  const models = useModels(thread.harnessID)
  const providers = useProviders(thread.harnessID)

  const model = resolveCatalogModel(models.data, thread.model)
  const provider = providers.data?.find((item) => item.id === thread.model?.providerID)
  const providerLabel = thread.model
    ? providerDisplayName(thread.model.providerID, provider?.name)
    : '—'
  const modelLabel = model?.name || thread.model?.id || 'default'
  const branch = git.data?.branch.current
  const directoryName = pathBasename(directory)
  const isWorktree =
    Boolean(thread.worktree) ||
    (Boolean(canonicalDirectory) && !samePath(canonicalDirectory, thread.location.directory))
  const pending = archived ? reopen.isPending : archive.isPending

  const runArchive = () => {
    if (archived) {
      reopen.mutate(
        { thread },
        {
          onSuccess: () => toast.success('Thread reopened'),
          onError: () => toast.error('Could not reopen the thread'),
        }
      )
      return
    }

    archive.mutate(true, {
      onSuccess: () => toast.success('Thread archived'),
      onError: () => toast.error('Could not archive the thread'),
    })
  }

  return (
    <HoverCardContent>
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 truncate text-xs font-medium">
          {thread.title || 'Untitled thread'}
        </p>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="-mt-1 -mr-1 size-6 shrink-0 [&_svg]:size-3.5"
          aria-label={archived ? 'Reopen thread' : 'Archive thread'}
          title={archived ? 'Reopen thread' : 'Archive thread'}
          disabled={pending || archiving}
          onClick={runArchive}
        >
          {pending ? (
            <SpinnerIcon className="animate-spin" />
          ) : archived ? (
            <ArchiveIcon />
          ) : (
            <ArchiveIcon />
          )}
        </Button>
      </div>

      <div className="mt-1 flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <ThreadStatusIcon
          status={status}
          unread={unread}
          size="sm"
          subagentsRunning={subagentsRunning}
        />
        <span>{THREAD_STATUS_LABELS[status]}</span>
      </div>

      <dl className="mt-2 grid grid-cols-[auto_1fr] items-baseline gap-x-3 gap-y-1 text-[11px]">
        <CardRow label="Harness" value={harnessLabel || '—'} />
        <CardRow label="Provider" value={providerLabel} />
        <CardRow label="Model" value={modelLabel} />
        {thread.agent && <CardRow label="Agent" value={thread.agent} />}
        {thread.model?.variant && <CardRow label="Variant" value={thread.model.variant} />}
        {thread.saved && <CardRow label="Source" value="Saved on this hub" />}
        {git.isPending ? (
          <CardRow label="Branch" value="Loading…" />
        ) : branch ? (
          <CardRow label="Branch" value={branch} />
        ) : null}
        <CardRow
          label={isWorktree ? 'Worktree' : 'Directory'}
          value={directoryName || '—'}
          title={directory}
        />
        <CardRow label="Cost" value={formatCost(thread.cost)} />
      </dl>
    </HoverCardContent>
  )
}

function CardRow({ label, value, title }: { label: string; value: string; title?: string }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="truncate text-right font-mono" title={title}>
        {value}
      </dd>
    </>
  )
}
