import type { ClaraSession } from '@clara/api-contract'
import type { ClaraDatabase } from '../store/database.ts'
import type { SpaceStore } from '../spaces/store.ts'

export type ClaraSessionState = {
  titleOverride?: string
  archivedAt?: number
  snoozedAt?: number
  viewedAt?: number
  unreadAt?: number
  metadata: NonNullable<ClaraSession['metadata']>
}

type SessionRow = {
  title_override: string | null
  archived_at: number | null
  snoozed_at: number | null
  viewed_at: number | null
  unread_at: number | null
  metadata_json: string
}

/**
 * Clara-owned session metadata. Spaces, projects, and locations live in
 * SpaceStore; this store only remembers per-session overrides such as snooze,
 * archive, and title.
 */
export class HarnessMetadataStore {
  private readonly db: ClaraDatabase
  private readonly spaces: SpaceStore

  constructor(db: ClaraDatabase, spaces: SpaceStore) {
    this.db = db
    this.spaces = spaces
  }

  /**
   * Resolve the paired harness that owns a session. Session IDs are expected to
   * be globally unique; if an old database has the same ID on more than one
   * harness, the most recently seen row wins.
   */
  harnessIdForSession(sessionId: string): string | undefined {
    const row = this.db
      .prepare(
        `SELECT harness_id
           FROM clara_sessions
          WHERE session_id = ?
          ORDER BY last_seen_at DESC, harness_id ASC
          LIMIT 1`
      )
      .get(sessionId) as { harness_id: string } | undefined
    return row?.harness_id
  }

  session(harnessId: string, sessionId: string): ClaraSessionState {
    const row = this.db
      .prepare(
        `SELECT title_override, archived_at, snoozed_at, viewed_at, unread_at, metadata_json
           FROM clara_sessions WHERE harness_id = ? AND session_id = ?`
      )
      .get(harnessId, sessionId) as SessionRow | undefined
    if (!row) return { metadata: {} }
    return {
      ...(row.title_override ? { titleOverride: row.title_override } : {}),
      ...(row.archived_at !== null ? { archivedAt: row.archived_at } : {}),
      ...(row.snoozed_at !== null ? { snoozedAt: row.snoozed_at } : {}),
      ...(row.viewed_at !== null ? { viewedAt: row.viewed_at } : {}),
      ...(row.unread_at !== null ? { unreadAt: row.unread_at } : {}),
      metadata: parseObject(row.metadata_json) as NonNullable<ClaraSession['metadata']>,
    }
  }

  ensureSession(
    harnessId: string,
    sessionId: string,
    spaceId?: string,
    projectId?: string,
    locationId?: string
  ): void {
    const now = Date.now()
    this.db
      .prepare(
        `INSERT INTO clara_sessions
           (harness_id, session_id, space_id, project_id, location_id, first_seen_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(harness_id, session_id) DO UPDATE SET
           space_id = COALESCE(clara_sessions.space_id, excluded.space_id),
           project_id = COALESCE(clara_sessions.project_id, excluded.project_id),
           location_id = COALESCE(clara_sessions.location_id, excluded.location_id),
           last_seen_at = excluded.last_seen_at`
      )
      .run(harnessId, sessionId, spaceId ?? null, projectId ?? null, locationId ?? null, now, now)
  }

