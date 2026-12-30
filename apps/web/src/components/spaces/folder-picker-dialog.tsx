import { useEffect, useState } from 'react'
import { Button } from '@clara/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import { Text } from '@clara/ui/components/typography'
import { ArrowLeftIcon, FolderOpenIcon } from '@phosphor-icons/react'
import { DirectoryContents, DirectoryToolbar } from '@/components/spaces/folder-picker-parts'
import { NewFolderForm } from '@/components/spaces/new-folder-form'
import {
  resolveTypedDirectoryPath,
  shouldFallbackFromInitialDirectory,
  trimDirectoryPickerPath,
} from '@/features/spaces/directory-picker'
import { useDirectoryList } from '@/features/spaces/use-directories'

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
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <FolderPickerPanel
          harnessID={harnessID}
          harnessLabel={harnessLabel}
          initialPath={initialPath}
          canCreate={canCreate}
          onSelect={(path) => {
            onSelect(path)
            onOpenChange(false)
          }}
          onBack={() => onOpenChange(false)}
          backLabel="Cancel"
        />
      </DialogContent>
    </Dialog>
  )
}

/**
 * The folder browser as dialog content. Host dialogs swap this in place of
 * their form so Browse never stacks a modal on another modal.
 */
export function FolderPickerPanel({
  harnessID,
  harnessLabel,
  initialPath,
  canCreate,
  onSelect,
  onBack,
  backLabel = 'Back',
}: {
  harnessID: string | undefined
  harnessLabel?: string
  initialPath?: string
  canCreate: boolean
  onSelect: (path: string) => void
  onBack: () => void
  backLabel?: 'Back' | 'Cancel'
}) {
  const requestedInitialPath = trimDirectoryPickerPath(initialPath)
  const [path, setPath] = useState<string | undefined>(requestedInitialPath)
  const [fellBack, setFellBack] = useState(false)
  const [showHidden, setShowHidden] = useState(false)
  const list = useDirectoryList(harnessID, path, true)
  const currentPath = list.data?.path ?? path
  const [draft, setDraft] = useState(currentPath ?? '')
  const [draftDirty, setDraftDirty] = useState(false)

  useEffect(() => {
    if (
      !shouldFallbackFromInitialDirectory({
        open: true,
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
  }, [path, requestedInitialPath, list.isError, fellBack])

  useEffect(() => {
    if (draftDirty) return
    setDraft(currentPath ?? '')
  }, [currentPath, draftDirty])

  const navigate = (next: string | undefined) => {
    setDraftDirty(false)
    setPath(next)
  }

  const changeDraft = (value: string) => {
    setDraft(value)
    setDraftDirty(value.trim() !== (currentPath ?? ''))
  }

  const openTypedPath = () => {
    const next = resolveTypedDirectoryPath(draft, {
      currentPath: list.data?.path ?? path,
      home: list.data?.home,
    })
    setDraftDirty(false)
    setPath(next)
  }

  const useCurrentFolder = () => {
    if (!list.data) return
    onSelect(list.data.path)
  }

  return (
    <>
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
        <DirectoryToolbar
          data={list.data}
          requestedPath={path}
          draft={draft}
          showHidden={showHidden}
          onDraftChange={changeDraft}
          onSubmitPath={openTypedPath}
          onNavigate={navigate}
          onToggleHidden={() => setShowHidden((shown) => !shown)}
        />
        {draftDirty && (
          <Text variant="caption" tone="muted">
            Press Enter to open this path.
          </Text>
        )}
        <DirectoryContents
          list={list}
          showHidden={showHidden}
          onNavigate={navigate}
          onShowHidden={() => setShowHidden(true)}
        />
        {canCreate && (
          <NewFolderForm
            harnessID={harnessID}
            parent={list.data?.path}
            onCreated={(createdPath) => navigate(createdPath)}
          />
        )}
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onBack}>
          {backLabel === 'Back' && <ArrowLeftIcon className="size-3.5" />}
          {backLabel}
        </Button>
        <Button type="button" onClick={useCurrentFolder} disabled={!list.data || draftDirty}>
          Use this folder
        </Button>
      </DialogFooter>
    </>
  )
}
