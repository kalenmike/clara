import { Bot, Check, Loader2, RefreshCw } from 'lucide-react'
import type { ClaraAgent } from '@clara/api-contract'
import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from '@clara/ui/components/dropdown-menu'
import type { AgentPickerStatus } from '@/features/agents/agent-picker-status'

export function AgentPickerMenu({
  status,
  primary,
  delegated,
  selectedAgent,
  refreshing,
  onRefresh,
  onSelectAgent,
}: {
  status: AgentPickerStatus
  primary: readonly ClaraAgent[]
  delegated: readonly ClaraAgent[]
  selectedAgent: string | undefined
  refreshing: boolean
  onRefresh: () => void
  onSelectAgent: (agentID: string) => void
}) {
  return (
    <>
      <AgentPickerNotice status={status} refreshing={refreshing} onRefresh={onRefresh} />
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
              <Bot className="size-3.5 text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <span className="block text-xs">{agent.name}</span>
                <span className="block truncate text-[10px] text-muted-foreground">
                  {agent.description}
                </span>
              </span>
              {agent.id === selectedAgent && <Check className="size-3.5" />}
            </DropdownMenuItem>
          ))}
        </>
      )}
      {delegated.length > 0 && (
        <>
          {primary.length > 0 && <DropdownMenuSeparator />}
          <DropdownMenuLabel>Subagents</DropdownMenuLabel>
          <div className="px-2 pb-1 text-[10px] text-muted-foreground">Invoked by the model</div>
          {delegated.map((agent) => (
            <DropdownMenuItem key={agent.id} disabled className="gap-2">
              <Bot className="size-3.5 text-muted-foreground" />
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
        <Loader2 className="size-3.5 animate-spin" />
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
          <Loader2 className="size-3.5 animate-spin" />
        ) : (
          <RefreshCw className="size-3.5 text-muted-foreground" />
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
