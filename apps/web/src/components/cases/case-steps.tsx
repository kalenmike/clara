import { CheckCircleIcon, ClockIcon, XCircleIcon } from '@phosphor-icons/react'
import type { ClaraCaseStep } from '@clara/api-contract'
import { Badge } from '@clara/ui/components/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@clara/ui/components/card'
import { formatDateTime } from '@/lib/format'

export function CaseSteps({ steps }: { steps: readonly ClaraCaseStep[] }) {
  return (
    <Card className="py-4">
      <CardHeader className="px-4">
        <CardTitle className="text-sm">Tracker steps</CardTitle>
      </CardHeader>
      <CardContent className="px-4">
        {steps.length === 0 ? (
          <p className="text-xs text-muted-foreground">No tracker steps yet.</p>
        ) : (
          <ul className="space-y-2">
            {steps.map((step) => (
              <li key={step.step} className="space-y-1 text-xs">
                <div className="flex items-center gap-1.5">
                  <StepIcon status={step.status} error={step.error} />
                  <span className="min-w-0 flex-1 truncate font-medium">{step.step}</span>
                  <Badge variant={step.error ? 'destructive' : 'outline'} className="text-[10px]">
                    {step.status}
                  </Badge>
                </div>
                {(step.startedAt || step.finishedAt) && (
                  <p className="pl-5 font-mono text-[10px] text-muted-foreground">
                    {step.startedAt ? `started ${formatDateTime(step.startedAt)}` : 'not started'}
                    {step.finishedAt ? ` · finished ${formatDateTime(step.finishedAt)}` : ''}
                  </p>
                )}
                {step.error && (
                  <p className="break-words pl-5 text-[11px] text-destructive">{step.error}</p>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

function StepIcon({ status, error }: { status: string; error?: string }) {
  if (error) return <XCircleIcon className="size-3.5 shrink-0 text-destructive" />
  const value = status.toLowerCase()
  if (value.includes('complete') || value.includes('success') || value.includes('done')) {
    return <CheckCircleIcon className="size-3.5 shrink-0 text-emerald-500" />
  }
  if (value.includes('fail') || value.includes('error')) {
    return <XCircleIcon className="size-3.5 shrink-0 text-destructive" />
  }
  return <ClockIcon className="size-3.5 shrink-0 text-muted-foreground" />
}
