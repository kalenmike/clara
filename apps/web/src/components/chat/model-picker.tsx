import { useMemo } from 'react'
import type { ClaraHarnessConnection, ClaraProjectLocation, ClaraThread } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import { HarnessIcon } from '@/components/harness/harness-icon'
import {
  HarnessModelDialog,
  type HarnessModelSelection,
} from '@/components/chat/harness-model-dialog'
import { useHarnesses, useSpace } from '@/features/spaces/use-spaces'
import { directoryStartableLocations } from '@/features/projects/project-locations'
import { useModels } from '@/features/catalog/use-catalog'
import { useSwitchModel } from '@/features/chat/use-chat'
import { harnessConnectionsForLocations } from '@/features/models/harness-models'
import { resolveCatalogModel } from '@/features/models/model-resolution'
import { threadModelState } from '@/features/models/thread-model'
import { useModelVisibility } from '@/features/models/use-model-visibility'
import { isModelVisible } from '@/features/models/visibility'
import { cn } from '@clara/ui/lib/utils'

function threadHarness(
  harnesses: readonly ClaraHarnessConnection[],
  harnessID: string | undefined
): ClaraHarnessConnection | undefined {
  if (!harnessID) return undefined
  return (
    harnesses.find((harness) => harness.harnessID === harnessID) ?? {
      harnessID,
      kind: '',
      label: harnessID,
      online: false,
      capabilities: {},
    }
  )
}

export function ModelPicker({
  thread,
  harnessID,
  allowHarnessChange = false,
  onSwitchDraftLocation,
  open,
  onOpenChange,
}: {
  thread: ClaraThread | undefined
  /** The thread's harness, so the picker stays locked to that adapter. */
  harnessID?: string
  /** An unsent, unsaved draft may move to another harness in its directory. */
  allowHarnessChange?: boolean
  onSwitchDraftLocation?: (location: ClaraProjectLocation, selection: HarnessModelSelection) => void
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const modelsQuery = useModels(harnessID)
  const harnessesQuery = useHarnesses()
  const { space } = useSpace(allowHarnessChange ? thread?.spaceID : undefined)
  const switchModel = useSwitchModel(thread?.id ?? '')
  const { visibility, isModelHidden } = useModelVisibility(harnessID)
  const models = useMemo(
    () => (modelsQuery.data ?? []).filter((model) => isModelVisible(model, visibility)),
    [modelsQuery.data, visibility]
  )
  const catalogModel = resolveCatalogModel(modelsQuery.data, thread?.model)
  const currentModel = resolveCatalogModel(models, thread?.model)
  const storedModelHidden = Boolean(
    thread?.model &&
    isModelHidden(
      catalogModel?.providerID ?? thread.model.providerID,
      catalogModel?.modelID ?? thread.model.id
    )
  )
  const needsModel = thread != null && threadModelState(thread.model, storedModelHidden) !== 'ready'
  const harness = threadHarness(harnessesQuery.data ?? [], harnessID)
  const threadHarnesses = harness ? [harness] : []
  const threadDirectory = thread?.location.directory
  const draftLocations = useMemo(
    () => (allowHarnessChange ? directoryStartableLocations(space, threadDirectory) : []),
    [allowHarnessChange, space, threadDirectory]
  )
  const draftConnections = useMemo(
    () => harnessConnectionsForLocations(draftLocations, harnessesQuery.data ?? []),
    [draftLocations, harnessesQuery.data]
  )
  const canChangeHarness =
    allowHarnessChange && draftLocations.length > 0 && onSwitchDraftLocation != null
  const allowedHarnessIDs = useMemo(
    () =>
      new Set(
        canChangeHarness
          ? draftLocations.map((location) => location.harnessID)
          : harnessID
            ? [harnessID]
            : []
      ),
    [canChangeHarness, draftLocations, harnessID]
  )
  const dialogHarnesses = useMemo(() => {
    const known = new Map(
      (harnessesQuery.data ?? []).map((connection) => [connection.harnessID, connection])
    )
    if (canChangeHarness) {
      for (const connection of draftConnections) {
        if (!known.has(connection.harnessID)) known.set(connection.harnessID, connection)
      }
    } else if (harness && !known.has(harness.harnessID)) {
      known.set(harness.harnessID, harness)
    }
    return [...known.values()]
  }, [canChangeHarness, draftConnections, harness, harnessesQuery.data])
  const modelHarnesses = canChangeHarness
    ? draftConnections.filter((connection) => connection.online)
    : threadHarnesses

  const modelLabel = needsModel
    ? 'Set Model'
    : (currentModel?.name ?? thread?.model?.id ?? 'default')
  const title = needsModel
    ? 'Choose a model before sending'
    : currentModel
      ? `${currentModel.providerID}/${currentModel.modelID}`
      : undefined

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => onOpenChange(true)}
        title={title}
        className={cn(
          'relative h-full w-10 shrink-0 justify-center gap-0 rounded-none rounded-l-[inherit] px-0 focus-visible:z-10 md:w-auto md:max-w-56 md:min-w-0 md:shrink md:justify-start md:gap-1.5 md:px-2.5',
          needsModel && 'text-destructive hover:text-destructive'
        )}
      >
        <HarnessIcon
          kind={harness?.kind}
          className={cn('text-muted-foreground max-md:size-5', needsModel && 'text-destructive')}
        />
        <span className="truncate text-xs max-md:sr-only">{modelLabel}</span>
      </Button>
      <HarnessModelDialog
        open={open}
        onOpenChange={onOpenChange}
        harnesses={dialogHarnesses}
        modelHarnesses={modelHarnesses}
        allowedHarnessIDs={allowedHarnessIDs}
        selectedKind={harness?.kind || undefined}
        lockKind={canChangeHarness ? undefined : harness?.kind || undefined}
        current={{
          harnessID,
          providerID: catalogModel?.providerID ?? thread?.model?.providerID,
          modelID: catalogModel?.modelID ?? thread?.model?.id,
        }}
        title={canChangeHarness ? 'Switch harness or model' : 'Switch model'}
        description={
          canChangeHarness
            ? 'Change the harness or model until this draft is sent or saved.'
            : needsModel
              ? storedModelHidden
                ? 'The current model is hidden. Pick a visible model to continue.'
                : 'No model is set for this thread. Pick one before sending.'
              : undefined
        }
        emptyMessage={
          models.length === 0 ? 'No visible models. Enable one in Settings → Models.' : undefined
        }
        onSelect={(selection) => {
          if (selection.harnessID !== harnessID) {
            const location = draftLocations.find(
              (candidate) => candidate.harnessID === selection.harnessID
            )
            if (location && onSwitchDraftLocation) {
              onSwitchDraftLocation(location, selection)
              onOpenChange(false)
            }
            return
          }
          switchModel.mutate(
            {
              id: selection.modelID,
              providerID: selection.providerID,
            },
            { onSuccess: () => onOpenChange(false) }
          )
        }}
      />
    </>
  )
}
