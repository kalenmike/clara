import { useMemo } from 'react'
import { Check, SlidersHorizontal } from 'lucide-react'
import type { ClaraHarnessConnection, ClaraSession } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@clara/ui/components/dropdown-menu'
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
          'max-w-40 min-w-0 shrink gap-1.5 max-md:h-11 max-md:px-3 max-md:text-sm sm:max-w-56',
          needsModel && 'text-destructive hover:text-destructive'
        )}
      >
        <HarnessIcon
          kind={harness?.kind}
          className={cn('text-muted-foreground max-md:size-5', needsModel && 'text-destructive')}
        />
        <span className="truncate text-xs">{modelLabel}</span>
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

export function VariantPicker({
  session,
  harnessID,
}: {
  session: ClaraSession | undefined
  harnessID?: string
}) {
  const modelsQuery = useModels(harnessID)
  const { visibility } = useModelVisibility(harnessID)
  const switchModel = useSwitchModel(session?.id ?? '')
  const currentModel = (modelsQuery.data ?? [])
    .filter((model) => isModelVisible(model, visibility))
    .find(
      (model) =>
        model.modelID === session?.model?.id && model.providerID === session?.model?.providerID
    )

  if (!currentModel || currentModel.variants.length === 0) return null

  const current = session?.model?.variant ?? 'default'

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 max-w-24 min-w-0 shrink gap-1 text-[11px] text-muted-foreground max-md:h-11 max-md:px-3 max-md:text-sm sm:max-w-36"
        >
          <SlidersHorizontal className="size-3 max-md:size-5" />
          <span className="truncate">{current}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>Variant</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {currentModel.variants.map((variant) => (
          <DropdownMenuItem
            key={variant.id}
            onSelect={() =>
              switchModel.mutate({
                id: currentModel.modelID,
                providerID: currentModel.providerID,
                variant: variant.id === 'default' ? undefined : variant.id,
              })
            }
          >
            {variant.id}
            {variant.id === current && <Check className="ml-auto size-3.5" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
