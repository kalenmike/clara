import { useMemo, useState, type FormEvent } from 'react'
import { toast } from '@clara/ui/components/sonner'
import type { ClaraSpace } from '@clara/api-contract'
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
import { Text } from '@clara/ui/components/typography'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@clara/ui/components/select'
import { DeviceFolderInput, type FolderBrowseTarget } from '@/components/spaces/device-folder-input'
import { FolderPickerPanel } from '@/components/spaces/folder-picker-dialog'
import { MergeProjectsDialog } from '@/components/spaces/merge-projects-dialog'
import { projectLabel } from '@/features/projects/project-locations'
import { useAddProject, useAvailableFolders } from '@/features/spaces/use-spaces'
import { errorCode } from '@/lib/error-code'
import { FolderPlusIcon, HardDrivesIcon, SpinnerIcon } from '@phosphor-icons/react'

const NEW_PROJECT = 'new'

/** Mounted only while open, so its fields always start empty. */
export function AddProjectDialog({
  space,
  hostID: initialHostID,
  onClose,
}: {
  space: ClaraSpace
  /** The device whose Add button opened the dialog. */
  hostID?: string
  onClose: () => void
}) {
  const add = useAddProject(space.id)
  const devices = useMemo(() => space.devices ?? [], [space.devices])
  const [hostID, setHostID] = useState(
    initialHostID ?? (devices.length === 1 ? devices[0]?.hostID : undefined)
  )
  const [directory, setDirectory] = useState('')
  const [label, setLabel] = useState('')
  const [projectID, setProjectID] = useState(NEW_PROJECT)
  const [matchID, setMatchID] = useState<string | null>(null)
  const [browse, setBrowse] = useState<FolderBrowseTarget | null>(null)

  const device = devices.find((item) => item.hostID === hostID)
  const harnessIDs = useMemo(
    () => device?.harnesses.filter((item) => item.online).map((item) => item.harnessID) ?? [],
    [device]
  )
  const available = useAvailableFolders(space.id, harnessIDs)
  const match = space.projects.find((project) => project.id === matchID)
  const selectedProject = space.projects.find((project) => project.id === projectID)

  const submit = (answer: { projectID?: string; separate?: boolean } = {}) => {
    const value = directory.trim()
    if (!hostID || !value) return
    const attachTo = projectID === NEW_PROJECT ? undefined : projectID
    add.mutate(
      {
        hostID,
        directory: value,
        ...(label.trim() ? { label: label.trim() } : {}),
        ...(attachTo ? { projectID: attachTo } : {}),
        ...answer,
      },
      {
        onSuccess: () => {
          toast.success(
            `Added ${value}`,
            device?.online
              ? undefined
              : { description: `It links when ${device?.name ?? 'the device'} is online.` }
          )
          onClose()
        },
        onError: (error) => {
          const matched = (error as { details?: { projectID?: unknown } }).details?.projectID
          if (
            errorCode(error) === 'repository_match' &&
            space.projects.some((project) => project.id === matched)
          ) {
            setMatchID(matched as string)
            return
          }
          setMatchID(null)
          toast.error(error instanceof Error ? error.message : 'Could not add the project')
        },
      }
    )
  }

  if (match) {
    return (
      <MergeProjectsDialog
        adding
        name={projectLabel(match)}
        pending={add.isPending}
        onMerge={() => submit({ projectID: match.id })}
        onKeepSeparate={() => submit({ separate: true })}
        onClose={() => setMatchID(null)}
      />
    )
  }

  return (
    <Dialog open onOpenChange={(open) => (open || add.isPending ? undefined : onClose())}>
      <DialogContent
        className="sm:max-w-lg"
        onEscapeKeyDown={(event) => {
          if (!browse) return
          event.preventDefault()
          setBrowse(null)
        }}
        onInteractOutside={(event) => {
          if (!browse) return
          event.preventDefault()
          setBrowse(null)
        }}
      >
        {browse ? (
          <FolderPickerPanel
            harnessID={browse.harnessID}
            harnessLabel={browse.harnessLabel}
            initialPath={browse.initialPath}
            canCreate={browse.canCreate}
            onBack={() => setBrowse(null)}
            onSelect={(selected) => {
              setDirectory(selected)
              setBrowse(null)
            }}
          />
        ) : (
          <form
            className="grid min-w-0 grid-cols-1 gap-4"
            onSubmit={(event: FormEvent) => {
              event.preventDefault()
              submit()
            }}
          >
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <FolderPlusIcon className="size-4" /> Add project
              </DialogTitle>
              <DialogDescription>
                Choose a folder on one of this Space’s devices. Every harness on that device can use
                it.
              </DialogDescription>
            </DialogHeader>

            <div className="min-w-0 space-y-4">
              <div className="min-w-0 space-y-2">
                <Label>Device</Label>
                <Select value={hostID} onValueChange={setHostID}>
                  <SelectTrigger className="w-full min-w-0" aria-label="Device">
                    <SelectValue className="min-w-0" placeholder="Choose a device">
                      {device && (
                        <span className="block truncate">
                          {device.name}
                          {device.online ? '' : ' · offline'}
                        </span>
                      )}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {devices.map((item) => (
                      <SelectItem key={item.hostID} value={item.hostID}>
                        {item.name}
                        {item.online ? '' : ' · offline'}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <DeviceFolderInput
                id="project-directory"
                hostID={hostID}
                value={directory}
                onChange={setDirectory}
                onBrowse={setBrowse}
              />

              <div className="min-w-0 space-y-2">
                <Label htmlFor="project-label">Label (optional)</Label>
                <Input
                  id="project-label"
                  value={label}
                  placeholder="Main checkout"
                  onChange={(event) => setLabel(event.target.value)}
                />
              </div>

              {space.projects.length > 0 && (
                <div className="min-w-0 space-y-2">
                  <Label>Project</Label>
                  <Select value={projectID} onValueChange={setProjectID}>
                    <SelectTrigger className="w-full min-w-0" aria-label="Project">
                      <SelectValue className="min-w-0">
                        <span className="block truncate">
                          {selectedProject
                            ? `Add to ${projectLabel(selectedProject)}`
                            : 'New project from this folder'}
                        </span>
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NEW_PROJECT}>New project from this folder</SelectItem>
                      {space.projects.map((project) => (
                        <SelectItem key={project.id} value={project.id}>
                          Add to {projectLabel(project)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {available.length > 0 && (
                <div className="min-w-0 space-y-2">
                  <Text variant="caption" weight="medium">
                    Folders already used on this device
                  </Text>
                  <div className="max-h-44 min-w-0 space-y-1 overflow-x-hidden overflow-y-auto rounded-popover border p-1">
                    {available.map((candidate) => (
                      <Button
                        key={candidate.canonical}
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="flex h-auto w-full min-w-0 items-start justify-start gap-2 rounded-control px-2 py-1.5 text-left font-normal transition-colors hover:state-hover"
                        onClick={() => setDirectory(candidate.canonical)}
                      >
                        <HardDrivesIcon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                        <span className="min-w-0 flex-1">
                          <Text as="span" variant="caption" className="block truncate">
                            {candidate.name ?? candidate.canonical}
                          </Text>
                          <Text
                            as="span"
                            variant="micro"
                            font="mono"
                            tone="muted"
                            className="block truncate"
                          >
                            {candidate.canonical}
                          </Text>
                        </span>
                      </Button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose} disabled={add.isPending}>
                Cancel
              </Button>
              <Button type="submit" disabled={!hostID || !directory.trim() || add.isPending}>
                {add.isPending && <SpinnerIcon className="size-4 animate-spin" />}
                Add project
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
