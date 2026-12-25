import type { Hono } from 'hono'
import { describeRoute, resolver, validator } from 'hono-openapi'
import {
  InstallRequestError,
  isAdapterInstallMethod,
  readInstallFailure,
  validateDockerTarget,
  validateHarnessPath,
  validateKind,
  validateOpencodeUrl,
  validateSshTarget,
} from '@clara/adapter-install'
import {
  claraAdapterInstallJobCancelResponseSchema,
  claraAdapterInstallJobInputSchema,
  claraAdapterInstallJobSchema,
  claraInstallHarnessesSchema,
  claraInstallInfoSchema,
  claraInstallTargetsSchema,
  type ClaraAdapterInstallJobInput,
} from '@clara/api-contract'
import { parseHarnessPairingInput, type PanelInstallHostInput } from '@clara/shared-types'
import { readControlFailure } from '../../panel/controls.ts'
import { ApiRequestError, type ApiDependencies, type ApiVariables } from '../context.ts'
import { jsonResponse, responses, statusResponses } from '../schemas.ts'
import { invalidBodyHook } from '../validation.ts'

const INSTALL_TAG = 'harness'

export function registerInstallRoutes(
  app: Hono<{ Variables: ApiVariables }>,
  deps: ApiDependencies
): void {
  app.get(
    '/v1/install',
    describeRoute({
      tags: [INSTALL_TAG],
      operationId: 'getAdapterInstallInfo',
      summary: 'Read adapter install availability and resolved manifests',
      description:
        'Returns the verified registry adapter catalog and installed provenance. Pass refresh=true ' +
        'to re-read registry manifests.',
      responses: responses(jsonResponse(resolver(claraInstallInfoSchema), 'Adapter install info')),
    }),
    async (c) => {
      const raw = new URL(c.req.url).searchParams.get('refresh')
      if (raw !== null && raw !== 'true' && raw !== 'false') {
        throw new ApiRequestError(400, 'invalid_query', 'The refresh value must be true or false')
      }
      const install = requireInstall(deps)
      return c.json(await mapFailure(() => install.info(raw === 'true')))
    }
  )

  app.get(
    '/v1/install/targets',
    describeRoute({
      tags: [INSTALL_TAG],
      operationId: 'listAdapterInstallTargets',
      summary: 'Discover adapter install targets on the hub machine',
      description: 'Lists the hub machine SSH hosts and Docker containers available for installs.',
      responses: responses(
        jsonResponse(resolver(claraInstallTargetsSchema), 'Adapter install targets')
      ),
    }),
    async (c) => {
      const install = requireInstall(deps)
      return c.json(await mapFailure(() => install.targets()))
    }
  )

  app.get(
    '/v1/install/harnesses',
    describeRoute({
      tags: [INSTALL_TAG],
      operationId: 'listInstalledHarnesses',
      summary: 'Detect the harnesses installed on the hub machine',
      description:
        "Looks for each supported harness command on the hub user's PATH and in the directories " +
        'harness installers use.',
      responses: responses(
        jsonResponse(resolver(claraInstallHarnessesSchema), 'Harnesses on the hub machine')
      ),
    }),
    async (c) => {
      const install = requireInstall(deps)
      return c.json(await mapFailure(async () => ({ harnesses: await install.harnesses() })))
    }
  )

  app.post(
    '/v1/install/jobs',
    describeRoute({
      tags: [INSTALL_TAG],
      operationId: 'startAdapterInstallJob',
      summary: 'Start an adapter install job on the hub machine',
      description:
        'Validates the pairing code and target, then starts the signed adapter installer on the hub machine.',
      responses: responses(
        jsonResponse(resolver(claraAdapterInstallJobSchema), 'Adapter install job')
      ),
    }),
    validator('json', claraAdapterInstallJobInputSchema, invalidBodyHook),
    async (c) => {
      const install = requireInstall(deps)
      const parsed = parseInstallJobInput(c.req.valid('json'))
      try {
        const job = await install.start(parsed.input)
        return c.json(job)
      } catch (cause) {
        try {
          await deps.access?.cancelAdapterPairing?.(parsed.enrollId)
        } catch (cancelCause) {
          deps.log('could not cancel adapter pairing after install failed to start', cancelCause)
        }
        if (cause instanceof InstallRequestError) {
          throw new ApiRequestError(cause.status, cause.code, cause.message)
        }
        throw cause
      }
    }
  )

  app.get(
    '/v1/install/jobs/:id',
    describeRoute({
      tags: [INSTALL_TAG],
      operationId: 'getAdapterInstallJob',
      summary: 'Read one adapter install job',
      responses: responses(
        jsonResponse(resolver(claraAdapterInstallJobSchema), 'Adapter install job')
      ),
    }),
    async (c) => {
      const install = requireInstall(deps)
      const job = install.job(c.req.param('id'))
      if (!job) {
        throw new ApiRequestError(404, 'not_found', 'That adapter install job was not found')
      }
      return c.json(job)
    }
  )

  app.delete(
    '/v1/install/jobs/:id',
    describeRoute({
      tags: [INSTALL_TAG],
      operationId: 'cancelAdapterInstallJob',
      summary: 'Cancel one adapter install job',
      responses: statusResponses(
        200,
        jsonResponse(claraAdapterInstallJobCancelResponseSchema, 'Install job cancelled')
      ),
    }),
    async (c) => {
      const install = requireInstall(deps)
      const id = c.req.param('id')
      if (!install.job(id)) {
        throw new ApiRequestError(404, 'not_found', 'That adapter install job was not found')
      }
      if (!install.cancel(id)) {
        throw new ApiRequestError(404, 'not_found', 'That adapter install job is not running')
      }
      return c.json({ ok: true as const })
    }
  )
}

