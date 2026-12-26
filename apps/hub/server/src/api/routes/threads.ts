import { randomUUID } from 'node:crypto'
import { describeRoute, resolver, validator } from 'hono-openapi'
import type { Hono } from 'hono'
import { z } from 'zod'
import {
  claraFormSchema,
  claraPermissionRequestListOutputSchema,
  claraThreadActiveOutputSchema,
  claraThreadArchiveInputSchema,
  claraThreadArchiveResponseSchema,
  claraThreadInboxCompactionSchema,
  claraThreadInboxInfoSchema,
  claraThreadInboxSyntheticSchema,
  claraThreadInboxUserSchema,
  claraThreadInterruptResponseSchema,
  claraThreadMessageSchema,
  claraThreadMessagesResponseSchema,
  claraThreadModeSchema,
  claraThreadModesSchema,
  claraThreadRetractResultSchema,
  claraThreadSchema,
  claraThreadSignalsResponseSchema,
  type ClaraPermissionRequestListOutput,
  type ClaraThread,
  type ClaraThreadsHarnessStatus,
  type ClaraThreadsResponse,
  claraThreadsResponseSchema,
} from '@clara/api-contract'
import { ApiRequestError, type ApiDependencies, type ApiVariables } from '../context.ts'
import { getCaseService } from '../../cases/registry.ts'
import { CaseOperationError } from '../../cases/service.ts'
import {
  markNewThread,
  markUserPrompt,
  recordMessagePageSignals,
  ThreadSignalsService,
  type ThreadSignalRequest,
} from '../../activity/thread-signals.ts'
import {
  applyArchiveState,
  archiveThreads,
  collectArchiveDescendants,
  finishThreadArchive,
  type ArchiveTarget,
  type ThreadArchiveDeps,
} from '../../threads/archive.ts'
import { publishThreadMetadata } from '../../threads/metadata-event.ts'
import {
  forwardDtoTo,
  parseClaraForms,
  parseClaraPermissionRequests,
  parseClaraThread,
  parseClaraThreadActive,
  parseClaraThreadInbox,
  parseClaraThreadInboxCompaction,
  parseClaraThreadInboxSynthetic,
  parseClaraThreadInboxUser,
  parseClaraThreadInterrupt,
  parseClaraThreadMessages,
  parseClaraThreadMessagesResponse,
  parseClaraThreadMode,
  parseClaraThreadModes,
  parseClaraThreadRetract,
  parseClaraThreads,
} from '../dto.ts'
import { forwardResultTo, locationQuery, query } from '../harness.ts'
import {
  requireHarness,
  requireHarnessContext,
  resolveHarnessForDirectory,
  resolveHarnessProjectGroups,
  resolveThreadTarget,
  type HarnessProjectGroup,
  type SpaceProjectScope,
  type ThreadTarget,
} from '../harness-scope.ts'
import { unmappedProjectError } from '../project-links.ts'
import { refreshScopeLocations } from '../space-service.ts'
import {
  cursorForRecord,
  decodeMergedThreadCursor,
  mergeThreadPages,
  type ThreadPage,
} from '../thread-pages.ts'
import { emptyResponse, jsonResponse, responses, statusResponses } from '../schemas.ts'
import { optionalBooleanQuery, optionalPositiveIntQuery } from '../query.ts'
import { readHistoryContext, readHistoryMessagePage } from '../thread-history.ts'
import { getSavedThread, listSavedThreads } from '../saved-threads.ts'
import type { HistoryReadResult } from '../../history/service.ts'
import type { HomedThreadRow } from '../../harness/metadata.ts'
import type { ProjectLocationState, ProjectState } from '../../spaces/store.ts'

const threadParam = z.object({ threadID: z.string().min(1) })
const threadFormParam = z.object({
  threadID: z.string().min(1),
  formID: z.string().min(1),
})
const threadInboxParam = z.object({
  threadID: z.string().min(1),
  inboxID: z.string().min(1),
})
const threadPermissionParam = z.object({
  threadID: z.string().min(1),
  requestID: z.string().min(1),
})

/** Answer before the relay client gives up on a response at 30 seconds. */
const ARCHIVE_JOB_TIMEOUT_MS = 20_000

const createBody = z
  .object({
    id: z.string().optional(),
    harnessID: z.string().min(1).optional(),
    /** Hub-owned routing hint; stripped before the request reaches the adapter. */
    spaceID: z.string().min(1).optional(),
    /** Hub-owned Clara Project hint; stripped before the request reaches the adapter. */
    projectID: z.string().min(1).optional(),
    /** Hub-owned Clara Location hint; stripped before the request reaches the adapter. */
    locationID: z.string().min(1).optional(),
    /** Hub-owned Case link; validated here and never sent to the harness. */
    caseID: z.string().min(1).optional(),
    parentID: z.string().optional(),
    title: z.string().optional(),
    agent: z.string().optional(),
    mode: z.enum(['plan', 'act']).optional(),
    modeID: z.string().min(1).optional(),
    model: z.unknown().optional(),
    location: z.object({ directory: z.string().optional() }).optional(),
    metadata: z.record(z.string(), z.unknown()).optional(),
    permissions: z.unknown().optional(),
  })
  .passthrough()

const updateBody = z
  .object({
    title: z.string().optional(),
    metadata: z.record(z.string(), z.unknown()).optional(),
    permissions: z.unknown().optional(),
    archived: z.boolean().optional(),
    unread: z.boolean().optional(),
  })
  .passthrough()

const promptBody = z
  .object({
    id: z.string().optional(),
    text: z.string(),
    files: z.array(z.unknown()).optional(),
    agents: z.array(z.unknown()).optional(),
    skills: z.array(z.unknown()).optional(),
    metadata: z.record(z.string(), z.unknown()).optional(),
    delivery: z.enum(['steer', 'queue']).optional(),
    resume: z.boolean().optional(),
  })
  .passthrough()

const syntheticBody = z
  .object({
    id: z.string().optional(),
    text: z.string(),
    description: z.string().optional(),
    metadata: z.record(z.string(), z.unknown()).optional(),
    delivery: z.enum(['steer', 'queue']).optional(),
    resume: z.boolean().optional(),
  })
  .passthrough()

const commandBody = z
  .object({
    name: z.string().min(1),
    text: z.string(),
    files: z.array(z.unknown()).optional(),
    agents: z.array(z.unknown()).optional(),
    skills: z.array(z.unknown()).optional(),
    delivery: z.enum(['steer', 'queue']).optional(),
  })
  .passthrough()

const forkBody = z.object({ before: z.string().optional() }).passthrough()

const moveBody = z
  .object({
    directory: z.string().min(1),
    delivery: z.enum(['steer', 'queue']).optional(),
  })
  .passthrough()

const viewBody = z.object({ idle: z.number().optional() }).passthrough()

const interruptBody = z.object({ resume: z.boolean().optional() }).passthrough()

const retractBody = z
  .object({
    messageID: z.string().min(1),
    files: z.boolean().optional(),
  })
  .passthrough()

const compactBody = z
  .object({
    id: z.string().optional(),
    delivery: z.enum(['steer', 'queue']).optional(),
  })
  .passthrough()

const agentBody = z.object({ agent: z.string().min(1) }).passthrough()
const modeBody = z
  .object({
    mode: z.enum(['plan', 'act']).optional(),
    optionID: z.string().min(1).optional(),
  })
  .refine((value) => value.mode !== undefined || value.optionID !== undefined, {
    message: 'A mode or optionID is required',
  })

const modelBody = z
  .object({
    model: z
      .object({
        id: z.string(),
        providerID: z.string(),
        variant: z.string().optional(),
      })
      .passthrough(),
  })
  .passthrough()

const formReplyBody = z.object({
  answer: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.array(z.string())])),
})

const formCancelBody = z.object({ message: z.string().optional() }).passthrough()

const permissionReplyBody = z.object({
  decision: z.enum(['once', 'always', 'reject']),
  message: z.string().optional(),
})

