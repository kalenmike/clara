import { useState } from 'react'
import { Badge } from '@clara/ui/components/badge'
import { ActivityDisclosure } from '@/components/chat/activity-disclosure'
import { useFindReveal, useSegmentRanges } from '@/components/chat/find-highlight'
import { HighlightedText } from '@/components/chat/highlighted-text'
import type { guardianDecision, guardianRequest } from '@/features/chat/codex-guardian'

function GuardianText({ text, segmentID }: { text: string; segmentID: string }) {
  const ranges = useSegmentRanges(segmentID)
  return <HighlightedText text={text} ranges={ranges} segmentID={segmentID} />
}

export function GuardianDecision({
  decision,
  segmentID,
}: {
  decision: NonNullable<ReturnType<typeof guardianDecision>>
  segmentID: string
}) {
  return (
    <div className="space-y-2.5">
      <p className="text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap">
        <GuardianText text={decision.rationale} segmentID={segmentID} />
      </p>
      <dl className="flex flex-wrap gap-1.5">
        {decision.fields.map(({ label, value }, index) => (
          <Badge key={index} asChild variant="secondary" className="h-auto max-w-full flex-wrap">
            <div>
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="min-w-0 wrap-anywhere whitespace-pre-wrap">
                <GuardianText text={value} segmentID={`${segmentID}:field:${index}`} />
              </dd>
            </div>
          </Badge>
        ))}
      </dl>
    </div>
  )
}

export function GuardianRequest({
  request,
  segmentID,
}: {
  request: ReturnType<typeof guardianRequest>
  segmentID: string
}) {
  const [contextOpen, setContextOpen] = useState(false)
  const revealContext = useFindReveal(`${segmentID}:context:`)
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-medium">Approval request</h3>
      <GuardianFields fields={request.fields} segmentPrefix={`${segmentID}:field`} />
      {request.context.length > 0 && (
        <ActivityDisclosure
          label="Review context"
          open={contextOpen || revealContext}
          onOpenChange={setContextOpen}
        >
          <GuardianFields fields={request.context} segmentPrefix={`${segmentID}:context`} />
        </ActivityDisclosure>
      )}
    </div>
  )
}

function GuardianFields({
  fields,
  segmentPrefix,
}: {
  fields: ReturnType<typeof guardianRequest>['fields']
  segmentPrefix: string
}) {
  return (
    <dl className="space-y-2 rounded-md bg-muted/40 px-3 py-2">
      {fields.map(({ label, value }, index) => (
        <div key={index}>
          <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
          <dd className="font-mono text-xs leading-relaxed wrap-anywhere whitespace-pre-wrap">
            <GuardianText text={value} segmentID={`${segmentPrefix}:${index}`} />
          </dd>
        </div>
      ))}
    </dl>
  )
}
