import { randomUUID } from 'node:crypto'
import type {
  ClaraThread,
  ClaraThreadMailboxSignals,
  ClaraThreadModeKind,
} from '@clara/api-contract'
import type { ClaraDatabase } from '../store/database.ts'
import type { ProjectLocationState, ProjectState, SpaceStore } from '../spaces/store.ts'
import { ThreadDeletionStore } from './thread-deletions.ts'

export type { PendingThreadDeletion } from './thread-deletions.ts'

/** A harness thread after Clara metadata and its public ID are applied. */
export type OverlaidThread = ClaraThread & { publicID?: string; locationID?: string }

/** Hub-owned Clara home explicitly chosen when a thread is created. */
export type ThreadHomeHint = {
  spaceID?: string
  projectID: string
  locationID?: string
}

/** One explicitly homed thread row used to augment scoped lists. */
export type HomedThreadRow = {
  publicID: string
  harnessID: string
  threadID: string
  spaceID?: string
  projectID?: string
  locationID?: string
  harnessProjectID?: string
}

/** One thread whose snooze ended, named by both of its IDs. */
export type WokenThread = { publicID: string; harnessID: string; threadID: string }

export type ClaraThreadState = {
  titleOverride?: string
  archivedAt?: number
  snoozedAt?: number
  /** When the thread last became a new Attention item. */
  inboxAt?: number
  /** When the hub last saw this thread settle; a fallback for `time.idle`. */
  idleAt?: number
  viewedAt?: number
  unreadAt?: number
  signals?: ClaraThreadMailboxSignals
  metadata: NonNullable<ClaraThread['metadata']>
}

export type ThreadDisplayInput = {
  adapterTitle?: string
  harnessProjectID?: string
  createdAt?: number
  updatedAt?: number
  /** Hub public ID of the parent thread when the harness reports one. */
  parentID?: string
  /** True when the thread was forked from its parent rather than delegated. */
  isFork?: boolean
}

/** Hub-owned display/routing data for one public thread, readable without an adapter. */
export type StoredThreadInfo = {
  harnessID: string
  threadID: string
  title?: string
  titleOverride?: string
  adapterTitle?: string
  spaceID?: string
  projectID?: string
  locationID?: string
  directory?: string
  harnessProjectID?: string
  parentID?: string
  isFork?: boolean
  createdAt?: number
  updatedAt?: number
  archivedAt?: number
  snoozedAt?: number
  inboxAt?: number
  viewedAt?: number
  unreadAt?: number
  signals?: ClaraThreadMailboxSignals
  metadata: NonNullable<ClaraThread['metadata']>
}

type ThreadRow = {
  title_override: string | null
  archived_at: number | null
  snoozed_at: number | null
  inbox_at: number | null
  idle_at: number | null
  viewed_at: number | null
  unread_at: number | null
  signals_json: string
  metadata_json: string
}

/**
 * Clara-owned thread metadata. Spaces, projects, and locations live in
 * SpaceStore; this store only remembers per-thread overrides such as snooze,
 * archive, and title.
 */
export class HarnessMetadataStore extends ThreadDeletionStore {
  private readonly spaces: SpaceStore

  constructor(db: ClaraDatabase, spaces: SpaceStore) {
    super(db)
    this.spaces = spaces
  }

  /**
   * Resolve the paired harness that owns a thread. Thread IDs are expected to
   * be globally unique; if an old database has the same ID on more than one
   * harness, the most recently seen row wins.
   */
  harnessIdForThread(threadId: string): string | undefined {
    const row = this.db
      .prepare(
        `SELECT harness_id
           FROM clara_threads c
          WHERE thread_id = ?
            AND NOT EXISTS (SELECT 1 FROM thread_deletions d WHERE d.harness_id = c.harness_id AND d.harness_thread_id = c.thread_id)
          ORDER BY last_seen_at DESC, harness_id ASC
          LIMIT 1`
      )
      .get(threadId) as { harness_id: string } | undefined
    return row?.harness_id
  }

  thread(harnessId: string, threadId: string): ClaraThreadState {
    if (this.isHarnessThreadDeletionPending(harnessId, threadId)) return { metadata: {} }
    const row = this.db
      .prepare(
        `SELECT title_override, archived_at, snoozed_at, inbox_at, idle_at, viewed_at, unread_at,
                signals_json, metadata_json
           FROM clara_threads WHERE harness_id = ? AND thread_id = ?`
      )
      .get(harnessId, threadId) as ThreadRow | undefined
    if (!row) return { metadata: {} }
    const signals = parseSignals(row.signals_json)
    return {
      ...(row.title_override ? { titleOverride: row.title_override } : {}),
      ...(row.archived_at !== null ? { archivedAt: row.archived_at } : {}),
      ...(row.snoozed_at !== null ? { snoozedAt: row.snoozed_at } : {}),
      ...(row.inbox_at !== null ? { inboxAt: row.inbox_at } : {}),
      ...(row.idle_at !== null ? { idleAt: row.idle_at } : {}),
      ...(row.viewed_at !== null ? { viewedAt: row.viewed_at } : {}),
      ...(row.unread_at !== null ? { unreadAt: row.unread_at } : {}),
      ...(signals ? { signals } : {}),
      metadata: parseObject(row.metadata_json) as NonNullable<ClaraThread['metadata']>,
    }
  }

