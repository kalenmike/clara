import type { ClaraClient } from '@clara/sdk'
import type { ClaraThreadMessage, ClaraThreadMessagesHistory } from '@clara/api-contract'
import { messageOrigin, messageOriginName } from '@clara/shared-types'
import { MESSAGE_PAGE_SIZE } from '@/features/chat/thread-history'

/** One read-only page of retained log records, oldest first. */
export type RetainedRecordsPage = {
  messages: ClaraThreadMessage[]
  nextCursor: string | null
  history?: ClaraThreadMessagesHistory
}

/**
 * Read every retained log record, including superseded ones, without touching
 * the live `message.list` query or chat store.
 */
export async function fetchRetainedRecordsPage(
  client: ClaraClient,
  threadID: string,
  cursor?: string,
  signal?: AbortSignal
): Promise<RetainedRecordsPage> {
  const result = await client.message.list(
    {
      threadID,
      order: 'asc',
      limit: MESSAGE_PAGE_SIZE,
      view: 'all',
      ...(cursor ? { cursor } : {}),
    },
    signal ? { signal } : undefined
  )
  return {
    messages: result.data,
    nextCursor: result.data.length >= MESSAGE_PAGE_SIZE ? (result.cursor.next ?? null) : null,
    ...(result.history ? { history: result.history } : {}),
  }
}

export function retainedRecordCounts(messages: readonly ClaraThreadMessage[]): {
  total: number
  superseded: number
  current: number
} {
  let superseded = 0
  for (const message of messages) {
    if (message.superseded === true) superseded += 1
  }
  return { total: messages.length, superseded, current: messages.length - superseded }
}

export function retainedRecordRole(message: ClaraThreadMessage): string {
  switch (message.type) {
    case 'user':
      return messageOriginName(messageOrigin(message) ?? { kind: 'user' })
    case 'assistant':
      return 'Agent'
    case 'synthetic':
      return messageOrigin(message)?.kind === 'harness' ? 'Harness' : 'Clara'
    case 'system':
      return 'System'
    case 'skill':
      return 'Skill'
    case 'shell':
      return 'Shell'
    case 'compaction':
      return 'Compaction'
    case 'idle':
      return 'Run'
    case 'agent-switched':
      return 'Agent switch'
    case 'model-switched':
      return 'Model switch'
    case 'location-switched':
      return 'Location switch'
  }
}

export function retainedRecordBody(message: ClaraThreadMessage): string {
  switch (message.type) {
    case 'user':
    case 'synthetic':
    case 'system':
    case 'skill':
      return message.text
    case 'assistant': {
      const body = message.content
        .map((part) => {
          if (part.type === 'text' || part.type === 'reasoning') return part.text.trim()
          return `Tool: ${part.name}`
        })
        .filter((part) => part.length > 0)
        .join('\n')
      if (body) return body
      return message.error ? message.error.message : ''
    }
    case 'compaction':
      return message.status === 'failed'
        ? `Context compaction failed: ${message.error.message}`
        : message.summary
    case 'shell':
      return [message.command, message.output?.output?.trim()].filter(Boolean).join('\n')
    case 'idle':
      return `Run ${message.outcome}${message.error ? `: ${message.error.message}` : ''}`
    case 'agent-switched':
      return `Agent switched to ${message.agent}`
    case 'model-switched':
      return `Model switched to ${message.model.id}`
    case 'location-switched':
      return `Location switched to ${message.location.directory}`
  }
}