export function registerThreadRoutes(
  app: Hono<{ Variables: ApiVariables }>,
  deps: ApiDependencies,
  signals: ThreadSignalsService
): void {
  app.get(
    '/v1/threads',
    describeRoute({
      tags: ['threads'],
      operationId: 'listThreads',
      summary: 'List threads',
      responses: responses(jsonResponse(resolver(claraThreadsResponseSchema), 'Threads')),
    }),
    validator(
      'query',
      z.object({
        limit: optionalPositiveIntQuery,
        order: z.enum(['asc', 'desc']).optional(),
        search: z.string().optional(),
        parentID: z.string().optional(),
        archived: optionalBooleanQuery,
        directory: z.string().optional(),
        harnessID: z.string().min(1).optional(),
        space: z.string().min(1).optional(),
        project: z.string().min(1).optional(),
        subpath: z.string().optional(),
        cursor: z.string().optional(),
      })
    ),
    async (c) => {
      const params = c.req.valid('query')
      // `harnessID` is a hub routing hint and must never reach the harness.
      const { harnessID, space, project, ...filters } = params
      // A parent filter is a public thread ID; the adapter only knows its own
      // session IDs, so translate before forwarding.
      const parent = params.parentID ? resolveThreadTarget(deps, params.parentID) : undefined
      const forwardFilters = parent ? { ...filters, parentID: parent.harnessThreadID } : filters
      let saved: ClaraThread[] = []
      let result: ClaraThreadsResponse | undefined
      try {
        if (space || project) {
          const explicitHarnessID = !parent
            ? undefined
            : harnessID
              ? harnessID
              : params.directory
                ? resolveHarnessForDirectory(deps, params.directory)
                : undefined
          if (parent && explicitHarnessID && explicitHarnessID !== parent.harnessID) {
            throw parentHarnessMismatch(explicitHarnessID, parent)
          }
          result = await listScopedThreads(
            deps,
            forwardFilters,
            {
              ...(space ? { spaceID: space } : {}),
              ...(project ? { projectID: project } : {}),
            },
            c.req.raw.signal,
            harnessID
          )
        } else {
          const targetHarnessID = harnessID
            ? requireHarness(deps, harnessID)
            : params.directory
              ? resolveHarnessForDirectory(deps, params.directory)
              : parent
                ? requireHarness(deps, parent.harnessID)
                : requireHarnessContext(deps, undefined)
          if (parent && targetHarnessID !== parent.harnessID) {
            throw parentHarnessMismatch(targetHarnessID, parent)
          }
          result = overlayThreadListFor(
            deps,
            targetHarnessID,
            await forwardScopedDto(
              deps,
              targetHarnessID,
              { method: 'GET', path: '/threads', search: query(forwardFilters) },
              c.req.raw.signal,
              parseClaraThreads
            )
          )
        }
      } catch (cause) {
        saved = listSavedThreads(deps, {
          ...(space ? { spaceID: space } : {}),
          ...(project ? { projectID: project } : {}),
          ...(harnessID ? { harnessID } : {}),
          ...(params.search ? { search: params.search } : {}),
          ...(params.archived !== undefined ? { archived: params.archived } : {}),
          ...(params.cursor ? { cursor: params.cursor } : {}),
          ...(params.parentID ? { parentID: params.parentID } : {}),
        })
        if (saved.length === 0) throw cause
        result = { data: [], cursor: { previous: null, next: null } }
      }
      const merged = saved.length > 0 ? mergeThreadListResults(result, saved, params) : result
      const data =
        params.archived === undefined
          ? merged.data
          : merged.data.filter((thread) => Boolean(thread.time.archived) === params.archived)
      return c.json({ ...merged, data })
    }
  )

  app.post(
    '/v1/threads',
    describeRoute({
      tags: ['threads'],
      operationId: 'createThread',
      summary: 'Create a thread',
      responses: responses(jsonResponse(resolver(claraThreadSchema), 'Created thread')),
    }),
    validator('json', createBody),
    async (c) => {
      const body = c.req.valid('json')
      // `id`, `projectID`, and `locationID` are hub-owned and never reach the
      // adapter; the harness still generates its own session ID.
      const {
        harnessID: requestedHarnessID,
        spaceID,
        projectID,
        locationID,
        caseID,
        id: _publicID,
        parentID,
        ...rest
      } = body
      const parent = parentID ? resolveThreadTarget(deps, parentID) : undefined
      let hintLocation: ProjectLocationState | undefined
      if (locationID) {
        hintLocation = deps.harness.spaces.location(locationID)
        if (!hintLocation) {
          throw new ApiRequestError(400, 'invalid_location', 'That location does not exist', {
            locationID,
          })
        }
      }
      let hintProject: ProjectState | undefined
      if (projectID) {
        hintProject = deps.harness.spaces.projectState(projectID)
        if (!hintProject) {
          throw new ApiRequestError(400, 'invalid_project', 'That project does not exist', {
            projectID,
          })
        }
      } else if (hintLocation) {
        hintProject = deps.harness.spaces.projectState(hintLocation.projectID)
        if (!hintProject) {
          throw new ApiRequestError(400, 'invalid_project', 'That project does not exist', {
            projectID: hintLocation.projectID,
          })
        }
      }
      if (hintLocation && hintProject && hintLocation.projectID !== hintProject.id) {
        throw new ApiRequestError(400, 'invalid_location', 'That location is not in this project', {
          locationID,
          projectID: hintProject.id,
        })
      }
      if (spaceID && hintProject && hintProject.spaceID !== spaceID) {
        throw new ApiRequestError(400, 'invalid_project', 'That project is not in this space', {
          projectID: hintProject.id,
          spaceID,
        })
      }
      const effectiveSpaceID = hintProject?.spaceID ?? spaceID
      const harnessID = requestedHarnessID
        ? requireHarness(deps, requestedHarnessID)
        : body.location?.directory
          ? resolveHarnessForDirectory(deps, body.location.directory)
          : parent
            ? requireHarness(deps, parent.harnessID)
            : hintLocation
              ? requireHarness(deps, hintLocation.harnessID)
              : requireHarnessContext(deps, undefined)
      if (parent && harnessID !== parent.harnessID) {
        throw parentHarnessMismatch(harnessID, parent)
      }
      if (hintLocation && hintLocation.harnessID !== harnessID) {
        throw new ApiRequestError(
          409,
          'harness_mismatch',
          'That location belongs to a different harness.',
          { harnessID, locationHarnessID: hintLocation.harnessID }
        )
      }
      const forward = parent ? { ...rest, parentID: parent.harnessThreadID } : rest
      // Validate the Case before the harness creates a thread so an invalid Case
      // never leaves an orphan thread behind.
      if (caseID) {
        const cases = requireCaseService()
        await runCaseOperation(() => cases.assertAttachable(caseID, effectiveSpaceID))
      }
      const thread = await forwardScopedDto(
        deps,
        harnessID,
        {
          method: 'POST',
          path: '/threads',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(forward),
        },
        c.req.raw.signal,
        parseClaraThread,
        true
      )
      if (caseID) {
        const cases = requireCaseService()
        await runCaseOperation(() =>
          cases.attachThread({
            caseID,
            harnessID,
            threadID: thread.id,
            ...(effectiveSpaceID ? { spaceID: effectiveSpaceID } : {}),
          })
        )
      }
      const hint =
        hintProject === undefined
          ? undefined
          : {
              spaceID: hintProject.spaceID,
              projectID: hintProject.id,
              ...(hintLocation ? { locationID: hintLocation.id } : {}),
            }
      const created = overlayThread(
        deps,
        harnessID,
        thread,
        hint ? undefined : spaceID ? { spaceID } : undefined,
        hint
      )
      const record = deps.harness.metadata.threadForPublicId(created.id)
      if (record) {
        if (!deps.harness.metadata.signals(record.harnessID, record.threadID)) {
          markNewThread(deps.harness.metadata, record.harnessID, record.threadID)
        }
        const signals = deps.harness.metadata.signals(record.harnessID, record.threadID)
        return c.json({ ...created, ...(signals ? { signals } : {}) })
      }
      return c.json(created)
    }
  )

  app.get(
    '/v1/threads/active',
    describeRoute({
      tags: ['threads'],
      operationId: 'listActiveThreads',
      summary: 'List active thread state',
      responses: responses(jsonResponse(resolver(claraThreadActiveOutputSchema), 'Active threads')),
    }),
    validator('query', z.object({ harnessID: z.string().min(1).optional() })),
    async (c) => {
      const requested = c.req.valid('query').harnessID
      if (requested) {
        const harnessID = requireHarness(deps, requested)
        const result = await forwardDtoTo(
          deps,
          harnessID,
          { method: 'GET', path: '/threads/active' },
          c.req.raw.signal,
          parseClaraThreadActive,
          true
        )
        return c.json(remapActiveThreads(deps, harnessID, result))
      }

      const connections = deps.harness.list().filter((connection) => connection.online)
      if (connections.length === 0) return c.json({})

      const results = await Promise.allSettled(
        connections.map((connection) =>
          forwardDtoTo(
            deps,
            connection.harnessId,
            { method: 'GET', path: '/threads/active' },
            c.req.raw.signal,
            parseClaraThreadActive,
            true
          )
        )
      )
      const merged: Record<string, { type: 'running' }> = {}
      let succeeded = false
      let firstError: unknown
      results.forEach((item, index) => {
        if (item.status === 'fulfilled') {
          succeeded = true
          Object.assign(merged, remapActiveThreads(deps, connections[index]!.harnessId, item.value))
        } else if (firstError === undefined) {
          firstError = item.reason
        }
      })
      if (!succeeded) throw asApiError(firstError)
      return c.json(merged)
    }
  )

  app.get(
    '/v1/threads/signals',
    describeRoute({
      tags: ['threads'],
      operationId: 'listThreadSignals',
      summary: 'Read mailbox signals for many threads at once',
      description:
        'Pass `threads` as a comma-separated list of `threadID@updated` pairs, ' +
        'where `updated` is the value from the thread `time.updated`. Answers from ' +
        'the persisted live-event summary; threads without a stored summary are omitted ' +
        'without reading harness messages.',
      responses: responses(
        jsonResponse(resolver(claraThreadSignalsResponseSchema), 'Thread mailbox signals')
      ),
    }),
    validator(
      'query',
      z.object({
        threads: z.string().min(1),
      })
    ),
    async (c) => {
      const requests = parseThreadSignalQuery(c.req.valid('query').threads)
      return c.json({
        // A sidebar refetches one thread at a time after an event, so the
        // batch reads fresh signals instead of risking a stale form state.
        data: await signals.load(requests),
      })
    }
  )

  app.post(
    '/v1/threads/archive',
    describeRoute({
      tags: ['threads'],
      operationId: 'archiveThreads',
      summary: 'Archive many threads at once',
      description:
        'Archives each thread independently and returns the IDs that failed, with the ' +
        'request `jobID`. A partial failure is still a 200 response. Threads not finished ' +
        'within 20 seconds are reported as failed. Sub-agent threads and Cases follow ' +
        'after the response.',
      responses: responses(
        jsonResponse(resolver(claraThreadArchiveResponseSchema), 'Archive result')
      ),
    }),
    validator('json', claraThreadArchiveInputSchema),
    async (c) => {
      if (!deps.canAccess()) {
        throw new ApiRequestError(403, 'disabled', 'Harness access is disabled by an admin setting')
      }
      const { jobID, threadIDs } = c.req.valid('json')
      const requested = [...new Set(threadIDs)]
      const archiveDeps: ThreadArchiveDeps = {
        harness: deps.harness,
        log: (message, detail) => deps.log(`archive job ${jobID}: ${message}`, detail),
      }
      const targets: ArchiveTarget[] = []
      for (const threadID of requested) {
        try {
          targets.push(resolveThreadTarget(deps, threadID))
        } catch (cause) {
          archiveDeps.log(`could not archive thread ${threadID}`, cause)
        }
      }

      // The job outlives a dropped connection, so it keeps its own deadline
      // instead of the request signal.
      const trees = await archiveThreads(
        archiveDeps,
        targets,
        AbortSignal.timeout(ARCHIVE_JOB_TIMEOUT_MS)
      )
      for (const tree of trees) deps.history?.()?.recordThreadDisplay(tree.publicID)
      void finishThreadArchive(archiveDeps, trees, async (target) => {
        await getCaseService()?.notifyThreadArchived(target.harnessID, target.harnessThreadID, true)
      })

      const archived = new Set(trees.map((tree) => tree.publicID))
      return c.json({ jobID, failed: requested.filter((threadID) => !archived.has(threadID)) })
    }
  )

  app.get(
    '/v1/threads/:threadID',
    describeRoute({
      tags: ['threads'],
      operationId: 'getThread',
      summary: 'Read one thread',
      responses: responses(jsonResponse(resolver(claraThreadSchema), 'Thread')),
    }),
    validator('param', threadParam),
    async (c) => {
      const { threadID } = c.req.valid('param')
      const targetInfo = deps.harness.metadata.threadForPublicId(threadID)
      if (!targetInfo) {
        const saved = getSavedThread(deps, threadID)
        if (saved) return c.json(saved)
        throw new ApiRequestError(404, 'thread_unknown', 'That thread is not known to this hub.', {
          threadID,
        })
      }
      const saved = getSavedThread(deps, threadID)
      const connection = deps.harness.connection(targetInfo.harnessID)
      if (!connection?.online) {
        if (saved) return c.json(saved)
        requireHarness(deps, targetInfo.harnessID)
      }
      try {
        const thread = await forwardScopedDto(
          deps,
          targetInfo.harnessID,
          {
            method: 'GET',
            path: `/threads/${encodeURIComponent(targetInfo.threadID)}`,
          },
          c.req.raw.signal,
          parseClaraThread,
          true
        )
        return c.json(overlayThread(deps, targetInfo.harnessID, thread))
      } catch (cause) {
        if (saved && isSavedFallbackError(cause)) return c.json(saved)
        throw cause
      }
    }
  )

  app.patch(
    '/v1/threads/:threadID',
    describeRoute({
      tags: ['threads'],
      operationId: 'updateThread',
      summary: 'Update thread metadata',
      responses: statusResponses(204, emptyResponse()),
    }),
    validator('param', threadParam),
    validator('json', updateBody),
    async (c) => {
      const { threadID } = c.req.valid('param')
      const { unread, ...body } = c.req.valid('json')
      const target = resolveThreadTarget(deps, threadID)
      const archiveDeps: ThreadArchiveDeps = { harness: deps.harness, log: deps.log }
      // Read the sub-agent tree before the harness archive write. Some
      // harnesses filter an archived parent out of their own list, and the
      // whole tree must mirror archive and reopen.
      let descendants: ClaraThread[] = []
      if (typeof body.archived === 'boolean') {
        try {
          descendants = await collectArchiveDescendants(
            archiveDeps,
            target.harnessID,
            target.harnessThreadID,
            c.req.raw.signal
          )
        } catch (cause) {
          deps.log(`could not read sub-agent threads for ${threadID}`, cause)
        }
      }
      // The unread marker is hub-owned, so a lone mark never needs the harness
      // and still works while that harness is offline.
      if (Object.keys(body).length > 0) {
        await forwardScopedResult(
          deps,
          target.harnessID,
          {
            method: 'PATCH',
            path: `/threads/${encodeURIComponent(target.harnessThreadID)}`,
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
          },
          c.req.raw.signal
        )
      }
      if (typeof body.archived === 'boolean') {
        deps.harness.metadata.setArchived(target.harnessID, target.harnessThreadID, body.archived)
      }
      if (body.metadata && typeof body.metadata === 'object') {
        deps.harness.metadata.setSnoozed(
          target.harnessID,
          target.harnessThreadID,
          body.metadata.snoozed === true
        )
      }
      if (typeof body.title === 'string') {
        deps.harness.metadata.setTitle(target.harnessID, target.harnessThreadID, body.title)
      }
      if (typeof unread === 'boolean') {
        deps.harness.metadata.setUnread(target.harnessID, target.harnessThreadID, unread)
        // No harness knows about this marker, so the hub tells every other
        // device to refresh the row.
        publishThreadMetadata(
          deps.events?.(),
          deps.harness.metadata,
          target.harnessID,
          target.harnessThreadID
        )
      }
      deps.history?.()?.recordThreadDisplay(threadID)
      if (typeof body.archived === 'boolean' && descendants.length > 0) {
        await applyArchiveState(
          archiveDeps,
          target.harnessID,
          descendants,
          body.archived,
          c.req.raw.signal
        )
      }
      // A Case follows its primary thread's archive state. The service only
      // acts when this thread owns a Case; subthreads just update their card.
      if (typeof body.archived === 'boolean') {
        try {
          await getCaseService()?.notifyThreadArchived(
            target.harnessID,
            target.harnessThreadID,
            body.archived
          )
        } catch (cause) {
          deps.log(`case archive hook failed for ${threadID}`, cause)
        }
      }
      return c.body(null, 204)
    }
  )

  app.delete(
    '/v1/threads/:threadID',
    describeRoute({
      tags: ['threads'],
      operationId: 'deleteThread',
      summary: 'Delete a thread',
      responses: statusResponses(204, emptyResponse()),
    }),
    validator('param', threadParam),
    async (c) => {
      const { threadID } = c.req.valid('param')
      const target = resolveThreadTarget(deps, threadID)
      // A primary thread with a Case owns its whole tree. The service deletes
      // every linked thread once and reports partial failures instead of the
      // route issuing a second recursive delete.
      const removal = await getCaseService()?.deleteForPrimaryThread(
        target.harnessID,
        target.harnessThreadID
      )
      if (removal?.handled) {
        if (!removal.removed) {
          const busy = removal.code === 'case_busy'
          throw new ApiRequestError(
            busy ? 409 : 502,
            removal.code ?? 'case_delete_partial',
            removal.error ?? 'The Case and its linked threads could not all be deleted.'
          )
        }
        await deleteThreadHistory(deps, target)
        return c.body(null, 204)
      }
      try {
        await forwardScopedResult(
          deps,
          target.harnessID,
          {
            method: 'DELETE',
            path: `/threads/${encodeURIComponent(target.harnessThreadID)}`,
          },
          c.req.raw.signal
        )
      } catch (cause) {
        // A missing adapter thread is already deleted; Clara still cleans up
        // its own notes, stars, and saved history.
        if (!(cause instanceof ApiRequestError && cause.status === 404)) throw cause
      }
      await deleteThreadHistory(deps, target)
      return c.body(null, 204)
    }
  )

  app.post(
    '/v1/threads/:threadID/fork',
    describeRoute({
      tags: ['threads'],
      operationId: 'forkThread',
      summary: 'Fork a thread',
      responses: responses(jsonResponse(resolver(claraThreadSchema), 'Forked thread')),
    }),
    validator('param', threadParam),
    validator('json', forkBody),
    async (c) => {
      const { threadID } = c.req.valid('param')
      const body = c.req.valid('json')
      const target = resolveThreadTarget(deps, threadID)
      const thread = await forwardScopedDto(
        deps,
        target.harnessID,
        {
          method: 'POST',
          path: `/threads/${encodeURIComponent(target.harnessThreadID)}/fork`,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        },
        c.req.raw.signal,
        parseClaraThread,
        true
      )
      const forked = overlayThread(deps, target.harnessID, thread)
      const history = deps.history?.()
      if (history) {
        // Seed the child's log from the parent's committed view before returning
        // so the forked conversation reads ready immediately without an adapter
        // round trip. A missing/pending parent or seed failure never fails the fork.
        try {
          await history.seedForkedThread({
            parentThreadID: threadID,
            childThreadID: forked.id,
            harnessID: target.harnessID,
            harnessThreadID: thread.id,
            ...(body.before !== undefined ? { before: body.before } : {}),
          })
        } catch (cause) {
          deps.log(`history fork seed failed for ${forked.id}`, cause)
        }
        // Queue a prioritized child reconcile capture whether seeded or not;
        // this converges with the adapter's eventual fork copy and later activity.
        void history
          .captureHarnessThread(target.harnessID, thread.id, 'fork')
          .catch((cause) => deps.log(`history capture failed for fork ${forked.id}`, cause))
      }
      return c.json(forked)
    }
  )

  app.post(
    '/v1/threads/:threadID/move',
    describeRoute({
      tags: ['threads'],
      operationId: 'moveThread',
      summary: 'Move a thread to another directory',
      responses: statusResponses(204, emptyResponse()),
    }),
    validator('param', threadParam),
    validator('json', moveBody),
    async (c) => {
      const { threadID } = c.req.valid('param')
      const body = c.req.valid('json')
      const target = resolveThreadTarget(deps, threadID)
      await forwardScopedResult(
        deps,
        target.harnessID,
        {
          method: 'POST',
          path: `/threads/${encodeURIComponent(target.harnessThreadID)}/move`,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        },
        c.req.raw.signal
      )
      deps.harness.spaces.updateThreadLocationForDirectory(
        target.harnessID,
        target.harnessThreadID,
        body.directory
      )
      return c.body(null, 204)
    }
  )

  app.post(
    '/v1/threads/:threadID/view',
    describeRoute({
      tags: ['threads'],
      operationId: 'viewThread',
      summary: 'Mark a thread as viewed',
      responses: statusResponses(204, emptyResponse()),
    }),
    validator('param', threadParam),
    validator('json', viewBody),
    async (c) => {
      const { threadID } = c.req.valid('param')
      const body = c.req.valid('json')
      const target = resolveThreadTarget(deps, threadID)
      const { idle } = body
      if (idle === undefined) {
        // Without a settled turn there is no watermark to report. The only thing
        // a view can clear is the hub-owned manual marker.
        deps.harness.metadata.setUnread(target.harnessID, target.harnessThreadID, false)
      } else {
        await forwardScopedResult(
          deps,
          target.harnessID,
          {
            method: 'POST',
            path: `/threads/${encodeURIComponent(target.harnessThreadID)}/view`,
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
          },
          c.req.raw.signal
        )
        // Record the watermark the viewer actually saw, not the hub wall clock:
        // the adapter may run on a machine with a different clock.
        deps.harness.metadata.setViewed(target.harnessID, target.harnessThreadID, idle)
      }
      // Not every harness announces a view, and none knows about the manual
      // marker, so the hub tells every client to refresh the row.
      deps.events?.()?.publish({
        harnessID: target.harnessID,
        event: {
          id: `evt_${randomUUID()}`,
          created: Date.now(),
          type: 'thread.viewed',
          data: {
            threadID: target.harnessThreadID,
            ...(idle !== undefined ? { idle } : {}),
          },
        },
      })
      return c.body(null, 204)
    }
  )

  app.post(
    '/v1/threads/:threadID/prompt',
    describeRoute({
      tags: ['threads'],
      operationId: 'promptThread',
      summary: 'Send a prompt to a thread',
      responses: responses(jsonResponse(resolver(claraThreadInboxUserSchema), 'Queued prompt')),
    }),
    validator('param', threadParam),
    validator('json', promptBody),
    async (c) => {
      const { threadID } = c.req.valid('param')
      const target = resolveThreadTarget(deps, threadID)
      const result = await forwardScopedDto(
        deps,
        target.harnessID,
        {
          method: 'POST',
          path: `/threads/${encodeURIComponent(target.harnessThreadID)}/prompt`,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(c.req.valid('json')),
        },
        c.req.raw.signal,
        parseClaraThreadInboxUser,
        true
      )
      markUserPrompt(deps.harness.metadata, target.harnessID, target.harnessThreadID)
      return c.json(result)
    }
  )

  app.post(
    '/v1/threads/:threadID/synthetic',
    describeRoute({
      tags: ['threads'],
      operationId: 'syntheticThread',
      summary: 'Send a synthetic prompt to a thread',
      responses: responses(
        jsonResponse(resolver(claraThreadInboxSyntheticSchema), 'Queued synthetic prompt')
      ),
    }),
    validator('param', threadParam),
    validator('json', syntheticBody),
    async (c) => {
      const { threadID } = c.req.valid('param')
      const target = resolveThreadTarget(deps, threadID)
      const result = await forwardScopedDto(
        deps,
        target.harnessID,
        {
          method: 'POST',
          path: `/threads/${encodeURIComponent(target.harnessThreadID)}/synthetic`,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(c.req.valid('json')),
        },
        c.req.raw.signal,
        parseClaraThreadInboxSynthetic,
        true
      )
      return c.json(result)
    }
  )

  app.post(
    '/v1/threads/:threadID/command',
    describeRoute({
      tags: ['threads'],
      operationId: 'runThreadCommand',
      summary: 'Run a slash command in a thread',
      responses: statusResponses(204, emptyResponse()),
    }),
    validator('param', threadParam),
    validator('json', commandBody),
    async (c) => {
      const { threadID } = c.req.valid('param')
      const target = resolveThreadTarget(deps, threadID)
      await forwardScopedResult(
        deps,
        target.harnessID,
        {
          method: 'POST',
          path: `/threads/${encodeURIComponent(target.harnessThreadID)}/command`,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(c.req.valid('json')),
        },
        c.req.raw.signal
      )
      return c.body(null, 204)
    }
  )

  app.post(
    '/v1/threads/:threadID/interrupt',
    describeRoute({
      tags: ['threads'],
      operationId: 'interruptThread',
      summary: 'Interrupt a running thread',
      responses: responses(
        jsonResponse(resolver(claraThreadInterruptResponseSchema), 'Interrupt result')
      ),
    }),
    validator('param', threadParam),
    validator('json', interruptBody),
    async (c) => {
      const { threadID } = c.req.valid('param')
      const target = resolveThreadTarget(deps, threadID)
      const result = await forwardScopedDto(
        deps,
        target.harnessID,
        {
          method: 'POST',
          path: `/threads/${encodeURIComponent(target.harnessThreadID)}/interrupt`,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(c.req.valid('json')),
        },
        c.req.raw.signal,
        parseClaraThreadInterrupt,
        true
      )
      return c.json(result)
    }
  )

  app.post(
    '/v1/threads/:threadID/retract',
    describeRoute({
      tags: ['threads'],
      operationId: 'retractThreadMessage',
      summary: 'Stop a run and roll the thread back to a message',
      responses: responses(
        jsonResponse(resolver(claraThreadRetractResultSchema), 'Retracted message')
      ),
    }),
    validator('param', threadParam),
    validator('json', retractBody),
    async (c) => {
      const { threadID } = c.req.valid('param')
      const target = resolveThreadTarget(deps, threadID)
      const result = await forwardScopedDto(
        deps,
        target.harnessID,
        {
          method: 'POST',
          path: `/threads/${encodeURIComponent(target.harnessThreadID)}/retract`,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(c.req.valid('json')),
        },
        c.req.raw.signal,
        parseClaraThreadRetract,
        true
      )
      return c.json(result)
    }
  )

  app.delete(
    '/v1/threads/:threadID/retract',
    describeRoute({
      tags: ['threads'],
      operationId: 'unretractThreadMessage',
      summary: 'Undo a staged message retraction',
      responses: statusResponses(204, emptyResponse()),
    }),
    validator('param', threadParam),
    async (c) => {
      const { threadID } = c.req.valid('param')
      const target = resolveThreadTarget(deps, threadID)
      await forwardScopedResult(
        deps,
        target.harnessID,
        {
          method: 'DELETE',
          path: `/threads/${encodeURIComponent(target.harnessThreadID)}/retract`,
        },
        c.req.raw.signal
      )
      return c.body(null, 204)
    }
  )

  app.post(
    '/v1/threads/:threadID/retract/commit',
    describeRoute({
      tags: ['threads'],
      operationId: 'commitThreadRetract',
      summary: 'Discard the messages removed by a staged retraction',
      responses: statusResponses(204, emptyResponse()),
    }),
    validator('param', threadParam),
    async (c) => {
      const { threadID } = c.req.valid('param')
      const target = resolveThreadTarget(deps, threadID)
      await forwardScopedResult(
        deps,
        target.harnessID,
        {
          method: 'POST',
          path: `/threads/${encodeURIComponent(target.harnessThreadID)}/retract/commit`,
        },
        c.req.raw.signal
      )
      return c.body(null, 204)
    }
  )

  app.post(
    '/v1/threads/:threadID/compact',
    describeRoute({
      tags: ['threads'],
      operationId: 'compactThread',
      summary: 'Compact a thread',
      responses: responses(
        jsonResponse(resolver(claraThreadInboxCompactionSchema), 'Queued compaction')
      ),
    }),
    validator('param', threadParam),
    validator('json', compactBody),
    async (c) => {
      const { threadID } = c.req.valid('param')
      const target = resolveThreadTarget(deps, threadID)
      const result = await forwardScopedDto(
        deps,
        target.harnessID,
        {
          method: 'POST',
          path: `/threads/${encodeURIComponent(target.harnessThreadID)}/compact`,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(c.req.valid('json')),
        },
        c.req.raw.signal,
        parseClaraThreadInboxCompaction,
        true
      )
      return c.json(result)
    }
  )

  app.post(
    '/v1/threads/:threadID/agent',
    describeRoute({
      tags: ['threads'],
      operationId: 'switchThreadAgent',
      summary: 'Switch the thread agent',
      responses: statusResponses(204, emptyResponse()),
    }),
    validator('param', threadParam),
    validator('json', agentBody),
    async (c) => {
      const { threadID } = c.req.valid('param')
      const target = resolveThreadTarget(deps, threadID)
      await forwardScopedResult(
        deps,
        target.harnessID,
        {
          method: 'POST',
          path: `/threads/${encodeURIComponent(target.harnessThreadID)}/agent`,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(c.req.valid('json')),
        },
        c.req.raw.signal
      )
      return c.body(null, 204)
    }
  )

  app.get(
    '/v1/threads/:threadID/modes',
    describeRoute({
      tags: ['threads'],
      operationId: 'listThreadModes',
      summary: 'List the harness modes for a thread',
      responses: responses(jsonResponse(resolver(claraThreadModesSchema), 'Thread modes')),
    }),
    validator('param', threadParam),
    async (c) => {
      const { threadID } = c.req.valid('param')
      const target = resolveThreadTarget(deps, threadID)
      const result = await forwardScopedDto(
        deps,
        target.harnessID,
        { method: 'GET', path: `/threads/${encodeURIComponent(target.harnessThreadID)}/modes` },
        c.req.raw.signal,
        parseClaraThreadModes,
        true
      )
      return c.json(result)
    }
  )

  app.post(
    '/v1/threads/:threadID/mode',
    describeRoute({
      tags: ['threads'],
      operationId: 'switchThreadMode',
      summary: 'Switch the thread mode',
      responses: responses(jsonResponse(resolver(claraThreadModeSchema), 'Effective thread mode')),
    }),
    validator('param', threadParam),
    validator('json', modeBody),
    async (c) => {
      const { threadID } = c.req.valid('param')
      const target = resolveThreadTarget(deps, threadID)
      const result = await forwardScopedDto(
        deps,
        target.harnessID,
        {
          method: 'POST',
          path: `/threads/${encodeURIComponent(target.harnessThreadID)}/mode`,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(c.req.valid('json')),
        },
        c.req.raw.signal,
        parseClaraThreadMode,
        true
      )
      return c.json(result)
    }
  )

  app.post(
    '/v1/threads/:threadID/model',
    describeRoute({
      tags: ['threads'],
      operationId: 'switchThreadModel',
      summary: 'Switch the thread model',
      responses: statusResponses(204, emptyResponse()),
    }),
    validator('param', threadParam),
    validator('json', modelBody),
    async (c) => {
      const { threadID } = c.req.valid('param')
      const target = resolveThreadTarget(deps, threadID)
      await forwardScopedResult(
        deps,
        target.harnessID,
        {
          method: 'POST',
          path: `/threads/${encodeURIComponent(target.harnessThreadID)}/model`,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(c.req.valid('json')),
        },
        c.req.raw.signal
      )
      return c.body(null, 204)
    }
  )

  app.get(
    '/v1/threads/:threadID/context',
    describeRoute({
      tags: ['threads'],
      operationId: 'getThreadContext',
      summary: 'Read thread context messages',
      responses: responses(
        jsonResponse(resolver(z.array(claraThreadMessageSchema)), 'Context messages')
      ),
    }),
    validator('param', threadParam),
    async (c) => {
      const { threadID } = c.req.valid('param')
      const history = readHistoryThread(deps, threadID)
      if (history) return c.json(readHistoryContext(history))
      const target = resolveThreadTarget(deps, threadID)
      const result = await forwardScopedDto(
        deps,
        target.harnessID,
        {
          method: 'GET',
          path: `/threads/${encodeURIComponent(target.harnessThreadID)}/context`,
        },
        c.req.raw.signal,
        parseClaraThreadMessages,
        true
      )
      return c.json(result)
    }
  )

  app.get(
    '/v1/threads/:threadID/messages',
    describeRoute({
      tags: ['messages'],
      operationId: 'listMessages',
      summary: 'List thread messages',
      description:
        'Serves the current transcript view by default. While retained history is ' +
        'enabled, pass `view=all` or `includeSuperseded=true` to page immutable ' +
        'superseded records alongside the current view with `superseded` flags.',
      responses: responses(jsonResponse(resolver(claraThreadMessagesResponseSchema), 'Messages')),
    }),
    validator('param', threadParam),
    validator(
      'query',
      z.object({
        order: z.enum(['asc', 'desc']).optional(),
        limit: optionalPositiveIntQuery,
        cursor: z.string().optional(),
        type: z.string().optional(),
        view: z.enum(['current', 'all']).optional(),
        includeSuperseded: optionalBooleanQuery,
      })
    ),
    async (c) => {
      const { threadID } = c.req.valid('param')
      const params = c.req.valid('query')
      const { includeSuperseded, ...rest } = params
      const requestedView: 'current' | 'all' | undefined =
        rest.view ??
        (includeSuperseded === undefined ? undefined : includeSuperseded ? 'all' : 'current')
      if (requestedView === 'all') {
        const history = readHistoryThread(deps, threadID)
        if (history) {
          return c.json(readHistoryMessagePage(history, { ...rest, view: 'all' }))
        }
      }
      const { view: _view, includeSuperseded: _includeSuperseded, ...forwardParams } = params
      const targetInfo = deps.harness.metadata.threadForPublicId(threadID)
      const connection = targetInfo ? deps.harness.connection(targetInfo.harnessID) : undefined
      if (targetInfo && connection?.online) {
        try {
          const target = resolveThreadTarget(deps, threadID)
          const result = await forwardScopedDto(
            deps,
            target.harnessID,
            {
              method: 'GET',
              path: `/threads/${encodeURIComponent(target.harnessThreadID)}/messages`,
              search: query(forwardParams),
            },
            c.req.raw.signal,
            parseClaraThreadMessagesResponse
          )
          if (!params.cursor && (params.order ?? 'desc') === 'desc') {
            recordMessagePageSignals(
              deps.harness.metadata,
              target.harnessID,
              target.harnessThreadID,
              result.data
            )
          }
          return c.json(result)
        } catch (cause) {
          if (!isMessageHistoryFallback(cause)) throw cause
        }
      }
      const history = readHistoryThread(deps, threadID)
      if (history) {
        return c.json(
          readHistoryMessagePage(history, {
            ...rest,
            ...(requestedView ? { view: requestedView } : {}),
          })
        )
      }
      throw new ApiRequestError(404, 'thread_unknown', 'That thread is not known to this hub.', {
        threadID,
      })
    }
  )

  app.get(
    '/v1/threads/:threadID/forms',
    describeRoute({
      tags: ['forms'],
      operationId: 'listForms',
      summary: 'List pending thread forms',
      responses: responses(jsonResponse(resolver(z.array(claraFormSchema)), 'Pending forms')),
    }),
    validator('param', threadParam),
    async (c) => {
      const { threadID } = c.req.valid('param')
      const target = resolveThreadTarget(deps, threadID)
      const result = await forwardScopedDto(
        deps,
        target.harnessID,
        {
          method: 'GET',
          path: `/threads/${encodeURIComponent(target.harnessThreadID)}/forms`,
        },
        c.req.raw.signal,
        parseClaraForms,
        true
      )
      return c.json(result)
    }
  )

  app.post(
    '/v1/threads/:threadID/forms/:formID/reply',
    describeRoute({
      tags: ['forms'],
      operationId: 'replyForm',
      summary: 'Answer a thread form',
      responses: statusResponses(204, emptyResponse()),
    }),
    validator('param', threadFormParam),
    validator('json', formReplyBody),
    async (c) => {
      const { threadID, formID } = c.req.valid('param')
      const target = resolveThreadTarget(deps, threadID)
      await forwardScopedResult(
        deps,
        target.harnessID,
        {
          method: 'POST',
          path: `/threads/${encodeURIComponent(target.harnessThreadID)}/forms/${encodeURIComponent(formID)}/reply`,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(c.req.valid('json')),
        },
        c.req.raw.signal
      )
      return c.body(null, 204)
    }
  )

  app.delete(
    '/v1/threads/:threadID/forms/:formID',
    describeRoute({
      tags: ['forms'],
      operationId: 'cancelForm',
      summary: 'Cancel a thread form',
      responses: statusResponses(204, emptyResponse()),
    }),
    validator('param', threadFormParam),
    validator('json', formCancelBody),
    async (c) => {
      const { threadID, formID } = c.req.valid('param')
      const target = resolveThreadTarget(deps, threadID)
      await forwardScopedResult(
        deps,
        target.harnessID,
        {
          method: 'DELETE',
          path: `/threads/${encodeURIComponent(target.harnessThreadID)}/forms/${encodeURIComponent(formID)}`,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(c.req.valid('json')),
        },
        c.req.raw.signal
      )
      return c.body(null, 204)
    }
  )

  app.get(
    '/v1/threads/:threadID/inbox',
    describeRoute({
      tags: ['inbox'],
      operationId: 'listInbox',
      summary: 'List a thread inbox',
      responses: responses(
        jsonResponse(resolver(z.array(claraThreadInboxInfoSchema)), 'Inbox items')
      ),
    }),
    validator('param', threadParam),
    async (c) => {
      const { threadID } = c.req.valid('param')
      const target = resolveThreadTarget(deps, threadID)
      const result = await forwardScopedDto(
        deps,
        target.harnessID,
        {
          method: 'GET',
          path: `/threads/${encodeURIComponent(target.harnessThreadID)}/inbox`,
        },
        c.req.raw.signal,
        parseClaraThreadInbox,
        true
      )
      return c.json(result)
    }
  )

  app.delete(
    '/v1/threads/:threadID/inbox/:inboxID',
    describeRoute({
      tags: ['inbox'],
      operationId: 'cancelInbox',
      summary: 'Cancel an inbox item',
      responses: statusResponses(204, emptyResponse()),
    }),
    validator('param', threadInboxParam),
    async (c) => {
      const { threadID, inboxID } = c.req.valid('param')
      const target = resolveThreadTarget(deps, threadID)
      await forwardScopedResult(
        deps,
        target.harnessID,
        {
          method: 'DELETE',
          path: `/threads/${encodeURIComponent(target.harnessThreadID)}/inbox/${encodeURIComponent(inboxID)}`,
        },
        c.req.raw.signal
      )
      return c.body(null, 204)
    }
  )

  app.get(
    '/v1/permissions',
    describeRoute({
      tags: ['permissions'],
      operationId: 'listPermissions',
      summary: 'List pending permission requests',
      responses: responses(
        jsonResponse(resolver(claraPermissionRequestListOutputSchema), 'Permission requests')
      ),
    }),
    validator(
      'query',
      z.object({
        directory: z.string().optional(),
        harnessID: z.string().min(1).optional(),
      })
    ),
    async (c) => {
      const { directory, harnessID } = c.req.valid('query')
      const resolvedHarnessID = resolveHarnessForDirectory(deps, directory, harnessID)
      const result = await forwardScopedDto(
        deps,
        resolvedHarnessID,
        {
          method: 'GET',
          path: '/permissions',
          search: locationQuery(directory),
        },
        c.req.raw.signal,
        parseClaraPermissionRequests
      )
      return c.json(remapPermissionRequests(deps, resolvedHarnessID, result))
    }
  )

  app.post(
    '/v1/threads/:threadID/permissions/:requestID/reply',
    describeRoute({
      tags: ['permissions'],
      operationId: 'replyPermission',
      summary: 'Answer a permission request',
      responses: statusResponses(204, emptyResponse()),
    }),
    validator('param', threadPermissionParam),
    validator('json', permissionReplyBody),
    async (c) => {
      const { threadID, requestID } = c.req.valid('param')
      const target = resolveThreadTarget(deps, threadID)
      await forwardScopedResult(
        deps,
        target.harnessID,
        {
          method: 'POST',
          path: `/threads/${encodeURIComponent(target.harnessThreadID)}/permissions/${encodeURIComponent(requestID)}/reply`,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(c.req.valid('json')),
        },
        c.req.raw.signal
      )
      return c.body(null, 204)
    }
  )
}

