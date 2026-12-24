import { useMemo, type ReactNode } from 'react'
import type { ClaraHarnessConnection, ClaraProjectLocation } from '@clara/api-contract'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import { ModelBrowser, type HarnessModelSelection } from '@/components/chat/model-browser'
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
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
        <DialogHeader className="shrink-0 gap-1.5 px-4 pt-4 pr-12 pb-3">
          <DialogTitle>{title ?? 'Start a new thread'}</DialogTitle>
          <DialogDescription>
            {description ?? `Choose a harness and model for ${directory}.`}
          </DialogDescription>
        </DialogHeader>
        <ModelBrowser
          harnesses={connections}
          emptyMessage={
            connections.some(isHarnessReady)
              ? 'No models found.'
              : 'No active harness can open this directory.'
          }
          onSelect={(selection) => {
            const location = candidates.find(
              (candidate) => candidate.harnessID === selection.harnessID
            )
            if (!location) return
            onStart(location, selection)
            onOpenChange(false)
          }}
        />
      </DialogContent>
    </Dialog>
  )
}
