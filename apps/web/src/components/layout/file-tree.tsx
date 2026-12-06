import { useDeferredValue, useEffect, useState } from 'react'
import type { ClaraFileEntry } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import { Input } from '@clara/ui/components/input'
import { Skeleton } from '@clara/ui/components/skeleton'
import { cn } from '@clara/ui/lib/utils'
import { queryKeys } from '@clara/sdk'
import { useQueryClient } from '@tanstack/react-query'
import { relativeFilePath, useFileFind, useFileList } from '@/features/files/use-files'
import {
  WarningCircleIcon,
  CaretDownIcon,
  CaretRightIcon,
  FileIcon,
  FolderIcon,
  FolderOpenIcon,
  SpinnerIcon,
  ArrowsClockwiseIcon,
  MagnifyingGlassIcon,
} from '@phosphor-icons/react'

/**
 * Lazy project location tree. Every expanded directory is its own query, so a large
 * repository never loads more than the branches the person opened.
 */
export function FileTree({
  directory,
  selected,
  onOpen,
}: {
  directory: string
  selected?: string
  onOpen: (path: string) => void
}) {
  const [query, setQuery] = useState('')
  const deferred = useDeferredValue(query)
  const searching = deferred.trim().length > 0
  const search = useFileFind(directory, deferred)
  const results = search.data ?? []
  const queryClient = useQueryClient()

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.files })
    void queryClient.invalidateQueries({ queryKey: ['file-find'] })
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1">
        <div className="relative min-w-0 flex-1">
          <MagnifyingGlassIcon className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Find a file"
            className="h-8 pl-7 text-[11px] max-md:h-11 max-md:text-sm"
            aria-label="Find a file"
          />
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          className="size-8 shrink-0 max-md:size-11"
          onClick={refresh}
          title="Refresh files"
        >
          <ArrowsClockwiseIcon className="size-3.5 max-md:size-5" />
          <span className="sr-only">Refresh files</span>
        </Button>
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
          onOpen={onOpen}
          onRetry={() => void search.refetch()}
        />
      ) : (
        <DirectoryChildren
          directory={directory}
          path=""
          depth={0}
          selected={selected}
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
  onOpen,
}: {
  directory: string
  path: string
  depth: number
  selected?: string
  onOpen: (path: string) => void
}) {
  const query = useFileList(directory, path)

  if (query.isPending) {
    return (
      <div className="space-y-1.5 py-1" style={{ paddingLeft: 8 + depth * 12 }}>
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-4 w-1/2" />
      </div>
    )
  }

  if (query.isError) {
    return (
      <div
        className="flex items-start gap-1.5 py-1 text-[10px] text-muted-foreground"
        style={{ paddingLeft: 8 + depth * 12 }}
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

  const entries = query.data?.entries ?? []
  if (entries.length === 0) {
    return (
      <p className="py-1 text-[10px] text-muted-foreground" style={{ paddingLeft: 8 + depth * 12 }}>
        Empty directory
      </p>
    )
  }

  return (
    <ul>
      {entries.map((entry) => (
        <TreeEntryRow
          key={entry.path}
          directory={directory}
          entry={entry}
          depth={depth}
          selected={selected}
          onOpen={onOpen}
        />
      ))}
      {query.data?.truncated && (
        <li
          className="pt-1 text-[10px] text-muted-foreground"
          style={{ paddingLeft: 8 + depth * 12 }}
        >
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
  onOpen,
}: {
  directory: string
  entry: ClaraFileEntry
  depth: number
  selected?: string
  onOpen: (path: string) => void
}) {
  const containsSelected = selected?.startsWith(`${entry.path}/`) ?? false
  const [expanded, setExpanded] = useState(containsSelected)

  useEffect(() => {
    if (containsSelected) setExpanded(true)
  }, [containsSelected])

  if (entry.type === 'directory') {
    return (
      <li>
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          className="flex w-full items-center gap-1.5 rounded px-1 py-0.5 text-left font-mono text-[11px] hover:bg-muted/60 max-md:py-2 max-md:text-sm"
          style={{ paddingLeft: 4 + depth * 12 }}
          aria-expanded={expanded}
        >
          {expanded ? (
            <CaretDownIcon className="size-3 shrink-0 text-muted-foreground" />
          ) : (
            <CaretRightIcon className="size-3 shrink-0 text-muted-foreground" />
          )}
          {expanded ? (
            <FolderOpenIcon className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
          ) : (
            <FolderIcon className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
          )}
          <span className="truncate">{entry.name}</span>
        </button>
        {expanded && (
          <DirectoryChildren
            directory={directory}
            path={entry.path}
            depth={depth + 1}
            selected={selected}
            onOpen={onOpen}
          />
        )}
      </li>
    )
  }

  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(entry.path)}
        className={cn(
          'flex w-full items-center gap-1.5 rounded px-1 py-0.5 text-left font-mono text-[11px] hover:bg-muted/60 max-md:py-2 max-md:text-sm',
          selected === entry.path && 'bg-muted text-foreground'
        )}
        style={{ paddingLeft: 4 + depth * 12 }}
        title={entry.path}
      >
        <FileIcon className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="truncate">{entry.name}</span>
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
  onOpen: (path: string) => void
  onRetry: () => void
}) {
  if (pending) {
    return (
      <div className="flex items-center gap-1.5 py-2 text-[10px] text-muted-foreground">
        <SpinnerIcon className="size-3.5 animate-spin" /> Searching…
      </div>
    )
  }

  if (error) {
    return (
      <div className="space-y-1 py-1 text-[10px] text-muted-foreground">
        <p>Could not search this location.</p>
        <button className="underline" onClick={onRetry}>
          Retry
        </button>
      </div>
    )
  }

  if (results.length === 0) {
    return (
      <p className="py-2 text-[10px] text-muted-foreground">
        {fetching ? 'Searching…' : `No files match “${query}”.`}
      </p>
    )
  }

  return (
    <ul className="space-y-0.5">
      {results.map((file) => {
        const path = relativeFilePath(directory, file.path)
        if (!path) return null
        const slash = path.lastIndexOf('/')
        const name = slash >= 0 ? path.slice(slash + 1) : path
        const parent = slash >= 0 ? path.slice(0, slash) : ''
        return (
          <li key={path}>
            <button
              type="button"
              onClick={() => onOpen(path)}
              className={cn(
                'flex w-full items-center gap-1.5 rounded px-1 py-0.5 text-left hover:bg-muted/60 max-md:py-2',
                selected === path && 'bg-muted'
              )}
              title={path}
            >
              <FileIcon className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-mono text-[11px] max-md:text-sm">{name}</span>
                {parent && (
                  <span className="block truncate font-mono text-[9px] text-muted-foreground">
                    {parent}
                  </span>
                )}
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}