type ThreadListParams = {
  limit?: number
  order?: 'asc' | 'desc'
  search?: string
  parentID?: string
  archived?: boolean
  directory?: string
  subpath?: string
  cursor?: string
}

type GroupLoad = {
  group: HarnessProjectGroup
  pages: ThreadPage[]
  error?: ApiRequestError
}

/**
 * Fetch the scope's page from every harness that owns a linked record. A
 * harness that is offline or fails is reported in `harnesses` instead of
 * failing the whole list, so one unavailable machine never hides the others.
 * The request only fails when no harness returned anything.
 */
async function listScopedThreads(
  deps: ApiDependencies,
  params: ThreadListParams,
  scope: SpaceProjectScope,
  signal: AbortSignal,
  harnessID?: string
): Promise<ClaraThreadsResponse> {
  const scopeGroups = async (refresh: 'probe' | 'none') =>
    (await resolveHarnessProjectGroups(deps, scope, signal, refresh)).filter(
      (group) => !harnessID || group.harnessID === harnessID
    )

  let groups = await scopeGroups('probe')
  if (groups.length === 0) {
    const explicit = await loadExplicitHomeThreads(
      deps,
      params,
      scope,
      signal,
      harnessID,
      groups,
      []
    )
    if (explicit.length === 0) throw unmappedProjectError(scope.projectID ?? scope.spaceID ?? '')
    return { data: explicit, cursor: { previous: null, next: null } }
  }

  const merged = decodeMergedThreadCursor(params.cursor)
  const load = async (records: HarnessProjectGroup[]) => {
    const totalRecords = records.reduce((count, group) => count + group.projectIDs.length, 0)
    // A cursor that is not a hub envelope belongs to the harness. It can only be
    // passed through when the project has exactly one harness record.
    const passThrough = merged || totalRecords !== 1 ? undefined : params.cursor
    const loads = await Promise.all(
      records.map((group) => loadGroup(deps, group, params, signal, merged, passThrough, scope))
    )
    return { totalRecords, loads, pages: loads.flatMap((item) => item.pages) }
  }

  let result = await load(groups)
  // An empty fresh list is how a re-keyed harness project looks: the stored
  // record still exists, but its sessions moved to a new record. Reconcile the
  // scope once and retry when the refresh added a record.
  if (
    !params.cursor &&
    result.pages.length > 0 &&
    result.pages.every((page) => page.data.length === 0)
  ) {
    await refreshScopeLocations(deps, scope, signal, 'full')
    const refreshed = await scopeGroups('none')
    if (refreshed.length > 0 && addedHarnessProjects(groups, refreshed)) {
      groups = refreshed
      result = await load(groups)
    }
  }

  const { totalRecords, loads, pages } = result
  if (pages.length === 0) {
    const failure = loads.find((load) => load.error)?.error
    throw failure ?? new ApiRequestError(502, 'upstream_error', 'No harness returned threads')
  }
  const harnesses =
    groups.length > 1 || loads.some((load) => load.error)
      ? loads.map((load) => harnessStatus(deps, load))
      : undefined

  const explicitHome = await loadExplicitHomeThreads(
    deps,
    params,
    scope,
    signal,
    harnessID,
    groups,
    pages.flatMap((page) => page.data)
  )
  const singlePage = totalRecords === 1 ? pages[0] : undefined
  if (singlePage) {
    return {
      data: mergeExplicitThreads(singlePage.data, explicitHome, params.order),
      cursor: singlePage.cursor,
      ...(harnesses ? { harnesses } : {}),
    }
  }

  const mergedPages = mergeThreadPages(pages, params.order)
  return {
    ...mergedPages,
    data: mergeExplicitThreads(mergedPages.data, explicitHome, params.order),
    ...(harnesses ? { harnesses } : {}),
  }
}

