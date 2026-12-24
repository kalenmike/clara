import { useEffect, useRef } from 'react'
import type {
  ClaraAgent,
  ClaraModelVariant,
  ClaraThread,
  ClaraThreadModeOption,
} from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@clara/ui/components/select'
import { useAgents } from '@/features/catalog/use-catalog'
import { agentPickerStatus, type AgentPickerStatus } from '@/features/agents/agent-picker-status'
import { primaryAgents, subagents } from '@/features/agents/default-agent'
import type { StagedMode } from '@/features/chat/composer-staging'
import { useThreadModes } from '@/features/chat/use-chat'
import { useThreadVariants } from '@/features/models/use-thread-variants'
import { ArrowsClockwiseIcon, CaretRightIcon, SpinnerIcon } from '@phosphor-icons/react'

/** The staged or current choices of the next send, and how to change them. */
export type ThreadSettings = {
  /** The agent the next send will use, staged or current. */
  selectedAgent: string | undefined
  /** The staged mode, when one waits for the next send. */
  selectedMode?: StagedMode
  /** The variant the next send will use, staged or current. */
  selectedVariant: string
  /** The composer holds a choice that has not been sent yet. */
  staged: boolean
  onSelectAgent: (agentID: string) => void
  onSelectMode: (option: ClaraThreadModeOption) => void
  onSelectVariant: (variantID: string) => void
}

