import { useMemo, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Button } from '@clara/ui/components/button'
import { cn } from '@clara/ui/lib/utils'
import {
  ArrowLeftIcon,
  ArrowsClockwiseIcon,
  FileIcon,
  GitDiffIcon,
  SpinnerIcon,
  WarningCircleIcon,
} from '@phosphor-icons/react'
import { THREAD_COLUMN } from '@/components/chat/thread-column'
import { ToolDiffView } from '@/components/chat/tool-views/tool-diff-view'
import { Churn } from '@/components/layout/git-panel-parts'
import { diffFromPatches } from '@/features/chat/tool-diff'
import { FILE_STATUS_COLOR, FILE_STATUS_NAME } from '@/features/git/file-status'
import { changesBaseRef, useFileDiff, useVcsSummary } from '@/features/git/use-git'
import { errorMessage } from '@/lib/errors'

/**
 * One changed file against the base branch, in place of the transcript. It
 * never reads the file itself, so a deleted file opens like any other.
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
  const diff = useMemo(() => (patch ? diffFromPatches([patch]) : undefined), [patch])
  const fetching = summary.isFetching || query.isFetching
  const error = summary.error ?? query.error
  const reload = () => void queryClient.invalidateQueries({ queryKey: ['vcs'] })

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
          <span
            className="min-w-0 flex-1 truncate font-mono text-[11px] max-md:text-sm"
            title={path}
          >
            {path}
          </span>
          {file && (
            <>
              <span
                className={cn('shrink-0 text-[10px] max-md:hidden', FILE_STATUS_COLOR[file.status])}
              >
                {FILE_STATUS_NAME[file.status]}
              </span>
              <Churn additions={file.additions} deletions={file.deletions} />
            </>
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
          <ToolDiffView diff={diff} filename={path} segmentID={`file-diff:${path}`} fill />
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
        <p className="text-sm font-medium">{title}</p>
        {children && <p className="mt-1 max-w-sm text-xs text-muted-foreground">{children}</p>}
      </div>
      {action}
    </div>
  )
}