/**
 * Add explicitly homed threads whose harness record is global/missing/unlinked.
 * Linked records are already covered by the harness project fan-out; only the
 * first page is augmented so hub cursors keep advancing the harness records.
 */
async function loadExplicitHomeThreads(
  deps: ApiDependencies,
  params: ThreadListParams,
  scope: SpaceProjectScope,
  signal: AbortSignal,
  harnessID: string | undefined,
  groups: HarnessProjectGroup[],
  existing: readonly ClaraThread[]
): Promise<ClaraThread[]> {
  if (params.cursor || params.parentID) return []
  const rows: HomedThreadRow[] =
    typeof deps.harness.metadata.homedThreads === 'function'
      ? deps.harness.metadata.homedThreads(scope)
      : []
  if (rows.length === 0) return []
  const linked = new Set<string>()
  for (const group of groups) {
    for (const projectID of group.projectIDs) linked.add(`${group.harnessID}:${projectID}`)
  }
  const seen = new Set(existing.map((thread) => thread.id))
  const candidates = rows.filter((row) => {
    if (!row.projectID) return false
    if (harnessID && row.harnessID !== harnessID) return false
    if (seen.has(row.publicID)) return false
    if (
      row.harnessProjectID &&
      row.harnessProjectID !== 'global' &&
      linked.has(`${row.harnessID}:${row.harnessProjectID}`)
    ) {
      return false
    }
    return true
  })
  if (candidates.length === 0) return []
  const settled = await Promise.allSettled(
    candidates.map(async (row) => {
      const thread = await forwardDtoTo(
        deps,
        row.harnessID,
        {
          method: 'GET',
          path: `/threads/${encodeURIComponent(row.threadID)}`,
        },
        signal,
        parseClaraThread,
        true
      )
      const hint = {
        projectID: row.projectID!,
        ...(row.spaceID ? { spaceID: row.spaceID } : {}),
        ...(row.locationID ? { locationID: row.locationID } : {}),
      }
      return overlayThread(deps, row.harnessID, thread, scope, hint)
    })
  )
  const threads: ClaraThread[] = []
  for (const item of settled) {
    if (item.status !== 'fulfilled') continue
    if (!matchesExplicitListFilters(item.value, params)) continue
    threads.push(item.value)
  }
  return threads
}