  /**
   * Record that the hub has seen a harness thread and return its public ID.
   * The public ID is created once and never derived from the harness ID, so an
   * adapter reconnect cannot move a thread or create a second identity.
   */
  ensureThread(
    harnessId: string,
    threadId: string,
    spaceId?: string,
    projectId?: string,
    locationId?: string,
    display?: ThreadDisplayInput
  ): string {
    const pending = this.pendingThreadDeletionForHarnessThread(harnessId, threadId)
    if (pending) return pending.publicID
    const now = Date.now()
    const adapterTitle = display?.adapterTitle?.trim() || null
    const harnessProjectID = display?.harnessProjectID?.trim() || null
    const parentPublicID = display?.parentID?.trim() || null
    const isFork = display?.isFork === true ? 1 : 0
    const createdAt = finiteTime(display?.createdAt)
    const updatedAt = finiteTime(display?.updatedAt)
    this.db
      .prepare(
        `INSERT INTO clara_threads
           (id, harness_id, thread_id, space_id, project_id, location_id,
            parent_public_id, is_fork,
            adapter_title, harness_project_id, thread_created_at, thread_updated_at,
            inbox_at, first_seen_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(harness_id, thread_id) DO UPDATE SET
           space_id = COALESCE(clara_threads.space_id, excluded.space_id),
           project_id = COALESCE(clara_threads.project_id, excluded.project_id),
           location_id = COALESCE(clara_threads.location_id, excluded.location_id),
           parent_public_id = COALESCE(excluded.parent_public_id, clara_threads.parent_public_id),
           is_fork = CASE
             WHEN excluded.is_fork = 1 THEN 1
             ELSE clara_threads.is_fork
           END,
           adapter_title = CASE
             WHEN excluded.adapter_title IS NOT NULL AND TRIM(excluded.adapter_title) <> ''
               THEN excluded.adapter_title
             ELSE clara_threads.adapter_title
           END,
           harness_project_id = COALESCE(excluded.harness_project_id, clara_threads.harness_project_id),
           thread_created_at = COALESCE(clara_threads.thread_created_at, excluded.thread_created_at),
           thread_updated_at = COALESCE(excluded.thread_updated_at, clara_threads.thread_updated_at),
           inbox_at = CASE
             WHEN excluded.inbox_at IS NOT NULL
              AND excluded.inbox_at > COALESCE(clara_threads.inbox_at, 0)
              AND excluded.inbox_at > COALESCE(clara_threads.thread_updated_at, 0)
               THEN excluded.inbox_at
             ELSE clara_threads.inbox_at
           END,
           last_seen_at = excluded.last_seen_at`
      )
      .run(
        randomUUID(),
        harnessId,
        threadId,
        spaceId ?? null,
        projectId ?? null,
        locationId ?? null,
        parentPublicID,
        isFork,
        adapterTitle,
        harnessProjectID,
        createdAt ?? null,
        updatedAt ?? null,
        updatedAt ?? null,
        now,
        now
      )
    const row = this.db
      .prepare('SELECT id, inbox_at FROM clara_threads WHERE harness_id = ? AND thread_id = ?')
      .get(harnessId, threadId) as { id: string; inbox_at: number | null } | undefined
    if (!row?.id) throw new Error(`Could not record thread ${threadId} on harness ${harnessId}`)
    this.db
      .prepare(
        `UPDATE history_threads SET
           adapter_title = CASE
             WHEN ? IS NOT NULL AND TRIM(?) <> '' THEN ?
             ELSE adapter_title
           END,
           harness_project_id = COALESCE(?, harness_project_id),
           parent_id = COALESCE(?, parent_id),
           is_fork = CASE WHEN ? = 1 THEN 1 ELSE is_fork END,
           thread_created_at = COALESCE(thread_created_at, ?),
           thread_updated_at = COALESCE(?, thread_updated_at),
           inbox_at = CASE
             WHEN ? IS NOT NULL AND ? > COALESCE(inbox_at, 0) THEN ?
             ELSE inbox_at
           END
         WHERE thread_id = ? AND deleting = 0`
      )
      .run(
        adapterTitle,
        adapterTitle,
        adapterTitle,
        harnessProjectID,
        parentPublicID,
        isFork,
        createdAt ?? null,
        updatedAt ?? null,
        row.inbox_at,
        row.inbox_at,
        row.inbox_at,
        row.id
      )
    return row.id
  }

  /** The public ID for a thread the hub already records. */
  publicIdForThread(harnessId: string, threadId: string): string | undefined {
    const row = this.db
      .prepare(
        `SELECT c.id FROM clara_threads c
          WHERE c.harness_id = ? AND c.thread_id = ?
            AND NOT EXISTS (SELECT 1 FROM thread_deletions d WHERE d.harness_id = c.harness_id AND d.harness_thread_id = c.thread_id)`
      )
      .get(harnessId, threadId) as { id: string } | undefined
    return row?.id
  }

