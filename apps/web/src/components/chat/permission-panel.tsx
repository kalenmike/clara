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
import type { Verbosity } from '@/features/chat/verbosity'
import { usePendingPermissions, useReplyPermission } from '@/features/chat/use-permissions'
import { cn } from '@clara/ui/lib/utils'
import {
  BrainIcon,
  CaretRightIcon,
  ShieldWarningIcon,
  ShieldCheckIcon,
  ShieldSlashIcon,
} from '@phosphor-icons/react'

export function PermissionPanel({
  threadID,
  directory,
  harnessID,
  messages,
  verbosity,
}: {
  threadID: string
  directory: string | undefined
  /** The thread's harness, so approvals are read from the right one. */
  harnessID?: string
  messages: ClaraThreadMessage[]
  verbosity: Verbosity
}) {
  const permissionsQuery = usePendingPermissions(directory, harnessID)
  const reply = useReplyPermission()
  const requests = (permissionsQuery.data ?? []).filter((request) => request.threadID === threadID)

  if (requests.length === 0) return null

  return (
    <div data-rain="none" className="shrink-0 space-y-2 border-b bg-violet-500/5 p-2 md:p-3">
      {requests.map((request) => (
        <RequestCard
          key={`${threadID}:${request.id}`}
          title="Permission required"
          icon={ShieldWarningIcon}
          tone="violet"
          badge={
            <Badge variant="outline" className="text-[10px]">
              {request.action}
            </Badge>
          }
        >
          {request.message && (
            <Text as="p" size="tiny" tone="muted">
              {request.message}
            </Text>
          )}
          <div className="mt-2 space-y-1">
            {request.resources.map((resource) => (
              <InlineCode
                key={resource}
                className="block max-h-20 overflow-auto rounded-md bg-muted/60 px-2 py-1 font-mono text-[10px]"
              >
                {resource}
              </InlineCode>
            ))}
          </div>
          {verbosity.activity && <PermissionThinking request={request} messages={messages} />}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              size="sm"
              className="h-7 text-xs max-md:h-11 max-md:px-3 max-md:text-sm"
              onClick={() => reply.mutate({ threadID, requestID: request.id, decision: 'once' })}
              disabled={reply.isPending}
            >
              <ShieldCheckIcon className="size-3.5 max-md:size-5" /> Allow once
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-xs max-md:h-11 max-md:px-3 max-md:text-sm"
              onClick={() => reply.mutate({ threadID, requestID: request.id, decision: 'always' })}
              disabled={reply.isPending}
            >
              Always allow
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-7 text-xs text-destructive max-md:h-11 max-md:px-3 max-md:text-sm"
              onClick={() => reply.mutate({ threadID, requestID: request.id, decision: 'reject' })}
              disabled={reply.isPending}
            >
              <ShieldSlashIcon className="size-3.5 max-md:size-5" /> Reject
            </Button>
          </div>
        </RequestCard>
      ))}
    </div>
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
          className="flex h-auto items-center justify-start gap-1.5 rounded-md px-1.5 py-1 text-[11px] font-normal text-muted-foreground transition-colors hover:bg-none! hover:text-foreground aria-expanded:bg-none! max-md:min-h-11 max-md:text-xs"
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
        <div className="mt-1 max-h-48 overflow-auto rounded-md border bg-muted/40 px-3 py-2 text-muted-foreground">
          <Markdown className="text-xs">{thinking}</Markdown>
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
