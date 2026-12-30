import type { ClaraDirectoryListOutput } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import { Input } from '@clara/ui/components/input'
import { Skeleton } from '@clara/ui/components/skeleton'
import { List, ListItem, Text } from '@clara/ui/components/typography'
import {
  ArrowRightIcon,
  ArrowUpIcon,
  EyeIcon,
  EyeSlashIcon,
  FolderIcon,
  HouseIcon,
  WarningCircleIcon,
} from '@phosphor-icons/react'
import { filterVisibleDirectoryEntries } from '@/features/spaces/directory-picker'
import { useDirectoryList } from '@/features/spaces/use-directories'

export function DirectoryToolbar({
  data,
  requestedPath,
  draft,
  showHidden,
  onDraftChange,
  onSubmitPath,
  onNavigate,
  onToggleHidden,
}: {
  data: ClaraDirectoryListOutput | undefined
  requestedPath: string | undefined
  draft: string
  showHidden: boolean
  onDraftChange: (value: string) => void
  onSubmitPath: () => void
  onNavigate: (path: string | undefined) => void
  onToggleHidden: () => void
}) {
  const currentPath = data?.path ?? requestedPath
  return (
    <div className="flex min-w-0 items-center gap-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => onNavigate(undefined)}
        disabled={requestedPath === undefined}
        title="Go to home folder"
      >
        <HouseIcon className="size-3.5" /> Home
      </Button>
      {data?.parent !== undefined && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onNavigate(data.parent)}
          title={data.parent}
        >
          <ArrowUpIcon className="size-3.5" /> Up
        </Button>
      )}
      <form
        className="flex min-w-0 flex-1 items-center gap-1.5"
        onSubmit={(event) => {
          event.preventDefault()
          onSubmitPath()
        }}
      >
        <Input
          value={draft}
          placeholder="Home folder"
          aria-label="Current folder"
          title={currentPath}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => onDraftChange(event.target.value)}
          className="h-7 min-w-0 flex-1 font-mono"
        />
        <Button
          type="submit"
          variant="outline"
          size="icon-sm"
          aria-label="Go to folder"
          title="Go to folder"
        >
          <ArrowRightIcon className="size-3.5" />
        </Button>
      </form>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="shrink-0 text-muted-foreground"
        onClick={onToggleHidden}
        aria-pressed={showHidden}
        aria-label={showHidden ? 'Hide hidden folders' : 'Show hidden folders'}
        title={showHidden ? 'Hide hidden folders' : 'Show hidden folders'}
      >
        {showHidden ? <EyeIcon className="size-3.5" /> : <EyeSlashIcon className="size-3.5" />}
      </Button>
    </div>
  )
}

export function DirectoryContents({
  list,
  showHidden,
  onNavigate,
  onShowHidden,
}: {
  list: ReturnType<typeof useDirectoryList>
  showHidden: boolean
  onNavigate: (path: string) => void
  onShowHidden: () => void
}) {
  if (list.isPending) {
    return (
      <div className="space-y-1.5 rounded-popover border p-2">
        <span className="sr-only">Loading folders…</span>
        <Skeleton className="h-6 w-3/4" />
        <Skeleton className="h-6 w-1/2" />
        <Skeleton className="h-6 w-2/3" />
      </div>
    )
  }

  if (list.isError) {
    const message = list.error instanceof Error ? list.error.message : undefined
    return (
      <Text
        as="div"
        role="alert"
        variant="caption"
        className="rounded-popover border border-destructive/30 bg-destructive/5 p-3"
      >
        <Text as="div" tone="destructive" className="flex items-start gap-2">
          <WarningCircleIcon className="mt-0.5 size-4 shrink-0" />
          <div className="min-w-0 space-y-1.5">
            <Text as="p" variant="inherit">
              Could not list this folder.
            </Text>
            {message && (
              <Text as="p" variant="inherit" tone="muted" className="break-words">
                {message}
              </Text>
            )}
            <Button type="button" variant="outline" size="sm" onClick={() => void list.refetch()}>
              Retry
            </Button>
          </div>
        </Text>
      </Text>
    )
  }

  const data = list.data
  if (!data) return null

  if (data.data.length === 0) {
    return (
      <Text variant="caption" tone="muted" className="rounded-popover border p-4 text-center">
        No folders in this directory.
      </Text>
    )
  }

  const entries = filterVisibleDirectoryEntries(data.data, showHidden)
  if (entries.length === 0) {
    return (
      <div className="rounded-popover border p-4 text-center">
        <Text variant="caption" tone="muted" className="block">
          Only hidden folders in this directory.
        </Text>
        <Button type="button" variant="link" size="sm" onClick={onShowHidden}>
          Show hidden folders
        </Button>
      </div>
    )
  }

  return (
    <div className="max-h-72 overflow-y-auto rounded-popover border p-1">
      <List plain className="space-y-0.5" aria-label="Folders">
        {entries.map((entry) => (
          <ListItem key={entry.path}>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onNavigate(entry.path)}
              title={entry.path}
              className="flex h-auto w-full items-center justify-start gap-2 rounded-control px-2 py-1.5 text-left font-normal transition-colors hover:state-hover"
            >
              <FolderIcon className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
              <span className="truncate">{entry.name}</span>
            </Button>
          </ListItem>
        ))}
      </List>
      {data.truncated && (
        <Text variant="caption" tone="muted" className="px-2 py-1.5">
          Only the first {data.data.length} folders are shown.
        </Text>
      )}
    </div>
  )
}
