import type {
  ClaraClosingBackground,
  ClaraClosingStopRequest,
  ClaraClosingThread,
  ClaraClosingWork,
  ClaraThread,
  ClaraThreadInterruptResponse,
} from '@clara/api-contract'
import { claraClosingStopRequestSchema, claraClosingWorkSchema } from '@clara/api-contract'
import { isSubagentThread } from '@clara/shared-types'
import type { Hono } from 'hono'
import { describeRoute, resolver, validator } from 'hono-openapi'
import { ApiRequestError, type ApiDependencies, type ApiVariables } from '../api/context.ts'
import {
  forwardDtoTo,
  parseClaraThread,
  parseClaraThreadActive,
  parseClaraThreadBackground,
  parseClaraThreadInterrupt,
} from '../api/dto.ts'
import { forwardResultTo } from '../api/harness.ts'
import { jsonResponse, responses } from '../api/schemas.ts'
import type { HarnessConnection } from '../harness/types.ts'
import { isHarnessThreadDeletionPending } from './pending-deletion.ts'

export function registerClosingRoutes(
  app: Hono<{ Variables: ApiVariables }>,
  deps: ApiDependencies
): void {
  app.get(
    '/v1/threads/closing',
    describeRoute({
      tags: ['threads'],
      operationId: 'getClosingWork',
      summary: 'List running threads and background work ahead of closing',
      responses: responses(jsonResponse(resolver(claraClosingWorkSchema), 'Closing work')),
    }),
    async (c) => c.json(await loadClosingWork(deps, c.req.raw.signal))
  )

  app.post(
    '/v1/threads/closing/stop',
    describeRoute({
      tags: ['threads'],
      operationId: 'stopClosingWork',
      summary: 'Stop running threads and background work and return what remains',
      responses: responses(jsonResponse(resolver(claraClosingWorkSchema), 'Remaining work')),
    }),
    validator('json', claraClosingStopRequestSchema),
    async (c) => c.json(await stopClosingWork(deps, c.req.valid('json'), c.req.raw.signal))
  )
}

type ResolvedClosingThread = {
  entry: ClaraClosingThread
  adapterThreadID: string
  parentPublicID?: string
  isSubagent: boolean
}

type MetadataLookup = {
  parentThreadId?: (harnessID: string, threadID: string) => string | undefined
  threadInfoForPublicId?: (publicID: string) => { title?: string } | undefined
}

/** Forward one interrupt request to an adapter, matching the interrupt route. */
export function forwardThreadInterrupt(
  deps: ApiDependencies,
  harnessID: string,
  harnessThreadID: string,
  body: Record<string, unknown>,
  signal: AbortSignal
): Promise<ClaraThreadInterruptResponse> {
  return forwardDtoTo(
    deps,
    harnessID,
    {
      method: 'POST',
      path: `/threads/${encodeURIComponent(harnessThreadID)}/interrupt`,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    },
    signal,
    parseClaraThreadInterrupt,
    true
  )
}

/**
 * Read every running primary thread, subthread, and background work item across
 * online harnesses. A harness whose active read fails is omitted as long as
 * another succeeds; if every active read fails the upstream error is thrown.
 */
async function loadClosingWork(
  deps: ApiDependencies,
  signal: AbortSignal
): Promise<ClaraClosingWork> {
  const connections = deps.harness.list().filter((connection) => connection.online)
  if (connections.length === 0) return { threads: [], background: [] }

  const settled = await Promise.allSettled(
    connections.map((connection) => collectHarnessClosing(deps, connection, signal))
  )
  const threads: ClaraClosingThread[] = []
  const background: ClaraClosingBackground[] = []
  let succeeded = false
  let firstError: unknown
  for (const item of settled) {
    if (item.status === 'fulfilled') {
      succeeded = true
      threads.push(...item.value.threads)
      background.push(...item.value.background)
    } else if (firstError === undefined) {
      firstError = item.reason
    }
  }
  if (!succeeded) throw asApiError(firstError)
  return dedupeClosingWork({ threads, background })
}

