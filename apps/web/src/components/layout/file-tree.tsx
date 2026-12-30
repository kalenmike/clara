import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import type { ClaraFileEntry } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import { Input } from '@clara/ui/components/input'
import { Skeleton } from '@clara/ui/components/skeleton'
import { cn } from '@clara/ui/lib/utils'
import { List, ListItem, Text } from '@clara/ui/components/typography'
import { ROW, SELECTED, iconStyle, indentStyle } from '@/components/layout/file-tree-layout'
import { StatusLetter, TreeGuide } from '@/components/layout/file-tree-parts'
import { relativeFilePath, useFileFind, useFileList } from '@/features/files/use-files'
import {
  FILE_STATUS_COLOR,
  isHiddenPath,
  treeStatuses,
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
          className="h-8 pl-7 max-md:h-11"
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
      <Text
        as="div"
        variant="caption"
        tone="muted"
        className="flex items-start gap-1.5 py-1"
        style={iconStyle(depth)}
      >
        <WarningCircleIcon className="mt-0.5 size-3.5 shrink-0" />
        <div className="min-w-0">
          <Text as="p" variant="inherit">
            Could not read this directory.
          </Text>
          <Button
            type="button"
            variant="link"
            size="sm"
            className="h-auto p-0 underline"
            onClick={() => void query.refetch()}
          >
            Retry
          </Button>
        </div>
      </Text>
    )
  }

  const all = query.data?.entries ?? []
  const entries = showHidden ? all : all.filter((entry) => !entry.name.startsWith('.'))
  if (entries.length === 0) {
    return (
      <Text variant="caption" tone="muted" className="py-1" style={iconStyle(depth)}>
        {all.length > 0 ? 'Only hidden files' : 'Empty directory'}
      </Text>
    )
  }

  return (
    <List plain className="relative">
      <TreeGuide depth={depth} />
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
        <ListItem className="pt-1" style={iconStyle(depth)}>
          <Text as="span" variant="caption" tone="muted">
            Showing the first 500 entries.
          </Text>
        </ListItem>
      )}
    </List>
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
      <ListItem>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setExpanded((value) => !value)}
          className={ROW}
          style={indentStyle(depth)}
          data-navigation-disclosure=""
          data-navigation-item=""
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
        </Button>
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
      </ListItem>
    )
  }

  const status = statuses.files.get(entry.path)
  return (
    <ListItem>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => onOpen(entry.path)}
        data-navigation-item=""
        className={cn(ROW, selected === entry.path && SELECTED)}
        style={iconStyle(depth)}
        aria-current={selected === entry.path || undefined}
        title={entry.path}
      >
        <FileIcon className="size-3.5 shrink-0 text-muted-foreground" />
        <span className={cn('truncate', status && FILE_STATUS_COLOR[status])}>{entry.name}</span>
        {status && <StatusLetter status={status} />}
      </Button>
    </ListItem>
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
      <Text as="div" variant="caption" tone="muted" className="flex items-center gap-1.5 py-2">
        <SpinnerIcon className="size-3.5 animate-spin" /> Searching…
      </Text>
    )
  }

  if (error) {
    return (
      <Text as="div" variant="caption" tone="muted" className="space-y-1 py-1">
        <Text as="p" variant="inherit">
          Could not search this location.
        </Text>
        <Button
          type="button"
          variant="link"
          size="sm"
          className="h-auto p-0 underline"
          onClick={onRetry}
        >
          Retry
        </Button>
      </Text>
    )
  }

  const paths = results.flatMap((file) => relativeFilePath(directory, file.path) || [])
  const shown = showHidden ? paths : paths.filter((path) => !isHiddenPath(path))

  if (shown.length === 0) {
    return (
      <Text variant="caption" tone="muted" className="py-2">
        {fetching
          ? 'Searching…'
          : paths.length > 0
            ? `Only hidden files match “${query}”.`
            : `No files match “${query}”.`}
      </Text>
    )
  }

  return (
    <List plain className="space-y-0.5">
      {shown.map((path) => {
        const status = files.get(path)
        const slash = path.lastIndexOf('/')
        const name = slash >= 0 ? path.slice(slash + 1) : path
        const parent = slash >= 0 ? path.slice(0, slash) : ''
        return (
          <ListItem key={path}>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onOpen(path)}
              data-navigation-item=""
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
                  <Text
                    as="span"
                    variant="micro"
                    font="mono"
                    tone="muted"
                    className="block truncate"
                  >
                    {parent}
                  </Text>
                )}
              </span>
              {status && <StatusLetter status={status} />}
            </Button>
          </ListItem>
        )
      })}
    </List>
  )
}
