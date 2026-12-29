import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Button } from '@clara/ui/components/button'
import { Text } from '@clara/ui/components/typography'
import { cn } from '@clara/ui/lib/utils'
import {
  ArrowLeftIcon,
  ArrowsClockwiseIcon,
  ArrowsInLineVerticalIcon,
  ArrowsOutLineVerticalIcon,
  FileIcon,
  GitDiffIcon,
  SpinnerIcon,
  WarningCircleIcon,
} from '@phosphor-icons/react'
import { THREAD_COLUMN } from '@/components/chat/thread-column'
import { ToolDiffView } from '@/components/chat/tool-views/tool-diff-view'
import { Churn } from '@/components/layout/git-panel-parts'
import { diffWithGaps } from '@/features/chat/tool-diff'
import { useFileRead } from '@/features/files/use-files'
import { FILE_STATUS_COLOR, FILE_STATUS_NAME } from '@/features/git/file-status'
import { changesBaseRef, useFileDiff, useVcsSummary } from '@/features/git/use-git'
import { errorMessage } from '@/lib/errors'

/**
 * One changed file against the base branch, in place of the transcript. The
 * patch comes first; the file is read only to open the gaps between changes, so
 * a deleted or unreadable file still shows its diff.
 */
export function FileDiffViewer({
  directory,
  path,
  onViewFile,
  onClose,
}: {
  directory: string | undefined
  path: string
  onViewFile: () => void
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const summary = useVcsSummary(directory)
  const query = useFileDiff(
    directory,
    path,
    summary.data ? changesBaseRef(summary.data) : undefined,
    { enabled: Boolean(summary.data) }
  )
  const file = query.data
  const patch = file?.patch
  const [expanded, setExpanded] = useState<ReadonlySet<number> | 'all'>(new Set())
  const current = useFileRead(directory, path, undefined, file?.status === 'modified')
  const text = current.data && !current.data.binary ? current.data : undefined
  const result = useMemo(
    () => (patch ? diffWithGaps(patch, text, expanded) : undefined),
    [expanded, patch, text]
  )
  const diff = result?.diff
  const canExpand = diff?.lines.some((line) => line.gap || line.revealed) ?? false

  // Git events refresh the patch but not file reads. Read again once per patch.
  const stale = result?.stale ?? false
  const reread = useRef<string | undefined>(undefined)
  const { refetch } = current
  useEffect(() => {
    if (!stale || reread.current === patch) return
    reread.current = patch
    void refetch()
  }, [patch, refetch, stale])

  const fetching = summary.isFetching || query.isFetching
  const error = summary.error ?? query.error
  const reload = () => {
    void queryClient.invalidateQueries({ queryKey: ['vcs'] })
    if (file?.status === 'modified') void refetch()
  }
  const expandGap = (id: number) =>
    setExpanded((open) => (open === 'all' ? open : new Set(open).add(id)))

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-region="file-diff-viewer" data-rain="none">
      <div className="shrink-0 border-b px-2 py-1.5">
        <div className={cn(THREAD_COLUMN, 'flex items-center gap-1.5')}>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            title="Back to conversation"
            className="max-md:size-11"
          >
            <ArrowLeftIcon className="size-4 max-md:size-5" />
            <span className="sr-only">Back to conversation</span>
          </Button>
          <GitDiffIcon className="size-3.5 shrink-0 text-muted-foreground" />
          <Text
            as="span"
            variant="caption"
            font="mono"
            className="min-w-0 flex-1 truncate"
            title={path}
          >
            {path}
          </Text>
          {file && (
            <>
              <Text
                as="span"
                variant="micro"
                className={cn('shrink-0 max-md:hidden', FILE_STATUS_COLOR[file.status])}
              >
                {FILE_STATUS_NAME[file.status]}
              </Text>
              <Churn additions={file.additions} deletions={file.deletions} />
            </>
          )}
          {canExpand && (
            <Button
              variant={expanded === 'all' ? 'secondary' : 'ghost'}
              size="icon-sm"
              onClick={() => setExpanded(expanded === 'all' ? new Set() : 'all')}
              title={expanded === 'all' ? 'Show only changes' : 'Expand all'}
              className="max-md:size-11"
            >
              {expanded === 'all' ? (
                <ArrowsInLineVerticalIcon className="size-3.5 max-md:size-5" />
              ) : (
                <ArrowsOutLineVerticalIcon className="size-3.5 max-md:size-5" />
              )}
              <span className="sr-only">
                {expanded === 'all' ? 'Show only changes' : 'Expand all'}
              </span>
            </Button>
          )}
          {file?.status !== 'deleted' && (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={onViewFile}
              title="View file"
              className="max-md:size-11"
            >
              <FileIcon className="size-3.5 max-md:size-5" />
              <span className="sr-only">View file</span>
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={reload}
            disabled={fetching}
            title="Reload changes"
            className="max-md:size-11"
          >
            {fetching ? (
              <SpinnerIcon className="size-3.5 animate-spin max-md:size-5" />
            ) : (
              <ArrowsClockwiseIcon className="size-3.5 max-md:size-5" />
            )}
            <span className="sr-only">Reload changes</span>
          </Button>
        </div>
      </div>

      {diff ? (
        <div className={cn(THREAD_COLUMN, 'flex min-h-0 flex-1 flex-col')}>
          <ToolDiffView
            diff={diff}
            filename={path}
            segmentID={`file-diff:${path}`}
            fill
            full={expanded === 'all'}
            onExpandGap={expandGap}
          />
        </div>
      ) : file ? (
        <Message title="This diff can't be shown">
          {file.additions + file.deletions === 0
            ? 'The file is binary, empty, or too large, or only its name or mode changed.'
            : 'The harness did not return a complete patch. The change may be too large.'}
        </Message>
      ) : error ? (
        <Message
          icon={<WarningCircleIcon className="size-5 text-muted-foreground" />}
          title="Could not load changes"
          action={
            <Button variant="outline" size="sm" className="max-md:h-11" onClick={reload}>
              Retry
            </Button>
          }
        >
          {errorMessage(error)}
        </Message>
      ) : summary.data === null ? (
        <Message title="Not a git repository">There is nothing to compare this file with.</Message>
      ) : file === null ? (
        <Message title="No changes in this file">
          It matches the base branch, or the harness left it out of a large set of changes.
        </Message>
      ) : (
        <Message icon={<SpinnerIcon className="size-4 animate-spin" />} title="Loading changes…" />
      )}
    </div>
  )
}

function Message({
  icon,
  title,
  action,
  children,
}: {
  icon?: ReactNode
  title: string
  action?: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
      {icon}
      <div>
        <Text as="p" weight="medium">
          {title}
        </Text>
        {children && (
          <Text as="p" variant="caption" tone="muted" className="mt-1 max-w-sm">
            {children}
          </Text>
        )}
      </div>
      {action}
    </div>
  )
}