function matchesExplicitListFilters(thread: ClaraThread, params: ThreadListParams): boolean {
  const search = params.search?.trim().toLowerCase()
  if (search) {
    const fields = [thread.title, thread.id, thread.harnessThreadID]
    if (!fields.some((value) => value?.toLowerCase().includes(search))) return false
  }
  if (
    params.directory &&
    thread.location?.directory &&
    thread.location.directory !== params.directory
  ) {
    return false
  }
  return true
}

function mergeExplicitThreads(
  data: ClaraThread[],
  explicit: readonly ClaraThread[],
  order: 'asc' | 'desc' | undefined
): ClaraThread[] {
  if (explicit.length === 0) return data
  const byID = new Map<string, ClaraThread>()
  for (const thread of data) byID.set(thread.id, thread)
  for (const thread of explicit) {
    if (!byID.has(thread.id)) byID.set(thread.id, thread)
  }
  const direction = order === 'asc' ? 1 : -1
  return [...byID.values()].sort((left, right) => {
    const byTime = left.time.updated - right.time.updated
    if (byTime !== 0) return direction * byTime
    return left.id.localeCompare(right.id)
  })
}

/** Whether a reconciled scope links a harness project record the old groups did not. */
function addedHarnessProjects(
  before: HarnessProjectGroup[],
  after: HarnessProjectGroup[]
): boolean {
  const known = new Set(
    before.flatMap((group) => group.projectIDs.map((id) => `${group.harnessID}:${id}`))
  )
  return after.some((group) =>
    group.projectIDs.some((id) => !known.has(`${group.harnessID}:${id}`))
  )
}

