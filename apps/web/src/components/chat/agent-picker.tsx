import { Settings } from 'lucide-react'
import type { ClaraSession } from '@clara/api-contract'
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
import { useSwitchAgent } from '@/features/chat/use-chat'
import { useSessionVariants } from '@/features/models/use-session-variants'

export function AgentPicker({
  session,
  harnessID,
  open,
  onOpenChange,
}: {
  session: ClaraSession | undefined
  /** The session's harness, so the picker lists that harness's agents. */
  harnessID?: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const agentsQuery = useAgents(harnessID)
  const switchAgent = useSwitchAgent(session?.id ?? '')
  const { variants, currentVariant, selectVariant } = useSessionVariants(session, harnessID)
  const agents = agentsQuery.data ?? []
  const primary = primaryAgents(agents)
  const delegated = subagents(agents)
  const status = agentPickerStatus(agentsQuery)
  const refreshing = agentsQuery.isFetching && status !== 'loading'

  // The control is always visible: an empty or failed catalog is a state of the
  // menu, not a reason to remove the way back to a retry.
  const refresh = () => {
    if (agentsQuery.isFetching) return
    void agentsQuery.refetch()
  }

  const handleOpenChange = (next: boolean) => {
    onOpenChange(next)
    if (next && (status === 'empty' || status === 'error')) refresh()
  }

  const label = session?.agent ?? (primary[0]?.id || 'Agents')

  return (
    <DropdownMenu open={open} onOpenChange={handleOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-10 w-10 max-w-10 min-w-0 shrink justify-center gap-0 px-0 text-muted-foreground sm:h-8 sm:w-auto sm:max-w-36 sm:justify-start sm:gap-1.5 sm:px-2.5"
        >
          <Settings className="size-5 sm:size-3.5" />
          <span className="truncate text-xs text-foreground max-md:sr-only">{label}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="end" className="w-64 max-h-[60vh] overflow-y-auto">
        <AgentPickerMenu
          status={status}
          primary={primary}
          delegated={delegated}
          variants={variants}
          selectedAgent={session?.agent}
          selectedVariant={currentVariant}
          refreshing={refreshing}
          onRefresh={refresh}
          onSelectAgent={(agentID) => switchAgent.mutate(agentID)}
          onSelectVariant={selectVariant}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
