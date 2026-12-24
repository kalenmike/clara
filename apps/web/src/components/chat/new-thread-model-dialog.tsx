import { useMemo, type ReactNode } from 'react'
import type { ClaraHarnessConnection, ClaraProjectLocation } from '@clara/api-contract'
import {
  HarnessModelDialog,
  type HarnessModelSelection,
} from '@/components/chat/harness-model-dialog'
import { harnessConnectionsForLocations, isHarnessReady } from '@/features/models/harness-models'
import { isLocationStartable } from '@/features/projects/project-locations'

export function NewThreadModelDialog({
  open,
  onOpenChange,
  directory,
  locations,
  harnesses,
  title,
  description,
  onStart,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  directory: string
  /** Every linked location; offline ones show as unavailable harnesses. */
  locations: readonly ClaraProjectLocation[]
  harnesses: readonly ClaraHarnessConnection[]
  title?: string
  description?: ReactNode
  onStart: (location: ClaraProjectLocation, selection: HarnessModelSelection) => void
}) {
  const candidates = useMemo(
    () => locations.filter((location) => isLocationStartable(location)),
    [locations]
  )
  const connections = useMemo(
    () => harnessConnectionsForLocations(locations, harnesses),
    [harnesses, locations]
  )

  return (
    <HarnessModelDialog
      open={open}
      onOpenChange={onOpenChange}
      harnesses={connections}
      title={title ?? 'Start a new thread'}
      description={description ?? `Choose a harness and model for ${directory}.`}
      emptyMessage={
        connections.some(isHarnessReady)
          ? 'No models found.'
          : 'No active harness can open this directory.'
      }
      onSelect={(selection) => {
        const location = candidates.find((candidate) => candidate.harnessID === selection.harnessID)
        if (!location) return
        onStart(location, selection)
        onOpenChange(false)
      }}
    />
  )
}
