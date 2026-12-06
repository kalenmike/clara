import { useMemo, type ReactNode } from 'react'
import type { ClaraHarnessConnection, ClaraProjectLocation } from '@clara/api-contract'
import {
  HarnessModelDialog,
  type HarnessModelSelection,
} from '@/components/chat/harness-model-dialog'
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
  const allowedHarnessIDs = useMemo(
    () => new Set(candidates.map((location) => location.harnessID)),
    [candidates]
  )
  const connections = useMemo(() => {
    const known = new Map(harnesses.map((harness) => [harness.harnessID, harness]))
    for (const location of candidates) {
      if (known.has(location.harnessID)) continue
      known.set(location.harnessID, {
        harnessID: location.harnessID,
        kind: location.harnessKind,
        label: location.harnessLabel,
        online: location.online,
        capabilities: {},
        ...(location.harnessHost ? { host: location.harnessHost } : {}),
      })
    }
    return [...known.values()]
  }, [candidates, harnesses])
  const modelHarnesses = useMemo(
    () =>
      connections.filter((harness) => harness.online && allowedHarnessIDs.has(harness.harnessID)),
    [allowedHarnessIDs, connections]
  )

  return (
    <HarnessModelDialog
      open={open}
      onOpenChange={onOpenChange}
      harnesses={connections}
      modelHarnesses={modelHarnesses}
      allowedHarnessIDs={allowedHarnessIDs}
      title={title ?? 'Start a new thread'}
      description={description ?? `Choose a harness and model for ${directory}.`}
      emptyMessage={
        modelHarnesses.length === 0
          ? 'No active harness can open this directory.'
          : 'No models found.'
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