  overlaySession(harnessId: string, session: ClaraSession): ClaraSession {
    const state = this.session(harnessId, session.id)
    // The harness and the hub both track the newest viewed idle watermark.
    // Keep whichever is newer so a lagging clock never resurrects unread.
    const viewed = Math.max(session.time.viewed ?? 0, state.viewedAt ?? 0)
    const canonical = session.location?.directory
    const harnessProjectID = session.harnessProjectID
    let project =
      harnessProjectID && harnessProjectID !== 'global'
        ? this.spaces.projectForHarnessProject(harnessId, harnessProjectID)
        : undefined
    let location =
      harnessProjectID && harnessProjectID !== 'global'
        ? this.spaces.locationForHarnessProject(harnessId, harnessProjectID)
        : undefined
    if (!project && canonical && harnessProjectID && harnessProjectID !== 'global') {
      location = this.spaces.linkMatchingLocation(harnessId, harnessProjectID, canonical)
      project = location
        ? this.spaces.projectForHarnessProject(harnessId, harnessProjectID)
        : undefined
    }
    if (project) {
      this.spaces.touchProjectActivity(project.id, session.time.updated)
      this.spaces.touchSpaceActivity(project.spaceID, session.time.updated)
    }
    this.ensureSession(harnessId, session.id, project?.spaceID, project?.id, location?.id)
    const metadata: NonNullable<ClaraSession['metadata']> = {
      ...(session.metadata ?? {}),
      ...state.metadata,
    }
    if (state.snoozedAt !== undefined) metadata.snoozed = true
    else delete metadata.snoozed
    const time = {
      ...session.time,
      ...(state.archivedAt !== undefined ? { archived: state.archivedAt } : {}),
      ...(viewed > 0 ? { viewed } : {}),
      ...(state.unreadAt !== undefined ? { unread: state.unreadAt } : {}),
    }
    return {
      ...session,
      harnessID: harnessId,
      ...(project ? { spaceID: project.spaceID, projectID: project.id } : {}),
      ...(state.titleOverride ? { title: state.titleOverride } : {}),
      time,
      metadata,
    }
  }

  setSnoozed(harnessId: string, sessionId: string, snoozed: boolean): void {
    this.db
      .prepare(
        `INSERT INTO clara_sessions
           (harness_id, session_id, snoozed_at, first_seen_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(harness_id, session_id) DO UPDATE SET snoozed_at = excluded.snoozed_at`
      )
      .run(harnessId, sessionId, snoozed ? Date.now() : null, Date.now(), Date.now())
  }

  setArchived(harnessId: string, sessionId: string, archived: boolean): void {
    this.db
      .prepare(
        `INSERT INTO clara_sessions
           (harness_id, session_id, archived_at, first_seen_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(harness_id, session_id) DO UPDATE SET archived_at = excluded.archived_at`
      )
      .run(harnessId, sessionId, archived ? Date.now() : null, Date.now(), Date.now())
  }

  /**
   * Advance the viewed watermark. The caller passes the idle transition the
   * viewer observed, so a stale or duplicate report never marks a newer turn
   * read, and a clock mismatch between the hub and the adapter cannot leave a
   * session unread forever.
   */
  setViewed(harnessId: string, sessionId: string, idle?: number): void {
    const viewedAt = idle ?? Date.now()
    this.db
      .prepare(
        `INSERT INTO clara_sessions
           (harness_id, session_id, viewed_at, first_seen_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(harness_id, session_id) DO UPDATE SET
           viewed_at = MAX(COALESCE(clara_sessions.viewed_at, 0), excluded.viewed_at),
           unread_at = NULL`
      )
      .run(harnessId, sessionId, viewedAt, Date.now(), Date.now())
  }

  /** Mark a session unread until the person opens it again. */
  setUnread(harnessId: string, sessionId: string, unread: boolean): void {
    this.db
      .prepare(
        `INSERT INTO clara_sessions
           (harness_id, session_id, unread_at, first_seen_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(harness_id, session_id) DO UPDATE SET unread_at = excluded.unread_at`
      )
      .run(harnessId, sessionId, unread ? Date.now() : null, Date.now(), Date.now())
  }

  setTitle(harnessId: string, sessionId: string, title: string | undefined): void {
    this.db
      .prepare(
        `INSERT INTO clara_sessions
           (harness_id, session_id, title_override, first_seen_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(harness_id, session_id) DO UPDATE SET title_override = excluded.title_override`
      )
      .run(harnessId, sessionId, title ?? null, Date.now(), Date.now())
  }

  forget(harnessId: string): void {
    this.db.prepare('DELETE FROM harness_identities WHERE harness_id = ?').run(harnessId)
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