async function loadGroup(
  deps: ApiDependencies,
  group: HarnessProjectGroup,
  params: ThreadListParams,
  signal: AbortSignal,
  merged: ReturnType<typeof decodeMergedThreadCursor>,
  passThrough: string | undefined,
  scope: SpaceProjectScope
): Promise<GroupLoad> {
  const settled = await Promise.allSettled(
    group.projectIDs.map((harnessProjectID) =>
      loadRecord(
        deps,
        group.harnessID,
        harnessProjectID,
        params,
        signal,
        merged,
        passThrough,
        scope
      )
    )
  )
  const pages: ThreadPage[] = []
  let error: ApiRequestError | undefined
  for (const item of settled) {
    if (item.status === 'fulfilled') pages.push(item.value)
    else if (!error) error = asApiError(item.reason)
  }
  return { group, pages, ...(error ? { error } : {}) }
}

/**
 * Archive state is hub-owned, so a harness page can be mostly rows the caller
 * filters out. Bound how far one request scans before returning a short page
 * and a cursor that resumes the scan on the next call.
 */
const ARCHIVED_SCAN_ROW_LIMIT = 500
const ARCHIVED_SCAN_PAGE_LIMIT = 25

/**
 * Fetch one harness project record. Each record keeps its own cursor, so the
 * hub can merge the pages without losing or repeating rows. An exhausted record
 * returns no data and stays in the page list so the next cursor marks it done.
 *
 * An archived list reads further pages until the record fills the requested
 * page with matching rows, because the harness does not know which threads
 * Clara archived.
 */
