import { Archive, ArchiveRestore, Loader2 } from 'lucide-react'
import type { ClaraSession } from '@clara/api-contract'
import { toast } from 'sonner'
import { Button } from '@clara/ui/components/button'
import { HoverCardContent } from '@clara/ui/components/hover-card'
import { SessionStatusIcon } from '@/components/sessions/session-status-icon'
import { useModels, useProviders } from '@/features/catalog/use-catalog'
import { useGitInfo } from '@/features/git/use-git'
import { providerDisplayName } from '@/features/models/visibility'
import { isArchivedSession } from '@/features/sessions/session-archive'
import { SESSION_STATUS_LABELS, type SessionStatusKind } from '@/features/sessions/session-status'
import { useArchiveSession, useReopenSession } from '@/features/sessions/use-sessions'
import { useSessionWording } from '@/features/sessions/use-wording'
import { formatCost } from '@/lib/format'
import { pathBasename, samePath } from '@/lib/path'

/**
 * The rich preview for a sidebar session. It loads its model catalog and git
 * branch only while the card is open, then lets the person archive the session
 * without leaving the list. The status line repeats the row's mark so the
 * preview names the same state the sidebar shows.
 */
export function SidebarSessionCard({
  session,
  harnessLabel,
  canonicalDirectory,
  status,
  unread = false,
  subagentsRunning = false,
}: {
  session: ClaraSession
  harnessLabel?: string
  canonicalDirectory?: string
  status: SessionStatusKind
  unread?: boolean
  subagentsRunning?: boolean
}) {
  const { singular, lowerSingular } = useSessionWording()
  const archived = isArchivedSession(session)
  const archive = useArchiveSession(session.id)
  const reopen = useReopenSession()
  const git = useGitInfo(session.location.directory, session.harnessID)
  const models = useModels(session.harnessID)
  const providers = useProviders(session.harnessID)

  const model = models.data?.find(
    (item) => item.modelID === session.model?.id && item.providerID === session.model?.providerID
  )
  const provider = providers.data?.find((item) => item.id === session.model?.providerID)
  const providerLabel = session.model
    ? providerDisplayName(session.model.providerID, provider?.name)
    : '—'
  const modelLabel = model?.name || session.model?.id || 'default'
  const branch = git.data?.branch.current
  const directoryName = pathBasename(session.location.directory)
  const isWorktree =
    Boolean(canonicalDirectory) && !samePath(canonicalDirectory, session.location.directory)
  const pending = archived ? reopen.isPending : archive.isPending

  const runArchive = () => {
    if (archived) {
      reopen.mutate(
        { session },
        {
          onSuccess: () => toast.success(`${singular} reopened`),
          onError: () => toast.error(`Could not reopen the ${lowerSingular}`),
        }
      )
      return
    }

    archive.mutate(true, {
      onSuccess: () => toast.success(`${singular} archived`),
      onError: () => toast.error(`Could not archive the ${lowerSingular}`),
    })
  }

  return (
    <HoverCardContent>
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 truncate text-xs font-medium">
          {session.title || `Untitled ${lowerSingular}`}
        </p>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="-mt-1 -mr-1 size-6 shrink-0 [&_svg]:size-3.5"
          aria-label={archived ? `Reopen ${lowerSingular}` : `Archive ${lowerSingular}`}
          title={archived ? `Reopen ${lowerSingular}` : `Archive ${lowerSingular}`}
          disabled={pending}
          onClick={runArchive}
        >
          {pending ? (
            <Loader2 className="animate-spin" />
          ) : archived ? (
            <ArchiveRestore />
          ) : (
            <Archive />
          )}
        </Button>
      </div>

      <div className="mt-1 flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <SessionStatusIcon
          status={status}
          unread={unread}
          size="sm"
          subagentsRunning={subagentsRunning}
        />
        <span>{SESSION_STATUS_LABELS[status]}</span>
      </div>

      <dl className="mt-2 grid grid-cols-[auto_1fr] items-baseline gap-x-3 gap-y-1 text-[11px]">
        <CardRow label="Harness" value={harnessLabel || '—'} />
        <CardRow label="Provider" value={providerLabel} />
        <CardRow label="Model" value={modelLabel} />
        {session.agent && <CardRow label="Agent" value={session.agent} />}
        {session.model?.variant && <CardRow label="Variant" value={session.model.variant} />}
        <CardRow label="Branch" value={git.isPending ? 'Loading…' : branch || '—'} />
        <CardRow
          label={isWorktree ? 'Worktree' : 'Directory'}
          value={directoryName || '—'}
          title={session.location.directory}
        />
        <CardRow label="Cost" value={formatCost(session.cost)} />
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
