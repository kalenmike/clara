import { useMemo, useState, type ReactNode, type Ref } from 'react'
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
import { cn } from '@clara/ui/lib/utils'
import { HarnessIdentity, HarnessTabs } from '@/components/chat/harness-selector'
import { HarnessIcon } from '@/components/harness/harness-icon'
import {
  adapterLabel,
  defaultHarnessKind,
  harnessKindOptions,
  harnessModelSearchValue,
  harnessOptionSummary,
  isHarnessReady,
} from '@/features/models/harness-models'
import { useHarnessModelOptions } from '@/features/models/use-harness-models'
import { orderModelGroups, type PinnedModel } from '@/features/models/picker-order'
import { CheckIcon, WarningCircleIcon } from '@phosphor-icons/react'

export type HarnessModelSelection = {
  harnessID: string
  harnessKind: string
  harnessLabel: string
  providerID: string
  modelID: string
}

/**
 * The harness filter and the searchable model list. Mount it with its dialog:
 * the filter and the pinned model are fixed from the first render.
 */
export function ModelBrowser({
  harnesses,
  locked = false,
  started = false,
  currentKind,
  current,
  emptyMessage,
  searchRef,
  className,
  children,
  onSelect,
}: {
  /** The harnesses set up for this target, online or not. */
  harnesses: readonly ClaraHarnessConnection[]
  /** Only one harness applies, so there is nothing to filter. */
  locked?: boolean
  /** The thread has started and keeps its harness; shown beside its name. */
  started?: boolean
  /** The kind the target uses now, selected first when it is ready. */
  currentKind?: string
  current?: { harnessID?: string; providerID?: string; modelID?: string }
  emptyMessage?: ReactNode
  searchRef?: Ref<HTMLInputElement>
  /** Lays out the list and the children, below the harness row. */
  className?: string
  /** Shown beside or below the list. */
  children?: ReactNode
  onSelect: (selection: HarnessModelSelection) => void
}) {
  // `undefined` keeps the default filter; `null` is an explicit "All".
  const [choice, setChoice] = useState<string | null | undefined>(undefined)
  const [pinned] = useState<PinnedModel | null>(() =>
    current?.harnessID && current.providerID && current.modelID
      ? {
          harnessID: current.harnessID,
          providerID: current.providerID,
          modelID: current.modelID,
        }
      : null
  )
  const kinds = useMemo(() => harnessKindOptions(harnesses), [harnesses])
  const single = locked || kinds.length <= 1
  const kind = single
    ? undefined
    : choice === undefined
      ? defaultHarnessKind(kinds, currentKind)
      : (choice ?? undefined)
  // A locked thread keeps its own catalog, so a cached list still shows offline.
  const modelHarnesses = useMemo(
    () => (locked ? harnesses : harnesses.filter(isHarnessReady)),
    [harnesses, locked]
  )
  const options = useHarnessModelOptions(modelHarnesses, kind)
  const shownKind = single ? kinds[0] : kinds.find((option) => option.kind === kind)
  const unavailable = shownKind && shownKind.status !== 'ready' ? shownKind : undefined
  const groups = useMemo(
    () =>
      orderModelGroups(
        options.options.map(({ harness, model }) => ({
          ...model,
          harnessID: harness.harnessID,
          harness,
        })),
        pinned
      ),
    [options.options, pinned]
  )

  return (
    <>
      <div className="shrink-0">
        {single ? (
          <HarnessIdentity harnesses={harnesses} locked={started} />
        ) : (
          <HarnessTabs
            options={kinds}
            selected={kind}
            onSelect={(next) => setChoice(next ?? null)}
          />
        )}
      </div>
      <div className={cn('flex min-h-0 flex-1 flex-col', className)}>
        <Command className="h-auto min-h-40 min-w-0 flex-1 rounded-none! bg-transparent max-md:shrink-0">
          <CommandInput ref={searchRef} placeholder="Search models…" />
          <CommandList className="max-h-none min-h-0 flex-1 max-md:max-h-[38dvh]">
            <CommandEmpty>
              {unavailable ? (
                `${harnessOptionSummary(unavailable)}. Models load when it reconnects.`
              ) : options.pending ? (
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
          {options.failed && groups.length > 0 && (
            <div className="flex shrink-0 items-center gap-2 px-2 py-1 text-xs text-muted-foreground">
              <WarningCircleIcon className="size-3.5 shrink-0" />
              Some models could not load.
              <Button
                type="button"
                variant="link"
                size="sm"
                className="h-auto p-0 text-xs"
                onClick={options.refetch}
              >
                Try again
              </Button>
            </div>
          )}
        </Command>
        {children}
      </div>
    </>
  )
}