async function loadRecord(
  deps: ApiDependencies,
  harnessID: string,
  harnessProjectID: string,
  params: ThreadListParams,
  signal: AbortSignal,
  merged: ReturnType<typeof decodeMergedThreadCursor>,
  passThrough: string | undefined,
  scope: SpaceProjectScope
): Promise<ThreadPage> {
  const resolved = cursorForRecord(merged, harnessID, harnessProjectID)
  let cursor = resolved === undefined ? passThrough : resolved
  if (cursor === null) {
    return { harnessID, harnessProjectID, data: [], cursor: { previous: null, next: null } }
  }

  const target =
    params.archived === true && params.limit !== undefined && params.limit > 0
      ? params.limit
      : undefined
  const rows = new Map<string, ClaraThread>()
  let previous: string | null | undefined
  let next: string | null
  let scanned = 0

  for (let page = 0; ; page += 1) {
    const result: ClaraThreadsResponse = await forwardDtoTo(
      deps,
      harnessID,
      {
        method: 'GET',
        path: '/threads',
        search: query({
          ...params,
          cursor: cursor ?? undefined,
          project: harnessProjectID,
        }),
      },
      signal,
      parseClaraThreads
    )
    if (previous === undefined) previous = result.cursor?.previous
    next = result.cursor?.next ?? null
    for (const thread of result.data) {
      const overlaid = overlayThread(deps, harnessID, thread, scope)
      // Separate copies of one repository can share a harness record.
      if (scope.projectID && overlaid.projectID && overlaid.projectID !== scope.projectID) continue
      if (!rows.has(overlaid.id)) rows.set(overlaid.id, overlaid)
    }
    scanned += result.data.length
    const data = [...rows.values()]
    const matched = data.filter((thread) => Boolean(thread.time.archived)).length
    if (
      target === undefined ||
      next === null ||
      result.data.length === 0 ||
      matched >= target ||
      scanned >= ARCHIVED_SCAN_ROW_LIMIT ||
      page + 1 >= ARCHIVED_SCAN_PAGE_LIMIT
    ) {
      return { harnessID, harnessProjectID, data, cursor: { previous: previous ?? null, next } }
    }
    cursor = next
  }
}