  /** Harness IDs of the recorded subthreads directly below one thread. */
  childThreadIds(harnessId: string, parentThreadId: string): string[] {
    const rows = this.db
      .prepare(
        `SELECT c.thread_id FROM clara_threads c
          WHERE c.harness_id = ? AND c.parent_thread_id = ?
            AND NOT EXISTS (SELECT 1 FROM thread_deletions d WHERE d.harness_id = c.harness_id AND d.harness_thread_id = c.thread_id)
          ORDER BY c.first_seen_at DESC, c.thread_id ASC`
      )
      .all(harnessId, parentThreadId) as Array<{ thread_id: string }>
    return rows.map((row) => row.thread_id)
  }

  /** The recorded harness parent of one subthread. */
  parentThreadId(harnessId: string, threadId: string): string | undefined {
    if (this.isHarnessThreadDeletionPending(harnessId, threadId)) return undefined
    const row = this.db
      .prepare('SELECT parent_thread_id FROM clara_threads WHERE harness_id = ? AND thread_id = ?')
      .get(harnessId, threadId) as { parent_thread_id: string | null } | undefined
    return row?.parent_thread_id ?? undefined
  }

  /**
   * Replace the recorded subthreads of one thread. Pass only a complete child
   * listing: a thread's own `parentID` can also name the source of a fork.
   */
  replaceChildThreads(
    harnessId: string,
    parentThreadId: string,
    children: readonly { id: string; title?: string }[]
  ): void {
    this.db.transaction(() => {
      this.db
        .prepare(
          `UPDATE clara_threads SET parent_thread_id = NULL
            WHERE harness_id = ? AND parent_thread_id = ?`
        )
        .run(harnessId, parentThreadId)
      const link = this.db.prepare(
        'UPDATE clara_threads SET parent_thread_id = ? WHERE harness_id = ? AND thread_id = ?'
      )
      for (const child of children) {
        if (this.isHarnessThreadDeletionPending(harnessId, child.id)) continue
        this.ensureThread(harnessId, child.id, undefined, undefined, undefined, {
          ...(child.title ? { adapterTitle: child.title } : {}),
        })
        link.run(parentThreadId, harnessId, child.id)
      }
    })()
  }

  /** Forget the recorded parent of a deleted thread. */
  detachThread(harnessId: string, threadId: string): void {
    this.db
      .prepare(
        'UPDATE clara_threads SET parent_thread_id = NULL WHERE harness_id = ? AND thread_id = ?'
      )
      .run(harnessId, threadId)
  }

