import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { Button } from '@clara/ui/components/button'
import { Markdown } from '@/components/chat/markdown'
import { FindBar } from '@/components/find/find-bar'
import { useFileRead } from '@/features/files/use-files'
import { fileFindStatusText, useFileFind } from '@/features/files/use-file-find'
import { FIND_YIELD_SELECTOR, isFindShortcut } from '@/features/find/find-shortcut'
import { isTextEntryTarget } from '@/lib/keyboard'
import { errorMessage } from '@/lib/errors'
import {
  WarningCircleIcon,
  ArrowLeftIcon,
  FileIcon,
  SpinnerIcon,
  ArrowsClockwiseIcon,
  ArrowUDownLeftIcon,
  MagnifyingGlassIcon,
} from '@phosphor-icons/react'

const CodeViewer = lazy(() => import('./code-viewer'))

/**
 * Replaces the transcript and composer while a file is open. The thread
 * header stays above it, and closing the view returns to the same live thread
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
  const markdown = isMarkdownFile(path)
  const content =
    !file.isPending && !file.isError && data && !data.binary ? data.content : undefined
  const canFind = content !== undefined && !markdown
  const find = useFileFind({ fileKey: path, content: canFind ? content : undefined })
  const { open, query, setQuery, matches, currentIndex, focusRequest, openFind, closeFind } = find
  const findOpenerRef = useRef<HTMLElement | null>(null)

  const handleOpenFind = useCallback(
    (opener?: HTMLElement | null) => {
      if (!canFind) return
      if (!open) {
        const active = opener ?? document.activeElement
        findOpenerRef.current =
          active instanceof HTMLElement && active !== document.body ? active : null
      }
      openFind()
    },
    [canFind, open, openFind]
  )
  const handleCloseFind = useCallback(() => {
    const opener = findOpenerRef.current
    findOpenerRef.current = null
    closeFind()
    if (opener?.isConnected) requestAnimationFrame(() => opener.focus())
  }, [closeFind])

  useEffect(() => {
    findOpenerRef.current = null
  }, [path])

  useEffect(() => {
    if (!canFind) return
    const handleShortcut = (event: KeyboardEvent) => {
      const findShortcut = isFindShortcut(event)
      if (!findShortcut && !(event.key === 'Escape' && open)) return
      if (!findShortcut && isTextEntryTarget(event.target)) return
      const target = event.target
      if (target instanceof Element && target.closest(FIND_YIELD_SELECTOR)) return
      event.preventDefault()
      if (findShortcut) handleOpenFind()
      else handleCloseFind()
    }
    window.addEventListener('keydown', handleShortcut)
    return () => window.removeEventListener('keydown', handleShortcut)
  }, [canFind, handleCloseFind, handleOpenFind, open])

  const statusText = fileFindStatusText(query, matches.length, currentIndex)
  const viewerFind = useMemo(
    () => (open ? { matches, currentIndex } : null),
    [currentIndex, matches, open]
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-region="file-viewer" data-rain="none">
      <div className="flex shrink-0 items-center gap-1.5 border-b px-2 py-1.5">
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
        <FileIcon className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate font-mono text-[11px] max-md:text-sm" title={path}>
          {path}
        </span>
        {data && (
          <span className="shrink-0 text-[10px] text-muted-foreground">
            {formatBytes(data.size)}
          </span>
        )}
        {canFind && (
          <Button
            variant={open ? 'secondary' : 'ghost'}
            size="icon-sm"
            onClick={(event) => handleOpenFind(event.currentTarget)}
            title="Find in file"
            aria-keyshortcuts="Control+F Meta+F"
            className="max-md:size-11"
          >
            <MagnifyingGlassIcon className="size-3.5 max-md:size-5" />
            <span className="sr-only">Find in file</span>
          </Button>
        )}
        {data && !data.binary && !markdown && (
          <Button
            variant={wrap ? 'secondary' : 'ghost'}
            size="icon-sm"
            onClick={() => setWrap((value) => !value)}
            title={wrap ? 'Disable line wrap' : 'Wrap long lines'}
            className="max-md:size-11"
          >
            <ArrowUDownLeftIcon className="size-3.5 max-md:size-5" />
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
            <SpinnerIcon className="size-3.5 animate-spin max-md:size-5" />
          ) : (
            <ArrowsClockwiseIcon className="size-3.5 max-md:size-5" />
          )}
          <span className="sr-only">Reload file</span>
        </Button>
      </div>

      {!directory ? (
        <Centered>This thread is not attached to a project directory.</Centered>
      ) : file.isPending ? (
        <Centered>
          <SpinnerIcon className="mr-2 size-4 animate-spin" /> Loading file…
        </Centered>
      ) : file.isError ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <WarningCircleIcon className="size-5 text-muted-foreground" />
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
          <div className="relative flex min-h-0 flex-1 flex-col">
            {open && (
              <FindBar
                label="Find in file"
                query={query}
                onQueryChange={setQuery}
                matchCount={matches.length}
                statusText={statusText}
                focusRequest={focusRequest}
                onPrevious={find.previous}
                onNext={find.next}
                onClose={handleCloseFind}
              />
            )}
            {markdown ? (
              <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
                <Markdown className="text-sm">{content ?? ''}</Markdown>
              </div>
            ) : (
              <Suspense
                fallback={
                  <Centered>
                    <SpinnerIcon className="mr-2 size-4 animate-spin" /> Loading editor…
                  </Centered>
                }
              >
                <CodeViewer
                  filename={path}
                  value={data?.content ?? ''}
                  wrap={wrap}
                  find={viewerFind}
                />
              </Suspense>
            )}
          </div>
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

function isMarkdownFile(path: string): boolean {
  return /\.(?:md|markdown)$/i.test(path)
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
