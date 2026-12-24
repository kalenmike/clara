import { useMemo } from 'react'
import type { ClaraHarnessConnection, ClaraProjectLocation, ClaraThread } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import { HarnessIcon } from '@/components/harness/harness-icon'
import {
  HarnessModelDialog,
  type HarnessModelSelection,
} from '@/components/chat/harness-model-dialog'
import {
  ThreadSettingsSection,
  type ThreadSettings,
} from '@/components/chat/thread-settings-section'
import { useHarnesses, useSpace } from '@/features/spaces/use-spaces'
import { canStartIn, draftFolderLocations } from '@/features/projects/project-devices'
import { useModels } from '@/features/catalog/use-catalog'
import { useSwitchModel } from '@/features/chat/use-chat'
import { harnessConnectionsForLocations, isHarnessReady } from '@/features/models/harness-models'
import { resolveCatalogModel } from '@/features/models/model-resolution'
import { threadModelState } from '@/features/models/thread-model'
import { useModelVisibility } from '@/features/models/use-model-visibility'
import { isModelVisible } from '@/features/models/visibility'
import { cn } from '@clara/ui/lib/utils'
import { toast } from 'sonner'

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
  settings,
  open,
  focusSettings,
  onOpenChange,
}: {
  thread: ClaraThread | undefined
  /** The thread's harness, so the picker stays locked to that adapter. */
  harnessID?: string
  /** An unsent, unsaved draft may move to another harness on its device. */
  allowHarnessChange?: boolean
  onSwitchDraftLocation?: (location: ClaraProjectLocation, selection: HarnessModelSelection) => void
  /** The variant, mode, and agent the next send will use. */
  settings: ThreadSettings
  open: boolean
  /** Open on the settings instead of the model search. */
  focusSettings: boolean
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

  const modelLabel = needsModel
    ? 'Set Model'
    : (currentModel?.name ?? thread?.model?.id ?? 'default')
  const variant =
    currentModel && settings.selectedVariant !== 'default' ? settings.selectedVariant : undefined
  const modelTitle = needsModel
    ? 'Choose a model before sending'
    : currentModel
      ? `${currentModel.providerID}/${currentModel.modelID}`
      : undefined
  const title = [
    modelTitle,
    settings.staged ? 'Your mode and variant choices apply when you send' : undefined,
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
          'relative h-full w-10 shrink-0 justify-center gap-0 rounded-none rounded-l-[inherit] px-0 focus-visible:z-10 md:w-auto md:max-w-56 md:min-w-0 md:shrink md:justify-start md:gap-1.5 md:px-2.5',
          needsModel && 'text-destructive hover:text-destructive'
        )}
      >
        <HarnessIcon
          kind={harness?.kind}
          className={cn('text-muted-foreground max-md:size-5', needsModel && 'text-destructive')}
        />
        <span className="truncate text-xs max-md:sr-only">{modelLabel}</span>
        {variant && (
          <span className="max-w-20 shrink-0 truncate text-xs text-muted-foreground max-md:sr-only">
            · {variant}
          </span>
        )}
        {settings.staged && (
          <>
            <span
              aria-hidden="true"
              className="size-1.5 shrink-0 rounded-full bg-primary max-md:absolute max-md:top-1.5 max-md:right-1.5"
            />
            <span className="sr-only">Unsent settings</span>
          </>
        )}
      </Button>
      <HarnessModelDialog
        open={open}
        onOpenChange={onOpenChange}
        harnesses={dialogHarnesses}
        locked={!canChangeHarness}
        started={thread != null && !allowHarnessChange}
        currentKind={harness?.kind || undefined}
        current={{
          harnessID,
          providerID: catalogModel?.providerID ?? thread?.model?.providerID,
          modelID: catalogModel?.modelID ?? thread?.model?.id,
        }}
        title="Model and settings"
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
        focusSettings={focusSettings}
        settings={
          <ThreadSettingsSection
            thread={thread}
            harnessID={harnessID}
            agentsSupported={harness?.capabilities.agents !== false}
            settings={settings}
            autoFocus={focusSettings}
            onDone={() => onOpenChange(false)}
          />
        }
        onSelect={(selection) => {
          if (selection.harnessID !== harnessID) {
            const location = draftLocations.find(
              (candidate) => candidate.harnessID === selection.harnessID && canStartIn(candidate)
            )
            if (location && onSwitchDraftLocation) {
              onSwitchDraftLocation(location, selection)
              onOpenChange(false)
            }
            return
          }
          // Choosing the model in use confirms it, so Enter twice picks and closes.
          if (
            currentModel?.providerID === selection.providerID &&
            currentModel.modelID === selection.modelID
          ) {
            onOpenChange(false)
            return
          }
          switchModel.mutate(
            {
              id: selection.modelID,
              providerID: selection.providerID,
            },
            { onError: () => toast.error('Could not switch the model') }
          )
        }}
      />
    </>
  )
}
