import { useEffect, useRef, type ReactNode } from 'react'
import type { ClaraAgent, ClaraModelVariant, ClaraThreadModeOption } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import { Heading, List, ListItem, Text } from '@clara/ui/components/typography'
import { cn } from '@clara/ui/lib/utils'
import { ThreadModeIcon } from '@/components/threads/thread-mode-icon'
import type { AgentPickerStatus } from '@/features/agents/agent-picker-status'
import {
  ArrowsClockwiseIcon,
  CaretRightIcon,
  CheckIcon,
  RobotIcon,
  SlidersHorizontalIcon,
  SpinnerIcon,
} from '@phosphor-icons/react'

/** How many of the four bars an effort level fills. Other variants get sliders. */
const EFFORT_LEVELS: Record<string, number> = {
  minimal: 1,
  low: 1,
  medium: 2,
  high: 3,
  xhigh: 4,
  max: 4,
}

const BAR_HEIGHTS = ['h-1.5', 'h-2', 'h-2.5', 'h-3.5']

function VariantIcon({ id, selected }: { id: string; selected: boolean }) {
  const level = EFFORT_LEVELS[id]
  if (level === undefined) {
    return (
      <SlidersHorizontalIcon
        aria-hidden="true"
        className={cn('size-4 shrink-0', selected ? 'text-primary' : 'text-muted-foreground')}
      />
    )
  }
  return (
    <span aria-hidden="true" className="flex size-4 shrink-0 items-end justify-center gap-0.5">
      {BAR_HEIGHTS.map((height, index) => (
        <span
          key={height}
          className={cn(
            'w-[0.15625rem] rounded-full',
            height,
            index >= level ? 'bg-foreground/15' : selected ? 'bg-primary' : 'bg-foreground/60'
          )}
        />
      ))}
    </span>
  )
}

function ChoiceRow({
  icon,
  label,
  description,
  selected,
  onSelect,
}: {
  icon: ReactNode
  label: string
  description?: string
  selected: boolean
  onSelect: () => void
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      aria-pressed={selected}
      onClick={onSelect}
      className="flex h-auto w-full items-center justify-start gap-2.5 rounded-control px-2 py-1.5 text-left font-normal outline-none hover:state-hover focus-visible:ring-2 focus-visible:ring-ring/50 aria-pressed:state-selected max-md:min-h-11"
    >
      <span className="flex size-7 shrink-0 items-center justify-center rounded-control border bg-background">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <Text as="span" variant="caption" weight="medium" className="block truncate">
          {label}
        </Text>
        {description && (
          <Text
            as="span"
            variant="micro"
            tone="muted"
            className="block truncate"
            title={description}
          >
            {description}
          </Text>
        )}
      </span>
      {selected && <CheckIcon aria-hidden="true" className="size-3.5 shrink-0" />}
    </Button>
  )
}

