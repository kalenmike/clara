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
import { Tabs, TabsList, TabsTrigger } from '@clara/ui/components/tabs'
import { Text } from '@clara/ui/components/typography'
import { cn } from '@clara/ui/lib/utils'
import { Markdown } from '@/components/chat/markdown'
import { THREAD_COLUMN } from '@/components/chat/thread-column'
import { FileSelectionBar } from '@/components/files/file-selection-bar'
import { ImagePreview } from '@/components/files/image-preview'
import { SvgPreview } from '@/components/files/svg-preview'
import { FindBar } from '@/components/find/find-bar'
import {
  filePreviewKind,
  fileQuoteText,
  fileReferenceText,
  type LineRange,
} from '@/features/files/file-lines'
import { useFileRead } from '@/features/files/use-files'
import { fileFindStatusText, useFileFind } from '@/features/files/use-file-find'
import { FIND_YIELD_SELECTOR, isFindShortcut } from '@/features/find/find-shortcut'
import { isTextEntryTarget } from '@/lib/keyboard'
import { errorMessage } from '@/lib/errors'
import {
  WarningCircleIcon,
  ArrowLeftIcon,
  CodeIcon,
  EyeIcon,
  FileIcon,
  SpinnerIcon,
  ArrowsClockwiseIcon,
  ArrowUDownLeftIcon,
  MagnifyingGlassIcon,
} from '@phosphor-icons/react'

const CodeViewer = lazy(() => import('./code-viewer'))

type FileViewerProps = {
  path: string
  /** The path to name in a message, when it differs from the one shown. */
  messagePath?: string
  /** Add text to the composer's draft. */
  onSend: (text: string) => void
  onClose: () => void
}

/** What the viewer needs from a file read, wherever the file comes from. */
export type FileViewSource = {
  data?: { content: string; size: number; truncated: boolean; binary: boolean }
  isPending: boolean
  isError: boolean
  isFetching: boolean
  error: unknown
  refetch: () => unknown
}

/** A file in the thread's working tree. */
export function FileViewer({
  directory,
  ...props
}: FileViewerProps & { directory: string | undefined }) {
  const file = useFileRead(directory, props.path)
  return (
    <FileView
      {...props}
      file={file}
      notice={directory ? undefined : 'This thread is not attached to a project directory.'}
    />
  )
}

/**
 * Replaces the transcript and composer while a file is open. The thread
 * header stays above it, and closing the view returns to the same live thread
 * without remounting the composer or its drafts.
 */
