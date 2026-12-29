import { useMemo, useState } from 'react'
import type { ClaraVcsFileStatus } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import { Input } from '@clara/ui/components/input'
import { Skeleton } from '@clara/ui/components/skeleton'
import { cn } from '@clara/ui/lib/utils'
import {
  CaretDownIcon,
  CaretRightIcon,
  FileIcon,
  FolderIcon,
  FolderOpenIcon,
  MagnifyingGlassIcon,
} from '@phosphor-icons/react'
import { INDENT, ROW, ROW_PADDING, SELECTED, iconStyle } from '@/components/layout/file-tree-layout'
import { StatusLetter, TreeGuide } from '@/components/layout/file-tree-parts'
import { Churn } from '@/components/layout/git-panel-parts'
import { changeTree, filterChanges, mayBeCut, type ChangeFolder } from '@/features/git/change-tree'
import { FILE_STATUS_COLOR } from '@/features/git/file-status'
import { changesBaseRef, useGitChanges, useVcsSummary } from '@/features/git/use-git'
import { errorMessage } from '@/lib/errors'

/** The files that differ from the base branch, as folders or one flat list. */
export function ChangesTree({
  directory,
  selected,
  flat,
  onOpen,
}: {
  directory: string
  selected?: string
  flat: boolean
  onOpen: (path: string) => void
}) {
  const [query, setQuery] = useState('')
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set())
  const summary = useVcsSummary(directory)
  const changes = useGitChanges(
    directory,
    summary.data ? changesBaseRef(summary.data) : undefined,
    undefined,
    { enabled: Boolean(summary.data) }
  )
  const files = useMemo(() => filterChanges(changes.data ?? [], query), [changes.data, query])
  const root = useMemo(() => changeTree(files), [files])
  const error = summary.error ?? changes.error

  const toggle = (path: string) =>
    setCollapsed((current) => {
      const next = new Set(current)
      if (!next.delete(path)) next.add(path)
      return next
    })

  if (!changes.data) {
    if (!error) {
      return (
        <div className="space-y-1.5 py-1">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      )
    }
    return (
      <div className="space-y-1 py-1 text-[11px] text-muted-foreground">
        <p>Could not load changes.</p>
        <p className="break-words">{errorMessage(error)}</p>
        <Button
          variant="outline"
          size="xs"
          className="max-md:h-11"
          onClick={() => void (summary.error ? summary : changes).refetch()}
        >
          Retry
        </Button>
      </div>
    )
  }

  if (changes.data.length === 0) {
    return <p className="py-2 text-[11px] text-muted-foreground">No changes.</p>
  }

  return (
    <div className="space-y-2">
      <div className="relative">
        <MagnifyingGlassIcon className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Find a changed file"
          className="h-8 pl-7 text-[11px] max-md:h-11 max-md:text-sm"
          aria-label="Find a changed file"
        />
      </div>
      {files.length === 0 ? (
        <p className="py-2 text-[11px] text-muted-foreground">
          No changed files match “{query.trim()}”.
        </p>
      ) : flat ? (
        <ul className="space-y-0.5">
          {files.map((change) => (
            <ChangeRow
              key={change.file}
              change={change}
              flat
              selected={selected === change.file}
              onOpen={onOpen}
            />
          ))}
        </ul>
      ) : (
        <FolderChildren
          folder={root}
          depth={0}
          selected={selected}
          collapsed={collapsed}
          onToggle={toggle}
          onOpen={onOpen}
        />
      )}
      {mayBeCut(changes.data) && (
        <p className="text-[11px] text-muted-foreground">
          Showing {changes.data.length} files. More may have changed.
        </p>
      )}
    </div>
  )
}

function FolderChildren({
  folder,
  depth,
  selected,
  collapsed,
  onToggle,
  onOpen,
}: {
  folder: ChangeFolder
  depth: number
  selected?: string
  collapsed: ReadonlySet<string>
  onToggle: (path: string) => void
  onOpen: (path: string) => void
}) {
  return (
    <ul className="relative">
      <TreeGuide depth={depth} />
      {folder.folders.map((child) => {
        const expanded = !collapsed.has(child.path)
        const Caret = expanded ? CaretDownIcon : CaretRightIcon
        const Folder = expanded ? FolderOpenIcon : FolderIcon
        return (
          <li key={child.path}>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onToggle(child.path)}
              className={ROW}
              style={{ paddingLeft: ROW_PADDING + depth * INDENT }}
              aria-expanded={expanded}
              title={child.path}
            >
              <Caret className="size-3 shrink-0 text-muted-foreground" />
              <Folder className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate">{child.name}</span>
            </Button>
            {expanded && (
              <FolderChildren
                folder={child}
                depth={depth + 1}
                selected={selected}
                collapsed={collapsed}
                onToggle={onToggle}
                onOpen={onOpen}
              />
            )}
          </li>
        )
      })}
      {folder.files.map((change) => (
        <ChangeRow
          key={change.file}
          change={change}
          depth={depth}
          selected={selected === change.file}
          onOpen={onOpen}
        />
      ))}
    </ul>
  )
}

function ChangeRow({
  change,
  depth = 0,
  flat = false,
  selected,
  onOpen,
}: {
  change: ClaraVcsFileStatus
  depth?: number
  /** Name the folder under the file, since no tree shows it. */
  flat?: boolean
  selected: boolean
  onOpen: (path: string) => void
}) {
  const { file, status, additions, deletions } = change
  const slash = file.lastIndexOf('/')
  return (
    <li>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => onOpen(file)}
        className={cn(ROW, flat && 'pl-1.5', selected && SELECTED)}
        style={flat ? undefined : iconStyle(depth)}
        aria-current={selected || undefined}
        title={file}
      >
        <FileIcon className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1">
          <span className={cn('block truncate', FILE_STATUS_COLOR[status])}>
            {file.slice(slash + 1)}
          </span>
          {flat && slash > 0 && (
            <span className="block truncate font-mono text-[10px] font-normal text-muted-foreground">
              {file.slice(0, slash)}
            </span>
          )}
        </span>
        <Churn additions={additions} deletions={deletions} />
        <StatusLetter status={status} />
      </Button>
    </li>
  )
}
