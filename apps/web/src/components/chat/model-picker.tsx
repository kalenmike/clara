import { useMemo } from 'react'
import type { ClaraHarnessConnection, ClaraSession } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import { HarnessIcon } from '@/components/harness/harness-icon'
import { HarnessModelDialog } from '@/components/chat/harness-model-dialog'
import { useHarnesses } from '@/features/projects/use-projects'
import { useModels } from '@/features/catalog/use-catalog'
import { useSwitchModel } from '@/features/chat/use-chat'
import { sessionModelState } from '@/features/models/session-model'
import { useModelVisibility } from '@/features/models/use-model-visibility'
import { isModelVisible } from '@/features/models/visibility'
import { cn } from '@clara/ui/lib/utils'

function sessionHarness(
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
  session,
  harnessID,
  open,
  onOpenChange,
}: {
  session: ClaraSession | undefined
  /** The session's harness, so the picker stays locked to that adapter. */
  harnessID?: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const modelsQuery = useModels(harnessID)
  const harnessesQuery = useHarnesses()
  const switchModel = useSwitchModel(session?.id ?? '')
  const { visibility, isModelHidden } = useModelVisibility(harnessID)
  const models = useMemo(
    () => (modelsQuery.data ?? []).filter((model) => isModelVisible(model, visibility)),
    [modelsQuery.data, visibility]
  )
  const currentModel = models.find(
    (model) =>
      model.modelID === session?.model?.id && model.providerID === session?.model?.providerID
  )
  const storedModelHidden = Boolean(
    session?.model && isModelHidden(session.model.providerID, session.model.id)
  )
  const needsModel =
    session != null && sessionModelState(session.model, storedModelHidden) !== 'ready'
  const harness = sessionHarness(harnessesQuery.data ?? [], harnessID)
  const sessionHarnesses = harness ? [harness] : []
  const allowedHarnessIDs = useMemo(() => new Set(harnessID ? [harnessID] : []), [harnessID])

  const modelLabel = needsModel
    ? 'Set Model'
    : (currentModel?.name ?? session?.model?.id ?? 'default')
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
          'h-10 w-10 max-w-10 min-w-0 shrink justify-center gap-0 px-0 text-sm sm:h-8 sm:w-auto sm:max-w-56 sm:justify-start sm:gap-1.5 sm:px-2.5 sm:text-xs',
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
        harnesses={harnessesQuery.data ?? []}
        modelHarnesses={sessionHarnesses}
        allowedHarnessIDs={allowedHarnessIDs}
        selectedKind={harness?.kind || undefined}
        lockKind={harness?.kind || undefined}
        current={{
          harnessID,
          providerID: session?.model?.providerID,
          modelID: session?.model?.id,
        }}
        title="Switch model"
        description={
          needsModel
            ? storedModelHidden
              ? 'The current model is hidden. Pick a visible model to continue.'
              : 'No model is set for this session. Pick one before sending.'
            : undefined
        }
        emptyMessage={
          models.length === 0 ? 'No visible models. Enable one in Settings → Models.' : undefined
        }
        onSelect={(selection) => {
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