/**
 * Stop requested closing work that still exists, then return the refreshed
 * remaining work. Individual stop failures are retained in the response rather
 * than failing the whole request.
 */
async function stopClosingWork(
  deps: ApiDependencies,
  input: ClaraClosingStopRequest,
  signal: AbortSignal
): Promise<ClaraClosingWork> {
  const current = await loadClosingWork(deps, signal)
  const threadsByID = new Map(current.threads.map((entry) => [entry.threadID, entry]))
  const backgroundByKey = new Map(
    current.background.map((entry) => [backgroundKey(entry.threadID, entry.workID), entry])
  )
  const requestedThreads = [...new Set(input.threads ?? [])]
  const requestedBackground = dedupeBackgroundRequests(input.background ?? [])
  const retainedThreads: ClaraClosingThread[] = []
  const retainedBackground: ClaraClosingBackground[] = []

  for (const threadID of requestedThreads) {
    const entry = threadsByID.get(threadID)
    if (!entry) continue
    const target = deps.harness.metadata.threadForPublicId(threadID)
    if (!target) continue
    const runs = deps.threadRuns?.()
    if (entry.parentID !== undefined) {
      // A child is never resumed by itself: stop its own row and let the
      // top-level parent resume the delegated work when a client returns.
      runs?.stopped(target.harnessID, target.threadID)
      try {
        const result = await forwardThreadInterrupt(
          deps,
          target.harnessID,
          target.threadID,
          {},
          signal
        )
        if (result.interrupted) {
          const root = deps.harness.metadata.threadForPublicId(entry.rootThreadID)
          if (root?.harnessID === target.harnessID) {
            runs?.closingRoot(target.harnessID, root.threadID)
          }
        }
      } catch (cause) {
        deps.log(`could not stop subthread ${threadID}`, cause)
        retainedThreads.push(entry)
      }
      continue
    }

    runs?.closing(target.harnessID, target.threadID)
    try {
      const result = await forwardThreadInterrupt(
        deps,
        target.harnessID,
        target.threadID,
        {},
        signal
      )
      if (!result.interrupted) runs?.stopped(target.harnessID, target.threadID)
    } catch (cause) {
      runs?.closeFailed(target.harnessID, target.threadID)
      deps.log(`could not stop thread ${threadID}`, cause)
      retainedThreads.push(entry)
    }
  }

  for (const request of requestedBackground) {
    const entry = backgroundByKey.get(backgroundKey(request.threadID, request.workID))
    if (!entry) continue
    if (!entry.stoppable) {
      retainedBackground.push(entry)
      continue
    }
    const target = deps.harness.metadata.threadForPublicId(entry.threadID)
    const connection = target ? deps.harness.connection(target.harnessID) : undefined
    if (!target || connection?.online !== true || connection.capabilities.backgroundStop !== true) {
      retainedBackground.push(entry)
      continue
    }
    try {
      const result = await forwardResultTo<unknown>(
        deps,
        target.harnessID,
        {
          method: 'POST',
          path: `/threads/${encodeURIComponent(target.threadID)}/background/${encodeURIComponent(
            entry.workID
          )}/stop`,
        },
        signal
      )
      if (!stopAccepted(result)) retainedBackground.push(entry)
    } catch (cause) {
      deps.log(`could not stop background work ${entry.workID} on ${entry.threadID}`, cause)
      retainedBackground.push(entry)
    }
  }

  const remaining = await loadClosingWork(deps, signal)
  return mergeRetained(remaining, retainedThreads, retainedBackground)
}

