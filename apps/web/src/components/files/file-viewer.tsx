import { lazy, Suspense, useState, type ReactNode } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  File as FileIcon,
  Loader2,
  RefreshCw,
  WrapText,
} from 'lucide-react'
import { Button } from '@clara/ui/components/button'
import { useFileRead } from '@/features/files/use-files'
import { errorMessage } from '@/lib/errors'

const CodeViewer = lazy(() => import('./code-viewer'))

/**
 * Replaces the transcript and composer while a file is open. The session
 * header stays above it, and closing the view returns to the same live session
 * without remounting the composer or its drafts.
 */
export function FileViewer({
  directory,
  path,
  onClose,
}: {
  directory: string | undefined
  path: string
  onClose: () => void
}) {
  const file = useFileRead(directory, path)
  const [wrap, setWrap] = useState(false)
  const data = file.data

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-region="file-viewer">
      <div className="flex shrink-0 items-center gap-1.5 border-b px-2 py-1.5">
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={onClose}
          title="Back to conversation"
          className="max-md:size-11"
        >
          <ArrowLeft className="size-4 max-md:size-5" />
          <span className="sr-only">Back to conversation</span>
        </Button>
        <FileIcon className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate font-mono text-[11px] max-md:text-sm" title={path}>
          {path}
        </span>
        {data && (
          <span className="shrink-0 text-[10px] text-muted-foreground">
            {formatBytes(data.size)}
          </span>
        )}
        {data && !data.binary && (
          <Button
            variant={wrap ? 'secondary' : 'ghost'}
            size="icon-sm"
            onClick={() => setWrap((value) => !value)}
            title={wrap ? 'Disable line wrap' : 'Wrap long lines'}
            className="max-md:size-11"
          >
            <WrapText className="size-3.5 max-md:size-5" />
            <span className="sr-only">{wrap ? 'Disable line wrap' : 'Wrap long lines'}</span>
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => void file.refetch()}
          disabled={file.isFetching}
          title="Reload file"
          className="max-md:size-11"
        >
          {file.isFetching ? (
            <Loader2 className="size-3.5 animate-spin max-md:size-5" />
          ) : (
            <RefreshCw className="size-3.5 max-md:size-5" />
          )}
          <span className="sr-only">Reload file</span>
        </Button>
      </div>

      {!directory ? (
        <Centered>This session is not attached to a project directory.</Centered>
      ) : file.isPending ? (
        <Centered>
          <Loader2 className="mr-2 size-4 animate-spin" /> Loading file…
        </Centered>
      ) : file.isError ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <AlertCircle className="size-5 text-muted-foreground" />
          <div>
            <p className="text-sm font-medium">Could not open this file</p>
            <p className="mt-1 max-w-sm text-xs text-muted-foreground">
              {errorMessage(file.error)}
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => void file.refetch()}>
            Retry
          </Button>
        </div>
      ) : data?.binary ? (
        <Centered>
          <div className="max-w-sm space-y-1 text-center">
            <p className="text-sm font-medium">Binary file</p>
            <p className="text-xs text-muted-foreground">
              Clara opens text files only. This file is {formatBytes(data.size)}.
            </p>
          </div>
        </Centered>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          {data?.truncated && (
            <p className="shrink-0 border-b bg-muted/40 px-3 py-1 text-[10px] text-muted-foreground">
              Showing the first {formatBytes(data.content.length)} of {formatBytes(data.size)}.
            </p>
          )}
          <Suspense
            fallback={
              <Centered>
                <Loader2 className="mr-2 size-4 animate-spin" /> Loading editor…
              </Centered>
            }
          >
            <CodeViewer filename={path} value={data?.content ?? ''} wrap={wrap} />
          </Suspense>
        </div>
      )}
    </div>
  )
}

function Centered({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-1 items-center justify-center p-6 text-sm text-muted-foreground">
      {children}
    </div>
  )
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