/** The model picker's lower half: variant, mode or agent, and subagents. */
export function ThreadSettingsSection({
  thread,
  harnessID,
  agentsSupported,
  settings,
  autoFocus,
  onDone,
}: {
  thread: ClaraThread | undefined
  harnessID?: string
  /** False when the harness has no agents, so an empty list is not a failure. */
  agentsSupported: boolean
  settings: ThreadSettings
  /** Focus the first setting once it has loaded. */
  autoFocus: boolean
  onDone: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const focused = useRef(false)
  const agentsQuery = useAgents(harnessID)
  const modesQuery = useThreadModes(thread?.id ?? '')
  const { variants } = useThreadVariants(thread, harnessID)
  const agents = agentsQuery.data ?? []
  const modes = modesQuery.data
  const hasModes = (modes?.options.length ?? 0) > 0
  const primary = hasModes ? [] : primaryAgents(agents)
  const status = hasModes
    ? 'ready'
    : modesQuery.isPending && primary.length === 0
      ? 'loading'
      : agentPickerStatus(agentsQuery)
  const settled = status !== 'loading' && (!thread || !modesQuery.isPending)

  useEffect(() => {
    if (!autoFocus || !settled || focused.current) return
    focused.current = true
    const target =
      ref.current?.querySelector<HTMLElement>('[role="combobox"]') ??
      ref.current?.querySelector<HTMLElement>('button')
    target?.focus()
  }, [autoFocus, settled])

  const refresh = () => {
    if (agentsQuery.isFetching || modesQuery.isFetching) return
    void agentsQuery.refetch()
    if (thread) void modesQuery.refetch()
  }

  const { selectedMode } = settings
  const selectedModeID =
    selectedMode?.optionID ??
    (selectedMode?.mode === 'plan'
      ? (modes?.options.find((option) => option.kind === 'plan')?.id ?? 'plan')
      : selectedMode?.mode === 'act'
        ? modes?.options.find((option) => option.kind === 'act')?.id
        : thread?.mode?.optionID)

  const delegated = subagents(agents)
  const hasSettings = variants.length > 0 || hasModes || primary.length > 0 || delegated.length > 0

  return (
    <div ref={ref} className="flex max-h-[45dvh] shrink-0 flex-col border-t">
      <ThreadSettingsControls
        status={agentsSupported ? status : 'ready'}
        groupLabel={modes?.groupLabel ?? 'Agent'}
        modes={modes?.options ?? []}
        primary={primary}
        delegated={delegated}
        variants={variants}
        selectedAgent={settings.selectedAgent}
        selectedModeID={selectedModeID}
        selectedVariant={settings.selectedVariant}
        refreshing={agentsQuery.isFetching || modesQuery.isFetching}
        onRefresh={refresh}
        onSelectAgent={settings.onSelectAgent}
        onSelectMode={settings.onSelectMode}
        onSelectVariant={settings.onSelectVariant}
      />
      <div className="flex shrink-0 items-center gap-3 px-4 py-2.5">
        <p className="min-w-0 flex-1 text-xs text-muted-foreground">
          {settings.staged
            ? 'Your changes apply on your next send.'
            : hasSettings
              ? 'The model changes right away; other settings apply on your next send.'
              : null}
        </p>
        <Button type="button" size="sm" className="max-md:h-11 max-md:px-4" onClick={onDone}>
          Done
        </Button>
      </div>
    </div>
  )
}

export function ThreadSettingsControls({
  status,
  groupLabel,
  modes,
  primary,
  delegated,
  variants,
  selectedAgent,
  selectedModeID,
  selectedVariant,
  refreshing,
  onRefresh,
  onSelectAgent,
  onSelectMode,
  onSelectVariant,
}: {
  status: AgentPickerStatus
  groupLabel: string
  modes: readonly ClaraThreadModeOption[]
  /** Selectable agents, for a harness that reports no modes. */
  primary: readonly ClaraAgent[]
  delegated: readonly ClaraAgent[]
  variants: readonly ClaraModelVariant[]
  selectedAgent: string | undefined
  selectedModeID: string | undefined
  selectedVariant: string
  refreshing: boolean
  onRefresh: () => void
  onSelectAgent: (agentID: string) => void
  onSelectMode: (option: ClaraThreadModeOption) => void
  onSelectVariant: (variantID: string) => void
}) {
  const choices =
    modes.length > 0
      ? modes.map(({ id, label, description }) => ({ id, label, description }))
      : primary.map(({ id, name, description }) => ({ id, label: name, description }))
  const label = modes.length > 0 ? groupLabel : 'Agent'
  const selectedID = modes.length > 0 ? selectedModeID : selectedAgent
  const selected = choices.find((choice) => choice.id === selectedID)
  const choose = (id: string) => {
    const mode = modes.find((option) => option.id === id)
    if (mode) onSelectMode(mode)
    else onSelectAgent(id)
  }

  if (
    status === 'ready' &&
    choices.length === 0 &&
    variants.length === 0 &&
    delegated.length === 0
  ) {
    return null
  }

  return (
    <div className="min-h-0 space-y-2.5 overflow-y-auto px-4 pt-3">
      {variants.length > 0 && (
        <div className="grid gap-1.5 sm:grid-cols-[8rem_1fr] sm:items-center">
          <span className="text-xs text-muted-foreground">Variant</span>
          <div role="group" aria-label="Variant" className="flex flex-wrap gap-1">
            {variants.map((variant) => (
              <Button
                key={variant.id}
                type="button"
                size="sm"
                variant={variant.id === selectedVariant ? 'secondary' : 'outline'}
                aria-pressed={variant.id === selectedVariant}
                className="aria-pressed:border-primary max-md:h-11 max-md:min-w-11"
                onClick={() => onSelectVariant(variant.id)}
              >
                {variant.id}
              </Button>
            ))}
          </div>
        </div>
      )}
      {choices.length > 0 && (
        <div className="grid gap-1.5 sm:grid-cols-[8rem_1fr] sm:items-center">
          <span className="text-xs text-muted-foreground">{label}</span>
          <Select value={selected?.id ?? ''} onValueChange={choose}>
            <SelectTrigger size="sm" aria-label={label} className="w-full max-md:h-11!">
              <SelectValue placeholder="Choose…">{selected?.label}</SelectValue>
            </SelectTrigger>
            <SelectContent position="popper" className="max-w-(--radix-select-trigger-width) p-1">
              {choices.map((choice) => (
                <SelectItem key={choice.id} value={choice.id} className="max-md:min-h-11">
                  <span className="flex min-w-0 flex-col">
                    <span className="text-xs">{choice.label}</span>
                    {choice.description && (
                      <span className="text-[10px] text-muted-foreground">
                        {choice.description}
                      </span>
                    )}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      <AgentsNotice status={status} refreshing={refreshing} onRefresh={onRefresh} />
      {delegated.length > 0 && (
        <Collapsible>
          <CollapsibleTrigger className="group/subagents flex min-h-7 items-center gap-1.5 rounded-md text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 max-md:min-h-11">
            <CaretRightIcon className="size-3 transition-transform group-data-[state=open]/subagents:rotate-90" />
            {delegated.length} {delegated.length === 1 ? 'subagent' : 'subagents'}
            <span className="font-normal">· invoked by the model</span>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <ul className="space-y-1.5 py-1 pl-4.5">
              {delegated.map((agent) => (
                <li key={agent.id} className="text-xs">
                  {agent.name}
                  {agent.description && (
                    <span className="block text-[10px] text-muted-foreground">
                      {agent.description}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  )
}

function AgentsNotice({
  status,
  refreshing,
  onRefresh,
}: {
  status: AgentPickerStatus
  refreshing: boolean
  onRefresh: () => void
}) {
  if (status === 'ready') return null
  if (status === 'loading') {
    return (
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <SpinnerIcon className="size-3.5 animate-spin" />
        Loading agents…
      </div>
    )
  }
  const failed = status === 'error'
  const idleLabel = failed ? 'Retry' : 'Refresh'
  const busyLabel = failed ? 'Retrying…' : 'Refreshing…'
  return (
    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
      {failed ? 'Could not load agents from this harness.' : 'No agents loaded from this harness.'}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="max-md:h-11"
        disabled={refreshing}
        onClick={onRefresh}
      >
        {refreshing ? <SpinnerIcon className="animate-spin" /> : <ArrowsClockwiseIcon />}
        {refreshing ? busyLabel : idleLabel}
      </Button>
    </div>
  )
}
