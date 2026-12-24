import type { ClaraThread, ClaraThreadModeOption } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@clara/ui/components/dropdown-menu'
import { AgentPickerMenu } from '@/components/chat/agent-picker-menu'
import { useAgents } from '@/features/catalog/use-catalog'
import { agentPickerStatus } from '@/features/agents/agent-picker-status'
import { primaryAgents, subagents } from '@/features/agents/default-agent'
import type { StagedMode } from '@/features/chat/composer-staging'
import { useThreadModes } from '@/features/chat/use-chat'
import { useThreadVariants } from '@/features/models/use-thread-variants'
import { GearIcon } from '@phosphor-icons/react'

export function AgentPicker({
  thread,
  harnessID,
  selectedAgent,
  selectedMode,
  selectedVariant,
  staged,
  onSelectAgent,
  onSelectMode,
  onSelectVariant,
  open,
  onOpenChange,
}: {
  thread: ClaraThread | undefined
  /** The thread's harness, so the picker lists that harness's agents. */
  harnessID?: string
  /** The agent the next send will use, staged or current. */
  selectedAgent: string | undefined
  /** The mode the next send will use, staged or current. */
  selectedMode?: StagedMode
  /** The variant the next send will use, staged or current. */
  selectedVariant: string
  /** The composer holds a choice that has not been sent yet. */
  staged: boolean
  onSelectAgent: (agentID: string) => void
  onSelectMode: (option: ClaraThreadModeOption) => void
  onSelectVariant: (variantID: string) => void
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const agentsQuery = useAgents(harnessID)
  const modesQuery = useThreadModes(thread?.id ?? '', open)
  const { variants } = useThreadVariants(thread, harnessID)
  const agents = agentsQuery.data ?? []
  const modes = modesQuery.data
  const delegated = subagents(agents)
  const hasModes = (modes?.options.length ?? 0) > 0
  const primary = hasModes ? [] : primaryAgents(agents)
  const status = hasModes
    ? 'ready'
    : modesQuery.isPending && primaryAgents(agents).length === 0
      ? 'loading'
      : agentPickerStatus(agentsQuery)
  const refreshing = (agentsQuery.isFetching || modesQuery.isFetching) && status !== 'loading'

  // The control is always visible: an empty or failed catalog is a state of the
  // menu, not a reason to remove the way back to a retry.
  const refresh = () => {
    if (agentsQuery.isFetching || modesQuery.isFetching) return
    void agentsQuery.refetch()
    if (thread) void modesQuery.refetch()
  }

  const handleOpenChange = (next: boolean) => {
    onOpenChange(next)
    if (next && (status === 'empty' || status === 'error')) refresh()
  }

  const selectedModeID =
    selectedMode?.optionID ??
    (selectedMode?.mode === 'plan'
      ? (modes?.options.find((option) => option.kind === 'plan')?.id ?? 'plan')
      : selectedMode?.mode === 'act'
        ? modes?.options.find((option) => option.kind === 'act')?.id
        : thread?.mode?.optionID)
  const title = staged ? 'Your mode and variant choices apply when you send' : 'Thread settings'

  return (
    <DropdownMenu open={open} onOpenChange={handleOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          title={title}
          className="relative h-full w-10 shrink-0 rounded-none text-muted-foreground focus-visible:z-10 md:w-8"
        >
          <GearIcon className="size-5 md:size-3.5" />
          <span className="sr-only">Thread settings</span>
          {staged && (
            <span
              aria-hidden="true"
              className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-primary"
            />
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="end" className="w-64 max-h-[60vh] overflow-y-auto">
        <AgentPickerMenu
          status={status}
          groupLabel={modes?.groupLabel ?? 'Agent'}
          modes={modes?.options ?? []}
          primary={primary}
          delegated={delegated}
          variants={variants}
          selectedAgent={selectedAgent}
          selectedModeID={selectedModeID}
          selectedVariant={selectedVariant}
          refreshing={refreshing}
          onRefresh={refresh}
          onSelectAgent={onSelectAgent}
          onSelectMode={onSelectMode}
          onSelectVariant={onSelectVariant}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