async function collectHarnessClosing(
  deps: ApiDependencies,
  connection: HarnessConnection,
  signal: AbortSignal
): Promise<ClaraClosingWork> {
  const harnessID = connection.harnessId
  const active = await forwardDtoTo(
    deps,
    harnessID,
    { method: 'GET', path: '/threads/active' },
    signal,
    parseClaraThreadActive,
    true
  )
  const activeIDs = Object.entries(active)
    .filter(
      ([threadID, state]) =>
        state.type === 'running' &&
        !isHarnessThreadDeletionPending(deps.harness.metadata, harnessID, threadID)
    )
    .map(([threadID]) => threadID)
  const backgroundPromise =
    connection.capabilities.background === true
      ? forwardDtoTo(
          deps,
          harnessID,
          { method: 'GET', path: '/threads/background' },
          signal,
          parseClaraThreadBackground
        ).then(
          (result) => result.data,
          (cause) => {
            deps.log(`could not read background work for ${harnessID}`, cause)
            return []
          }
        )
      : Promise.resolve([])

  const metadata = deps.harness.metadata as unknown as MetadataLookup
  const dtos = new Map<string, Promise<ClaraThread | undefined>>()
  const loadDTO = (threadID: string): Promise<ClaraThread | undefined> => {
    let pending = dtos.get(threadID)
    if (!pending) {
      pending = forwardDtoTo(
        deps,
        harnessID,
        { method: 'GET', path: `/threads/${encodeURIComponent(threadID)}` },
        signal,
        parseClaraThread
      ).catch(() => undefined)
      dtos.set(threadID, pending)
    }
    return pending
  }
  const publicID = (threadID: string) => deps.harness.metadata.ensureThread(harnessID, threadID)
  const titleFor = (threadPublicID: string, dto: ClaraThread | undefined): string | undefined => {
    const info = metadata.threadInfoForPublicId?.(threadPublicID)
    return info?.title ?? dto?.title
  }

  const resolve = async (threadID: string): Promise<ResolvedClosingThread> => {
    const threadPublicID = publicID(threadID)
    const dto = await loadDTO(threadID)
    const title = titleFor(threadPublicID, dto)
    const titleField = title ? { title } : {}
    if (dto?.fork) {
      return {
        entry: { threadID: threadPublicID, harnessID, rootThreadID: threadPublicID, ...titleField },
        adapterThreadID: threadID,
        isSubagent: false,
      }
    }
    const directParent = dto
      ? isSubagentThread(dto)
        ? dto.parentID
        : undefined
      : metadata.parentThreadId?.(harnessID, threadID)
    if (!directParent) {
      return {
        entry: { threadID: threadPublicID, harnessID, rootThreadID: threadPublicID, ...titleField },
        adapterThreadID: threadID,
        isSubagent: false,
      }
    }

    const parentPublicID = publicID(directParent)
    let rootAdapterID = directParent
    const seen = new Set([threadID, directParent])
    for (;;) {
      const parentDTO = await loadDTO(rootAdapterID)
      if (!parentDTO || parentDTO.fork || !parentDTO.parentID) break
      if (seen.has(parentDTO.parentID)) break
      seen.add(parentDTO.parentID)
      rootAdapterID = parentDTO.parentID
    }
    const rootThreadID = rootAdapterID === threadID ? threadPublicID : publicID(rootAdapterID)
    return {
      entry: {
        threadID: threadPublicID,
        harnessID,
        rootThreadID,
        parentID: parentPublicID,
        ...titleField,
      },
      adapterThreadID: threadID,
      parentPublicID,
      isSubagent: true,
    }
  }

  const resolved = await Promise.all(activeIDs.map(resolve))
  const backgroundItems = await backgroundPromise
  const subthreads = resolved.filter((thread) => thread.isSubagent)
  const stoppable =
    connection.capabilities.background === true && connection.capabilities.backgroundStop === true
  const background: ClaraClosingBackground[] = []
  const seenBackground = new Set<string>()
  for (const item of backgroundItems) {
    if (isHarnessThreadDeletionPending(deps.harness.metadata, harnessID, item.threadID)) continue
    const work = item.work
    const ownerPublicID = publicID(item.threadID)
    const entry: ClaraClosingBackground = {
      threadID: ownerPublicID,
      harnessID,
      workID: work.id,
      kind: work.kind,
      name: work.name,
      ...(work.command !== undefined ? { command: work.command } : {}),
      ...(work.description !== undefined ? { description: work.description } : {}),
      ...(work.summary !== undefined ? { summary: work.summary } : {}),
      stoppable,
    }
    // Claude reports a delegated subagent both as background work on its parent
    // and as a running subthread; show the subthread once.
    if (
      work.kind === 'agent' &&
      subthreads.some(
        (thread) =>
          thread.parentPublicID === ownerPublicID &&
          matchesBackgroundWorkID(thread.adapterThreadID, work.id)
      )
    ) {
      continue
    }
    const key = backgroundKey(ownerPublicID, work.id)
    if (seenBackground.has(key)) continue
    seenBackground.add(key)
    background.push(entry)
  }

  return dedupeClosingWork({
    threads: resolved.map((thread) => thread.entry),
    background,
  })
}

