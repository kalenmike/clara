import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import type { ClaraSpace } from '@clara/api-contract'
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@clara/ui/components/select'
import { projectLabel } from '@/features/projects/project-locations'
import { harnessSupports } from '@/features/harness/capabilities'
import {
  directoryBrowserAvailability,
  trimDirectoryPickerPath,
} from '@/features/spaces/directory-picker'
import { useAddProject, useAvailableProjects, useHarnesses } from '@/features/spaces/use-spaces'
import { FolderPickerDialog } from '@/components/spaces/folder-picker-dialog'
import { FolderOpenIcon, FolderPlusIcon, SpinnerIcon, HardDrivesIcon } from '@phosphor-icons/react'

export function AddProjectDialog({
  space,
  open,
  onOpenChange,
}: {
  space: ClaraSpace
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const harnesses = useHarnesses()
  const add = useAddProject(space.id)
  const firstLocation = space.projects[0]?.locations[0]
  const [harnessID, setHarnessID] = useState<string | undefined>(firstLocation?.harnessID)
  const [directory, setDirectory] = useState('')
  const [label, setLabel] = useState('')
  const [projectID, setProjectID] = useState('new')
  const [pickerOpen, setPickerOpen] = useState(false)

  const available = useAvailableProjects(space.id, harnessID)
  const selectedHarness = harnesses.data?.find((harness) => harness.harnessID === harnessID)
  const browser = directoryBrowserAvailability(selectedHarness)
  const canCreateDirectory = harnessSupports(selectedHarness, 'directories.create')
  const initialHarnessID = useMemo(
    () =>
      firstLocation?.harnessID ??
      harnesses.data?.find((harness) => harness.online)?.harnessID ??
      harnesses.data?.[0]?.harnessID,
    [firstLocation?.harnessID, harnesses.data]
  )

  useEffect(() => {
    if (!open) {
      setPickerOpen(false)
      return
    }
    setHarnessID(initialHarnessID)
    setDirectory('')
    setLabel('')
    setProjectID('new')
    setPickerOpen(false)
  }, [initialHarnessID, open])

  const submit = () => {
    const value = directory.trim()
    if (!harnessID || !value) return
    add.mutate(
      {
        harnessID,
        directory: value,
        ...(label.trim() ? { label: label.trim() } : {}),
        ...(projectID !== 'new' ? { projectID } : {}),
      },
      {
        onSuccess: (updated) => {
          const location = updated.projects
            .flatMap((project) => project.locations)
            .find((item) => item.directory === value && item.harnessID === harnessID)
          if (location?.linked) {
            toast.success(`Linked ${value}`)
          } else {
            toast.success(`Added ${value}`, {
              description: 'The location will link when its harness is online.',
            })
          }
          onOpenChange(false)
        },
        onError: (error) => {
          toast.error(error instanceof Error ? error.message : 'Could not add the project')
        },
      }
    )
  }

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) setPickerOpen(false)
          onOpenChange(next)
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FolderPlusIcon className="size-4" /> Add project
            </DialogTitle>
            <DialogDescription>
              Add a directory on a paired harness. Matching canonical paths join the same project;
              choose an existing project to attach a different path.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Harness</Label>
              {harnesses.isLoading ? (
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <SpinnerIcon className="size-3.5 animate-spin" /> Loading harnesses…
                </div>
              ) : (
                <Select value={harnessID} onValueChange={setHarnessID}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Choose a harness" />
                  </SelectTrigger>
                  <SelectContent>
                    {(harnesses.data ?? []).map((harness) => {
                      const host = harnessHostSummary(harness.host)
                      return (
                        <SelectItem key={harness.harnessID} value={harness.harnessID}>
                          {[harness.label, host].filter(Boolean).join(' · ')}
                          {harness.online ? '' : ' · offline'}
                        </SelectItem>
                      )
                    })}
                  </SelectContent>
                </Select>
              )}
              {selectedHarness && !selectedHarness.online && (
                <p className="text-[11px] text-muted-foreground">
                  This harness is offline. The location is saved now and links when it reconnects.
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="project-directory">Directory</Label>
              <div className="flex gap-2">
                <Input
                  id="project-directory"
                  className="min-w-0 flex-1"
                  value={directory}
                  placeholder="/path/on/the/harness"
                  onChange={(event) => setDirectory(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') submit()
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setPickerOpen(true)}
                  disabled={!browser.available}
                  title={browser.hint}
                  aria-describedby={browser.hint ? 'project-directory-browse-hint' : undefined}
                >
                  <FolderOpenIcon className="size-4" /> Browse
                </Button>
              </div>
              {browser.hint && (
                <p id="project-directory-browse-hint" className="text-[11px] text-muted-foreground">
                  {browser.hint}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="project-label">Label (optional)</Label>
              <Input
                id="project-label"
                value={label}
                placeholder="Main checkout"
                onChange={(event) => setLabel(event.target.value)}
              />
            </div>

            {space.projects.length > 0 && (
              <div className="space-y-2">
                <Label>Project</Label>
                <Select value={projectID} onValueChange={setProjectID}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Create a project" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="new">Create a project from this directory</SelectItem>
                    {space.projects.map((project) => (
                      <SelectItem key={project.id} value={project.id}>
                        Attach to {projectLabel(project)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {available.data && available.data.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-medium">Import an existing harness project</p>
                <div className="max-h-44 space-y-1 overflow-y-auto rounded-lg border p-1">
                  {available.data.map((candidate) => (
                    <button
                      key={`${candidate.harnessID}:${candidate.harnessProjectID}`}
                      type="button"
                      className="flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-muted"
                      onClick={() => {
                        setDirectory(candidate.canonical)
                        if (!label.trim() && candidate.name) setLabel(candidate.name)
                      }}
                    >
                      <HardDrivesIcon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                      <span className="min-w-0">
                        <span className="block truncate text-xs">
                          {candidate.name ?? candidate.canonical}
                        </span>
                        <span className="block truncate font-mono text-[10px] text-muted-foreground">
                          {candidate.canonical}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)} disabled={add.isPending}>
              Cancel
            </Button>
            <Button onClick={submit} disabled={!harnessID || !directory.trim() || add.isPending}>
              {add.isPending && <SpinnerIcon className="size-4 animate-spin" />}
              Add project
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {pickerOpen && (
        <FolderPickerDialog
          harnessID={harnessID}
          harnessLabel={selectedHarness?.label}
          open={pickerOpen}
          onOpenChange={setPickerOpen}
          initialPath={trimDirectoryPickerPath(directory)}
          canCreate={canCreateDirectory}
          onSelect={setDirectory}
        />
      )}
    </>
  )
}
