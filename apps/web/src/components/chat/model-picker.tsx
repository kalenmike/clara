import { useMemo } from 'react'
import type {
  ClaraHarnessConnection,
  ClaraModelRef,
  ClaraProjectLocation,
  ClaraThread,
} from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import { Text } from '@clara/ui/components/typography'
import { cn } from '@clara/ui/lib/utils'
import { HarnessIcon } from '@/components/harness/harness-icon'
import {
  ModelSettingsDialog,
  type ModelSettingsResult,
} from '@/components/chat/model-settings-dialog'
import { useHarnesses, useSpace } from '@/features/spaces/use-spaces'
import { canStartIn, draftFolderLocations } from '@/features/projects/project-devices'
import { useModels } from '@/features/catalog/use-catalog'
import {
  modelVariant,
  stageAgent,
  stageModel,
  type StagedMode,
} from '@/features/chat/composer-staging'
import { harnessConnectionsForLocations, isHarnessReady } from '@/features/models/harness-models'
import { resolveCatalogModel } from '@/features/models/model-resolution'
import { isLocalDraftID } from '@/features/threads/local-drafts'
import { threadModelState } from '@/features/models/thread-model'
import { useModelVisibility } from '@/features/models/use-model-visibility'
import { toast } from '@clara/ui/components/sonner'

/** The settings a draft takes to another harness. */
export type DraftSettings = { model: ClaraModelRef; mode?: StagedMode }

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
  ready,
  allowHarnessChange = false,
  onSwitchDraftLocation,
  stagedModel,
  stagedMode,
  stagedAgent,
  onStageModel,
  onStageMode,
  onStageAgent,
  open,
  focusSettings,
  onOpenChange,
}: {
  thread: ClaraThread | undefined
  /** The thread's harness, so the picker stays locked to that adapter. */
  harnessID?: string
  /** The messages are known, so a draft can be told from a started thread. */
  ready: boolean
  /** An unsent, unsaved draft may move to another harness on its device. */
  allowHarnessChange?: boolean
  onSwitchDraftLocation?: (location: ClaraProjectLocation, settings: DraftSettings) => void
  /** Choices that wait for the next send. */
  stagedModel?: ClaraModelRef
  stagedMode?: StagedMode
  stagedAgent?: string
  onStageModel: (model: ClaraModelRef | undefined) => void
  onStageMode: (mode: StagedMode | undefined) => void
  onStageAgent: (agent: string | undefined) => void
  open: boolean
  /** Open on the settings instead of the model search. */
  focusSettings: boolean
  onOpenChange: (open: boolean) => void
}) {
  const modelsQuery = useModels(harnessID)
  const harnessesQuery = useHarnesses()
  const { space } = useSpace(allowHarnessChange ? thread?.spaceID : undefined)
  const { isModelHidden } = useModelVisibility(harnessID)
  const model = stagedModel ?? thread?.model
  const catalogModel = resolveCatalogModel(modelsQuery.data, model)
  const hidden = Boolean(
    model &&
    isModelHidden(catalogModel?.providerID ?? model.providerID, catalogModel?.modelID ?? model.id)
  )
  const localModelDefault = isLocalDraftID(thread?.id) && model === undefined
  const needsModel =
    thread != null && !localModelDefault && threadModelState(model, hidden) !== 'ready'
  const harness = useMemo(
    () => threadHarness(harnessesQuery.data ?? [], harnessID),
    [harnessID, harnessesQuery.data]
  )
  const draftLocations = useMemo(
    () => (allowHarnessChange && thread ? draftFolderLocations(space, thread) : []),
    [allowHarnessChange, space, thread]
  )
  const draftConnections = useMemo(
    () => harnessConnectionsForLocations(draftLocations, harnessesQuery.data ?? []),
    [draftLocations, harnessesQuery.data]
  )
  const canChangeHarness = onSwitchDraftLocation != null && draftConnections.some(isHarnessReady)
  const dialogHarnesses = useMemo(
    () => (canChangeHarness ? draftConnections : harness ? [harness] : []),
    [canChangeHarness, draftConnections, harness]
  )

  const applyResult = (result: ModelSettingsResult) => {
    if (result.harnessID !== harnessID) {
      const location = draftLocations.find(
        (candidate) => candidate.harnessID === result.harnessID && canStartIn(candidate)
      )
      if (!location || !onSwitchDraftLocation || !result.model) {
        toast.error('That harness is not available right now')
        return
      }
      onSwitchDraftLocation(location, { model: result.model, mode: result.mode })
      onOpenChange(false)
      return
    }
    if (result.model) {
      // The thread may name its model by another ID; keep it when the model is the same.
      const own = resolveCatalogModel(modelsQuery.data, thread?.model)
      const same = own?.modelID === result.model.id && own.providerID === result.model.providerID
      onStageModel(
        stageModel(
          thread?.model,
          same && thread?.model ? { ...thread.model, variant: result.model.variant } : result.model
        )
      )
    }
    if (result.mode) {
      onStageMode(result.mode)
      onStageAgent(undefined)
    }
    if (result.agent) {
      onStageAgent(stageAgent(thread?.agent, result.agent))
      onStageMode(undefined)
    }
    onOpenChange(false)
  }

  const staged = Boolean(stagedModel || stagedMode || stagedAgent)
  const variant = needsModel || modelVariant(model) === 'default' ? undefined : modelVariant(model)
  const modelLabel = needsModel ? 'Set Model' : (catalogModel?.name ?? model?.id ?? 'default')
  const title = [
    needsModel
      ? 'Choose a model before sending'
      : catalogModel && `${catalogModel.providerID}/${catalogModel.modelID}`,
    staged && 'Changes apply on your next send',
  ]
    .filter(Boolean)
    .join('. ')

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => onOpenChange(true)}
        title={title || undefined}
        className={cn(
          'relative h-full w-10 shrink-0 justify-center gap-0 rounded-none rounded-l-control px-0 focus-visible:z-10 md:w-auto md:max-w-56 md:min-w-0 md:shrink md:justify-start md:gap-1.5 md:px-2.5',
          needsModel && 'text-destructive hover:text-destructive'
        )}
      >
        <HarnessIcon
          kind={harness?.kind}
          className={cn('text-muted-foreground max-md:size-5', needsModel && 'text-destructive')}
        />
        <Text as="span" variant="caption" weight="medium" className="truncate max-md:sr-only">
          {modelLabel}
        </Text>
        {variant && (
          <Text
            as="span"
            variant="caption"
            weight="medium"
            tone="muted"
            className="max-w-20 shrink-0 truncate max-md:sr-only"
          >
            · {variant}
          </Text>
        )}
        {staged && (
          <>
            <span
              aria-hidden="true"
              className="size-1.5 shrink-0 rounded-full bg-primary max-md:absolute max-md:top-1.5 max-md:right-1.5"
            />
            <span className="sr-only">Unsent settings</span>
          </>
        )}
      </Button>
      <ModelSettingsDialog
        open={open}
        onOpenChange={onOpenChange}
        thread={thread}
        harnessID={harnessID}
        harnesses={dialogHarnesses}
        locked={!canChangeHarness}
        started={ready && thread != null && !allowHarnessChange}
        model={model}
        mode={stagedMode}
        agent={stagedAgent}
        focusSettings={focusSettings}
        onDone={applyResult}
      />
    </>
  )
}
