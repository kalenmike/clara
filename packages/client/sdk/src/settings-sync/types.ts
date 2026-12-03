import type { SyncRequestAction, SyncResponse } from '../transport/relay.ts'

export type ClaraSyncField = {
  /** The key stored in the server namespace. */
  key: string
  /** The canonical syncable value, or null when this client has no usable value. */
  read: () => string | null
  /** Apply a server value. False means the value was invalid and was not applied. */
  apply: (value: string) => boolean
}

export type ClaraSyncPreferences<C extends string, S extends string> = {
  categories: Record<C, boolean>
  standalone: Record<S, boolean>
  /** The last namespace revision applied on this client. */
  revision: number | null
  /** Keys changed locally that the server has not accepted yet. */
  dirty: string[]
}

export type ClaraSettingsSyncStatus = {
  syncing: boolean
  lastSyncedAt: number | null
  error: string | null
}

export type ClaraSettingsSyncEngineOptions<C extends string, S extends string> = {
  categories: readonly C[]
  standalone: readonly S[]
  request: (action: SyncRequestAction) => Promise<SyncResponse>
  fields: Record<C, ClaraSyncField[]>
  standaloneFields: Record<S, ClaraSyncField>
  readPreferences: () => ClaraSyncPreferences<C, S>
  writePreferences: (preferences: ClaraSyncPreferences<C, S>) => void
  onStatus: (status: ClaraSettingsSyncStatus) => void
  intervalMs: number
  pushDebounceMs?: number
  now?: () => number
}
