import { describeRoute, resolver, validator } from 'hono-openapi'
import type { Hono } from 'hono'
import { z } from 'zod'
import {
  claraAvailableProjectSchema,
  claraFileFindOutputSchema,
  claraHarnessConnectionListSchema,
  claraLocationSchema,
  claraProjectDeleteResultSchema,
  claraProjectMoveResultSchema,
  claraProjectSchema,
  claraSpaceArchiveResultSchema,
  claraSpaceDeleteResultSchema,
  claraSpaceSchema,
  claraVcsBaseOutputSchema,
  claraVcsDiffOutputSchema,
  claraVcsGetOutputSchema,
  claraVcsStatusOutputSchema,
  claraVcsSummaryOutputSchema,
  type ClaraSpace,
  type ClaraSpaceHarnessResult,
} from '@clara/api-contract'
import { HARNESS_PROTOCOL_VERSION, isHarnessProtocolOutdated } from '@clara/harness-protocol'
import { ApiRequestError, type ApiDependencies, type ApiVariables } from '../context.ts'
import {
  forwardDtoTo,
  parseClaraFiles,
  parseClaraLocation,
  parseClaraVcs,
  parseClaraVcsBase,
  parseClaraVcsDiff,
  parseClaraVcsStatus,
  parseClaraVcsSummary,
} from '../dto.ts'
import { locationQuery } from '../harness.ts'
import { requireHarnessContext, resolveHarnessForDirectory } from '../harness-scope.ts'
import {
  availableProjects,
  relocateLocation,
  signalProjectDelete,
  signalSpaceArchive,
  signalSpaceDelete,
  syncSpace,
} from '../space-service.ts'
import { deviceHarnessIDs, requireHost } from '../hosts.ts'
import { addFolder, fillDeviceLocations, relinkProject } from '../space-devices.ts'
import { emptyResponse, jsonResponse, responses, statusResponses } from '../schemas.ts'
import {
  optionalBooleanQuery,
  optionalNonnegativeIntQuery,
  optionalPositiveIntQuery,
} from '../query.ts'
import { invalidQueryHook } from '../validation.ts'
import { connectionLookup, toAvailableProject, toClaraSpace } from '../../spaces/present.ts'

const directoryQuery = z.object({
  directory: z.string().min(1).optional(),
  harnessID: z.string().min(1).optional(),
})

const spaceCreateBody = z.object({
  name: z.string().optional(),
  icon: z.unknown().optional(),
  startupScript: z.string().optional(),
})

const spaceUpdateBody = z.object({
  name: z.string().optional(),
  icon: z.unknown().optional(),
  startupScript: z.string().optional(),
  defaultProjectID: z.string().nullable().optional(),
})

const projectCreateBody = z
  .object({
    /** Bind every harness on this device, which must already be in the space. */
    hostID: z.string().min(1).optional(),
    /** Bind one harness; its device joins the space. */
    harnessID: z.string().min(1).optional(),
    directory: z.string().trim().min(1),
    label: z.string().optional(),
    projectID: z.string().min(1).optional(),
    /** Answer to `repository_match`: keep this copy as its own project. */
    separate: z.boolean().optional(),
  })
  .refine((value) => Boolean(value.hostID) !== Boolean(value.harnessID), {
    message: 'Name either a device or a harness',
  })
  .refine((value) => !(value.projectID && value.separate), {
    message: 'A folder cannot both join a project and stay separate',
  })

const projectMergeBody = z.object({ from: z.string().min(1) })

/** The space to move the project to. */
const projectMoveBody = z.object({ spaceID: z.string().min(1) })

const projectRelinkBody = z.object({
  hostID: z.string().min(1),
  from: z.string().min(1),
  directory: z.string().trim().min(1),
  force: z.boolean().optional(),
})

const projectUpdateBody = z.object({
  name: z.string().optional(),
  /** Stop offering to merge this copy of a repository. */
  keepSeparate: z.boolean().optional(),
  defaultLocationID: z.string().nullable().optional(),
})

