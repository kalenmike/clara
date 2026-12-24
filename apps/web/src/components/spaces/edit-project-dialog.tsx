import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import type {
  ClaraHarnessConnection,
  ClaraProject,
  ClaraProjectLocation,
} from '@clara/api-contract'
import { harnessHostSummary } from '@clara/shared-types'
import { Button } from '@clara/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import { Input } from '@clara/ui/components/input'
import { Label } from '@clara/ui/components/label'
import { HarnessIcon } from '@/components/harness/harness-icon'
import { FolderPickerDialog } from '@/components/spaces/folder-picker-dialog'
import { harnessSupports } from '@/features/harness/capabilities'
import { locationDraft, locationEdit, type LocationDraft } from '@/features/projects/location-edits'
import { projectLabel } from '@/features/projects/project-locations'
import {
  directoryBrowserAvailability,
  trimDirectoryPickerPath,
} from '@/features/spaces/directory-picker'
import { useHarnesses, useUpdateLocation } from '@/features/spaces/use-spaces'
import { FolderOpenIcon, SpinnerIcon } from '@phosphor-icons/react'

/** Mounted only while open, so drafts always start from the saved locations. */
export function EditProjectDialog({
  project,
  onClose,
}: {
  project: ClaraProject
  onClose: () => void
}) {
  const harnesses = useHarnesses()
  const update = useUpdateLocation(project.spaceID)
  const [drafts, setDrafts] = useState<Record<string, LocationDraft>>({})
  const [error, setError] = useState<string | null>(null)
  const [browsing, setBrowsing] = useState<ClaraProjectLocation | null>(null)

  const draftFor = (location: ClaraProjectLocation) =>
    drafts[location.id] ?? locationDraft(location)
  const change = (location: ClaraProjectLocation, patch: Partial<LocationDraft>) =>
    setDrafts((current) => ({
      ...current,
      [location.id]: { ...(current[location.id] ?? locationDraft(location)), ...patch },
    }))
  const harnessFor = (location: ClaraProjectLocation) =>
    harnesses.data?.find((harness) => harness.harnessID === location.harnessID)

  const edits = project.locations.flatMap((location) => {
    const edit = locationEdit(location, draftFor(location))
    return edit ? [{ location, edit }] : []
  })
  const blank = project.locations.some((location) => !draftFor(location).directory.trim())

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    for (const { location, edit } of edits) {
      try {
        await update.mutateAsync({ projectID: project.id, ...edit })
      } catch (cause) {
        const reason = cause instanceof Error ? cause.message : 'Could not save the location'
        setError(`${location.harnessLabel || location.harnessKind}: ${reason}`)
        return
      }
    }
    toast.success('Project updated')
    onClose()
  }

  const browsingHarness = browsing ? harnessFor(browsing) : undefined

  return (
    <>
      <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
        <DialogContent className="sm:max-w-lg">
          <form onSubmit={(event) => void submit(event)} className="grid gap-4">
            <DialogHeader>
              <DialogTitle>Edit {projectLabel(project)}</DialogTitle>
              <DialogDescription>
                Change the label or directory for each harness. A new directory changes where Clara
                looks; it does not move files or threads.
              </DialogDescription>
            </DialogHeader>
            <div className="max-h-[60vh] space-y-3 overflow-y-auto">
              {project.locations.map((location) => (
                <LocationFields
                  key={location.id}
                  location={location}
                  harness={harnessFor(location)}
                  draft={draftFor(location)}
                  onChange={(patch) => change(location, patch)}
                  onBrowse={() => setBrowsing(location)}
                />
              ))}
            </div>
            {error && (
              <p role="alert" className="text-xs text-destructive">
                {error}
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose} disabled={update.isPending}>
                Cancel
              </Button>
              <Button type="submit" disabled={edits.length === 0 || blank || update.isPending}>
                {update.isPending && <SpinnerIcon className="size-4 animate-spin" />}
                Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {browsing && (
        <FolderPickerDialog
          harnessID={browsing.harnessID}
          harnessLabel={browsing.harnessLabel}
          open
          onOpenChange={(open) => (open ? undefined : setBrowsing(null))}
          initialPath={trimDirectoryPickerPath(draftFor(browsing).directory)}
          canCreate={harnessSupports(browsingHarness, 'directories.create')}
          onSelect={(directory) => change(browsing, { directory })}
        />
      )}
    </>
  )
}

function LocationFields({
  location,
  harness,
  draft,
  onChange,
  onBrowse,
}: {
  location: ClaraProjectLocation
  harness: ClaraHarnessConnection | undefined
  draft: LocationDraft
  onChange: (patch: Partial<LocationDraft>) => void
  onBrowse: () => void
}) {
  const host = harnessHostSummary(location.harnessHost)
  const browser = directoryBrowserAvailability(harness)
  return (
    <fieldset className="space-y-3 rounded-lg border p-3">
      <legend className="flex items-center gap-1.5 px-1 text-xs font-medium">
        <HarnessIcon kind={location.harnessKind} className="size-4" />
        {[location.harnessLabel || location.harnessKind, host].filter(Boolean).join(' · ')}
      </legend>
      <div className="space-y-1.5">
        <Label htmlFor={`location-label-${location.id}`}>Label (optional)</Label>
        <Input
          id={`location-label-${location.id}`}
          value={draft.label}
          placeholder="Main checkout"
          onChange={(event) => onChange({ label: event.target.value })}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`location-directory-${location.id}`}>Directory</Label>
        <div className="flex gap-2">
          <Input
            id={`location-directory-${location.id}`}
            className="min-w-0 flex-1"
            value={draft.directory}
            disabled={!location.online}
            onChange={(event) => onChange({ directory: event.target.value })}
          />
          <Button type="button" variant="outline" onClick={onBrowse} disabled={!browser.available}>
            <FolderOpenIcon className="size-4" /> Browse
          </Button>
        </div>
        {!location.online && (
          <p className="text-[11px] text-muted-foreground">
            This harness is offline. Its directory can change when it reconnects.
          </p>
        )}
      </div>
    </fieldset>
  )
}
