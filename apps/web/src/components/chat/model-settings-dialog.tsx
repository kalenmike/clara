import { useMemo, useRef, useState } from 'react'
import type { ClaraHarnessConnection, ClaraModelRef, ClaraThread } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@clara/ui/components/dialog'
import { ModelBrowser, type HarnessModelSelection } from '@/components/chat/model-browser'
import { ModelSettingsPanel } from '@/components/chat/model-settings-panel'
import { carriedMode, modeOptionID, stagedModeFor } from '@/features/agents/pending-mode'
import { useHarnessModes } from '@/features/agents/use-harness-modes'
import { modelVariant, type StagedMode } from '@/features/chat/composer-staging'
import { threadModeOf } from '@/features/chat/thread-mode'
import { useModelVariants } from '@/features/models/use-model-variants'
import { useIsTouchDevice } from '@/hooks/use-is-touch-device'

/** What Done hands back. Only the parts the person changed are set. */
export type ModelSettingsResult = {
  harnessID: string | undefined
  model?: ClaraModelRef
  mode?: StagedMode
  agent?: string
}

type Props = {
  thread: ClaraThread | undefined
  harnessID: string | undefined
  harnesses: readonly ClaraHarnessConnection[]
  /** The thread cannot move to another harness right now. */
  locked: boolean
  /** The thread has started, so its harness is fixed. */
  started: boolean
  /** The model, mode, and agent the next send uses before any change here. */
  model: ClaraModelRef | undefined
  mode: StagedMode | undefined
  agent: string | undefined
  /** Open on the settings instead of the model search. */
  focusSettings: boolean
  onDone: (result: ModelSettingsResult) => void
}

/** Choose the model and settings of the next send. Nothing changes until Done. */
export function ModelSettingsDialog({
  open,
  onOpenChange,
  ...props
}: Props & { open: boolean; onOpenChange: (open: boolean) => void }) {
  const contentRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const touch = useIsTouchDevice()

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        ref={contentRef}
        showCloseButton={false}
        className="flex max-h-[85dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl md:h-[min(36rem,85dvh)] md:max-w-3xl"
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          // Searching first would cover half a phone with the keyboard.
          if (props.focusSettings || touch) contentRef.current?.focus()
          else searchRef.current?.focus()
        }}
      >
        <DialogTitle className="sr-only">Model and settings</DialogTitle>
        <DialogDescription className="sr-only">
          Choose the model and settings for your next send.
        </DialogDescription>
        <PendingSettings {...props} searchRef={searchRef} onCancel={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

/** Mounted with the open dialog, so every opening starts from the current state. */
function PendingSettings({
  thread,
  harnessID,
  harnesses,
  locked,
  started,
  model,
  mode,
  agent,
  focusSettings,
  searchRef,
  onCancel,
  onDone,
}: Props & { searchRef: React.RefObject<HTMLInputElement | null>; onCancel: () => void }) {
  const [picked, setPicked] = useState<HarnessModelSelection | null>(null)
  const [variant, setVariant] = useState<string | undefined>(undefined)
  // Modes belong to a harness, so trying another one keeps the first choice.
  const [choices, setChoices] = useState<Record<string, { mode?: StagedMode; agent?: string }>>({})

  const targetID = picked?.harnessID ?? harnessID
  const away = targetID !== harnessID
  const target = harnesses.find((harness) => harness.harnessID === targetID)
  const base = useMemo<ClaraModelRef | undefined>(
    () => (picked ? { id: picked.modelID, providerID: picked.providerID } : model),
    [model, picked]
  )
  const resolved = useModelVariants(targetID, base)
  const wanted = variant ?? modelVariant(model)
  // A variant follows the person to another model only where that model has it.
  const nextVariant =
    picked && !resolved.variants.some((item) => item.id === wanted) ? 'default' : wanted

  const modes = useHarnessModes(thread, targetID, target?.capabilities.agents !== false)
  const choice = targetID ? choices[targetID] : undefined
  const current = threadModeOf(thread)
  const carried = away && targetID ? carriedMode(current, mode, targetID) : mode
  const setChoice = (next: { mode?: StagedMode; agent?: string }) => {
    if (targetID) setChoices((all) => ({ ...all, [targetID]: next }))
  }

  const done = () =>
    onDone({
      harnessID: targetID,
      ...(base && (picked || variant !== undefined)
        ? { model: { id: base.id, providerID: base.providerID, variant: nextVariant } }
        : {}),
      ...(choice?.mode ? { mode: choice.mode } : away && carried ? { mode: carried } : {}),
      ...(choice?.agent ? { agent: choice.agent } : {}),
    })

  const selected = {
    harnessID: targetID,
    providerID: resolved.model?.providerID ?? base?.providerID,
    modelID: resolved.model?.modelID ?? base?.id,
  }

  return (
    <>
      <ModelBrowser
        harnesses={harnesses}
        locked={locked}
        started={started}
        currentKind={harnesses.find((item) => item.harnessID === harnessID)?.kind || undefined}
        current={selected}
        searchRef={searchRef}
        emptyMessage="No visible models. Enable one in Settings → Models."
        className="md:flex-row max-md:overflow-y-auto"
        onSelect={(selection) => {
          // Choosing the selected model confirms it, so Enter twice picks and closes.
          if (
            selection.harnessID === selected.harnessID &&
            selection.providerID === selected.providerID &&
            selection.modelID === selected.modelID
          ) {
            done()
            return
          }
          setPicked(selection)
        }}
      >
        <ModelSettingsPanel
          status={modes.status}
          groupLabel={modes.groupLabel}
          modes={modes.modes}
          primary={modes.primary}
          delegated={modes.delegated}
          variants={resolved.variants}
          selectedAgent={choice?.agent ?? (away ? undefined : (agent ?? thread?.agent))}
          selectedModeID={modeOptionID(
            modes.modes,
            choice?.mode ?? carried,
            away ? undefined : current
          )}
          selectedVariant={nextVariant}
          refreshing={modes.refreshing}
          autoFocus={focusSettings}
          onRefresh={modes.refresh}
          onSelectAgent={(id) => setChoice({ agent: id })}
          onSelectMode={(option) => setChoice({ mode: stagedModeFor(option) })}
          onSelectVariant={setVariant}
        />
      </ModelBrowser>
      <div className="flex shrink-0 justify-end gap-2 border-t px-4 py-2.5">
        <Button
          type="button"
          variant="ghost"
          className="max-md:h-11 max-md:px-4"
          onClick={onCancel}
        >
          Cancel
        </Button>
        <Button type="button" className="max-md:h-11 max-md:px-5" onClick={done}>
          Done
        </Button>
      </div>
    </>
  )
}