  /**
   * Remove a permanently deleted thread from the registry. Saved-only listings
   * union `clara_threads` with history metadata, so leaving the row behind
   * resurrects a deleted thread as a saved row with no transcript.
   */
  removeThread(publicId: string, harnessId?: string, harnessThreadId?: string): void {
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM clara_threads WHERE id = ?').run(publicId)
      this.db
        .prepare('UPDATE clara_threads SET parent_public_id = NULL WHERE parent_public_id = ?')
        .run(publicId)
      if (harnessId && harnessThreadId) {
        this.db
          .prepare(
            `UPDATE clara_threads SET parent_thread_id = NULL
              WHERE harness_id = ? AND parent_thread_id = ?`
          )
          .run(harnessId, harnessThreadId)
      }
    })()
  }

  /**
   * Drop untitled, message-free registry rows from the old server-side draft
   * flow that have no history capture. They would otherwise appear as saved
   * rows with no transcript after their harness thread is gone.
   */
  pruneEmptyDraftThreads(): number {
    const rows = this.db
      .prepare(
        `SELECT c.id, c.harness_id, c.thread_id, c.signals_json
           FROM clara_threads c
           LEFT JOIN history_threads h
             ON h.thread_id = c.id AND h.deleting = 0
          WHERE h.thread_id IS NULL
            AND NOT EXISTS (SELECT 1 FROM thread_deletions d WHERE d.public_id = c.id)
            AND COALESCE(TRIM(c.title_override), '') = ''
            AND COALESCE(TRIM(c.adapter_title), '') = ''
            AND c.signals_json IS NOT NULL`
      )
      .all() as Array<{
      id: string
      harness_id: string
      thread_id: string
      signals_json: string
    }>
    const empty = rows.filter((row) => parseSignals(row.signals_json)?.last === 'none')
    if (empty.length === 0) return 0
    this.db.transaction(() => {
      const remove = this.db.prepare('DELETE FROM clara_threads WHERE id = ?')
      for (const row of empty) {
        remove.run(row.id)
        this.db
          .prepare('UPDATE clara_threads SET parent_public_id = NULL WHERE parent_public_id = ?')
          .run(row.id)
        this.db
          .prepare(
            `UPDATE clara_threads SET parent_thread_id = NULL
              WHERE harness_id = ? AND parent_thread_id = ?`
          )
          .run(row.harness_id, row.thread_id)
      }
    })()
    return empty.length
  }

  /** Every hub-known thread identity, for history backfill and reconciliation. */
  listThreads(): Array<{ publicID: string; harnessID: string; threadID: string }> {
    const rows = this.db
      .prepare(
        `SELECT id, harness_id, thread_id
           FROM clara_threads c
          WHERE c.id IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM thread_deletions d WHERE d.public_id = c.id)
          ORDER BY c.last_seen_at DESC, c.harness_id ASC, c.thread_id ASC`
      )
      .all() as Array<{ id: string; harness_id: string; thread_id: string }>
    return rows.map((row) => ({
      publicID: row.id,
      harnessID: row.harness_id,
      threadID: row.thread_id,
    }))
  }

  /** Resolve a public thread ID back to its harness and adapter thread ID. */
  threadForPublicId(publicId: string): { harnessID: string; threadID: string } | undefined {
    const row = this.db
      .prepare(
        `SELECT harness_id, thread_id FROM clara_threads
          WHERE id = ?
            AND NOT EXISTS (SELECT 1 FROM thread_deletions d WHERE d.public_id = clara_threads.id)`
      )
      .get(publicId) as { harness_id: string; thread_id: string } | undefined
    return row ? { harnessID: row.harness_id, threadID: row.thread_id } : undefined
  }

  /** Hub-owned display metadata for one public thread, without adapter calls. */
  threadInfoForPublicId(publicId: string): StoredThreadInfo | undefined {
    const row = this.db
      .prepare(
        `SELECT t.harness_id, t.thread_id, t.title_override, t.adapter_title,
                t.space_id, t.project_id, t.location_id, t.harness_project_id,
                COALESCE(t.parent_public_id, parent.id) AS parent_public_id,
                t.is_fork,
                t.archived_at, t.snoozed_at, t.inbox_at, t.viewed_at, t.unread_at,
                t.signals_json, t.metadata_json, t.thread_created_at, t.thread_updated_at,
                loc.directory AS location_directory,
                loc.canonical AS location_canonical,
                proj.canonical AS project_canonical
           FROM clara_threads t
           LEFT JOIN clara_threads parent
             ON t.parent_thread_id IS NOT NULL
            AND parent.harness_id = t.harness_id
            AND parent.thread_id = t.parent_thread_id
           LEFT JOIN clara_project_locations loc ON loc.id = t.location_id
           LEFT JOIN clara_projects proj ON proj.id = t.project_id
          WHERE t.id = ?
            AND NOT EXISTS (SELECT 1 FROM thread_deletions d WHERE d.public_id = t.id)`
      )
      .get(publicId) as
      | {
          harness_id: string
          thread_id: string
          title_override: string | null
          adapter_title: string | null
          space_id: string | null
          project_id: string | null
          location_id: string | null
          harness_project_id: string | null
          parent_public_id: string | null
          is_fork: number
          archived_at: number | null
          snoozed_at: number | null
          inbox_at: number | null
          viewed_at: number | null
          unread_at: number | null
          signals_json: string
          metadata_json: string
          thread_created_at: number | null
          thread_updated_at: number | null
          location_directory: string | null
          location_canonical: string | null
          project_canonical: string | null
        }
      | undefined
    if (!row) return undefined
    const titleOverride = row.title_override?.trim() || undefined
    const adapterTitle = row.adapter_title?.trim() || undefined
    const title = titleOverride ?? adapterTitle
    const directory =
      row.location_directory?.trim() ||
      row.location_canonical?.trim() ||
      row.project_canonical?.trim() ||
      undefined
    const signals = parseSignals(row.signals_json)
    return {
      harnessID: row.harness_id,
      threadID: row.thread_id,
      ...(title ? { title } : {}),
      ...(titleOverride ? { titleOverride } : {}),
      ...(adapterTitle ? { adapterTitle } : {}),
      ...(row.space_id ? { spaceID: row.space_id } : {}),
      ...(row.project_id ? { projectID: row.project_id } : {}),
      ...(row.location_id ? { locationID: row.location_id } : {}),
      ...(directory ? { directory } : {}),
      ...(row.harness_project_id ? { harnessProjectID: row.harness_project_id } : {}),
      ...(row.parent_public_id ? { parentID: row.parent_public_id } : {}),
      ...(row.is_fork ? { isFork: true } : {}),
      ...(row.thread_created_at !== null ? { createdAt: row.thread_created_at } : {}),
      ...(row.thread_updated_at !== null ? { updatedAt: row.thread_updated_at } : {}),
      ...(row.archived_at !== null ? { archivedAt: row.archived_at } : {}),
      ...(row.snoozed_at !== null ? { snoozedAt: row.snoozed_at } : {}),
      ...(row.inbox_at !== null ? { inboxAt: row.inbox_at } : {}),
      ...(row.viewed_at !== null ? { viewedAt: row.viewed_at } : {}),
      ...(row.unread_at !== null ? { unreadAt: row.unread_at } : {}),
      ...(signals ? { signals } : {}),
      metadata: parseObject(row.metadata_json) as NonNullable<ClaraThread['metadata']>,
    }
  }

  /** Explicitly homed threads in a Clara scope, for scoped list augmentation. */
  homedThreads(scope: { spaceID?: string; projectID?: string }): HomedThreadRow[] {
    if (!scope.projectID && !scope.spaceID) return []
    const rows = (
      scope.projectID
        ? this.db
            .prepare(
              `SELECT id, harness_id, thread_id, space_id, project_id, location_id,
                      harness_project_id
                 FROM clara_threads c
                WHERE project_id = ? AND id IS NOT NULL
                  AND NOT EXISTS (SELECT 1 FROM thread_deletions d WHERE d.public_id = c.id)
                ORDER BY id ASC`
            )
            .all(scope.projectID)
        : this.db
            .prepare(
              `SELECT id, harness_id, thread_id, space_id, project_id, location_id,
                      harness_project_id
                 FROM clara_threads c
                WHERE space_id = ? AND project_id IS NOT NULL AND id IS NOT NULL
                  AND NOT EXISTS (SELECT 1 FROM thread_deletions d WHERE d.public_id = c.id)
                ORDER BY id ASC`
            )
            .all(scope.spaceID)
    ) as Array<{
      id: string
      harness_id: string
      thread_id: string
      space_id: string | null
      project_id: string | null
      location_id: string | null
      harness_project_id: string | null
    }>
    return rows.map((row) => ({
      publicID: row.id,
      harnessID: row.harness_id,
      threadID: row.thread_id,
      ...(row.space_id ? { spaceID: row.space_id } : {}),
      ...(row.project_id ? { projectID: row.project_id } : {}),
      ...(row.location_id ? { locationID: row.location_id } : {}),
      ...(row.harness_project_id ? { harnessProjectID: row.harness_project_id } : {}),
    }))
  }

  overlayThread(
    harnessId: string,
    thread: ClaraThread,
    scope?: { spaceID?: string; projectID?: string },
    hint?: ThreadHomeHint
  ): OverlaidThread {
    const state = this.thread(harnessId, thread.id)
    // The harness and the hub both track the newest viewed idle watermark.
    // Keep whichever is newer so a lagging clock never resurrects unread.
    const viewed = Math.max(thread.time.viewed ?? 0, state.viewedAt ?? 0)
    // The harness's own idle time wins: view reports are compared against it,
    // so a hub timestamp must never stand in for one the harness tracks.
    const idle = thread.time.idle ?? state.idleAt
    const canonical = thread.location?.directory
    const harnessProjectID = thread.harnessProjectID
    const linkedProjectID =
      harnessProjectID && harnessProjectID !== 'global' ? harnessProjectID : undefined
    const scopedProject = scope?.projectID ? this.spaces.projectState(scope.projectID) : undefined
    const requestedSpaceID = scopedProject?.spaceID ?? scope?.spaceID
    const storedHome = this.spaces.threadLocation(harnessId, thread.id)
    const storedHomeProject = storedHome?.projectID
      ? this.spaces.projectState(storedHome.projectID)
      : undefined
    const storedHomeLocation = storedHome?.locationID
      ? this.spaces.location(storedHome.locationID)
      : undefined
    let project: ProjectState | undefined
    let location: ProjectLocationState | undefined
    const hintProject = hint?.projectID ? this.spaces.projectState(hint.projectID) : undefined
    if (hintProject) {
      // A hub-owned create hint binds the thread even when the harness reports
      // a global, unlinked, re-keyed, or worktree record.
      project = hintProject
      const hintedLocation = hint?.locationID ? this.spaces.location(hint.locationID) : undefined
      if (
        hintedLocation &&
        hintedLocation.projectID === hintProject.id &&
        hintedLocation.harnessID === harnessId
      ) {
        location = hintedLocation
      } else {
        location = this.locationForProjectHarness(hintProject.id, harnessId, canonical)
      }
      if (linkedProjectID && location) {
        // Never steal a harness record already owned by another Clara project
        // in this space; claimHarnessProject leaves that owner untouched.
        this.spaces.claimHarnessProject({
          harnessID: harnessId,
          harnessProjectID: linkedProjectID,
          spaceID: hintProject.spaceID,
          projectID: hintProject.id,
          locationID: location.id,
        })
      }
    } else {
      const spaceID = requestedSpaceID
      const knownHarnessProject = linkedProjectID
        ? this.spaces.linkForHarnessProject(harnessId, linkedProjectID, spaceID)
        : undefined
      const home = linkedProjectID ? storedHome : undefined
      const homeProject = home?.projectID ? this.spaces.projectState(home.projectID) : undefined
      const homeLocation = home?.locationID ? this.spaces.location(home.locationID) : undefined
      location = linkedProjectID
        ? this.spaces.locationForHarnessProject(harnessId, linkedProjectID, spaceID, canonical)
        : undefined
      project = location
        ? this.spaces.projectState(location.projectID)
        : linkedProjectID
          ? this.spaces.projectForHarnessProject(harnessId, linkedProjectID, spaceID)
          : undefined
      if (!spaceID && linkedProjectID) {
        // Without a requested space, keep a thread in the Clara home it already
        // has instead of moving it to whichever duplicate link sorts first.
        if (homeProject) project = homeProject
        if (homeLocation) location = homeLocation
      }
      if (
        spaceID &&
        linkedProjectID &&
        homeProject &&
        homeLocation &&
        homeLocation.harnessID === harnessId &&
        homeLocation.projectID === homeProject.id &&
        spaceID === homeProject.spaceID &&
        (!scope?.projectID || scope.projectID === homeProject.id)
      ) {
        // A scoped list still follows the thread's stored Location when it is in
        // the requested Project/Space, so a move between registered Locations
        // does not leave the overlay on the harness project's oldest link.
        project = homeProject
        location = homeLocation
      }
      if (!knownHarnessProject && linkedProjectID) {
        // A harness can re-key a project after a VCS change and move every session
        // to the new record. Claim the observed record on the thread's existing
        // Clara home so the next list includes it; fall back to the location with
        // the same directory when the thread has no home yet.
        if (
          homeProject &&
          homeLocation &&
          homeLocation.harnessID === harnessId &&
          (!spaceID || homeProject.spaceID === spaceID)
        ) {
          if (
            this.spaces.claimHarnessProject({
              harnessID: harnessId,
              harnessProjectID: linkedProjectID,
              spaceID: homeProject.spaceID,
              projectID: homeProject.id,
              locationID: homeLocation.id,
            })
          ) {
            project = homeProject
            location = homeLocation
          }
        } else if (canonical) {
          location = this.spaces.linkMatchingLocation(
            harnessId,
            linkedProjectID,
            canonical,
            spaceID
          )
          project = location ? this.spaces.projectState(location.projectID) : undefined
        }
      }
      // Keep a thread on its explicitly stored Clara home when the harness
      // reports no project (global/missing) or the observed record cannot be
      // claimed because another Clara project owns it.
      if (!project && storedHomeProject) {
        const matchesScope =
          (!scope?.projectID || scope.projectID === storedHomeProject.id) &&
          (!scope?.spaceID || scope.spaceID === storedHomeProject.spaceID)
        if (matchesScope) {
          project = storedHomeProject
          location = storedHomeLocation
        }
      }
    }
    if (project) {
      this.spaces.touchSpaceActivity(project.spaceID, thread.time.updated)
    }
    const adapterTitle = thread.title?.trim() || undefined
    const parentHarnessThreadID =
      thread.parentID?.trim() || thread.fork?.threadID?.trim() || undefined
    const parentPublicID = parentHarnessThreadID
      ? this.threadForPublicId(parentHarnessThreadID)
        ? parentHarnessThreadID
        : (this.publicIdForThread(harnessId, parentHarnessThreadID) ??
          this.ensureThread(harnessId, parentHarnessThreadID))
      : undefined
    const isFork = Boolean(thread.fork)
    const publicID = this.ensureThread(
      harnessId,
      thread.id,
      project?.spaceID,
      project?.id,
      location?.id,
      {
        ...(adapterTitle ? { adapterTitle } : {}),
        harnessProjectID: thread.harnessProjectID,
        createdAt: thread.time.created,
        updatedAt: thread.time.updated,
        ...(parentPublicID ? { parentID: parentPublicID } : {}),
        ...(isFork ? { isFork: true } : {}),
      }
    )
    const metadata: NonNullable<ClaraThread['metadata']> = {
      ...(thread.metadata ?? {}),
      ...state.metadata,
    }
    if (state.snoozedAt !== undefined) metadata.snoozed = true
    else delete metadata.snoozed
    const activity = finiteTime(thread.time.updated)
    const inboxed =
      state.inboxAt === undefined
        ? thread.time.updated
        : activity !== undefined
          ? Math.max(state.inboxAt, activity)
          : state.inboxAt
    const time = {
      ...thread.time,
      ...(state.archivedAt !== undefined ? { archived: state.archivedAt } : {}),
      ...(idle !== undefined ? { idle } : {}),
      ...(viewed > 0 ? { viewed } : {}),
      ...(state.unreadAt !== undefined ? { unread: state.unreadAt } : {}),
      inboxed,
    }
    return {
      ...thread,
      harnessID: harnessId,
      publicID,
      ...(project ? { spaceID: project.spaceID, projectID: project.id } : {}),
      ...(location ? { locationID: location.id } : {}),
      ...(state.titleOverride ? { title: state.titleOverride } : {}),
      ...(state.signals ? { signals: state.signals } : {}),
      time,
      metadata,
    }
  }

  /** Pick the project location for the harness, preferring a directory match. */
  private locationForProjectHarness(
    projectID: string,
    harnessID: string,
    directory?: string
  ): ProjectLocationState | undefined {
    const locations = this.spaces
      .locations(projectID)
      .filter((location) => location.harnessID === harnessID)
    if (locations.length === 0) return undefined
    if (directory) {
      const match = locations.find(
        (location) => location.directory === directory || location.canonical === directory
      )
      if (match) return match
    }
    const project = this.spaces.projectState(projectID)
    if (project?.defaultLocationID) {
      const preferred = locations.find((location) => location.id === project.defaultLocationID)
      if (preferred) return preferred
    }
    return locations[0]
  }

  /** Lightweight mailbox summary for sidebar grouping; never reads messages. */
  signals(harnessId: string, threadId: string): ClaraThreadMailboxSignals | undefined {
    return this.thread(harnessId, threadId).signals
  }

  signalsForPublicId(publicId: string): ClaraThreadMailboxSignals | undefined {
    return this.threadInfoForPublicId(publicId)?.signals
  }

  setSignals(harnessId: string, threadId: string, signals: ClaraThreadMailboxSignals): void {
    if (this.isHarnessThreadDeletionPending(harnessId, threadId)) return
    const now = Date.now()
    this.db
      .prepare(
        `INSERT INTO clara_threads
           (id, harness_id, thread_id, signals_json, first_seen_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(harness_id, thread_id) DO UPDATE SET signals_json = excluded.signals_json`
      )
      .run(randomUUID(), harnessId, threadId, JSON.stringify(signals), now, now)
  }

  /** Snoozing an already snoozed thread keeps its original start time. */
  setSnoozed(harnessId: string, threadId: string, snoozed: boolean): void {
    if (this.isHarnessThreadDeletionPending(harnessId, threadId)) return
    const now = Date.now()
    this.db
      .prepare(
        `INSERT INTO clara_threads
           (id, harness_id, thread_id, snoozed_at, first_seen_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(harness_id, thread_id) DO UPDATE SET
           snoozed_at = CASE WHEN excluded.snoozed_at IS NULL THEN NULL
                             ELSE COALESCE(clara_threads.snoozed_at, excluded.snoozed_at) END,
           inbox_at = CASE
             WHEN excluded.snoozed_at IS NULL AND clara_threads.snoozed_at IS NOT NULL
               THEN excluded.last_seen_at
             ELSE clara_threads.inbox_at
           END`
      )
      .run(randomUUID(), harnessId, threadId, snoozed ? now : null, now, now)
  }

  /**
   * Clear every snooze that started at or before the cutoff and mark those
   * threads unread, so an old thread is noticeable when it returns. An empty
   * draft has nothing to read, and archived threads clear theirs on reopen.
   */
  wakeExpiredSnoozes(cutoff: number, now: number): WokenThread[] {
    return this.db.transaction(() => {
      const rows = this.db
        .prepare(
          `SELECT id, harness_id, thread_id, signals_json
             FROM clara_threads c
            WHERE snoozed_at <= ? AND archived_at IS NULL AND id IS NOT NULL
              AND NOT EXISTS (SELECT 1 FROM thread_deletions d WHERE d.public_id = c.id)
            ORDER BY snoozed_at ASC`
        )
        .all(cutoff) as Array<{
        id: string
        harness_id: string
        thread_id: string
        signals_json: string
      }>
      const wake = this.db.prepare(
        `UPDATE clara_threads
            SET snoozed_at = NULL,
                unread_at = COALESCE(?, unread_at),
                inbox_at = ?
          WHERE id = ?`
      )
      for (const row of rows) {
        const draft = parseSignals(row.signals_json)?.last === 'none'
        wake.run(draft ? null : now, now, row.id)
      }
      return rows.map((row) => ({
        publicID: row.id,
        harnessID: row.harness_id,
        threadID: row.thread_id,
      }))
    })()
  }

  setArchived(harnessId: string, threadId: string, archived: boolean): void {
    if (this.isHarnessThreadDeletionPending(harnessId, threadId)) return
    const now = Date.now()
    this.db
      .prepare(
        `INSERT INTO clara_threads
           (id, harness_id, thread_id, archived_at, first_seen_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(harness_id, thread_id) DO UPDATE SET
           archived_at = excluded.archived_at,
           inbox_at = CASE
             WHEN excluded.archived_at IS NULL AND clara_threads.archived_at IS NOT NULL
               THEN excluded.last_seen_at
             ELSE clara_threads.inbox_at
           END`
      )
      .run(randomUUID(), harnessId, threadId, archived ? now : null, now, now)
  }

  /**
   * A hub-local hidden-thread marker. Adapters are not required to preserve
   * create-time metadata, so the hub records its own automation threads here;
   * `overlayThread` merges this over whatever the adapter reports.
   */
  setAutomation(harnessId: string, threadId: string, automation: boolean): void {
    this.updateMetadata(harnessId, threadId, (metadata) => {
      if (automation) metadata.automation = true
      else delete metadata.automation
    })
  }

  /** The last observed thread mode, used to label plan-mode replies. */
  setMode(harnessId: string, threadId: string, mode: ClaraThreadModeKind | undefined): void {
    this.updateMetadata(harnessId, threadId, (metadata) => {
      if (mode) metadata.claraMode = mode
      else delete metadata.claraMode
    })
  }

  mode(harnessId: string, threadId: string): ClaraThreadModeKind | undefined {
    const value = this.thread(harnessId, threadId).metadata.claraMode
    return value === 'plan' || value === 'act' || value === 'custom' ? value : undefined
  }

  private updateMetadata(
    harnessId: string,
    threadId: string,
    update: (metadata: Record<string, unknown>) => void
  ): void {
    if (this.isHarnessThreadDeletionPending(harnessId, threadId)) return
    const metadata: Record<string, unknown> = { ...this.thread(harnessId, threadId).metadata }
    update(metadata)

    const now = Date.now()
    this.db
      .prepare(
        `INSERT INTO clara_threads
           (id, harness_id, thread_id, metadata_json, first_seen_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(harness_id, thread_id) DO UPDATE SET metadata_json = excluded.metadata_json`
      )
      .run(randomUUID(), harnessId, threadId, JSON.stringify(metadata), now, now)
  }

  /** Every thread the hub currently records as archived on one harness. */
  archivedThreadIds(harnessId: string): string[] {
    const rows = this.db
      .prepare(
        `SELECT thread_id FROM clara_threads
          WHERE harness_id = ? AND archived_at IS NOT NULL`
      )
      .all(harnessId) as Array<{ thread_id: string }>
    return rows.map((row) => row.thread_id)
  }

  /**
   * Hub-owned public IDs for threads archived at or before a timestamp. This is
   * the existing archive marker, not a separate history state.
   */
  archivedThreads(before?: number): Array<{
    publicID: string
    harnessID: string
    threadID: string
    archivedAt: number
  }> {
    const rows = (
      before === undefined
        ? this.db
            .prepare(
              `SELECT id, harness_id, thread_id, archived_at
                 FROM clara_threads c
                WHERE archived_at IS NOT NULL AND id IS NOT NULL
                  AND NOT EXISTS (SELECT 1 FROM thread_deletions d WHERE d.public_id = c.id)
                ORDER BY archived_at ASC, harness_id ASC, thread_id ASC`
            )
            .all()
        : this.db
            .prepare(
              `SELECT id, harness_id, thread_id, archived_at
                 FROM clara_threads c
                WHERE archived_at IS NOT NULL AND archived_at <= ? AND id IS NOT NULL
                  AND NOT EXISTS (SELECT 1 FROM thread_deletions d WHERE d.public_id = c.id)
                ORDER BY archived_at ASC, harness_id ASC, thread_id ASC`
            )
            .all(before)
    ) as Array<{
      id: string
      harness_id: string
      thread_id: string
      archived_at: number
    }>
    return rows.map((row) => ({
      publicID: row.id,
      harnessID: row.harness_id,
      threadID: row.thread_id,
      archivedAt: row.archived_at,
    }))
  }

  /** True once the parent-to-child archive cascade was applied to a harness. */
  isArchiveBackfilled(harnessId: string): boolean {
    const row = this.db
      .prepare('SELECT 1 AS found FROM thread_archive_backfills WHERE harness_id = ?')
      .get(harnessId) as { found?: number } | undefined
    return Boolean(row?.found)
  }

  markArchiveBackfilled(harnessId: string): void {
    this.db
      .prepare(
        `INSERT INTO thread_archive_backfills (harness_id, completed_at)
         VALUES (?, ?)
         ON CONFLICT(harness_id) DO UPDATE SET completed_at = excluded.completed_at`
      )
      .run(harnessId, Date.now())
  }

  /** Record when the hub saw a thread settle. The time only moves forward. */
  setIdle(harnessId: string, threadId: string, idleAt: number): void {
    if (this.isHarnessThreadDeletionPending(harnessId, threadId)) return
    const now = Date.now()
    this.db
      .prepare(
        `INSERT INTO clara_threads
           (id, harness_id, thread_id, idle_at, first_seen_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(harness_id, thread_id) DO UPDATE SET
           idle_at = MAX(COALESCE(clara_threads.idle_at, 0), excluded.idle_at)`
      )
      .run(randomUUID(), harnessId, threadId, idleAt, now, now)
  }

  /**
   * Advance the viewed watermark. The caller passes the idle transition the
   * viewer observed, so a stale or duplicate report never marks a newer turn
   * read, and a clock mismatch between the hub and the adapter cannot leave a
   * thread unread forever.
   */
  setViewed(harnessId: string, threadId: string, idle?: number): void {
    if (this.isHarnessThreadDeletionPending(harnessId, threadId)) return
    const viewedAt = idle ?? Date.now()
    this.db
      .prepare(
        `INSERT INTO clara_threads
           (id, harness_id, thread_id, viewed_at, first_seen_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(harness_id, thread_id) DO UPDATE SET
           viewed_at = MAX(COALESCE(clara_threads.viewed_at, 0), excluded.viewed_at),
           unread_at = NULL`
      )
      .run(randomUUID(), harnessId, threadId, viewedAt, Date.now(), Date.now())
  }

  /** Mark a thread unread until the person opens it again. */
  setUnread(harnessId: string, threadId: string, unread: boolean): void {
    if (this.isHarnessThreadDeletionPending(harnessId, threadId)) return
    this.db
      .prepare(
        `INSERT INTO clara_threads
           (id, harness_id, thread_id, unread_at, first_seen_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(harness_id, thread_id) DO UPDATE SET unread_at = excluded.unread_at`
      )
      .run(randomUUID(), harnessId, threadId, unread ? Date.now() : null, Date.now(), Date.now())
  }

  setTitle(harnessId: string, threadId: string, title: string | undefined): void {
    if (this.isHarnessThreadDeletionPending(harnessId, threadId)) return
    this.db
      .prepare(
        `INSERT INTO clara_threads
           (id, harness_id, thread_id, title_override, first_seen_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(harness_id, thread_id) DO UPDATE SET title_override = excluded.title_override`
      )
      .run(randomUUID(), harnessId, threadId, title ?? null, Date.now(), Date.now())
    this.db
      .prepare(
        `UPDATE history_threads SET title_override = ?
          WHERE deleting = 0
            AND thread_id = (
              SELECT id FROM clara_threads WHERE harness_id = ? AND thread_id = ?
            )`
      )
      .run(title?.trim() || null, harnessId, threadId)
  }

  forget(harnessId: string): void {
    this.db.prepare('DELETE FROM harness_identities WHERE harness_id = ?').run(harnessId)
  }
}

function finiteTime(value: number | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function parseSignals(value: string | null | undefined): ClaraThreadMailboxSignals | undefined {
  if (!value) return undefined
  const parsed = parseObject(value)
  if (
    (parsed.last !== 'user' && parsed.last !== 'assistant' && parsed.last !== 'none') ||
    typeof parsed.awaitingInput !== 'boolean' ||
    typeof parsed.lastError !== 'boolean' ||
    typeof parsed.planReply !== 'boolean'
  ) {
    return undefined
  }
  return {
    last: parsed.last,
    awaitingInput: parsed.awaitingInput,
    lastError: parsed.lastError,
    planReply: parsed.planReply,
  }
}

function parseObject(value: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value) as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}
