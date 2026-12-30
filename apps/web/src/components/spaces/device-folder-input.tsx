import { useState } from 'react'
import { Button } from '@clara/ui/components/button'
import { Input } from '@clara/ui/components/input'
import { Label } from '@clara/ui/components/label'
import { Text } from '@clara/ui/components/typography'
import { FolderPickerDialog } from '@/components/spaces/folder-picker-dialog'
import { harnessSupports } from '@/features/harness/capabilities'
import { harnessHostID } from '@/features/projects/project-devices'
import {
  deviceBrowserHarness,
  directoryBrowserAvailability,
  trimDirectoryPickerPath,
} from '@/features/spaces/directory-picker'
import { useHarnesses } from '@/features/spaces/use-spaces'
import { FolderOpenIcon } from '@phosphor-icons/react'

/** Everything a host dialog needs to swap in the folder browser. */
export type FolderBrowseTarget = {
  harnessID: string | undefined
  harnessLabel: string | undefined
  canCreate: boolean
  initialPath: string | undefined
}

/** A folder path on one device, typed or browsed through any harness there. */
export function DeviceFolderInput({
  id,
  hostID,
  value,
  onChange,
  onBrowse,
}: {
  id: string
  hostID: string | undefined
  value: string
  onChange: (value: string) => void
  /** When set, Browse asks the host dialog to swap in the folder browser. */
  onBrowse?: (target: FolderBrowseTarget) => void
}) {
  const harnesses = useHarnesses()
  const [browsing, setBrowsing] = useState(false)
  const harness = deviceBrowserHarness(
    (harnesses.data ?? []).filter((item) => harnessHostID(item) === hostID)
  )
  const browser = directoryBrowserAvailability(harness)

  const openBrowser = () => {
    if (onBrowse) {
      onBrowse({
        harnessID: harness?.harnessID,
        harnessLabel: harness?.host?.hostname ?? harness?.label,
        canCreate: harnessSupports(harness, 'directories.create'),
        initialPath: trimDirectoryPickerPath(value),
      })
      return
    }
    setBrowsing(true)
  }

  return (
    <div className="min-w-0 space-y-2">
      <Label htmlFor={id}>Folder</Label>
      <div className="flex gap-2">
        <Input
          id={id}
          className="min-w-0 flex-1"
          value={value}
          placeholder="/path/on/the/device"
          onChange={(event) => onChange(event.target.value)}
        />
        <Button
          type="button"
          variant="outline"
          className="shrink-0"
          onClick={openBrowser}
          disabled={!browser.available}
          title={browser.hint}
          aria-describedby={browser.hint ? `${id}-hint` : undefined}
        >
          <FolderOpenIcon className="size-4" /> Browse
        </Button>
      </div>
      {browser.hint && (
        <Text id={`${id}-hint`} variant="caption" tone="muted">
          {browser.hint}
        </Text>
      )}
      {!onBrowse && browsing && (
        // React events cross portals: creating a folder must not submit the
        // form this input sits in.
        <div className="contents" onSubmit={(event) => event.stopPropagation()}>
          <FolderPickerDialog
            harnessID={harness?.harnessID}
            harnessLabel={harness?.host?.hostname ?? harness?.label}
            open
            onOpenChange={setBrowsing}
            initialPath={trimDirectoryPickerPath(value)}
            canCreate={harnessSupports(harness, 'directories.create')}
            onSelect={onChange}
          />
        </div>
      )}
    </div>
  )
}
