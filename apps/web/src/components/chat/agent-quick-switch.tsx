import { Bot, ChevronDown } from 'lucide-react'
import { toast } from 'sonner'
import type { ClaraSession } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@clara/ui/components/dropdown-menu'
import { AgentPickerMenu } from '@/components/chat/agent-picker-menu'
import { agentPickerStatus } from '@/features/agents/agent-picker-status'
import { primaryAgents } from '@/features/agents/default-agent'
import { useAgents } from '@/features/catalog/use-catalog'
import { isLocationRecoveryError } from '@/features/chat/location-recovery'
import { useSwitchAgent } from '@/features/chat/use-chat'
import { describeConnectionError } from '@clara/sdk'

/**
 * The status bar's immediate agent switch. Unlike the composer's staged
 * picker, choosing an agent here switches the session right away. Only primary
 * agents appear; variants stay in the composer and subagents are model-invoked.
 */
export function AgentQuickSwitch({
  session,
  harnessID,
  onSwitched,
}: {
  session: ClaraSession
  harnessID?: string
  /** Called after the switch succeeds so the composer can drop its staged agent. */
  onSwitched?: (agentID: string) => void
}) {
  const agentsQuery = useAgents(harnessID ?? session.harnessID)
  const agents = primaryAgents(agentsQuery.data)
  const status = agentPickerStatus(agentsQuery)
  const refreshing = agentsQuery.isFetching && status !== 'loading'
  const switchAgent = useSwitchAgent(session.id)
  const agent = session.agent?.trim() || 'build'

  const refresh = () => {
    if (agentsQuery.isFetching) return
    void agentsQuery.refetch()
  }

  const handleOpenChange = (open: boolean) => {
    if (open && (status === 'empty' || status === 'error')) refresh()
  }

  const selectAgent = (agentID: string) => {
    if (agentID === session.agent) {
      // Selecting the current agent cancels a staged composer choice.
      onSwitched?.(agentID)
      return
    }
    switchAgent.mutate(agentID, {
      onSuccess: () => onSwitched?.(agentID),
      onError: (cause) => {
        if (isLocationRecoveryError(cause)) return
        toast.error('Could not switch agents', {
          description: describeConnectionError(cause),
        })
      },
    })
  }

  return (
    <DropdownMenu onOpenChange={handleOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          title={`Active agent: ${agent}. Switch agent`}
          className="h-5 shrink-0 gap-1 rounded px-1 text-[10px] font-medium text-foreground/80 max-md:h-9 max-md:gap-1.5 max-md:px-2 max-md:text-xs md:h-6 md:text-xs"
        >
          <Bot className="size-3 max-md:size-4" aria-hidden="true" />
          <span>{agent}</span>
          <ChevronDown className="size-2.5 opacity-60 max-md:size-3.5" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="bottom"
        align="start"
        className="w-64 max-h-[60vh] overflow-y-auto"
      >
        <AgentPickerMenu
          status={status}
          primary={agents}
          delegated={[]}
          variants={[]}
          selectedAgent={session.agent}
          selectedVariant="default"
          refreshing={refreshing}
          onRefresh={refresh}
          onSelectAgent={selectAgent}
          onSelectVariant={() => undefined}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