const locationUpdateBody = z.object({
  directory: z.string().min(1).optional(),
  canonical: z.string().nullable().optional(),
  label: z.string().nullable().optional(),
})

export function registerSpaceRoutes(
  app: Hono<{ Variables: ApiVariables }>,
  deps: ApiDependencies
): void {
  const spaces = deps.harness.spaces

  function present(spaceID: string): ClaraSpace {
    const record = spaces.get(spaceID)
    if (!record) throw new ApiRequestError(404, 'not_found', 'That space no longer exists')
    return toClaraSpace(
      record,
      spaces.linksForSpace(spaceID),
      connectionLookup(deps.harness.list())
    )
  }

  function requireSpace(spaceID: string): void {
    if (!spaces.get(spaceID)) {
      throw new ApiRequestError(404, 'not_found', 'That space no longer exists')
    }
  }

  function requireProject(spaceID: string, projectID: string): void {
    if (spaces.projectState(projectID)?.spaceID !== spaceID) {
      throw new ApiRequestError(400, 'invalid_project', 'That project is not in this space')
    }
  }

  /** A location addressed through the space and project that own it. */
  function requireLocation(spaceID: string, projectID: string, locationID: string) {
    const location = spaces.location(locationID)
    if (
      !location ||
      location.projectID !== projectID ||
      spaces.projectState(projectID)?.spaceID !== spaceID
    ) {
      throw new ApiRequestError(404, 'not_found', 'That location no longer exists')
    }
    return location
  }

  app.get(
    '/v1/harnesses',
    describeRoute({
      tags: ['spaces'],
      operationId: 'listHarnesses',
      summary: 'List paired harness connections',
      responses: responses(
        jsonResponse(resolver(claraHarnessConnectionListSchema), 'Paired harnesses')
      ),
    }),
    async (c) => {
      const connections = deps.harness.list()
      const lookup = connectionLookup(connections)
      const lifecycle = deps.hostActions?.()?.adapterLifecycle
      return c.json(
        connections.map((connection) => ({
          harnessID: connection.harnessId,
          hostID: lookup.hostID(connection.harnessId),
          kind: connection.kind,
          label: connection.label,
          online: connection.online,
          ...(lifecycle ? { lifecycle: lifecycle.view(connection) } : {}),
          capabilities: connection.capabilities,
          ...(connection.host ? { host: connection.host } : {}),
          transport: connection.transport,
          ...(connection.harnessVersion ? { harnessVersion: connection.harnessVersion } : {}),
          ...(connection.protocolVersion !== undefined
            ? { protocolVersion: connection.protocolVersion }
            : {}),
          requiredProtocolVersion: HARNESS_PROTOCOL_VERSION,
          outdated: isHarnessProtocolOutdated(connection.protocolVersion),
          notifyWhenOffline: connection.notifyWhenOffline !== false,
          ...(connection.harnessReachable !== undefined
            ? { harnessReachable: connection.harnessReachable }
            : {}),
          ...(connection.harnessError ? { harnessError: connection.harnessError } : {}),
          ...(connection.harnessCheckedAt !== undefined
            ? { harnessCheckedAt: new Date(connection.harnessCheckedAt).toISOString() }
            : {}),
        }))
      )
    }
  )

  app.get(
    '/v1/spaces',
    describeRoute({
      tags: ['spaces'],
      operationId: 'listSpaces',
      summary: 'List Clara spaces',
      responses: responses(jsonResponse(resolver(z.array(claraSpaceSchema)), 'Spaces')),
    }),
    validator('query', z.object({ archived: optionalBooleanQuery })),
    async (c) => {
      const { archived } = c.req.valid('query')
      const records = spaces.list({ archived: archived === true })
      const connections = connectionLookup(deps.harness.list())
      return c.json(
        records.map((record) =>
          toClaraSpace(record, spaces.linksForSpace(record.space.id), connections)
        )
      )
    }
  )

  app.get(
    '/v1/spaces/:spaceID',
    describeRoute({
      tags: ['spaces'],
      operationId: 'getSpace',
      summary: 'Read one Clara space',
      responses: responses(jsonResponse(resolver(claraSpaceSchema), 'Space')),
    }),
    validator('param', z.object({ spaceID: z.string().min(1) })),
    async (c) => {
      return c.json(present(c.req.valid('param').spaceID))
    }
  )

  app.get(
    '/v1/spaces/:spaceID/projects/available',
    describeRoute({
      tags: ['spaces'],
      operationId: 'listAvailableProjects',
      summary: 'List harness projects that can become a location',
      responses: responses(
        jsonResponse(resolver(z.array(claraAvailableProjectSchema)), 'Available harness projects')
      ),
    }),
    validator('param', z.object({ spaceID: z.string().min(1) })),
    validator('query', z.object({ harnessID: z.string().min(1).optional() })),
    async (c) => {
      const { spaceID } = c.req.valid('param')
      const harnessID = requireHarnessContext(deps, c.req.valid('query').harnessID)
      const candidates = await availableProjects(deps, spaceID, harnessID, c.req.raw.signal)
      return c.json(
        candidates.map(({ connection, project }) => toAvailableProject(connection, project))
      )
    }
  )

  app.post(
    '/v1/spaces',
    describeRoute({
      tags: ['spaces'],
      operationId: 'createSpace',
      summary: 'Create a Clara space',
      responses: responses(jsonResponse(resolver(claraSpaceSchema), 'Created space')),
    }),
    validator('json', spaceCreateBody),
    async (c) => {
      const body = c.req.valid('json')
      if (body.name?.trim()) {
        const existing = spaces.findByName(body.name)
        if (existing) {
          throw new ApiRequestError(409, 'space_exists', 'A space with that name exists', {
            spaceID: existing.id,
          })
        }
      }
      const space = spaces.create({
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.icon !== undefined ? { icon: body.icon as ClaraSpace['icon'] } : {}),
        ...(body.startupScript !== undefined ? { startupScript: body.startupScript } : {}),
      })
      return c.json(present(space.id))
    }
  )

  app.patch(
    '/v1/spaces/:spaceID',
    describeRoute({
      tags: ['spaces'],
      operationId: 'updateSpace',
      summary: 'Update space metadata',
      responses: responses(jsonResponse(resolver(claraSpaceSchema), 'Updated space')),
    }),
    validator('param', z.object({ spaceID: z.string().min(1) })),
    validator('json', spaceUpdateBody),
    async (c) => {
      const { spaceID } = c.req.valid('param')
      const body = c.req.valid('json')
      if (body.defaultProjectID) {
        const project = spaces.projectState(body.defaultProjectID)
        if (!project || project.spaceID !== spaceID) {
          throw new ApiRequestError(400, 'invalid_project', 'That project is not in this space')
        }
      }
      spaces.update(spaceID, {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.icon !== undefined ? { icon: body.icon as ClaraSpace['icon'] } : {}),
        ...(body.startupScript !== undefined ? { startupScript: body.startupScript } : {}),
        ...(body.defaultProjectID !== undefined ? { defaultProjectID: body.defaultProjectID } : {}),
      })
      return c.json(present(spaceID))
    }
  )

  app.post(
    '/v1/spaces/:spaceID/archive',
    describeRoute({
      tags: ['spaces'],
      operationId: 'archiveSpace',
      summary: 'Archive a space and its harness records',
      responses: responses(jsonResponse(resolver(claraSpaceArchiveResultSchema), 'Archive result')),
    }),
    validator('param', z.object({ spaceID: z.string().min(1) })),
    async (c) => {
      const { spaceID } = c.req.valid('param')
      if (!spaces.get(spaceID)) {
        throw new ApiRequestError(404, 'not_found', 'That space no longer exists')
      }
      const harnesses = await signalSpaceArchive(deps, spaceID, true, c.req.raw.signal)
      spaces.setArchived(spaceID, true)
      return c.json({ space: present(spaceID), harnesses })
    }
  )

  app.post(
    '/v1/spaces/:spaceID/unarchive',
    describeRoute({
      tags: ['spaces'],
      operationId: 'unarchiveSpace',
      summary: 'Unarchive a space and its harness records',
      responses: responses(
        jsonResponse(resolver(claraSpaceArchiveResultSchema), 'Unarchive result')
      ),
    }),
    validator('param', z.object({ spaceID: z.string().min(1) })),
    async (c) => {
      const { spaceID } = c.req.valid('param')
      if (!spaces.get(spaceID)) {
        throw new ApiRequestError(404, 'not_found', 'That space no longer exists')
      }
      const harnesses = await signalSpaceArchive(deps, spaceID, false, c.req.raw.signal)
      spaces.setArchived(spaceID, false)
      return c.json({ space: present(spaceID), harnesses })
    }
  )

  app.delete(
    '/v1/spaces/:spaceID',
    describeRoute({
      tags: ['spaces'],
      operationId: 'deleteSpace',
      summary: 'Delete a space, optionally propagating to harnesses',
      responses: responses(jsonResponse(resolver(claraSpaceDeleteResultSchema), 'Delete result')),
    }),
    validator('param', z.object({ spaceID: z.string().min(1) })),
    validator('query', z.object({ mode: z.enum(['propagate', 'disconnect']).optional() })),
    async (c) => {
      const { spaceID } = c.req.valid('param')
      const { mode = 'propagate' } = c.req.valid('query')
      if (!spaces.get(spaceID)) {
        throw new ApiRequestError(404, 'not_found', 'That space no longer exists')
      }
      let harnesses: ClaraSpaceHarnessResult[] = []
      if (mode === 'propagate') {
        harnesses = await signalSpaceDelete(deps, spaceID, c.req.raw.signal)
      }
      spaces.delete(spaceID)
      return c.json({ removed: true as const, harnesses })
    }
  )

  app.post(
    '/v1/spaces/:spaceID/devices',
    describeRoute({
      tags: ['spaces'],
      operationId: 'addSpaceDevice',
      summary: 'Add a paired device to a space',
      responses: responses(jsonResponse(resolver(claraSpaceSchema), 'Updated space')),
    }),
    validator('param', z.object({ spaceID: z.string().min(1) })),
    validator('json', z.object({ hostID: z.string().min(1) })),
    async (c) => {
      const { spaceID } = c.req.valid('param')
      requireSpace(spaceID)
      spaces.addSpaceDevice(spaceID, requireHost(deps, c.req.valid('json').hostID))
      return c.json(present(spaceID))
    }
  )

  app.delete(
    '/v1/spaces/:spaceID/devices/:hostID',
    describeRoute({
      tags: ['spaces'],
      operationId: 'removeSpaceDevice',
      summary: 'Remove a device and its project locations from a space',
      responses: responses(jsonResponse(resolver(claraSpaceSchema), 'Updated space')),
    }),
    validator('param', z.object({ spaceID: z.string().min(1), hostID: z.string().min(1) })),
    async (c) => {
      const { spaceID, hostID } = c.req.valid('param')
      requireSpace(spaceID)
      spaces.removeSpaceDevice(spaceID, requireHost(deps, hostID))
      return c.json(present(spaceID))
    }
  )

  app.post(
    '/v1/spaces/:spaceID/projects/:projectID/merge',
    describeRoute({
      tags: ['spaces'],
      operationId: 'mergeProjects',
      summary: 'Move another project into this one; this cannot be undone',
      responses: responses(jsonResponse(resolver(claraSpaceSchema), 'Updated space')),
    }),
    validator('param', z.object({ spaceID: z.string().min(1), projectID: z.string().min(1) })),
    validator('json', projectMergeBody),
    async (c) => {
      const { spaceID, projectID } = c.req.valid('param')
      const { from } = c.req.valid('json')
      requireProject(spaceID, projectID)
      requireProject(spaceID, from)
      if (from === projectID) {
        throw new ApiRequestError(400, 'invalid_project', 'Choose two different projects')
      }
      spaces.mergeProjects(projectID, from)
      return c.json(present(spaceID))
    }
  )

  app.post(
    '/v1/spaces/:spaceID/projects/:projectID/move',
    describeRoute({
      tags: ['spaces'],
      operationId: 'moveProject',
      summary: 'Move a project with its threads to another space',
      responses: responses(jsonResponse(resolver(claraProjectMoveResultSchema), 'Move result')),
    }),
    validator('param', z.object({ spaceID: z.string().min(1), projectID: z.string().min(1) })),
    validator('json', projectMoveBody),
    async (c) => {
      const { spaceID, projectID } = c.req.valid('param')
      const { spaceID: targetID } = c.req.valid('json')
      if (spaces.projectState(projectID)?.spaceID !== spaceID) {
        throw new ApiRequestError(404, 'not_found', 'That project no longer exists')
      }
      requireSpace(targetID)
      if (targetID === spaceID) {
        throw new ApiRequestError(400, 'invalid_space', 'That project is already in this space')
      }
      if (spaces.space(targetID)?.archivedAt) {
        throw new ApiRequestError(400, 'space_archived', 'Restore that space before moving to it')
      }
      const result = spaces.moveProject(projectID, targetID, (id) => deviceHarnessIDs(deps, id))
      if (result.status === 'conflict') {
        throw new ApiRequestError(
          409,
          'project_conflict',
          'Other projects in that space already use these folders',
          { projectIDs: result.projectIDs }
        )
      }
      const { projectID: movedID, merged, cases } = result
      return c.json({ space: present(targetID), projectID: movedID, merged, cases })
    }
  )

  app.post(
    '/v1/spaces/:spaceID/projects/:projectID/relink',
    describeRoute({
      tags: ['spaces'],
      operationId: 'relinkProject',
      summary: 'Point a project at a folder that moved on one device',
      responses: responses(jsonResponse(resolver(claraSpaceSchema), 'Updated space')),
    }),
    validator('param', z.object({ spaceID: z.string().min(1), projectID: z.string().min(1) })),
    validator('json', projectRelinkBody),
    async (c) => {
      const { spaceID, projectID } = c.req.valid('param')
      requireProject(spaceID, projectID)
      await relinkProject(deps, spaceID, projectID, c.req.valid('json'), c.req.raw.signal)
      return c.json(present(spaceID))
    }
  )

  app.delete(
    '/v1/spaces/:spaceID/projects/:projectID/devices/:hostID',
    describeRoute({
      tags: ['spaces'],
      operationId: 'removeProjectDevice',
      summary: 'Remove a project from one device',
      responses: responses(jsonResponse(resolver(claraSpaceSchema), 'Updated space')),
    }),
    validator(
      'param',
      z.object({
        spaceID: z.string().min(1),
        projectID: z.string().min(1),
        hostID: z.string().min(1),
      })
    ),
    async (c) => {
      const { spaceID, projectID, hostID } = c.req.valid('param')
      requireProject(spaceID, projectID)
      spaces.removeDeviceLocations(spaceID, projectID, requireHost(deps, hostID))
      return c.json(present(spaceID))
    }
  )

  app.post(
    '/v1/spaces/:spaceID/projects',
    describeRoute({
      tags: ['spaces'],
      operationId: 'addProject',
      summary: 'Add a folder on a device as a project under a space',
      responses: responses(jsonResponse(resolver(claraSpaceSchema), 'Updated space')),
    }),
    validator('param', z.object({ spaceID: z.string().min(1) })),
    validator('json', projectCreateBody),
    async (c) => {
      const { spaceID } = c.req.valid('param')
      const body = c.req.valid('json')
      if (!spaces.get(spaceID)) {
        throw new ApiRequestError(404, 'not_found', 'That space no longer exists')
      }
      if (body.harnessID && !deps.harness.connection(body.harnessID)) {
        throw new ApiRequestError(404, 'harness_missing', 'That harness is no longer paired')
      }
      if (body.projectID) requireProject(spaceID, body.projectID)
      const harnessIDs = body.hostID ? requireHost(deps, body.hostID) : [body.harnessID!]
      if (body.hostID) {
        const members = new Set(spaces.spaceDeviceHarnessIDs(spaceID))
        if (!harnessIDs.some((id) => members.has(id))) {
          throw new ApiRequestError(
            409,
            'device_not_in_space',
            'Add that device to the space before adding its projects'
          )
        }
      }
      await addFolder(
        deps,
        spaceID,
        {
          harnessIDs,
          directory: body.directory,
          ...(body.label !== undefined ? { label: body.label } : {}),
          ...(body.projectID !== undefined ? { projectID: body.projectID } : {}),
          ...(body.separate ? { separate: true } : {}),
        },
        c.req.raw.signal
      )
      return c.json(present(spaceID))
    }
  )

  app.patch(
    '/v1/spaces/:spaceID/projects/:projectID',
    describeRoute({
      tags: ['spaces'],
      operationId: 'updateProject',
      summary: 'Update project metadata',
      responses: responses(jsonResponse(resolver(claraProjectSchema), 'Updated project')),
    }),
    validator('param', z.object({ spaceID: z.string().min(1), projectID: z.string().min(1) })),
    validator('json', projectUpdateBody),
    async (c) => {
      const { spaceID, projectID } = c.req.valid('param')
      const body = c.req.valid('json')
      const project = spaces.projectState(projectID)
      if (!project || project.spaceID !== spaceID) {
        throw new ApiRequestError(404, 'not_found', 'That project no longer exists')
      }
      if (body.defaultLocationID) {
        const location = spaces.location(body.defaultLocationID)
        if (!location || location.projectID !== projectID) {
          throw new ApiRequestError(400, 'invalid_project', 'That location is not in this project')
        }
      }
      if (body.keepSeparate !== undefined) spaces.setKeepSeparate(projectID, body.keepSeparate)
      spaces.updateProject(projectID, {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.defaultLocationID !== undefined
          ? { defaultLocationID: body.defaultLocationID }
          : {}),
      })
      return c.json(present(spaceID).projects.find((item) => item.id === projectID))
    }
  )

  app.delete(
    '/v1/spaces/:spaceID/projects/:projectID',
    describeRoute({
      tags: ['spaces'],
      operationId: 'deleteProject',
      summary: 'Remove a project, optionally deleting its threads and retained history',
      responses: responses(jsonResponse(resolver(claraProjectDeleteResultSchema), 'Delete result')),
    }),
    validator('param', z.object({ spaceID: z.string().min(1), projectID: z.string().min(1) })),
    validator('query', z.object({ mode: z.enum(['propagate', 'disconnect']).optional() })),
    async (c) => {
      const { spaceID, projectID } = c.req.valid('param')
      const { mode = 'disconnect' } = c.req.valid('query')
      if (spaces.projectState(projectID)?.spaceID !== spaceID) {
        throw new ApiRequestError(404, 'not_found', 'That project no longer exists')
      }
      if (mode === 'disconnect') {
        spaces.removeProject(spaceID, projectID)
        return c.json({
          removed: true as const,
          harnesses: [],
          history: { cleared: 0, failed: 0 },
        })
      }
      const threads = spaces.projectThreads(projectID)
      const harnesses = await signalProjectDelete(deps, projectID, threads, c.req.raw.signal)
      const history = (await deps
        .history?.()
        ?.clearThreads(threads.map((thread) => thread.publicID))) ?? { cleared: 0, failed: 0 }
      for (const thread of threads) deps.threadStars?.()?.removeThread(thread.publicID)
      spaces.removeProject(spaceID, projectID, threads)
      return c.json({ removed: true as const, harnesses, history })
    }
  )

  app.patch(
    '/v1/spaces/:spaceID/projects/:projectID/locations/:locationID',
    describeRoute({
      tags: ['spaces'],
      operationId: 'updateProjectLocation',
      summary: 'Update a project location',
      responses: responses(jsonResponse(resolver(claraProjectSchema), 'Updated project')),
    }),
    validator(
      'param',
      z.object({
        spaceID: z.string().min(1),
        projectID: z.string().min(1),
        locationID: z.string().min(1),
      })
    ),
    validator('json', locationUpdateBody),
    async (c) => {
      const { spaceID, projectID, locationID } = c.req.valid('param')
      const body = c.req.valid('json')
      const location = requireLocation(spaceID, projectID, locationID)
      const directory = body.directory?.trim()
      if (directory && directory !== location.directory) {
        await relocateLocation(deps, spaceID, location, directory, c.req.raw.signal)
      }
      spaces.updateLocation(locationID, {
        ...(body.canonical !== undefined ? { canonical: body.canonical } : {}),
        ...(body.label !== undefined ? { label: body.label?.trim() || null } : {}),
      })
      return c.json(present(spaceID).projects.find((item) => item.id === projectID))
    }
  )

  app.delete(
    '/v1/spaces/:spaceID/projects/:projectID/locations/:locationID',
    describeRoute({
      tags: ['spaces'],
      operationId: 'removeProjectLocation',
      summary: 'Remove a location from a project',
      responses: statusResponses(204, emptyResponse()),
    }),
    validator(
      'param',
      z.object({
        spaceID: z.string().min(1),
        projectID: z.string().min(1),
        locationID: z.string().min(1),
      })
    ),
    async (c) => {
      const { spaceID, projectID, locationID } = c.req.valid('param')
      requireLocation(spaceID, projectID, locationID)
      spaces.removeLocation(spaceID, projectID, locationID)
      return c.body(null, 204)
    }
  )

  app.post(
    '/v1/spaces/:spaceID/sync',
    describeRoute({
      tags: ['spaces'],
      operationId: 'syncSpace',
      summary: 'Resolve a space through its harnesses',
      responses: responses(jsonResponse(resolver(claraSpaceSchema), 'Synced space')),
    }),
    validator('param', z.object({ spaceID: z.string().min(1) })),
    async (c) => {
      const { spaceID } = c.req.valid('param')
      await syncSpace(deps, spaceID, c.req.raw.signal)
      await fillDeviceLocations(deps, spaceID, c.req.raw.signal, { retry: true })
      return c.json(present(spaceID))
    }
  )

  app.get(
    '/v1/locations',
    describeRoute({
      tags: ['spaces'],
      operationId: 'getLocation',
      summary: 'Resolve a directory location',
      responses: responses(jsonResponse(resolver(claraLocationSchema), 'Resolved location')),
    }),
    validator('query', directoryQuery),
    async (c) => {
      const { directory, harnessID } = c.req.valid('query')
      const location = await forwardScopedDto(
        deps,
        resolveHarnessForDirectory(deps, directory, harnessID),
        {
          method: 'GET',
          path: '/locations',
          search: locationQuery(directory),
        },
        c.req.raw.signal,
        parseClaraLocation
      )
      return c.json(location)
    }
  )

  app.get(
    '/v1/files/find',
    describeRoute({
      tags: ['files'],
      operationId: 'findFiles',
      summary: 'Search files and directories in a location',
      responses: responses(jsonResponse(resolver(claraFileFindOutputSchema), 'Matching files')),
    }),
    validator(
      'query',
      z.object({
        directory: z.string().min(1).optional(),
        harnessID: z.string().min(1).optional(),
        query: z.string(),
        type: z.enum(['file', 'directory']).optional(),
        limit: optionalPositiveIntQuery,
      })
    ),
    async (c) => {
      const { directory, harnessID, query: text, type, limit } = c.req.valid('query')
      const result = await forwardScopedDto(
        deps,
        resolveHarnessForDirectory(deps, directory, harnessID),
        {
          method: 'GET',
          path: '/files/find',
          search: locationQuery(directory, { query: text, type, limit }),
        },
        c.req.raw.signal,
        parseClaraFiles
      )
      return c.json(result)
    }
  )

  app.get(
    '/v1/vcs',
    describeRoute({
      tags: ['vcs'],
      operationId: 'getVcs',
      summary: 'Read repository information for a location',
      responses: responses(
        jsonResponse(resolver(claraVcsGetOutputSchema), 'Repository information')
      ),
    }),
    validator('query', directoryQuery, invalidQueryHook),
    async (c) => {
      const { directory, harnessID } = c.req.valid('query')
      const result = await forwardScopedDto(
        deps,
        resolveHarnessForDirectory(deps, directory, harnessID),
        {
          method: 'GET',
          path: '/vcs',
          search: locationQuery(directory),
        },
        c.req.raw.signal,
        parseClaraVcs
      )
      return c.json(result)
    }
  )

  app.get(
    '/v1/vcs/summary',
    describeRoute({
      tags: ['vcs'],
      operationId: 'getVcsSummary',
      summary: 'Read a VCS summary for a location',
      responses: responses(jsonResponse(resolver(claraVcsSummaryOutputSchema), 'VCS summary')),
    }),
    validator('query', directoryQuery, invalidQueryHook),
    async (c) => {
      const { directory, harnessID } = c.req.valid('query')
      const result = await forwardScopedDto(
        deps,
        resolveHarnessForDirectory(deps, directory, harnessID),
        {
          method: 'GET',
          path: '/vcs/summary',
          search: locationQuery(directory),
        },
        c.req.raw.signal,
        parseClaraVcsSummary
      )
      return c.json(result)
    }
  )

  app.get(
    '/v1/vcs/base',
    describeRoute({
      tags: ['vcs'],
      operationId: 'getVcsBase',
      summary: 'Read the branch base for a location',
      responses: responses(jsonResponse(resolver(claraVcsBaseOutputSchema), 'Branch base')),
    }),
    validator('query', directoryQuery, invalidQueryHook),
    async (c) => {
      const { directory, harnessID } = c.req.valid('query')
      const result = await forwardScopedDto(
        deps,
        resolveHarnessForDirectory(deps, directory, harnessID),
        {
          method: 'GET',
          path: '/vcs/base',
          search: locationQuery(directory),
        },
        c.req.raw.signal,
        parseClaraVcsBase
      )
      return c.json(result)
    }
  )

  app.get(
    '/v1/vcs/status',
    describeRoute({
      tags: ['vcs'],
      operationId: 'getVcsStatus',
      summary: 'Read working-tree changes for a location',
      responses: responses(
        jsonResponse(resolver(claraVcsStatusOutputSchema), 'Working-tree changes')
      ),
    }),
    validator('query', directoryQuery, invalidQueryHook),
    async (c) => {
      const { directory, harnessID } = c.req.valid('query')
      const result = await forwardScopedDto(
        deps,
        resolveHarnessForDirectory(deps, directory, harnessID),
        {
          method: 'GET',
          path: '/vcs/status',
          search: locationQuery(directory),
        },
        c.req.raw.signal,
        parseClaraVcsStatus
      )
      return c.json(result)
    }
  )

  app.get(
    '/v1/vcs/diff',
    describeRoute({
      tags: ['vcs'],
      operationId: 'getVcsDiff',
      summary: 'Read a diff for a location',
      responses: responses(jsonResponse(resolver(claraVcsDiffOutputSchema), 'Diff')),
    }),
    validator(
      'query',
      z.object({
        directory: z.string().min(1).optional(),
        harnessID: z.string().min(1).optional(),
        mode: z.enum(['working', 'branch', 'committed']),
        base: z.string().optional(),
        context: optionalNonnegativeIntQuery,
      }),
      invalidQueryHook
    ),
    async (c) => {
      const { directory, harnessID, mode, base, context } = c.req.valid('query')
      const result = await forwardScopedDto(
        deps,
        resolveHarnessForDirectory(deps, directory, harnessID),
        {
          method: 'GET',
          path: '/vcs/diff',
          search: locationQuery(directory, { mode, base, context }),
        },
        c.req.raw.signal,
        parseClaraVcsDiff
      )
      return c.json(result)
    }
  )
}

function forwardScopedDto<T>(
  deps: ApiDependencies,
  harnessID: string,
  request: Parameters<typeof forwardDtoTo>[2],
  signal: AbortSignal,
  parse: (value: unknown) => T
): Promise<T> {
  return forwardDtoTo(deps, harnessID, request, signal, parse)
}