export function FileView({
  file,
  path,
  messagePath,
  image,
  notice,
  binaryNotice = 'Clara opens text files only.',
  actions,
  onSend,
  onClose,
}: FileViewerProps & {
  file: FileViewSource
  /** The file as an image source, when it is one. */
  image?: string
  /** Shown instead of the file when there is nothing to read. */
  notice?: string
  /** Why a file without text cannot be shown. */
  binaryNotice?: string
  /** Extra toolbar buttons. */
  actions?: ReactNode
}) {
  const [wrap, setWrap] = useState(false)
  const data = file.data
  const content =
    !file.isPending && !file.isError && data && !data.binary ? data.content : undefined
  const [view, setView] = useState<'preview' | 'source'>('preview')
  const [lines, setLines] = useState<LineRange[]>([])
  const kind = filePreviewKind(path)
  // Part of an SVG is not an image; part of a Markdown file still reads.
  const previewKind =
    content === undefined || (kind === 'svg' && data?.truncated) ? undefined : kind
  const preview = view === 'preview' ? previewKind : undefined
  const showSource = content !== undefined && !preview
  const canFind = showSource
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

  const clearLines = useCallback(() => setLines([]), [])
  const changeView = (next: string) => {
    setView(next === 'source' ? 'source' : 'preview')
    clearLines()
    closeFind()
  }

  useEffect(() => {
    findOpenerRef.current = null
  }, [path])

  useEffect(() => {
    if (!canFind) return
    const handleShortcut = (event: KeyboardEvent) => {
      const findShortcut = isFindShortcut(event)
      if (!findShortcut && !(event.key === 'Escape' && (open || lines.length > 0))) return
      if (!findShortcut && isTextEntryTarget(event.target)) return
      const target = event.target
      if (target instanceof Element && target.closest(FIND_YIELD_SELECTOR)) return
      event.preventDefault()
      if (findShortcut) handleOpenFind()
      else if (open) handleCloseFind()
      else clearLines()
    }
    window.addEventListener('keydown', handleShortcut)
    return () => window.removeEventListener('keydown', handleShortcut)
  }, [canFind, clearLines, handleCloseFind, handleOpenFind, lines.length, open])

  const statusText = fileFindStatusText(query, matches.length, currentIndex)
  const viewerFind = useMemo(
    () => (open ? { matches, currentIndex } : null),
    [currentIndex, matches, open]
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-region="file-viewer" data-rain="none">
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
          <FileIcon className="size-3.5 shrink-0 text-muted-foreground" />
          <Text
            as="span"
            variant="caption"
            font="mono"
            className="min-w-0 flex-1 truncate"
            title={path}
          >
            {path}
          </Text>
          {data && (
            <Text
              as="span"
              variant="micro"
              tone="muted"
              className={cn('shrink-0', previewKind && 'max-md:hidden')}
            >
              {formatBytes(data.size)}
            </Text>
          )}
          {previewKind && (
            <Tabs value={view} onValueChange={changeView}>
              <TabsList aria-label="File view" className="max-md:h-11! max-md:p-0!">
                <TabsTrigger
                  value="preview"
                  title="Preview"
                  icon={<EyeIcon className="size-3.5 max-md:size-5" />}
                  className="max-md:w-10"
                >
                  <span className="max-md:sr-only">Preview</span>
                </TabsTrigger>
                <TabsTrigger
                  value="source"
                  title="Source"
                  icon={<CodeIcon className="size-3.5 max-md:size-5" />}
                  className="max-md:w-10"
                >
                  <span className="max-md:sr-only">Source</span>
                </TabsTrigger>
              </TabsList>
            </Tabs>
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
          {showSource && (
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
          {actions}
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
      </div>

      {notice ? (
        <Centered>{notice}</Centered>
      ) : file.isPending ? (
        <Centered>
          <SpinnerIcon className="mr-2 size-4 animate-spin" /> Loading file…
        </Centered>
      ) : file.isError ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <WarningCircleIcon className="size-5 text-muted-foreground" />
          <div>
            <Text as="p" weight="medium">
              Could not open this file
            </Text>
            <Text as="p" variant="caption" tone="muted" className="mt-1 max-w-sm">
              {errorMessage(file.error)}
            </Text>
          </div>
          <Button variant="outline" size="sm" onClick={() => void file.refetch()}>
            Retry
          </Button>
        </div>
      ) : image ? (
        <ImagePreview key={image} src={image} path={path} />
      ) : data?.binary ? (
        <Centered>
          <div className="max-w-sm space-y-1 text-center">
            <Text as="p" weight="medium">
              Binary file
            </Text>
            <Text as="p" variant="caption" tone="muted">
              {binaryNotice} This file is {formatBytes(data.size)}.
            </Text>
          </div>
        </Centered>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          {data?.truncated && (
            <div className="shrink-0 border-b bg-muted/40 px-2 py-1">
              <Text as="p" variant="micro" tone="muted" className={cn(THREAD_COLUMN, 'px-1')}>
                Showing the first {formatBytes(data.content.length)} of {formatBytes(data.size)}.
              </Text>
            </div>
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
            {preview === 'markdown' ? (
              <div className="min-h-0 flex-1 overflow-y-auto py-3">
                <div className={cn(THREAD_COLUMN, 'px-4')}>
                  <Markdown>{content ?? ''}</Markdown>
                </div>
              </div>
            ) : preview === 'svg' ? (
              <SvgPreview key={content} path={path} content={content ?? ''} />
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
                  lines={lines}
                  onLinesChange={setLines}
                  className={THREAD_COLUMN}
                />
              </Suspense>
            )}
            {showSource && lines.length > 0 && (
              <FileSelectionBar
                ranges={lines}
                onQuote={() => onSend(fileQuoteText(messagePath ?? path, content, lines))}
                onReference={() => onSend(fileReferenceText(messagePath ?? path, lines))}
                onClear={clearLines}
              />
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function Centered({ children }: { children: ReactNode }) {
  return (
    <Text
      as="div"
      variant="body"
      tone="muted"
      className="flex flex-1 items-center justify-center p-6"
    >
      {children}
    </Text>
  )
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
