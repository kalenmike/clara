import {
  ClaraApiError,
  type ClaraClient,
  type ClaraForm,
  type ClaraHarnessConnection,
  type ClaraPermissionRequest,
  type ClaraProjectLocation,
  type ClaraThread,
  type ClaraThreadMessagesResponse,
  type ClaraSpace,
  type ThreadMailboxSignals,
} from '@clara/sdk'
import type { Catalog } from '../types.ts'
import { emptyCatalog } from './catalogs.ts'

/** The threads per Space the TUI considers for its badges and thread picker. */
export const THREAD_FETCH_LIMIT = 50
/** The hub rejects a larger signals batch. */
export const SIGNAL_BATCH_SIZE = 100

export async function loadWorkspace(
  client: ClaraClient
): Promise<{ spaces: ClaraSpace[]; harnesses: ClaraHarnessConnection[] }> {
  const [spaces, harnesses] = await Promise.all([client.space.list(), client.harness.list()])
  return { spaces, harnesses }
}

export async function loadThreads(client: ClaraClient, spaceID: string): Promise<ClaraThread[]> {
  try {
    const response = await client.thread.list({
      space: spaceID,
      archived: false,
      limit: THREAD_FETCH_LIMIT,
    })
    return response.data
  } catch (cause) {
    // A Space with no linked location has nothing to list yet. The web client
    // renders the same empty state instead of an error.
    if (cause instanceof ClaraApiError && cause.code === 'project_unmapped') return []
    throw cause
  }
}

/** One batched signals request per 100 threads, with a per-thread fallback. */
export async function loadSignals(
  client: ClaraClient,
  threads: readonly ClaraThread[]
): Promise<Map<string, ThreadMailboxSignals>> {
  const unique = new Map<string, number>()
  for (const thread of threads) unique.set(thread.id, thread.time.updated)
  const entries = [...unique.entries()].map(([threadID, updated]) => ({ threadID, updated }))
  const signals = new Map<string, ThreadMailboxSignals>()

  for (let offset = 0; offset < entries.length; offset += SIGNAL_BATCH_SIZE) {
    const batch = entries.slice(offset, offset + SIGNAL_BATCH_SIZE)
    try {
      const response = await client.thread.signals({ threads: batch })
      for (const entry of response.data) signals.set(entry.threadID, entry.signals)
    } catch (cause) {
      if (!(cause instanceof ClaraApiError) || cause.status !== 404) throw cause
      for (const entry of batch) {
        try {
          const response = await client.thread.signals({ threads: [entry] })
          for (const item of response.data) signals.set(item.threadID, item.signals)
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
    return await client.thread.active()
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
  threadID: string
): Promise<ClaraThreadMessagesResponse> {
  return client.message.list({ threadID, limit: 50 })
}

/** Pending question forms for one open thread. */
export async function loadForms(client: ClaraClient, threadID: string): Promise<ClaraForm[]> {
  return client.thread.form.list({ threadID })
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
