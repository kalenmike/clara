import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Check, Cpu, SlidersHorizontal } from 'lucide-react'
import type { ClaraSession } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@clara/ui/components/command'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@clara/ui/components/dropdown-menu'
import { useModels } from '@/features/catalog/use-catalog'
import { useSwitchModel } from '@/features/chat/use-chat'
import { orderModelGroups, type PinnedModel } from '@/features/models/picker-order'
import { sessionModelState } from '@/features/models/session-model'
import { useModelVisibility } from '@/features/models/use-model-visibility'
import { isModelVisible } from '@/features/models/visibility'
import { cn } from '@clara/ui/lib/utils'

export function ModelPicker({
  session,
  harnessID,
  open,
  onOpenChange,
}: {
  session: ClaraSession | undefined
  /** The session's harness, so the picker lists that harness's models. */
  harnessID?: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const modelsQuery = useModels(harnessID)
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
  const [pinnedModel, setPinnedModel] = useState<PinnedModel | null>(null)
  const wasOpen = useRef(false)

  // Capture the selection when the picker opens so choosing a model while it
  // stays open does not reshuffle the list above the pointer.
  useLayoutEffect(() => {
    if (open && !wasOpen.current) {
      const model = session?.model
      setPinnedModel(
        model?.id && model.providerID ? { providerID: model.providerID, modelID: model.id } : null
      )
    }
    wasOpen.current = open
  }, [open, session?.model])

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
        <Cpu
          className={cn(
            'size-5 text-muted-foreground sm:size-3.5',
            needsModel && 'text-destructive'
          )}
        />
        <span className="truncate text-xs max-md:sr-only">{modelLabel}</span>
      </Button>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="overflow-hidden p-0 sm:max-w-xl">
          <DialogHeader className="px-4 pt-4">
            <DialogTitle>Switch model</DialogTitle>
            <DialogDescription>
              {needsModel
                ? storedModelHidden
                  ? 'The current model is hidden. Pick a visible model to continue.'
                  : 'No model is set for this session. Pick one before sending.'
                : `${models.length} visible ${models.length === 1 ? 'model' : 'models'}`}
            </DialogDescription>
          </DialogHeader>
          <Command className="max-h-[60vh]">
            <CommandInput placeholder="Search models…" />
            <CommandList>
              <CommandEmpty>
                {models.length === 0
                  ? 'No visible models. Enable one in Settings → Models.'
                  : 'No models found.'}
              </CommandEmpty>
              {orderModelGroups(models, pinnedModel).map((group) => (
                <CommandGroup key={group.provider} heading={group.provider}>
                  {group.models.map((model) => (
                    <CommandItem
                      key={`${model.providerID}/${model.modelID}`}
                      value={`${model.name} ${model.modelID} ${model.providerID}`}
                      onSelect={() => {
                        switchModel.mutate(
                          {
                            id: model.modelID,
                            providerID: model.providerID,
                          },
                          { onSuccess: () => onOpenChange(false) }
                        )
                      }}
                      className="gap-2"
                    >
                      <Cpu className="size-3.5 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate">{model.name}</span>
                      <span className="truncate font-mono text-[10px] text-muted-foreground">
                        {model.providerID}/{model.modelID}
                      </span>
                      {model.modelID === session?.model?.id &&
                        model.providerID === session?.model?.providerID && (
                          <Check className="size-3.5" />
                        )}
                    </CommandItem>
                  ))}
                </CommandGroup>
              ))}
            </CommandList>
          </Command>
        </DialogContent>
      </Dialog>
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
          className="h-10 w-10 max-w-10 min-w-0 shrink justify-center gap-0 px-0 text-sm text-muted-foreground sm:h-7 sm:w-auto sm:max-w-36 sm:justify-start sm:gap-1 sm:px-2.5 sm:text-[11px]"
        >
          <SlidersHorizontal className="size-5 sm:size-3" />
          <span className="truncate max-md:sr-only">{current}</span>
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
