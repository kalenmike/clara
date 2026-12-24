import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import type { ClaraFileEntry } from '@clara/api-contract'
import { Input } from '@clara/ui/components/input'
import { Skeleton } from '@clara/ui/components/skeleton'
import { cn } from '@clara/ui/lib/utils'
import { relativeFilePath, useFileFind, useFileList } from '@/features/files/use-files'
import {
  FILE_STATUS_COLOR,
  FILE_STATUS_LABEL,
  isHiddenPath,
  treeStatuses,
  type TreeStatus,
  type TreeStatuses,
} from '@/features/git/file-status'
import { changesBaseRef, useGitChanges, useVcsSummary } from '@/features/git/use-git'
import {
  WarningCircleIcon,
  CaretDownIcon,
  CaretRightIcon,
  FileIcon,
  FolderIcon,
  FolderOpenIcon,
  SpinnerIcon,
  MagnifyingGlassIcon,
} from '@phosphor-icons/react'

const INDENT = 12
const ROW_PADDING = 4
/** The arrow and its gap, so files line up with the folders beside them. */
const ARROW_WIDTH = 18

const ROW =
  'flex w-full items-center gap-1.5 rounded-md py-1 pr-1.5 text-left text-[11px] outline-none transition-colors hover:bg-sidebar-accent/60 focus-visible:ring-1 focus-visible:ring-ring max-md:py-2 max-md:text-sm'
const SELECTED = 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'

/** Lines a file or a note up with folder icons at the same depth. */
function iconStyle(depth: number) {
  return { paddingLeft: ROW_PADDING + depth * INDENT + ARROW_WIDTH }
}

/** Marks from the same comparison as Git Changes; empty outside a repository. */
function useTreeStatuses(directory: string, showHidden: boolean): TreeStatuses {
  const summary = useVcsSummary(directory).data
  const changes = useGitChanges(
    directory,
    summary ? changesBaseRef(summary) : undefined,
    undefined,
    { enabled: Boolean(summary) }
  ).data
  return useMemo(() => treeStatuses(changes ?? [], showHidden), [changes, showHidden])
}

function StatusLetter({ status }: { status: TreeStatus }) {
  return (
    <span
      className={cn('ml-auto shrink-0 font-mono text-[10px]', FILE_STATUS_COLOR[status])}
      title={status === 'added' ? 'Added' : 'Modified'}
    >
      <span aria-hidden>{FILE_STATUS_LABEL[status]}</span>
      <span className="sr-only">{status === 'added' ? 'Added' : 'Modified'}</span>
    </span>
  )
}

/**
 * Lazy project location tree. Every expanded directory is its own query, so a large
 * repository never loads more than the branches the person opened.
 */
export function FileTree({
  directory,
  selected,
  showHidden,
  onOpen,
}: {
  directory: string
  selected?: string
  showHidden: boolean
  onOpen: (path: string) => void
}) {
  const [query, setQuery] = useState('')
  const deferred = useDeferredValue(query)
  const searching = deferred.trim().length > 0
  const search = useFileFind(directory, deferred)
  const results = search.data ?? []
  const statuses = useTreeStatuses(directory, showHidden)

  return (
    <div className="space-y-2">
      <div className="relative">
        <MagnifyingGlassIcon className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Find a file"
          className="h-8 pl-7 text-[11px] max-md:h-11 max-md:text-sm"
          aria-label="Find a file"
        />
      </div>

      {searching ? (
        <SearchResults
          directory={directory}
          query={deferred}
          results={results}
          pending={search.isPending}
          fetching={search.isFetching}
          error={search.isError}
          selected={selected}
          showHidden={showHidden}
          files={statuses.files}
          onOpen={onOpen}
          onRetry={() => void search.refetch()}
        />
      ) : (
        <DirectoryChildren
          directory={directory}
          path=""
          depth={0}
          selected={selected}
          showHidden={showHidden}
          statuses={statuses}
          onOpen={onOpen}
        />
      )}
    </div>
  )
}

function DirectoryChildren({
  directory,
  path,
  depth,
  selected,
  showHidden,
  statuses,
  onOpen,
}: {
  directory: string
  path: string
  depth: number
  selected?: string
  showHidden: boolean
  statuses: TreeStatuses
  onOpen: (path: string) => void
}) {
  const query = useFileList(directory, path)

  if (query.isPending) {
    return (
      <div className="space-y-1.5 py-1" style={iconStyle(depth)}>
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-4 w-1/2" />
      </div>
    )
  }

  if (query.isError) {
    return (
      <div
        className="flex items-start gap-1.5 py-1 text-[11px] text-muted-foreground"
        style={iconStyle(depth)}
      >
        <WarningCircleIcon className="mt-0.5 size-3.5 shrink-0" />
        <div className="min-w-0">
          <p>Could not read this directory.</p>
          <button className="underline" onClick={() => void query.refetch()}>
            Retry
          </button>
        </div>
      </div>
    )
  }

  const all = query.data?.entries ?? []
  const entries = showHidden ? all : all.filter((entry) => !entry.name.startsWith('.'))
  if (entries.length === 0) {
    return (
      <p className="py-1 text-[11px] text-muted-foreground" style={iconStyle(depth)}>
        {all.length > 0 ? 'Only hidden files' : 'Empty directory'}
      </p>
    )
  }

  return (
    <ul className="relative">
      {/* A guide under the parent folder's arrow, above row highlights. */}
      {depth > 0 && (
        <li
          role="presentation"
          className="pointer-events-none absolute inset-y-0 z-10 w-px bg-border"
          style={{ left: ROW_PADDING + (depth - 1) * INDENT + 6 }}
        />
      )}
      {entries.map((entry) => (
        <TreeEntryRow
          key={entry.path}
          directory={directory}
          entry={entry}
          depth={depth}
          selected={selected}
          showHidden={showHidden}
          statuses={statuses}
          onOpen={onOpen}
        />
      ))}
      {query.data?.truncated && (
        <li className="pt-1 text-[11px] text-muted-foreground" style={iconStyle(depth)}>
          Showing the first 500 entries.
        </li>
      )}
    </ul>
  )
}

