import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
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
import { useIsTouchDevice } from '@/hooks/use-is-touch-device'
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
  locked = false,
  started = false,
  currentKind,
  current,
  title,
  description,
  emptyMessage,
  settings,
  focusSettings = false,
  onSelect,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The harnesses set up for this target, online or not. */
  harnesses: readonly ClaraHarnessConnection[]
  /** Only one harness applies, so there is nothing to filter. */
  locked?: boolean
  /** The thread has started and keeps its harness; shown beside its name. */
  started?: boolean
  /** The kind the target uses now, selected first when it is ready. */
  currentKind?: string
  current?: { harnessID?: string; providerID?: string; modelID?: string }
  title: string
  description?: ReactNode
  emptyMessage?: ReactNode
  /** Settings of the current model, hidden while another harness is browsed. */
  settings?: ReactNode
  /** The settings take focus on open instead of the search field. */
  focusSettings?: boolean
  onSelect: (selection: HarnessModelSelection) => void
}) {
  // `undefined` keeps the default filter; `null` is an explicit "All".
  const [choice, setChoice] = useState<string | null | undefined>(undefined)
  const [pinned, setPinned] = useState<PinnedModel | null>(null)
  const wasOpen = useRef(false)
  const contentRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const touch = useIsTouchDevice()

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
  const showSettings = settings != null && (kind === undefined || kind === currentKind)

  useLayoutEffect(() => {
    if (open && !wasOpen.current) {
      setChoice(undefined)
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
  }, [current, open])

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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        ref={contentRef}
        className="flex max-h-[85dvh] flex-col gap-0 overflow-x-hidden overflow-y-auto p-0 sm:max-w-xl"
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          // Searching first would cover half a phone with the keyboard.
          if (focusSettings || touch) contentRef.current?.focus()
          else searchRef.current?.focus()
        }}
      >
        <DialogHeader className="shrink-0 gap-1.5 px-4 pt-4 pr-12 pb-3">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{resolvedDescription}</DialogDescription>
        </DialogHeader>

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

        <Command className="h-auto min-h-40 flex-1 rounded-none!">
          <CommandInput ref={searchRef} placeholder="Search models…" />
          <CommandList className="max-h-[50dvh] min-h-0 flex-1">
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
        </Command>

        {showSettings && settings}
      </DialogContent>
    </Dialog>
  )
}
