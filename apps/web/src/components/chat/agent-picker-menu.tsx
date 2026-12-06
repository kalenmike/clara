import type { ClaraAgent, ClaraModelVariant, ClaraThreadModeOption } from '@clara/api-contract'
import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from '@clara/ui/components/dropdown-menu'
import type { AgentPickerStatus } from '@/features/agents/agent-picker-status'
import {
  RobotIcon,
  CheckIcon,
  SpinnerIcon,
  ArrowsClockwiseIcon,
  ClipboardTextIcon,
  PencilIcon,
  SlidersHorizontalIcon,
} from '@phosphor-icons/react'

export function AgentPickerMenu({
  status,
  groupLabel = 'Agent',
  modes = [],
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
  groupLabel?: string
  modes?: readonly ClaraThreadModeOption[]
  primary: readonly ClaraAgent[]
  delegated: readonly ClaraAgent[]
  variants: readonly ClaraModelVariant[]
  selectedAgent: string | undefined
  selectedModeID?: string
  selectedVariant: string
  refreshing: boolean
  onRefresh: () => void
  onSelectAgent: (agentID: string) => void
  onSelectMode: (option: ClaraThreadModeOption) => void
  onSelectVariant: (variantID: string) => void
}) {
  return (
    <>
      <AgentPickerNotice status={status} refreshing={refreshing} onRefresh={onRefresh} />
      {modes.length > 0 && (
        <>
          <DropdownMenuLabel>{groupLabel}</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {modes.map((option) => {
            const Icon =
              option.kind === 'plan'
                ? ClipboardTextIcon
                : option.kind === 'act'
                  ? PencilIcon
                  : SlidersHorizontalIcon
            return (
              <DropdownMenuItem
                key={option.id}
                onSelect={() => onSelectMode(option)}
                className="gap-2"
              >
                <Icon className="size-3.5 text-muted-foreground" />
                <span className="min-w-0 flex-1">
                  <span className="block text-xs">{option.label}</span>
                  {option.description && (
                    <span className="block truncate text-[10px] text-muted-foreground">
                      {option.description}
                    </span>
                  )}
                </span>
                {option.id === selectedModeID && <CheckIcon className="size-3.5" />}
              </DropdownMenuItem>
            )
          })}
        </>
      )}
      {primary.length > 0 && (
        <>
          <DropdownMenuLabel>Agent</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {primary.map((agent) => (
            <DropdownMenuItem
              key={agent.id}
              onSelect={() => onSelectAgent(agent.id)}
              className="gap-2"
            >
              <RobotIcon className="size-3.5 text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <span className="block text-xs">{agent.name}</span>
                <span className="block truncate text-[10px] text-muted-foreground">
                  {agent.description}
                </span>
              </span>
              {agent.id === selectedAgent && <CheckIcon className="size-3.5" />}
            </DropdownMenuItem>
          ))}
        </>
      )}
      <VariantSection
        variants={variants}
        selectedVariant={selectedVariant}
        separated={primary.length > 0 || modes.length > 0}
        onSelectVariant={onSelectVariant}
      />
      {delegated.length > 0 && (
        <>
          {(primary.length > 0 || modes.length > 0 || variants.length > 0) && (
            <DropdownMenuSeparator />
          )}
          <DropdownMenuLabel>Subagents</DropdownMenuLabel>
          <div className="px-2 pb-1 text-[10px] text-muted-foreground">Invoked by the model</div>
          {delegated.map((agent) => (
            <DropdownMenuItem key={agent.id} disabled className="gap-2">
              <RobotIcon className="size-3.5 text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <span className="block text-xs">{agent.name}</span>
                <span className="block truncate text-[10px] text-muted-foreground">
                  {agent.description}
                </span>
              </span>
            </DropdownMenuItem>
          ))}
        </>
      )}
    </>
  )
}

function VariantSection({
  variants,
  selectedVariant,
  separated,
  onSelectVariant,
}: {
  variants: readonly ClaraModelVariant[]
  selectedVariant: string
  separated: boolean
  onSelectVariant: (variantID: string) => void
}) {
  if (variants.length === 0) return null

  return (
    <>
      {separated && <DropdownMenuSeparator />}
      <DropdownMenuLabel>Variant</DropdownMenuLabel>
      <DropdownMenuSeparator />
      {variants.map((variant) => (
        <DropdownMenuItem
          key={variant.id}
          onSelect={() => onSelectVariant(variant.id)}
          className="gap-2"
        >
          <SlidersHorizontalIcon className="size-3.5 text-muted-foreground" />
          <span className="min-w-0 flex-1 text-xs">{variant.id}</span>
          {variant.id === selectedVariant && <CheckIcon className="size-3.5" />}
        </DropdownMenuItem>
      ))}
    </>
  )
}

function AgentPickerNotice({
  status,
  refreshing,
  onRefresh,
}: {
  status: AgentPickerStatus
  refreshing: boolean
  onRefresh: () => void
}) {
  if (status === 'loading') {
    return (
      <div className="flex items-center gap-2 px-2 py-1.5 text-xs text-muted-foreground">
        <SpinnerIcon className="size-3.5 animate-spin" />
        Loading agents…
      </div>
    )
  }

  if (status !== 'error' && status !== 'empty') return null

  return (
    <>
      <div className="px-2 py-1.5 text-xs text-muted-foreground">
        {status === 'error'
          ? 'Could not load agents from this harness.'
          : 'No agents loaded from this harness.'}
      </div>
      <DropdownMenuItem
        disabled={refreshing}
        onSelect={(event) => {
          event.preventDefault()
          onRefresh()
        }}
        className="gap-2"
      >
        {refreshing ? (
          <SpinnerIcon className="size-3.5 animate-spin" />
        ) : (
          <ArrowsClockwiseIcon className="size-3.5 text-muted-foreground" />
        )}
        {refreshing
          ? status === 'error'
            ? 'Retrying…'
            : 'Refreshing…'
          : status === 'error'
            ? 'Retry'
            : 'Refresh'}
      </DropdownMenuItem>
    </>
  )
}