function harnessStatus(deps: ApiDependencies, load: GroupLoad): ClaraThreadsHarnessStatus {
  const connection = deps.harness.connection(load.group.harnessID)
  return {
    harnessID: load.group.harnessID,
    label: connection?.label ?? load.group.harnessID,
    kind: connection?.kind ?? '',
    online: connection?.online ?? false,
    ok: load.error === undefined,
    ...(load.error ? { code: load.error.code, message: load.error.message } : {}),
  }
}

function asApiError(cause: unknown): ApiRequestError {
  if (cause instanceof ApiRequestError) return cause
  return new ApiRequestError(
    502,
    'upstream_error',
    cause instanceof Error ? cause.message : String(cause)
  )
}

function requireCaseService() {
  const cases = getCaseService()
  if (!cases) {
    throw new ApiRequestError(
      503,
      'cases_unavailable',
      'Case management is not available on this hub.'
    )
  }
  return cases
}

async function runCaseOperation<T>(operation: () => T | Promise<T>): Promise<T> {
  try {
    return await operation()
  } catch (cause) {
    if (cause instanceof CaseOperationError) {
      throw new ApiRequestError(cause.status, cause.code, cause.message, cause.details)
    }
    throw cause
  }
}

/** One sidebar's worth of threads; the query string stays well under a frame. */
const MAX_SIGNAL_THREADS = 100

/**
 * Parse `?threads=id@updated,id@updated`. The updated stamp lets the hub serve
 * cached signals for unchanged threads and re-read only the ones that moved.
 */
function parseThreadSignalQuery(value: string): ThreadSignalRequest[] {
  const requests = new Map<string, ThreadSignalRequest>()
  for (const item of value.split(',')) {
    const separator = item.lastIndexOf('@')
    const threadID = separator > 0 ? item.slice(0, separator) : ''
    const rawUpdated = separator > 0 ? item.slice(separator + 1).trim() : ''
    const updated = rawUpdated ? Number(rawUpdated) : Number.NaN
    if (!threadID || !Number.isFinite(updated) || updated < 0) {
      throw new ApiRequestError(
        400,
        'invalid_request',
        'Thread signals need a thread ID and its updated time'
      )
    }
    requests.set(threadID, { threadID, updated })
    if (requests.size > MAX_SIGNAL_THREADS) {
      throw new ApiRequestError(
        400,
        'invalid_request',
        `Ask for at most ${MAX_SIGNAL_THREADS} threads at a time`
      )
    }
  }
  return [...requests.values()]
}

function forwardScopedDto<T>(
  deps: ApiDependencies,
  harnessID: string,
  request: Parameters<typeof forwardDtoTo>[2],
  signal: AbortSignal,
  parse: (value: unknown) => T,
  unwrapData = false
): Promise<T> {
  return forwardDtoTo(deps, harnessID, request, signal, parse, unwrapData)
}

function forwardScopedResult<T>(
  deps: ApiDependencies,
  harnessID: string,
  request: Parameters<typeof forwardResultTo>[2],
  signal: AbortSignal,
  unwrapData = false
): Promise<T> {
  return forwardResultTo<T>(deps, harnessID, request, signal, unwrapData)
}

function overlayThread(
  deps: ApiDependencies,
  harnessID: string,
  thread: ClaraThread,
  scope?: { spaceID?: string; projectID?: string },
  hint?: { spaceID?: string; projectID: string; locationID?: string }
): ClaraThread {
  // The Case link and every hub-side lookup use the adapter's thread ID. Only
  // after that do we rewrite the response identity to the public ID.
  const linked = withCaseLink(harnessID, deps.harness.overlayThread(harnessID, thread, scope, hint))
  const publicThread = deps.harness.publicThread(harnessID, linked)
  // Keep the saved-history copy of display/routing metadata current alongside
  // the hub registry, including title overrides and adapter titles.
  deps.history?.()?.recordThreadDisplay(publicThread.id)
  return publicThread
}

function mergeThreadListResults(
  result: ClaraThreadsResponse,
  saved: readonly ClaraThread[],
  params: ThreadListParams
): ClaraThreadsResponse {
  if (saved.length === 0) return result
  const byID = new Map<string, ClaraThread>()
  for (const thread of result.data) byID.set(thread.id, thread)
  for (const thread of saved) {
    if (!byID.has(thread.id)) byID.set(thread.id, thread)
  }
  const order = params.order ?? 'desc'
  const data = [...byID.values()].sort((left, right) =>
    order === 'asc'
      ? left.time.updated - right.time.updated
      : right.time.updated - left.time.updated
  )
  const limited =
    params.limit !== undefined && data.length > params.limit ? data.slice(0, params.limit) : data
  return { ...result, data: limited }
}

function isMessageHistoryFallback(cause: unknown): boolean {
  if (cause instanceof ApiRequestError && cause.status === 404) return true
  return isSavedFallbackError(cause)
}

function isSavedFallbackError(cause: unknown): boolean {
  if (!(cause instanceof ApiRequestError)) return false
  return (
    cause.status >= 500 ||
    cause.code === 'harness_missing' ||
    cause.code === 'harness_offline' ||
    cause.code === 'harness_unconfigured' ||
    cause.code === 'upstream_error'
  )
}

/**
 * Case links are hub-owned. Strip any value the adapter reported so a harness
 * cannot claim a link, then add the live Case record when one exists.
 */
function withCaseLink(harnessID: string, thread: ClaraThread): ClaraThread {
  const { caseID: _adapterCaseID, ...rest } = thread
  const caseID = getCaseService()?.caseIDForThread(harnessID, thread.id)
  return caseID ? { ...rest, caseID } : rest
}

/** Overlay a thread page with the harness that served it. */
function overlayThreadListFor(
  deps: ApiDependencies,
  harnessID: string,
  value: ClaraThreadsResponse
): ClaraThreadsResponse {
  return {
    ...value,
    data: value.data.map((thread) => overlayThread(deps, harnessID, thread)),
  }
}

/** Rewrite an adapter-keyed active map to the hub's public thread IDs. */
function remapActiveThreads(
  deps: ApiDependencies,
  harnessID: string,
  active: Record<string, { type: 'running' }>
): Record<string, { type: 'running' }> {
  const remapped: Record<string, { type: 'running' }> = {}
  for (const [threadID, state] of Object.entries(active)) {
    remapped[deps.harness.metadata.ensureThread(harnessID, threadID)] = state
  }
  return remapped
}

/** Rewrite pending permission requests to public thread IDs without mutating the DTO. */
function remapPermissionRequests(
  deps: ApiDependencies,
  harnessID: string,
  result: ClaraPermissionRequestListOutput
): ClaraPermissionRequestListOutput {
  return {
    ...result,
    data: result.data.map((request) => ({
      ...request,
      threadID: deps.harness.metadata.ensureThread(harnessID, request.threadID),
      harnessThreadID: request.threadID,
    })),
  }
}

type LogHistoryRead = Extract<HistoryReadResult, { enabled: true }>

/**
 * Resolve an enabled history read without requiring its adapter or harness to
 * still be online. The mapping row remains the authorization/routing lookup,
 * so an unknown public ID still answers thread_unknown rather than empty.
 */
function readHistoryThread(deps: ApiDependencies, threadID: string): LogHistoryRead | undefined {
  const service = deps.history?.()
  if (!service) return undefined
  const history = service.readThread(threadID)
  if (!history.enabled) return undefined
  if (!deps.harness.metadata.threadForPublicId(threadID) && !service.threadKnown(threadID)) {
    throw new ApiRequestError(404, 'thread_unknown', 'That thread is not known to this hub.', {
      threadID,
    })
  }
  return history
}

/** A parent filter and an explicit harness must agree, or the request is ambiguous. */
async function deleteThreadHistory(deps: ApiDependencies, target: ThreadTarget): Promise<void> {
  deps.threadNotes?.()?.remove(target.publicID)
  deps.threadStars?.()?.removeThread(target.publicID)
  const history = deps.history?.()
  if (!history) return
  try {
    await history.deleteThread(target.publicID, {
      harnessID: target.harnessID,
      harnessThreadID: target.harnessThreadID,
    })
  } catch (cause) {
    deps.log(`history cleanup failed for thread ${target.publicID}`, cause)
  }
}

function parentHarnessMismatch(harnessID: string, parent: ThreadTarget): ApiRequestError {
  return new ApiRequestError(
    409,
    'harness_mismatch',
    'The parent thread belongs to a different harness.',
    { harnessID, parentHarnessID: parent.harnessID }
  )
}
