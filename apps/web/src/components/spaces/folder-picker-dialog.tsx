import { useEffect, useState } from 'react'
import type { ClaraDirectoryListOutput } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import { Skeleton } from '@clara/ui/components/skeleton'
import { List, ListItem, Text } from '@clara/ui/components/typography'
import {
  ArrowUpIcon,
  FolderIcon,
  FolderOpenIcon,
  HouseIcon,
  WarningCircleIcon,
} from '@phosphor-icons/react'
import {
  shouldFallbackFromInitialDirectory,
  trimDirectoryPickerPath,
} from '@/features/spaces/directory-picker'
import { useDirectoryList } from '@/features/spaces/use-directories'
import { NewFolderForm } from '@/components/spaces/new-folder-form'

export function FolderPickerDialog({
  harnessID,
  harnessLabel,
  open,
  onOpenChange,
  initialPath,
  canCreate,
  onSelect,
}: {
  harnessID: string | undefined
  harnessLabel?: string
  open: boolean
  onOpenChange: (open: boolean) => void
  initialPath?: string
  canCreate: boolean
  onSelect: (path: string) => void
}) {
  const requestedInitialPath = trimDirectoryPickerPath(initialPath)
  const [path, setPath] = useState<string | undefined>(requestedInitialPath)
  const [fellBack, setFellBack] = useState(false)
  const list = useDirectoryList(harnessID, path, open)

  useEffect(() => {
    if (!open) return
    setPath(requestedInitialPath)
    setFellBack(false)
  }, [open, requestedInitialPath, harnessID])

  useEffect(() => {
    if (
      !shouldFallbackFromInitialDirectory({
        open,
        currentPath: path,
        initialPath: requestedInitialPath,
        isError: list.isError,
        alreadyFellBack: fellBack,
      })
    ) {
      return
    }
    setFellBack(true)
    setPath(undefined)
  }, [open, path, requestedInitialPath, list.isError, fellBack])

  const navigate = (next: string | undefined) => setPath(next)

  const useCurrentFolder = () => {
    if (!list.data) return
    onSelect(list.data.path)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <FolderPickerContent
        harnessID={harnessID}
        harnessLabel={harnessLabel}
        path={path}
        list={list}
        canCreate={canCreate}
        onOpenChange={onOpenChange}
        onNavigate={navigate}
        onUseFolder={useCurrentFolder}
      />
    </Dialog>
  )
}

function FolderPickerContent({
  harnessID,
  harnessLabel,
  path,
  list,
  canCreate,
  onOpenChange,
  onNavigate,
  onUseFolder,
}: {
  harnessID: string | undefined
  harnessLabel?: string
  path: string | undefined
  list: ReturnType<typeof useDirectoryList>
  canCreate: boolean
  onOpenChange: (open: boolean) => void
  onNavigate: (path: string | undefined) => void
  onUseFolder: () => void
}) {
  return (
    <DialogContent className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <FolderOpenIcon className="size-4" /> Choose folder
        </DialogTitle>
        <DialogDescription>
          {harnessLabel
            ? `Browse folders on ${harnessLabel}.`
            : 'Browse folders on the selected harness.'}
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-3">
        <DirectoryPathBar data={list.data} requestedPath={path} onNavigate={onNavigate} />
        <DirectoryContents list={list} onNavigate={(next) => onNavigate(next)} />
        {canCreate && (
          <NewFolderForm
            harnessID={harnessID}
            parent={list.data?.path}
            onCreated={(createdPath) => onNavigate(createdPath)}
          />
        )}
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
          Cancel
        </Button>
        <Button type="button" onClick={onUseFolder} disabled={!list.data}>
          Use this folder
        </Button>
      </DialogFooter>
    </DialogContent>
  )
}

function DirectoryPathBar({
  data,
  requestedPath,
  onNavigate,
}: {
  data: ClaraDirectoryListOutput | undefined
  requestedPath: string | undefined
  onNavigate: (path: string | undefined) => void
}) {
  const currentPath = data?.path ?? requestedPath
  return (
    <div className="flex items-center gap-2">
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
      <div
        className="min-w-0 flex-1 rounded-control border bg-muted/40 px-2.5 py-1.5"
        title={currentPath}
      >
        <Text
          variant="caption"
          font="mono"
          className="truncate"
          aria-label="Current folder"
          aria-live="polite"
        >
          {currentPath ?? 'Home folder'}
        </Text>
      </div>
    </div>
  )
}

function DirectoryContents({
  list,
  onNavigate,
}: {
  list: ReturnType<typeof useDirectoryList>
  onNavigate: (path: string) => void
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

  return (
    <div className="max-h-72 overflow-y-auto rounded-popover border p-1">
      <List plain className="space-y-0.5" aria-label="Folders">
        {data.data.map((entry) => (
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
