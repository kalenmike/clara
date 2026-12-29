import { useState } from 'react'
import { Badge } from '@clara/ui/components/badge'
import {
  DescriptionDetails,
  DescriptionList,
  DescriptionTerm,
  Heading,
  Text,
} from '@clara/ui/components/typography'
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
      <Text as="p" className="leading-relaxed wrap-anywhere whitespace-pre-wrap">
        <GuardianText text={decision.rationale} segmentID={segmentID} />
      </Text>
      <DescriptionList className="flex flex-wrap gap-1.5">
        {decision.fields.map(({ label, value }, index) => (
          <Badge key={index} asChild variant="secondary" className="h-auto max-w-full flex-wrap">
            <div>
              <DescriptionTerm className="text-muted-foreground">{label}</DescriptionTerm>
              <DescriptionDetails className="min-w-0 wrap-anywhere whitespace-pre-wrap">
                <GuardianText text={value} segmentID={`${segmentID}:field:${index}`} />
              </DescriptionDetails>
            </div>
          </Badge>
        ))}
      </DescriptionList>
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
      <Heading level={3} variant="body" className="font-medium">
        Approval request
      </Heading>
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
    <DescriptionList className="space-y-2 rounded-popover bg-muted/40 px-3 py-2">
      {fields.map(({ label, value }, index) => (
        <div key={index}>
          <DescriptionTerm className="font-medium text-muted-foreground">
            <Text as="span" variant="caption" weight="medium">
              {label}
            </Text>
          </DescriptionTerm>
          <DescriptionDetails className="leading-relaxed wrap-anywhere whitespace-pre-wrap">
            <Text as="span" variant="caption" font="mono">
              <GuardianText text={value} segmentID={`${segmentPrefix}:${index}`} />
            </Text>
          </DescriptionDetails>
        </div>
      ))}
    </DescriptionList>
  )
}
