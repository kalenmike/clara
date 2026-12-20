import { describeRoute, resolver, validator } from 'hono-openapi'
import type { Hono } from 'hono'
import { z } from 'zod'
import {
  claraAvailableProjectSchema,
  claraFileFindOutputSchema,
  claraHarnessConnectionListSchema,
  claraLocationSchema,
  claraProjectSchema,
  claraSpaceArchiveResultSchema,
  claraSpaceDeleteResultSchema,
  claraSpaceSchema,
  claraVcsBaseOutputSchema,
  claraVcsDiffOutputSchema,
  claraVcsGetOutputSchema,
  claraVcsStatusOutputSchema,
  claraVcsSummaryOutputSchema,
  claraWorktreeListSchema,
  type ClaraSpace,
  type ClaraSpaceHarnessResult,
  type ClaraWorktree,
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
  parseClaraWorktrees,
} from '../dto.ts'
import { forwardResultTo, locationQuery, query } from '../harness.ts'
import {
  requireHarnessContext,
  resolveHarnessForDirectory,
  resolveHarnessProjectGroups,
} from '../harness-scope.ts'
import {
  availableProjects,
  signalSpaceArchive,
  signalSpaceDelete,
  syncLocation,
  syncSpace,
} from '../space-service.ts'
import { unmappedProjectError } from '../project-links.ts'
import { emptyResponse, jsonResponse, responses, statusResponses } from '../schemas.ts'
import { optionalBooleanQuery, optionalPositiveIntQuery } from '../query.ts'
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

const projectCreateBody = z.object({
  harnessID: z.string().min(1),
  directory: z.string().min(1),
  label: z.string().optional(),
  projectID: z.string().min(1).optional(),
})

