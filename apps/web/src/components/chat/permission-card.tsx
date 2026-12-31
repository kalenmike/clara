import { useState } from 'react'

import type { ClaraPermissionRequest, ClaraThreadMessage } from '@clara/api-contract'
import { RequestCard } from '@/components/chat/request-card'
import { Badge } from '@clara/ui/components/badge'
import { Button } from '@clara/ui/components/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import { Markdown } from '@/components/chat/markdown'
import { InlineCode, Text } from '@clara/ui/components/typography'
import { findPermissionThinking } from '@/features/chat/permission-thinking'
import type { PermissionDecision } from '@/features/chat/use-permission-queue'
import type { Verbosity } from '@/features/chat/verbosity'
import { cn } from '@clara/ui/lib/utils'
import {
  BrainIcon,
  CaretRightIcon,
  ShieldWarningIcon,
  ShieldCheckIcon,
  ShieldSlashIcon,
  SpinnerIcon,
} from '@phosphor-icons/react'

export function PermissionCard({
  request,
  position,
  total,
  pendingDecision,
  messages,
  verbosity,
  onReply,
}: {
  request: ClaraPermissionRequest
  position: number
  total: number
  pendingDecision?: PermissionDecision
  messages: ClaraThreadMessage[]
  verbosity: Verbosity
  onReply: (decision: PermissionDecision) => void
}) {
  return (
    <RequestCard
      key={`${request.threadID}:${request.id}`}
      title="Permission required"
      icon={ShieldWarningIcon}
      tone="violet"
      badge={
        <span className="flex items-center gap-1.5">
          {total > 1 && (
            <Badge variant="outline" size="micro">
              {`${position} of ${total}`}
            </Badge>
          )}
          <Badge variant="outline" size="micro">
            {request.action}
          </Badge>
        </span>
      }
    >
      {request.message && (
        <Text as="p" variant="caption" tone="muted">
          {request.message}
        </Text>
      )}
      <div className="mt-2 space-y-1">
        {request.resources.map((resource) => (
          <InlineCode
            key={resource}
            className="block max-h-20 overflow-auto rounded-popover bg-muted/60 px-2 py-1 font-mono"
          >
            {resource}
          </InlineCode>
        ))}
      </div>
      {verbosity.activity && <PermissionThinking request={request} messages={messages} />}
      <AlwaysScope request={request} />
      <PermissionActions request={request} pendingDecision={pendingDecision} onReply={onReply} />
    </RequestCard>
  )
}

export function PermissionActions({
  request,
  pendingDecision,
  onReply,
}: {
  request: ClaraPermissionRequest
  pendingDecision?: PermissionDecision
  onReply: (decision: PermissionDecision) => void
}) {
  const pending = pendingDecision !== undefined

  return (
    <div className="mt-3 flex flex-wrap gap-2">
      <Button
        type="button"
        size="sm"
        className="h-7 max-md:h-11 max-md:px-3"
        onClick={() => onReply('once')}
        disabled={pending}
        aria-busy={pendingDecision === 'once' || undefined}
      >
        {pendingDecision === 'once' ? (
          <SpinnerIcon aria-hidden="true" className="size-3.5 animate-spin max-md:size-5" />
        ) : (
          <ShieldCheckIcon aria-hidden="true" className="size-3.5 max-md:size-5" />
        )}
        Allow once
      </Button>
      {request.alwaysAvailable !== false && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-7 max-md:h-11 max-md:px-3"
          onClick={() => onReply('always')}
          disabled={pending}
          aria-busy={pendingDecision === 'always' || undefined}
        >
          {pendingDecision === 'always' && (
            <SpinnerIcon aria-hidden="true" className="size-3.5 animate-spin max-md:size-5" />
          )}
          Always allow
        </Button>
      )}
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="h-7 text-destructive max-md:h-11 max-md:px-3"
        onClick={() => onReply('reject')}
        disabled={pending}
        aria-busy={pendingDecision === 'reject' || undefined}
      >
        {pendingDecision === 'reject' ? (
          <SpinnerIcon aria-hidden="true" className="size-3.5 animate-spin max-md:size-5" />
        ) : (
          <ShieldSlashIcon aria-hidden="true" className="size-3.5 max-md:size-5" />
        )}
        Reject
      </Button>
    </div>
  )
}

/** Say what "Always allow" remembers, or that this request cannot be remembered. */
function AlwaysScope({ request }: { request: ClaraPermissionRequest }) {
  const text =
    request.alwaysAvailable === false
      ? 'This request can only be approved one at a time.'
      : request.save?.length
        ? `Always allow covers: ${request.save.join(', ')}`
        : undefined
  if (!text) return null
  return (
    <Text as="p" variant="caption" tone="muted" className="mt-2 break-words">
      {text}
    </Text>
  )
}

function PermissionThinking({
  request,
  messages,
}: {
  request: ClaraPermissionRequest
  messages: ClaraThreadMessage[]
}) {
  const [open, setOpen] = useState(false)
  const thinking = findPermissionThinking(messages, request)
  if (!thinking) return null

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="mt-2">
      <CollapsibleTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="flex h-auto items-center justify-start gap-1.5 rounded-control px-1.5 py-1 font-normal text-muted-foreground transition-colors hover:bg-none! hover:text-foreground aria-expanded:bg-none! max-md:min-h-11"
        >
          <CaretRightIcon
            aria-hidden="true"
            className={cn('size-3 transition-transform max-md:size-4', open && 'rotate-90')}
          />
          <BrainIcon aria-hidden="true" className="size-3 max-md:size-4" />
          Agent&apos;s thinking
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="mt-1 max-h-48 overflow-auto rounded-popover border bg-muted/40 px-3 py-2 text-muted-foreground">
          <Markdown variant="caption">{thinking}</Markdown>
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