function matchesBackgroundWorkID(adapterThreadID: string, workID: string): boolean {
  return (
    adapterThreadID === workID ||
    adapterThreadID.endsWith(`:${workID}`) ||
    adapterThreadID.endsWith(`/${workID}`)
  )
}

function backgroundKey(threadID: string, workID: string): string {
  return `${threadID}\0${workID}`
}

function dedupeBackgroundRequests(
  requests: NonNullable<ClaraClosingStopRequest['background']>
): Array<{ threadID: string; workID: string }> {
  const seen = new Set<string>()
  const result: Array<{ threadID: string; workID: string }> = []
  for (const request of requests) {
    const key = backgroundKey(request.threadID, request.workID)
    if (seen.has(key)) continue
    seen.add(key)
    result.push({ threadID: request.threadID, workID: request.workID })
  }
  return result
}

function dedupeClosingWork(work: ClaraClosingWork): ClaraClosingWork {
  const threads: ClaraClosingThread[] = []
  const threadKeys = new Set<string>()
  for (const entry of work.threads) {
    const key = `${entry.harnessID}\0${entry.threadID}`
    if (threadKeys.has(key)) continue
    threadKeys.add(key)
    threads.push(entry)
  }
  const background: ClaraClosingBackground[] = []
  const backgroundKeys = new Set<string>()
  for (const entry of work.background) {
    const key = `${entry.harnessID}\0${backgroundKey(entry.threadID, entry.workID)}`
    if (backgroundKeys.has(key)) continue
    backgroundKeys.add(key)
    background.push(entry)
  }
  return { threads, background }
}

function mergeRetained(
  remaining: ClaraClosingWork,
  threads: readonly ClaraClosingThread[],
  background: readonly ClaraClosingBackground[]
): ClaraClosingWork {
  const threadKeys = new Set(
    remaining.threads.map((entry) => `${entry.harnessID}\0${entry.threadID}`)
  )
  const mergedThreads = [...remaining.threads]
  for (const entry of threads) {
    const key = `${entry.harnessID}\0${entry.threadID}`
    if (threadKeys.has(key)) continue
    threadKeys.add(key)
    mergedThreads.push(entry)
  }
  const backgroundKeys = new Set(
    remaining.background.map(
      (entry) => `${entry.harnessID}\0${backgroundKey(entry.threadID, entry.workID)}`
    )
  )
  const mergedBackground = [...remaining.background]
  for (const entry of background) {
    const key = `${entry.harnessID}\0${backgroundKey(entry.threadID, entry.workID)}`
    if (backgroundKeys.has(key)) continue
    backgroundKeys.add(key)
    mergedBackground.push(entry)
  }
  return { threads: mergedThreads, background: mergedBackground }
}

function stopAccepted(value: unknown): boolean {
  if (value === false) return false
  if (!isRecord(value)) return true
  if (
    value.stopped === false ||
    value.ok === false ||
    value.success === false ||
    value.accepted === false
  ) {
    return false
  }
  if ('data' in value) return stopAccepted(value.data)
  return true
}

function asApiError(cause: unknown): ApiRequestError {
  if (cause instanceof ApiRequestError) return cause
  return new ApiRequestError(
    502,
    'upstream_error',
    cause instanceof Error ? cause.message : String(cause)
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
