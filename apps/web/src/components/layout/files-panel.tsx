import { useCallback, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { queryKeys } from '@clara/sdk'
import { Button } from '@clara/ui/components/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import { cn } from '@clara/ui/lib/utils'
import {
  ArrowsClockwiseIcon,
  CaretRightIcon,
  EyeIcon,
  EyeSlashIcon,
  GitDiffIcon,
  ListIcon,
  TreeStructureIcon,
} from '@phosphor-icons/react'
import { ChangesTree } from '@/components/layout/changes-tree'
import { FileTree } from '@/components/layout/file-tree'
import { GitPanelMessage } from '@/components/layout/git-panel-parts'
import { useVcsSummary } from '@/features/git/use-git'
import { usePersistentAccordion } from '@/hooks/use-persistent-accordion'
import { useSectionOpenRequest } from '@/hooks/use-section-open-request'
import {
  readFilesChangesFlat,
  readFilesChangesView,
  readShowHiddenFiles,
  saveFilesChangesFlat,
  saveFilesChangesView,
  saveShowHiddenFiles,
} from '@/lib/storage'

const ACTION = 'size-6 shrink-0 text-muted-foreground max-md:size-11'

/**
 * The Files tab's collapsible section: the lazy file tree for the thread
 * location, or only the files that differ from the base branch.
 */
export function FilesPanel({
  directory,
  selectedFile,
  openRequested,
  onOpenRequestHandled,
  onOpenFile,
}: {
  directory: string | undefined
  selectedFile?: string
  /** A shortcut asked for this section and it has not opened yet. */
  openRequested?: boolean
  onOpenRequestHandled?: () => void
  onOpenFile: (path: string, options?: { diff?: boolean }) => void
}) {
  const [open, setOpen] = usePersistentAccordion('files')
  const [showHidden, setShowHidden] = useState(readShowHiddenFiles)
  const [changesView, setChangesView] = useState(readFilesChangesView)
  const [flat, setFlat] = useState(readFilesChangesFlat)
  const queryClient = useQueryClient()
  // Null means no repository. While it loads or after it fails, the choice stands.
  const repository = useVcsSummary(directory).data
  const showChanges = changesView && repository !== null

  const openSection = useCallback(() => {
    setOpen(true)
  }, [setOpen])
  useSectionOpenRequest({
    requested: openRequested,
    open: openSection,
    onHandled: onOpenRequestHandled,
  })

  const toggleHidden = () => {
    setShowHidden(!showHidden)
    saveShowHiddenFiles(!showHidden)
  }

  const toggleChanges = () => {
    setChangesView(!changesView)
    saveFilesChangesView(!changesView)
  }

  const toggleFlat = () => {
    setFlat(!flat)
    saveFilesChangesFlat(!flat)
  }

  const refresh = () => {
    for (const queryKey of [
      queryKeys.files,
      ['file-find'],
      ['vcs', 'summary'],
      ['vcs', 'changes'],
      ['vcs', 'diff'],
    ]) {
      void queryClient.invalidateQueries({ queryKey })
    }
  }

  return (
    <section aria-label="Files" className="shrink-0 border-t">
      <Collapsible open={open} onOpenChange={setOpen}>
        <div className="flex items-center transition-colors hover:bg-sidebar-accent/60">
          <CollapsibleTrigger className="flex min-w-0 flex-1 items-center gap-1.5 px-3 py-2 text-xs font-medium">
            <CaretRightIcon
              className={cn('size-3.5 shrink-0 transition-transform', open && 'rotate-90')}
            />
            <TreeStructureIcon className="size-3.5 shrink-0 text-muted-foreground" />
            <span>Files</span>
          </CollapsibleTrigger>
          {open && directory && (
            <div className="mr-1.5 flex shrink-0 items-center">
              {showChanges ? (
                <Button
                  variant={flat ? 'secondary' : 'ghost'}
                  size="icon"
                  className={ACTION}
                  onClick={toggleFlat}
                  aria-pressed={flat}
                  aria-label="Flat list"
                  title={flat ? 'Show as tree' : 'Show as flat list'}
                >
                  <ListIcon className="size-3.5 max-md:size-5" />
                </Button>
              ) : (
                <Button
                  variant="ghost"
                  size="icon"
                  className={ACTION}
                  onClick={toggleHidden}
                  aria-pressed={showHidden}
                  aria-label="Show hidden files"
                  title={showHidden ? 'Hide hidden files' : 'Show hidden files'}
                >
                  {showHidden ? (
                    <EyeIcon className="size-3.5 max-md:size-5" />
                  ) : (
                    <EyeSlashIcon className="size-3.5 max-md:size-5" />
                  )}
                </Button>
              )}
              {(repository || showChanges) && (
                <Button
                  variant={showChanges ? 'secondary' : 'ghost'}
                  size="icon"
                  className={ACTION}
                  onClick={toggleChanges}
                  aria-pressed={showChanges}
                  aria-label="Changes only"
                  title={showChanges ? 'Show all files' : 'Show only changes'}
                >
                  <GitDiffIcon className="size-3.5 max-md:size-5" />
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon"
                className={ACTION}
                onClick={refresh}
                title="Refresh files"
              >
                <ArrowsClockwiseIcon className="size-3.5 max-md:size-5" />
                <span className="sr-only">Refresh files</span>
              </Button>
            </div>
          )}
        </div>
        <CollapsibleContent className="px-3 pt-1 pb-3">
          {directory && showChanges ? (
            <ChangesTree
              key={directory}
              directory={directory}
              selected={selectedFile}
              flat={flat}
              onOpen={(path) => onOpenFile(path, { diff: true })}
            />
          ) : directory ? (
            <FileTree
              directory={directory}
              selected={selectedFile}
              showHidden={showHidden}
              onOpen={(path) => onOpenFile(path)}
            />
          ) : (
            <GitPanelMessage
              title="No directory"
              description="This thread is not attached to a project directory."
            />
          )}
        </CollapsibleContent>
      </Collapsible>
    </section>
  )
}