const projectUpdateBody = z.object({
  name: z.string().optional(),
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
      return c.json(
        deps.harness.list().map((connection) => ({
          harnessID: connection.harnessId,
          kind: connection.kind,
          label: connection.label,
          online: connection.online,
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
    '/v1/spaces/:spaceID/projects',
    describeRoute({
      tags: ['spaces'],
      operationId: 'addProject',
      summary: 'Add a harness location as a project under a space',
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
      const connection = deps.harness.connection(body.harnessID)
      if (!connection) {
        throw new ApiRequestError(404, 'harness_missing', 'That harness is no longer paired')
      }
      if (body.projectID && !spaces.projectState(body.projectID)) {
        throw new ApiRequestError(400, 'invalid_project', 'That project does not exist')
      }
      const existing = spaces.findLocationByCanonical(body.harnessID, body.directory, spaceID)
      if (existing && body.projectID && body.projectID !== existing.projectID) {
        throw new ApiRequestError(
          409,
          'project_conflict',
          'That directory is already linked to another Clara project',
          { projectID: existing.projectID }
        )
      }
      const project = spaces.projectState(body.projectID ?? '')
      if (body.projectID && project?.spaceID !== spaceID) {
        throw new ApiRequestError(400, 'invalid_project', 'That project is not in this space')
      }
      const directory = body.directory.trim()
      const alreadyInProject = spaces
        .locations(project?.id ?? '')
        .some((item) => item.harnessID === body.harnessID && item.directory === directory)
      const location = spaces.addProject(spaceID, {
        harnessID: body.harnessID,
        directory: body.directory,
        ...(body.label !== undefined ? { label: body.label } : {}),
        ...(body.projectID !== undefined ? { projectID: body.projectID } : {}),
      })
      const result = await syncLocation(deps, location, c.req.raw.signal)
      if (result.code === 'project_conflict') {
        if (!alreadyInProject) {
          spaces.removeLocation(spaceID, location.projectID, location.id)
        }
        throw new ApiRequestError(
          409,
          result.code,
          result.message ?? 'That directory is already linked to another Clara project'
        )
      }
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
      spaces.updateProject(projectID, {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.defaultLocationID !== undefined
          ? { defaultLocationID: body.defaultLocationID }
          : {}),
      })
      return c.json(present(spaceID).projects.find((item) => item.id === projectID))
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
      const location = spaces.location(locationID)
      if (!location || location.projectID !== projectID) {
        throw new ApiRequestError(404, 'not_found', 'That location no longer exists')
      }
      spaces.updateLocation(locationID, {
        ...(c.req.valid('json').directory !== undefined
          ? { directory: c.req.valid('json').directory }
          : {}),
        ...(c.req.valid('json').canonical !== undefined
          ? { canonical: c.req.valid('json').canonical }
          : {}),
        ...(c.req.valid('json').label !== undefined ? { label: c.req.valid('json').label } : {}),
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
      const location = spaces.location(locationID)
      if (!location || location.projectID !== projectID) {
        throw new ApiRequestError(404, 'not_found', 'That location no longer exists')
      }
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
    validator('query', directoryQuery),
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
    validator('query', directoryQuery),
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
    validator('query', directoryQuery),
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
    validator('query', directoryQuery),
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
        context: optionalPositiveIntQuery,
      })
    ),
    async (c) => {
      const { directory, harnessID, mode, base, context } = c.req.valid('query')
      const result = await forwardScopedDto(
        deps,
        resolveHarnessForDirectory(deps, directory, harnessID),
        {
          method: 'POST',
          path: '/vcs/diff',
          search: locationQuery(directory, { mode, base, context }),
        },
        c.req.raw.signal,
        parseClaraVcsDiff
      )
      return c.json(result)
    }
  )

  app.get(
    '/v1/worktrees',
    describeRoute({
      tags: ['worktrees'],
      operationId: 'listWorktrees',
      summary: 'List worktrees for a space or project',
      responses: responses(jsonResponse(resolver(claraWorktreeListSchema), 'Worktrees')),
    }),
    validator(
      'query',
      z.object({
        space: z.string().min(1).optional(),
        project: z.string().min(1).optional(),
        harnessID: z.string().min(1).optional(),
      })
    ),
    async (c) => {
      const { space, project, harnessID: requestedHarnessID } = c.req.valid('query')
      if (!space && !project) {
        const harnessID = requireHarnessContext(deps, requestedHarnessID)
        const result = await forwardDtoTo(
          deps,
          harnessID,
          { method: 'GET', path: '/worktrees', search: query({}) },
          c.req.raw.signal,
          parseClaraWorktrees
        )
        return c.json(result)
      }

      const groups = await resolveHarnessProjectGroups(
        deps,
        { ...(space ? { spaceID: space } : {}), ...(project ? { projectID: project } : {}) },
        c.req.raw.signal
      )
      if (groups.length === 0) throw unmappedProjectError(project ?? space ?? '')

      const results = await Promise.all(
        groups.map((group) =>
          Promise.allSettled(
            group.projectIDs.map((harnessProjectID) =>
              forwardDtoTo(
                deps,
                group.harnessID,
                {
                  method: 'GET',
                  path: '/worktrees',
                  search: query({ projectID: harnessProjectID }),
                },
                c.req.raw.signal,
                parseClaraWorktrees
              )
            )
          )
        )
      )
      const byDirectory = new Map<string, ClaraWorktree>()
      let succeeded = false
      let firstError: unknown
      for (const group of results) {
        for (const item of group) {
          if (item.status === 'fulfilled') {
            succeeded = true
            for (const worktree of item.value) {
              if (!byDirectory.has(worktree.directory)) {
                byDirectory.set(worktree.directory, worktree)
              }
            }
          } else if (firstError === undefined) {
            firstError = item.reason
          }
        }
      }
      if (!succeeded) throw asApiError(firstError)
      return c.json([...byDirectory.values()])
    }
  )

  app.post(
    '/v1/worktrees/refresh',
    describeRoute({
      tags: ['worktrees'],
      operationId: 'refreshWorktrees',
      summary: 'Refresh worktrees for a space or project',
      responses: statusResponses(204, emptyResponse()),
    }),
    validator(
      'json',
      z.object({
        spaceID: z.string().min(1).optional(),
        projectID: z.string().min(1).optional(),
        harnessID: z.string().min(1).optional(),
        harnessProjectID: z.string().min(1).optional(),
      })
    ),
    async (c) => {
      const body = c.req.valid('json')
      if (!body.spaceID && !body.projectID) {
        const harnessID = requireHarnessContext(deps, body.harnessID)
        if (body.harnessProjectID) {
          await forwardResultTo(
            deps,
            harnessID,
            {
              method: 'POST',
              path: '/worktrees/refresh',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ projectID: body.harnessProjectID }),
            },
            c.req.raw.signal
          )
        }
        return c.body(null, 204)
      }
      const groups = await resolveHarnessProjectGroups(
        deps,
        {
          ...(body.spaceID ? { spaceID: body.spaceID } : {}),
          ...(body.projectID ? { projectID: body.projectID } : {}),
        },
        c.req.raw.signal
      )
      if (groups.length === 0) throw unmappedProjectError(body.projectID ?? body.spaceID ?? '')

      const results = await Promise.allSettled(
        groups.flatMap((group) =>
          group.projectIDs.map((harnessProjectID) =>
            forwardResultTo(
              deps,
              group.harnessID,
              {
                method: 'POST',
                path: '/worktrees/refresh',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ projectID: harnessProjectID }),
              },
              c.req.raw.signal
            )
          )
        )
      )
      if (results.every((item) => item.status === 'rejected')) {
        throw asApiError(results[0]?.reason)
      }
      return c.body(null, 204)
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

function asApiError(cause: unknown): ApiRequestError {
  if (cause instanceof ApiRequestError) return cause
  return new ApiRequestError(
    502,
    'upstream_error',
    cause instanceof Error ? cause.message : String(cause)
  )
}