function requireInstall(deps: ApiDependencies) {
  const install = deps.install?.()
  if (!install) {
    throw new ApiRequestError(503, 'install_unavailable', 'Adapter setup is not available')
  }
  return install
}

async function mapFailure<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation()
  } catch (cause) {
    const failure = readInstallFailure(cause) ?? readControlFailure(cause)
    if (failure) {
      throw new ApiRequestError(failure.status, failure.code, failure.message)
    }
    throw cause
  }
}

type ParsedInstallJob = {
  input: ClaraAdapterInstallJobInput
  enrollId: string
}

function parseInstallJobInput(input: ClaraAdapterInstallJobInput): ParsedInstallJob {
  const kind = validateKind(input.kind)
  const installMethod = input.method
  if (!isAdapterInstallMethod(installMethod)) {
    throw new InstallRequestError(400, 'invalid_method', 'Choose a supported install method')
  }
  const pairingCode = input.pairingCode.trim()
  if (!pairingCode) {
    throw new InstallRequestError(400, 'invalid_pairing_code', 'Enter a valid adapter pairing code')
  }
  const payload = parseHarnessPairingInput(pairingCode)
  if (!payload || payload.kind !== kind || payload.expiresAt <= Date.now()) {
    throw new InstallRequestError(
      400,
      'invalid_pairing_code',
      'The adapter pairing code is invalid or has expired'
    )
  }

  const opencodeUrl = validateOpencodeUrl(input.opencodeUrl)
  const harnessPath = validateHarnessPath(input.harnessPath)
  const registryId = input.registryId?.trim() || undefined

  let host: PanelInstallHostInput | undefined
  let container: string | undefined
  if (installMethod === 'ssh') {
    if (input.container !== undefined) {
      throw new InstallRequestError(400, 'invalid_field', 'Invalid or unknown field: container')
    }
    if (input.host === undefined) {
      throw new InstallRequestError(400, 'invalid_ssh_target', 'Choose an SSH host')
    }
    host = validateInstallHost(input.host)
  } else if (installMethod === 'docker') {
    if (input.host !== undefined) {
      throw new InstallRequestError(400, 'invalid_field', 'Invalid or unknown field: host')
    }
    container = validateDockerTarget(input.container).container
  } else {
    if (input.host !== undefined) {
      throw new InstallRequestError(400, 'invalid_field', 'Invalid or unknown field: host')
    }
    if (input.container !== undefined) {
      throw new InstallRequestError(400, 'invalid_field', 'Invalid or unknown field: container')
    }
  }

  return {
    enrollId: payload.enrollId,
    input: {
      kind,
      method: installMethod,
      pairingCode,
      ...(host ? { host } : {}),
      ...(container ? { container } : {}),
      ...(opencodeUrl ? { opencodeUrl } : {}),
      ...(harnessPath ? { harnessPath } : {}),
      ...(registryId ? { registryId } : {}),
    },
  }
}

function validateInstallHost(host: PanelInstallHostInput): PanelInstallHostInput {
  try {
    validateSshTarget(host)
  } catch (cause) {
    if (cause instanceof InstallRequestError) throw cause
    throw new InstallRequestError(400, 'invalid_ssh_target', 'Enter a valid SSH host')
  }
  return host
}