function TreeEntryRow({
  directory,
  entry,
  depth,
  selected,
  showHidden,
  statuses,
  onOpen,
}: {
  directory: string
  entry: ClaraFileEntry
  depth: number
  selected?: string
  showHidden: boolean
  statuses: TreeStatuses
  onOpen: (path: string) => void
}) {
  const containsSelected = selected?.startsWith(`${entry.path}/`) ?? false
  const [expanded, setExpanded] = useState(containsSelected)

  useEffect(() => {
    if (containsSelected) setExpanded(true)
  }, [containsSelected])

  if (entry.type === 'directory') {
    const changed = statuses.folders.get(entry.path)
    return (
      <li>
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          className={ROW}
          style={{ paddingLeft: ROW_PADDING + depth * INDENT }}
          aria-expanded={expanded}
        >
          {expanded ? (
            <CaretDownIcon className="size-3 shrink-0 text-muted-foreground" />
          ) : (
            <CaretRightIcon className="size-3 shrink-0 text-muted-foreground" />
          )}
          {expanded ? (
            <FolderOpenIcon className="size-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <FolderIcon className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          <span className={cn('truncate', changed && FILE_STATUS_COLOR[changed])}>
            {entry.name}
          </span>
          {changed && (
            <span
              className={cn('mr-px ml-auto flex shrink-0', FILE_STATUS_COLOR[changed])}
              title="Contains changes"
            >
              <span aria-hidden className="size-1.5 rounded-full bg-current" />
              <span className="sr-only">Contains changes</span>
            </span>
          )}
        </button>
        {expanded && (
          <DirectoryChildren
            directory={directory}
            path={entry.path}
            depth={depth + 1}
            selected={selected}
            showHidden={showHidden}
            statuses={statuses}
            onOpen={onOpen}
          />
        )}
      </li>
    )
  }

  const status = statuses.files.get(entry.path)
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(entry.path)}
        className={cn(ROW, selected === entry.path && SELECTED)}
        style={iconStyle(depth)}
        aria-current={selected === entry.path || undefined}
        title={entry.path}
      >
        <FileIcon className="size-3.5 shrink-0 text-muted-foreground" />
        <span className={cn('truncate', status && FILE_STATUS_COLOR[status])}>{entry.name}</span>
        {status && <StatusLetter status={status} />}
      </button>
    </li>
  )
}

function SearchResults({
  directory,
  query,
  results,
  pending,
  fetching,
  error,
  selected,
  showHidden,
  files,
  onOpen,
  onRetry,
}: {
  directory: string
  query: string
  results: { path: string; type: 'file' | 'directory' }[]
  pending: boolean
  fetching: boolean
  error: boolean
  selected?: string
  showHidden: boolean
  files: TreeStatuses['files']
  onOpen: (path: string) => void
  onRetry: () => void
}) {
  if (pending) {
    return (
      <div className="flex items-center gap-1.5 py-2 text-[11px] text-muted-foreground">
        <SpinnerIcon className="size-3.5 animate-spin" /> Searching…
      </div>
    )
  }

  if (error) {
    return (
      <div className="space-y-1 py-1 text-[11px] text-muted-foreground">
        <p>Could not search this location.</p>
        <button className="underline" onClick={onRetry}>
          Retry
        </button>
      </div>
    )
  }

  const paths = results.flatMap((file) => relativeFilePath(directory, file.path) || [])
  const shown = showHidden ? paths : paths.filter((path) => !isHiddenPath(path))

  if (shown.length === 0) {
    return (
      <p className="py-2 text-[11px] text-muted-foreground">
        {fetching
          ? 'Searching…'
          : paths.length > 0
            ? `Only hidden files match “${query}”.`
            : `No files match “${query}”.`}
      </p>
    )
  }

  return (
    <ul className="space-y-0.5">
      {shown.map((path) => {
        const status = files.get(path)
        const slash = path.lastIndexOf('/')
        const name = slash >= 0 ? path.slice(slash + 1) : path
        const parent = slash >= 0 ? path.slice(0, slash) : ''
        return (
          <li key={path}>
            <button
              type="button"
              onClick={() => onOpen(path)}
              className={cn(ROW, 'pl-1.5', selected === path && SELECTED)}
              aria-current={selected === path || undefined}
              title={path}
            >
              <FileIcon className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <span className={cn('block truncate', status && FILE_STATUS_COLOR[status])}>
                  {name}
                </span>
                {parent && (
                  <span className="block truncate font-mono text-[10px] font-normal text-muted-foreground">
                    {parent}
                  </span>
                )}
              </span>
              {status && <StatusLetter status={status} />}
            </button>
          </li>
        )
      })}
    </ul>
  )
}
