import { Bot } from 'lucide-react'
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
          className="max-w-24 min-w-0 shrink gap-1.5 text-muted-foreground max-md:h-11 max-sm:w-11 max-sm:justify-center max-sm:gap-0 max-sm:px-0 sm:max-w-36"
        >
          <Bot className="size-3.5 max-md:size-4" />
          <span className="truncate text-xs text-foreground max-sm:sr-only">{label}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="end" className="w-64">
        <AgentPickerMenu
          status={status}
          primary={primary}
          delegated={delegated}
          selectedAgent={session?.agent}
          refreshing={refreshing}
          onRefresh={refresh}
          onSelectAgent={(agentID) => switchAgent.mutate(agentID)}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
