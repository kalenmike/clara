import type { ClaraThreadMessageAssistantTool } from '@clara/api-contract'
import { WarningCircleIcon, CheckIcon, SpinnerIcon } from '@phosphor-icons/react'

type ToolStatus = ClaraThreadMessageAssistantTool['state']['status']

/** Running, done, or failed. A call still streaming its input counts as running. */
export function ToolStatusIcon({ status }: { status: ToolStatus }) {
  if (status === 'completed') {
    return (
      <CheckIcon
        role="img"
        aria-label="Done"
        className="size-3 shrink-0 text-muted-foreground/60"
      />
    )
  }
  if (status === 'error') {
    return (
      <WarningCircleIcon
        role="img"
        aria-label="Failed"
        className="size-3 shrink-0 text-destructive"
      />
    )
  }
  return (
    <SpinnerIcon
      role="img"
      aria-label="Running"
      className="size-3 shrink-0 animate-spin [animation-duration:2s] motion-reduce:animate-none"
    />
  )
}