/** The chosen model's variants and its harness's modes, agents, and subagents. */
export function ModelSettingsPanel({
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
  autoFocus = false,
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
  /** Focus the selected mode once the choices have loaded. */
  autoFocus?: boolean
  onRefresh: () => void
  onSelectAgent: (agentID: string) => void
  onSelectMode: (option: ClaraThreadModeOption) => void
  onSelectVariant: (variantID: string) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const focused = useRef(false)
  useEffect(() => {
    if (!autoFocus || status === 'loading' || focused.current) return
    focused.current = true
    const target =
      ref.current?.querySelector<HTMLElement>('button[aria-pressed="true"]') ??
      ref.current?.querySelector<HTMLElement>('button')
    target?.focus()
  }, [autoFocus, status])

  const empty =
    modes.length + primary.length + variants.length + delegated.length === 0 && status === 'ready'

  return (
    <div
      ref={ref}
      className="space-y-4 p-2 pt-3 max-md:shrink-0 max-md:border-t md:w-72 md:shrink-0 md:overflow-y-auto md:border-l"
    >
      {empty && (
        <Text as="p" variant="caption" tone="muted" className="px-2 py-6 text-center">
          This model has no extra settings.
        </Text>
      )}
      {(modes.length > 0 || primary.length > 0) && (
        <section role="group" aria-label={modes.length > 0 ? groupLabel : 'Agent'}>
          <Heading
            level={3}
            variant="caption"
            className="px-2 pb-1 font-medium text-muted-foreground"
          >
            {modes.length > 0 ? groupLabel : 'Agent'}
          </Heading>
          <div className="space-y-0.5">
            {modes.map((option) => (
              <ChoiceRow
                key={option.id}
                icon={<ThreadModeIcon kind={option.kind} className="size-4" />}
                label={option.label}
                description={option.description}
                selected={option.id === selectedModeID}
                onSelect={() => onSelectMode(option)}
              />
            ))}
            {primary.map((agent) => (
              <ChoiceRow
                key={agent.id}
                icon={<RobotIcon className="size-4 text-muted-foreground" />}
                label={agent.name}
                description={agent.description}
                selected={agent.id === selectedAgent}
                onSelect={() => onSelectAgent(agent.id)}
              />
            ))}
          </div>
        </section>
      )}
      <AgentsNotice status={status} refreshing={refreshing} onRefresh={onRefresh} />
      {variants.length > 0 && (
        <section role="group" aria-label="Variant">
          <Heading
            level={3}
            variant="caption"
            className="px-2 pb-1 font-medium text-muted-foreground"
          >
            Variant
          </Heading>
          <div className="grid grid-cols-2 gap-1.5 px-2">
            {variants.map((variant) => {
              const selected = variant.id === selectedVariant
              return (
                <Button
                  key={variant.id}
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-pressed={selected}
                  onClick={() => onSelectVariant(variant.id)}
                  className="flex h-8 min-w-0 items-center justify-start gap-2 rounded-control border border-border px-2.5 font-medium outline-none hover:state-hover focus-visible:ring-2 focus-visible:ring-ring/50 aria-pressed:border-primary aria-pressed:bg-primary/10 max-md:h-11"
                >
                  <VariantIcon id={variant.id} selected={selected} />
                  <Text as="span" variant="inherit" weight="medium" className="truncate capitalize">
                    {variant.id}
                  </Text>
                </Button>
              )
            })}
          </div>
        </section>
      )}
      {delegated.length > 0 && <Subagents agents={delegated} />}
    </div>
  )
}

function Subagents({ agents }: { agents: readonly ClaraAgent[] }) {
  return (
    <Collapsible>
      <CollapsibleTrigger className="group/subagents flex min-h-7 w-full items-center gap-1.5 rounded-control px-2 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 max-md:min-h-11">
        <CaretRightIcon className="size-3 transition-transform group-data-[state=open]/subagents:rotate-90" />
        <Text as="span" variant="caption" weight="medium">
          {agents.length} {agents.length === 1 ? 'subagent' : 'subagents'}
        </Text>
        <Text as="span" variant="micro" className="ml-auto">
          Invoked by the model
        </Text>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <List plain className="space-y-1.5 px-2 py-1.5">
          {agents.map((agent) => (
            <ListItem key={agent.id} className="flex items-start gap-2">
              <RobotIcon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
              <Text as="span" variant="caption" className="min-w-0">
                {agent.name}
                {agent.description && (
                  <Text as="span" variant="micro" tone="muted" className="line-clamp-2">
                    {agent.description}
                  </Text>
                )}
              </Text>
            </ListItem>
          ))}
        </List>
      </CollapsibleContent>
    </Collapsible>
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
      <Text as="div" variant="caption" tone="muted" className="flex items-center gap-2 px-2">
        <SpinnerIcon className="size-3.5 animate-spin" />
        Loading agents…
      </Text>
    )
  }
  const failed = status === 'error'
  const idleLabel = failed ? 'Retry' : 'Refresh'
  const busyLabel = failed ? 'Retrying…' : 'Refreshing…'
  return (
    <Text
      as="div"
      variant="caption"
      tone="muted"
      className="flex items-center justify-between gap-2 px-2"
    >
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
    </Text>
  )
}
