import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { ClaraHarnessConnection } from '@clara/api-contract'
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
import { HarnessIcon } from '@/components/harness/harness-icon'
import { harnessKindLabel } from '@clara/shared-types'
import {
  adapterLabel,
  harnessKindOptions,
  harnessModelSearchValue,
} from '@/features/models/harness-models'
import { useHarnessModelOptions } from '@/features/models/use-harness-models'
import { orderModelGroups, type PinnedModel } from '@/features/models/picker-order'
import { cn } from '@clara/ui/lib/utils'
import { CheckIcon, WarningCircleIcon } from '@phosphor-icons/react'

export type HarnessModelSelection = {
  harnessID: string
  harnessKind: string
  harnessLabel: string
  providerID: string
  modelID: string
}

export function HarnessModelDialog({
  open,
  onOpenChange,
  harnesses,
  modelHarnesses,
  allowedHarnessIDs,
  selectedKind,
  lockKind,
  current,
  title,
  description,
  emptyMessage,
  onSelect,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Every paired harness, so the selector can show active and offline kinds. */
  harnesses: readonly ClaraHarnessConnection[]
  /** The adapters whose catalogs this dialog may list. */
  modelHarnesses: readonly ClaraHarnessConnection[]
  allowedHarnessIDs?: ReadonlySet<string>
  /** The forced or initial harness kind filter. */
  selectedKind?: string
  /** A live thread keeps its exact harness, not just its kind. */
  lockKind?: string
  current?: { harnessID?: string; providerID?: string; modelID?: string }
  title: string
  description?: ReactNode
  emptyMessage?: ReactNode
  onSelect: (selection: HarnessModelSelection) => void
}) {
  const [kind, setKind] = useState<string | undefined>(selectedKind)
  const [pinned, setPinned] = useState<PinnedModel | null>(null)
  const wasOpen = useRef(false)
  const options = useHarnessModelOptions(modelHarnesses, kind)

  useLayoutEffect(() => {
    if (open && !wasOpen.current) {
      setKind(selectedKind)
      setPinned(
        current?.harnessID && current.providerID && current.modelID
          ? {
              harnessID: current.harnessID,
              providerID: current.providerID,
              modelID: current.modelID,
            }
          : null
      )
    }
    wasOpen.current = open
  }, [current, open, selectedKind])

  useEffect(() => {
    if (open && lockKind) setKind(lockKind)
  }, [lockKind, open])

  const kinds = useMemo(
    () =>
      harnessKindOptions({
        harnesses,
        allowedHarnessIDs,
        selectedKind,
      }),
    [allowedHarnessIDs, harnesses, selectedKind]
  )

  const rows = useMemo(
    () =>
      options.options.map(({ harness, model }) => ({
        ...model,
        harnessID: harness.harnessID,
        harness,
      })),
    [options.options]
  )
  const groups = useMemo(() => orderModelGroups(rows, pinned), [pinned, rows])
  const resolvedDescription =
    description ??
    (options.pending
      ? 'Loading models…'
      : options.failed
        ? 'Some adapters could not report their models.'
        : `${rows.length} visible ${rows.length === 1 ? 'model' : 'models'}`)

  const chooseKind = (nextKind: string) => {
    if (lockKind) return
    setKind((currentKind) => (currentKind === nextKind ? undefined : nextKind))
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="overflow-hidden p-0 sm:max-w-xl">
        <DialogHeader className="px-4 pt-4">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{resolvedDescription}</DialogDescription>
        </DialogHeader>

        <div role="group" aria-label="Harness" className="grid grid-cols-3 gap-2 px-4">
          {kinds.map((option) => {
            const selected = kind === option.kind
            const disabled = !option.enabled
            const activeElsewhere = harnesses.some(
              (harness) => harness.kind === option.kind && harness.online
            )
            return (
              <Button
                key={option.kind}
                type="button"
                variant={selected ? 'secondary' : 'outline'}
                aria-pressed={selected}
                disabled={disabled}
                title={
                  disabled
                    ? lockKind
                      ? `This thread stays on ${harnessKindLabel(lockKind)}`
                      : activeElsewhere
                        ? `No ${option.label} location can open this directory`
                        : `No active ${option.label} adapter`
                    : option.active
                      ? `${option.label}${option.connections.length > 1 ? ` · ${option.connections.length} adapters` : ''}`
                      : `${option.label} is offline`
                }
                onClick={() => chooseKind(option.kind)}
                className={cn(
                  'h-auto min-w-0 flex-col gap-1 px-2 py-2 text-[11px]',
                  selected && 'border-primary'
                )}
              >
                <HarnessIcon kind={option.kind} className="size-4" />
                <span className="max-w-full truncate">{option.shortLabel}</span>
              </Button>
            )
          })}
        </div>

        <Command className="max-h-[60vh]">
          <CommandInput placeholder="Search models…" />
          <CommandList>
            <CommandEmpty>
              {options.pending ? (
                'Loading models…'
              ) : options.failed ? (
                <span className="inline-flex flex-col items-center gap-2">
                  <span className="inline-flex items-center gap-1.5">
                    <WarningCircleIcon className="size-3.5" />
                    Could not load models from every adapter.
                  </span>
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    className="h-auto p-0 text-xs"
                    onClick={options.refetch}
                  >
                    Try again
                  </Button>
                </span>
              ) : modelHarnesses.length === 0 ? (
                (emptyMessage ?? 'No active adapter is available.')
              ) : (
                (emptyMessage ?? 'No models found.')
              )}
            </CommandEmpty>
            {groups.map((group) => (
              <CommandGroup key={group.provider} heading={group.provider}>
                {group.models.map((model) => {
                  const selected =
                    model.harnessID === current?.harnessID &&
                    model.providerID === current?.providerID &&
                    model.modelID === current?.modelID
                  return (
                    <CommandItem
                      key={`${model.harnessID}/${model.providerID}/${model.modelID}`}
                      value={harnessModelSearchValue({
                        harness: model.harness,
                        model,
                      })}
                      onSelect={() =>
                        onSelect({
                          harnessID: model.harnessID,
                          harnessKind: model.harness.kind,
                          harnessLabel: model.harness.label,
                          providerID: model.providerID,
                          modelID: model.modelID,
                        })
                      }
                      title={adapterLabel(model.harness)}
                      className="gap-2"
                    >
                      <HarnessIcon kind={model.harness.kind} />
                      <span className="min-w-0 flex-1 truncate">{model.name}</span>
                      <span className="truncate font-mono text-[10px] text-muted-foreground">
                        {model.providerID}/{model.modelID}
                      </span>
                      {selected && <CheckIcon className="size-3.5" />}
                    </CommandItem>
                  )
                })}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  )
}
