import {
  ClaraApiError,
  type ClaraClient,
  type ClaraForm,
  type ClaraHarnessConnection,
  type ClaraPermissionRequest,
  type ClaraProjectLocation,
  type ClaraSession,
  type ClaraSessionMessagesResponse,
  type ClaraSpace,
  type SessionMailboxSignals,
} from '@clara/sdk'
import type { Catalog } from '../types.ts'
import { emptyCatalog } from './catalogs.ts'

/** The sessions per Space the TUI considers for its badges and thread picker. */
export const SESSION_FETCH_LIMIT = 50
/** The hub rejects a larger signals batch. */
export const SIGNAL_BATCH_SIZE = 100

export async function loadWorkspace(
  client: ClaraClient
): Promise<{ spaces: ClaraSpace[]; harnesses: ClaraHarnessConnection[] }> {
  const [spaces, harnesses] = await Promise.all([client.space.list(), client.harness.list()])
  return { spaces, harnesses }
}

export async function loadSessions(client: ClaraClient, spaceID: string): Promise<ClaraSession[]> {
  try {
    const response = await client.session.list({
      space: spaceID,
      archived: false,
      limit: SESSION_FETCH_LIMIT,
    })
    return response.data
  } catch (cause) {
    // A Space with no linked location has nothing to list yet. The web client
    // renders the same empty state instead of an error.
    if (cause instanceof ClaraApiError && cause.code === 'project_unmapped') return []
    throw cause
  }
}

/** One batched signals request per 100 sessions, with a per-session fallback. */
export async function loadSignals(
  client: ClaraClient,
  sessions: readonly ClaraSession[]
): Promise<Map<string, SessionMailboxSignals>> {
  const unique = new Map<string, number>()
  for (const session of sessions) unique.set(session.id, session.time.updated)
  const entries = [...unique.entries()].map(([sessionID, updated]) => ({ sessionID, updated }))
  const signals = new Map<string, SessionMailboxSignals>()

  for (let offset = 0; offset < entries.length; offset += SIGNAL_BATCH_SIZE) {
    const batch = entries.slice(offset, offset + SIGNAL_BATCH_SIZE)
    try {
      const response = await client.session.signals({ sessions: batch })
      for (const entry of response.data) signals.set(entry.sessionID, entry.signals)
    } catch (cause) {
      if (!(cause instanceof ClaraApiError) || cause.status !== 404) throw cause
      for (const entry of batch) {
        try {
          const response = await client.session.signals({ sessions: [entry] })
          for (const item of response.data) signals.set(item.sessionID, item.signals)
        } catch {
          // The thread stays in the historical Inbox fallback.
        }
      }
    }
  }
  return signals
}

export async function loadRunning(
  client: ClaraClient
): Promise<Readonly<Record<string, unknown>> | undefined> {
  try {
    return await client.session.active()
  } catch {
    return undefined
  }
}

/** Pending approvals for every linked location in the configured spaces. */
export async function loadPermissions(
  client: ClaraClient,
  spaces: readonly ClaraSpace[]
): Promise<ClaraPermissionRequest[]> {
  const targets = dedupeLocations(spaces)
  const responses = await Promise.allSettled(
    targets.map((location) =>
      client.permission.request.list({
        harnessID: location.harnessID,
        location: { directory: location.canonical ?? location.directory },
      })
    )
  )
  const requests: ClaraPermissionRequest[] = []
  for (const response of responses) {
    if (response.status === 'fulfilled') requests.push(...response.value.data)
  }
  return requests
}

export async function loadCatalog(
  client: ClaraClient,
  harnessID: string | undefined,
  directory: string | undefined
): Promise<Catalog> {
  if (!harnessID) return emptyCatalog()
  const located = directory ? { harnessID, location: { directory } } : null
  const [models, providers, agents, commands, skills, references] = await Promise.allSettled([
    client.model.list({ harnessID }),
    client.provider.list({ harnessID }),
    client.agent.list({ harnessID }),
    client.command.list({ harnessID }),
    located ? client.skill.list(located) : Promise.resolve({ data: [] }),
    located ? client.reference.list(located) : Promise.resolve({ data: [] }),
  ])

  const catalog = emptyCatalog(harnessID, directory)
  catalog.loaded = true
  if (models.status === 'fulfilled') catalog.models = models.value.data
  if (providers.status === 'fulfilled') catalog.providers = providers.value.data
  if (agents.status === 'fulfilled') catalog.agents = agents.value.data
  if (commands.status === 'fulfilled') catalog.commands = commands.value.data
  if (skills.status === 'fulfilled') catalog.skills = skills.value.data
  if (references.status === 'fulfilled') catalog.references = references.value.data

  const failures = [models, providers, agents, commands].filter(
    (result) => result.status === 'rejected'
  )
  if (failures.length > 0 && catalog.models.length === 0) {
    catalog.error = 'Could not load the harness catalog.'
  }
  return catalog
}

export async function findFiles(
  client: ClaraClient,
  harnessID: string,
  directory: string,
  query: string
): Promise<string[]> {
  if (!query.trim()) return []
  try {
    const response = await client.file.find({
      harnessID,
      location: { directory },
      query,
      type: 'file',
      limit: 8,
    })
    return response.data.map((entry) => entry.path)
  } catch {
    return []
  }
}

export async function loadMessages(
  client: ClaraClient,
  sessionID: string
): Promise<ClaraSessionMessagesResponse> {
  return client.message.list({ sessionID, limit: 50 })
}

/** Pending question forms for one open session. */
export async function loadForms(client: ClaraClient, sessionID: string): Promise<ClaraForm[]> {
  return client.session.form.list({ sessionID })
}

function dedupeLocations(spaces: readonly ClaraSpace[]): ClaraProjectLocation[] {
  const seen = new Set<string>()
  const locations: ClaraProjectLocation[] = []
  for (const space of spaces) {
    for (const project of space.projects) {
      for (const location of project.locations) {
        if (!location.linked) continue
        const key = `${location.harnessID}:${location.canonical ?? location.directory}`
        if (seen.has(key)) continue
        seen.add(key)
        locations.push(location)
      }
    }
  }
  return locations
}
