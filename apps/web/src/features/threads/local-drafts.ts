import type { ClaraThread, ClaraThreadMode } from '@clara/api-contract'
import type { ClaraClient } from '@clara/sdk'
import { notifyDraftChanges } from '@/lib/draft-events'
import { readDraft, saveDraft, LEGACY_OWN_DRAFTS_KEY } from '@/lib/storage'
import { samePath } from '@/lib/path'

export const LOCAL_DRAFTS_KEY = 'clara.localDrafts.v1'
const LOCAL_DRAFT_PREFIX = 'local-draft-'
const MAX_LOCAL_DRAFTS = 50

export type LocalDraft = {
  id: string
  spaceID: string
  projectID: string
  locationID: string
  harnessID: string
  directory: string
  harnessProjectID: string
  title?: string
  model?: { id: string; providerID: string; variant?: string }
  mode?: ClaraThreadMode
  agent?: string
  createdAt: number
  updatedAt: number
}

export type LocalDraftInput = Omit<LocalDraft, 'id' | 'createdAt' | 'updatedAt'>

export type LocalDraftPreparation = {
  /** The real hub thread to run this action against. */
  threadID: string
  /** Remove the local draft after the hub action succeeded. */
  commit: () => void
  /** Remove the newly created empty thread after the hub action failed. */
  abort: () => Promise<void>
}

export function isLocalDraftID(id: string | null | undefined): id is string {
  return typeof id === 'string' && id.startsWith(LOCAL_DRAFT_PREFIX)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseDraft(value: unknown): LocalDraft | undefined {
  if (!isRecord(value)) return undefined
  if (typeof value.id !== 'string' || !isLocalDraftID(value.id)) return undefined
  if (
    typeof value.spaceID !== 'string' ||
    typeof value.projectID !== 'string' ||
    typeof value.locationID !== 'string' ||
    typeof value.harnessID !== 'string' ||
    typeof value.directory !== 'string' ||
    typeof value.harnessProjectID !== 'string' ||
    typeof value.createdAt !== 'number' ||
    typeof value.updatedAt !== 'number'
  ) {
    return undefined
  }
  const draft: LocalDraft = {
    id: value.id,
    spaceID: value.spaceID,
    projectID: value.projectID,
    locationID: value.locationID,
    harnessID: value.harnessID,
    directory: value.directory,
    harnessProjectID: value.harnessProjectID,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  }
  if (typeof value.title === 'string' && value.title.trim()) draft.title = value.title
  if (isRecord(value.model) && typeof value.model.id === 'string') {
    draft.model = {
      id: value.model.id,
      ...(typeof value.model.providerID === 'string' ? { providerID: value.model.providerID } : {}),
      ...(typeof value.model.variant === 'string' ? { variant: value.model.variant } : {}),
    } as LocalDraft['model']
  }
  if (isRecord(value.mode) && typeof value.mode.kind === 'string') {
    draft.mode = value.mode as unknown as ClaraThreadMode
  }
  if (typeof value.agent === 'string' && value.agent) draft.agent = value.agent
  return draft
}

export function readLocalDrafts(): LocalDraft[] {
  if (typeof window === 'undefined') return []
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(LOCAL_DRAFTS_KEY) ?? '[]')
    if (!Array.isArray(raw)) return []
    return raw
      .map(parseDraft)
      .filter((draft): draft is LocalDraft => draft !== undefined)
      .sort((a, b) => b.updatedAt - a.updatedAt)
  } catch {
    return []
  }
}

export function readLocalDraft(id: string | null | undefined): LocalDraft | undefined {
  if (!id) return undefined
  return readLocalDrafts().find((draft) => draft.id === id)
}

function saveLocalDrafts(drafts: readonly LocalDraft[]): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(
      LOCAL_DRAFTS_KEY,
      JSON.stringify([...drafts].slice(0, MAX_LOCAL_DRAFTS))
    )
  } catch {
    // Storage can be unavailable; the draft simply does not persist.
  }
  notifyDraftChanges()
}

