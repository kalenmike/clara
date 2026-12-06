import type {
  ClaraThread,
  ClaraThreadMessage,
  ClaraThreadMessageAssistant,
} from '@clara/api-contract'
import {
  parseClaraThread,
  parseClaraThreadMessagesResponse,
  parseClaraThreads,
} from '../api/dto.ts'
import { query, readJson, upstreamError } from '../api/harness.ts'
import type { HarnessManager } from '../harness/manager.ts'

const PAGE_SIZE = 100
const MAX_MESSAGE_PAGES = 10

type HarnessThreadPage = {
  data: ClaraThread[]
  next?: string
}

export async function loadThread(
  harness: HarnessManager,
  harnessID: string,
  threadID: string,
  signal: AbortSignal
): Promise<ClaraThread> {
  const response = await harness.requestFor(
    harnessID,
    { method: 'GET', path: `/threads/${encodeURIComponent(threadID)}` },
    signal
  )
  if (!response.ok) throw await upstreamError(response)
  return parseClaraThread(await readJson<unknown>(response))
}

export async function loadThreadMessages(
  harness: HarnessManager,
  harnessID: string,
  threadID: string,
  signal: AbortSignal,
  options: { maxPages?: number } = {}
): Promise<ClaraThreadMessage[]> {
  const messages: ClaraThreadMessage[] = []
  const maxPages = Math.max(1, options.maxPages ?? MAX_MESSAGE_PAGES)
  let cursor: string | undefined

  for (let page = 0; page < maxPages; page += 1) {
    const response = await harness.requestFor(
      harnessID,
      {
        method: 'GET',
        path: `/threads/${encodeURIComponent(threadID)}/messages`,
        // A cursor already carries its ordering; sending `order` with it is
        // rejected. Page one asks for newest-first, then follows its cursor.
        search: query({
          limit: PAGE_SIZE,
          ...(cursor ? { cursor } : { order: 'desc' }),
        }),
      },
      signal
    )
    if (!response.ok) throw await upstreamError(response)
    const parsed = parseClaraThreadMessagesResponse(await readJson<unknown>(response))
    if (parsed.data.length === 0) break
    messages.push(...parsed.data)
    const next = parsed.cursor.next ?? undefined
    if (!next || next === cursor) break
    cursor = next
  }

  return messages.reverse()
}

export async function latestAssistantMessage(
  harness: HarnessManager,
  harnessID: string,
  threadID: string,
  signal: AbortSignal
): Promise<ClaraThreadMessageAssistant | undefined> {
  const response = await harness.requestFor(
    harnessID,
    {
      method: 'GET',
      path: `/threads/${encodeURIComponent(threadID)}/messages`,
      search: query({ order: 'desc', limit: 5, type: 'assistant' }),
    },
    signal
  )
  if (!response.ok) throw await upstreamError(response)
  const parsed = parseClaraThreadMessagesResponse(await readJson<unknown>(response))
  return parsed.data.find(
    (message): message is ClaraThreadMessageAssistant => message.type === 'assistant'
  )
}

export function assistantText(message: ClaraThreadMessageAssistant): string {
  return message.content
    .filter((part): part is Extract<typeof part, { type: 'text' }> => part.type === 'text')
    .map((part) => part.text.trim())
    .filter(Boolean)
    .join('\n')
}

export async function listThreadPage(
  harness: HarnessManager,
  harnessID: string,
  signal: AbortSignal,
  params: { parentID?: string; archived?: boolean; order?: 'asc' | 'desc'; limit?: number } = {}
): Promise<HarnessThreadPage> {
  const response = await harness.requestFor(
    harnessID,
    {
      method: 'GET',
      path: '/threads',
      search: query({
        archived: params.archived,
        order: params.order ?? 'desc',
        limit: params.limit ?? PAGE_SIZE,
        ...(params.parentID ? { parentID: params.parentID } : {}),
      }),
    },
    signal
  )
  if (!response.ok) throw await upstreamError(response)
  const parsed = parseClaraThreads(await readJson<unknown>(response))
  return {
    data: parsed.data,
    ...(parsed.cursor.next ? { next: parsed.cursor.next } : {}),
  }
}

export async function createThread(
  harness: HarnessManager,
  harnessID: string,
  body: Record<string, unknown>,
  signal: AbortSignal
): Promise<ClaraThread> {
  const response = await harness.requestFor(
    harnessID,
    {
      method: 'POST',
      path: '/threads',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    },
    signal
  )
  if (!response.ok) throw await upstreamError(response)
  return parseClaraThread(await readJson<unknown>(response))
}

export async function promptSynthetic(
  harness: HarnessManager,
  harnessID: string,
  threadID: string,
  text: string,
  signal: AbortSignal,
  description = 'Clara case summary'
): Promise<void> {
  const response = await harness.requestFor(
    harnessID,
    {
      method: 'POST',
      path: `/threads/${encodeURIComponent(threadID)}/synthetic`,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text, description }),
    },
    signal
  )
  if (!response.ok) throw await upstreamError(response)
}

export type ThreadPatchResult = 'ok' | 'missing'

export async function patchThreadArchived(
  harness: HarnessManager,
  harnessID: string,
  threadID: string,
  archived: boolean,
  signal: AbortSignal
): Promise<ThreadPatchResult> {
  const response = await harness.requestFor(
    harnessID,
    {
      method: 'PATCH',
      path: `/threads/${encodeURIComponent(threadID)}`,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ archived }),
    },
    signal
  )
  // Close treats a missing thread as archived; reopen removes the stale link.
  if (response.status === 404) return 'missing'
  if (!response.ok) throw await upstreamError(response)
  return 'ok'
}

/** A missing thread already satisfies a delete cascade. */
export async function deleteThread(
  harness: HarnessManager,
  harnessID: string,
  threadID: string,
  signal: AbortSignal
): Promise<void> {
  const response = await harness.requestFor(
    harnessID,
    { method: 'DELETE', path: `/threads/${encodeURIComponent(threadID)}` },
    signal
  )
  if (response.status === 404) return
  if (!response.ok) throw await upstreamError(response)
}