function newLocalDraftID(): string {
  const random = globalThis.crypto?.randomUUID?.()
  if (random) return `${LOCAL_DRAFT_PREFIX}${random}`
  return `${LOCAL_DRAFT_PREFIX}${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function createLocalDraft(input: LocalDraftInput): LocalDraft {
  const now = Date.now()
  const draft: LocalDraft = {
    ...input,
    id: newLocalDraftID(),
    createdAt: now,
    updatedAt: now,
  }
  saveLocalDrafts([draft, ...readLocalDrafts()])
  return draft
}

export function updateLocalDraft(
  id: string,
  patch: Partial<Omit<LocalDraft, 'id' | 'createdAt'>>
): LocalDraft | undefined {
  const drafts = readLocalDrafts()
  const index = drafts.findIndex((draft) => draft.id === id)
  if (index === -1) return undefined
  const current = drafts[index]!
  const next: LocalDraft = {
    ...current,
    ...patch,
    id: current.id,
    createdAt: current.createdAt,
    updatedAt: patch.updatedAt ?? Date.now(),
  }
  drafts[index] = next
  saveLocalDrafts(drafts)
  return next
}

export function removeLocalDraft(id: string): boolean {
  const drafts = readLocalDrafts()
  const next = drafts.filter((draft) => draft.id !== id)
  if (next.length === drafts.length) return false
  saveLocalDrafts(next)
  return true
}

/** Remove a local draft record and its unsent composer text. */
export function clearLocalDraft(id: string): void {
  removeLocalDraft(id)
  saveDraft(id, '')
}

export function localDraftToThread(draft: LocalDraft): ClaraThread {
  return {
    id: draft.id,
    harnessID: draft.harnessID,
    spaceID: draft.spaceID,
    projectID: draft.projectID,
    harnessProjectID: draft.harnessProjectID,
    ...(draft.title ? { title: draft.title } : {}),
    ...(draft.model ? { model: draft.model } : {}),
    ...(draft.mode ? { mode: draft.mode } : {}),
    ...(draft.agent ? { agent: draft.agent } : {}),
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: draft.createdAt, updated: draft.updatedAt, inboxed: draft.updatedAt },
    signals: { last: 'none', awaitingInput: false, lastError: false, planReply: false },
    location: { directory: draft.directory },
  }
}

/** Local drafts for one Space that carry text, as sidebar thread rows. */
export function localDraftThreads(spaceID: string | null | undefined, search = ''): ClaraThread[] {
  if (!spaceID) return []
  const needle = search.trim().toLowerCase()
  return readLocalDrafts()
    .filter(
      (draft) =>
        draft.spaceID === spaceID &&
        readDraft(draft.id).trim().length > 0 &&
        (!needle || draft.title?.toLowerCase().includes(needle))
    )
    .map(localDraftToThread)
}

export function localDraftModeFromStaged(staged: {
  mode?: 'plan' | 'act'
  optionID?: string
  label?: string
}): ClaraThreadMode {
  if (staged.optionID) {
    return {
      kind: staged.mode ?? 'custom',
      label: staged.label ?? staged.optionID,
      optionID: staged.optionID,
      planAvailable: true,
    }
  }
  const mode = staged.mode ?? 'act'
  return {
    kind: mode,
    label: mode === 'plan' ? 'Plan' : 'Act',
    optionID: mode === 'plan' ? 'plan' : 'build',
    planAvailable: true,
  }
}

export function localDraftModeFromRequest(request: {
  mode?: 'plan' | 'act'
  modeID?: string
}): ClaraThreadMode | undefined {
  if (request.mode) return localDraftModeFromStaged({ mode: request.mode })
  if (request.modeID) return localDraftModeFromStaged({ optionID: request.modeID })
  return undefined
}

export function selectReusableLocalDraft(
  drafts: readonly LocalDraft[],
  target: {
    projectID: string
    harnessID: string
    directory: string
  }
): LocalDraft | undefined {
  return drafts.find(
    (draft) =>
      draft.projectID === target.projectID &&
      draft.harnessID === target.harnessID &&
      samePath(draft.directory, target.directory)
  )
}

export async function createThreadFromLocalDraft(
  client: ClaraClient,
  draft: LocalDraft
): Promise<ClaraThread> {
  const mode = draft.mode
  return client.thread.create({
    ...(draft.title ? { title: draft.title } : {}),
    ...(draft.agent ? { agent: draft.agent } : {}),
    ...(mode?.kind === 'plan' || mode?.kind === 'act'
      ? { mode: mode.kind }
      : mode?.optionID
        ? { modeID: mode.optionID }
        : {}),
    ...(draft.model ? { model: draft.model } : {}),
    harnessID: draft.harnessID,
    spaceID: draft.spaceID,
    projectID: draft.projectID,
    ...(draft.locationID ? { locationID: draft.locationID } : {}),
    location: { directory: draft.directory },
  })
}

function parseLegacyOwnDrafts(): string[] {
  if (typeof window === 'undefined') return []
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(LEGACY_OWN_DRAFTS_KEY) ?? '[]')
    if (!Array.isArray(value)) return []
    return value.filter((item): item is string => typeof item === 'string')
  } catch {
    return []
  }
}

/**
 * Convert this browser's old server-backed empty drafts into local drafts and
 * remove their hub rows. Threads that gained content stay server-side.
 */
export async function migrateLegacyOwnDrafts(client: ClaraClient): Promise<void> {
  const ids = parseLegacyOwnDrafts()
  if (ids.length === 0) return
  const remaining: string[] = []
  for (const threadID of ids) {
    if (isLocalDraftID(threadID)) continue
    let thread: ClaraThread
    try {
      thread = await client.thread.get({ threadID })
    } catch (cause) {
      if ((cause as { status?: number } | null)?.status === 404) continue
      remaining.push(threadID)
      continue
    }
    const empty =
      !thread.title?.trim() &&
      !thread.time.archived &&
      !thread.metadata?.snoozed &&
      thread.signals?.last === 'none' &&
      !thread.signals.awaitingInput &&
      !thread.signals.lastError &&
      !thread.signals.planReply
    if (!empty) continue
    try {
      await client.thread.remove({ threadID })
    } catch {
      remaining.push(threadID)
      continue
    }
    const draft = createLocalDraft({
      spaceID: thread.spaceID ?? '',
      projectID: thread.projectID ?? '',
      locationID: '',
      harnessID: thread.harnessID ?? '',
      directory: thread.location.directory,
      harnessProjectID: thread.harnessProjectID,
      ...(thread.title ? { title: thread.title } : {}),
      ...(thread.model ? { model: thread.model } : {}),
      ...(thread.mode ? { mode: thread.mode } : {}),
      ...(thread.agent ? { agent: thread.agent } : {}),
    })
    const text = readDraft(threadID)
    if (text) {
      saveDraft(draft.id, text)
      saveDraft(threadID, '')
    }
  }
  if (typeof window !== 'undefined') {
    if (remaining.length > 0) {
      window.localStorage.setItem(LEGACY_OWN_DRAFTS_KEY, JSON.stringify(remaining))
    } else {
      window.localStorage.removeItem(LEGACY_OWN_DRAFTS_KEY)
    }
  }
}
