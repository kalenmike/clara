import { randomUUID } from 'node:crypto'
import type { ClaraSpace } from '@clara/api-contract'
import type { ClaraDatabase } from '../store/database.ts'

/** OpenCode's catch-all record for directories that are not repositories. */
export const GLOBAL_HARNESS_PROJECT = 'global'

export type HarnessProjectSnapshot = {
  id?: string
  canonical?: string
  name?: string
  vcs?: string
  icon?: ClaraSpace['icon']
  sandboxes?: string[]
}

/** The user-owned container. */
export type SpaceState = {
  id: string
  name?: string
  icon?: ClaraSpace['icon']
  startupScript?: string
  archivedAt?: number
  lastActiveAt?: number
  defaultProjectID?: string
  createdAt: number
  updatedAt: number
}

/** One directory or repository, grouped across harnesses. */
export type ProjectState = {
  id: string
  spaceID: string
  canonical: string
  name?: string
  defaultLocationID?: string
  /** The person declined to merge this copy of a repository with another. */
  keepSeparate?: boolean
  createdAt: number
  updatedAt: number
}

/** One harness binding under a project. */
export type ProjectLocationState = {
  id: string
  projectID: string
  harnessID: string
  directory: string
  canonical?: string
  label?: string
  snapshot?: HarnessProjectSnapshot
  /** Identifies the repository on any device; see `repositoryKey`. */
  repositoryKey?: string
  /** When the harness first reported that the folder is gone. */
  missingSince?: number
  createdAt: number
  updatedAt: number
  lastSeenAt?: number
}

type SpaceRow = {
  id: string
  name: string | null
  icon_json: string | null
  startup_script: string | null
  archived_at: number | null
  last_active_at: number | null
  default_project_id: string | null
  created_at: number
  updated_at: number
}

type ProjectRow = {
  id: string
  space_id: string
  canonical: string
  name: string | null
  default_location_id: string | null
  keep_separate: number
  created_at: number
  updated_at: number
}

type LocationRow = {
  id: string
  project_id: string
  harness_id: string
  directory: string
  canonical: string | null
  label: string | null
  snapshot_json: string | null
  repository_key: string | null
  missing_since: number | null
  created_at: number
  updated_at: number
  last_seen_at: number | null
}

export type LinkRow = {
  harness_id: string
  harness_project_id: string
  space_id: string
  project_id: string | null
  location_id: string | null
  last_seen_at: number
}

export type SpaceRecord = {
  space: SpaceState
  /** Adapters whose devices belong to the space. */
  deviceHarnessIDs: string[]
  projects: ProjectRecord[]
}

export type ProjectRecord = {
  project: ProjectState
  locations: ProjectLocationState[]
}

/** One hub-recorded thread whose Clara data goes away with its project. */
export type ProjectThread = {
  publicID: string
  harnessID?: string
  threadID?: string
  harnessProjectID?: string
}

export type AddProjectInput = {
  harnessID: string
  directory: string
  canonical?: string
  label?: string
  snapshot?: HarnessProjectSnapshot
  /** Attach the location to an existing project even when its path differs. */
  projectID?: string
  /** Every adapter on this device, so its harnesses share one project per folder. */
  deviceHarnessIDs?: readonly string[]
  repositoryKey?: string
  /** Create a project even when the same repository already has one. */
  separate?: boolean
}

export type MoveProjectResult =
  | {
      status: 'moved'
      /** The project that holds everything now; differs from the source when combined. */
      projectID: string
      /** The space already had this folder, so both projects became one. */
      merged: boolean
      cases: number
    }
  /** The folders or harness records belong to other projects in the space. */
  | { status: 'conflict'; projectIDs: string[] }

export type ReconcileLocationLinksInput = {
  deviceHarnessIDs?: readonly string[]
  repositoryKey?: string
  locationID: string
  harnessID: string
  harnessProjectIDs: string[]
  canonical?: string
  snapshot?: HarnessProjectSnapshot
}

export type ReconcileLocationLinksResult = {
  linked: number
  /** Harness records already owned by a different Clara project. */
  conflicts: string[]
}

const SPACE_COLUMNS = `
  id, name, icon_json, startup_script, archived_at,
  last_active_at, default_project_id, created_at, updated_at
`

const PROJECT_COLUMNS = `
  id, space_id, canonical, name, default_location_id, keep_separate, created_at, updated_at
`

const LOCATION_COLUMNS = `
  id, project_id, harness_id, directory, canonical, label, snapshot_json,
  repository_key, missing_since, created_at, updated_at, last_seen_at
`

/**
 * Clara-owned spaces, their directory projects, and each project's per-harness
 * locations. The harness owns its own project records; Clara owns the grouping.
 */
export class SpaceStore {
  private readonly db: ClaraDatabase

  constructor(db: ClaraDatabase) {
    this.db = db
  }

  list(options: { archived?: boolean } = {}): SpaceRecord[] {
    const archived = options.archived === true
    const rows = this.db
      .prepare(
        `SELECT ${SPACE_COLUMNS}
           FROM clara_spaces
          WHERE (archived_at IS NOT NULL) = ?
          ORDER BY COALESCE(last_active_at, updated_at) DESC, created_at DESC`
      )
      .all(archived ? 1 : 0) as SpaceRow[]
    return rows.map((row) => this.recordFromRow(row))
  }

  get(spaceID: string): SpaceRecord | undefined {
    const row = this.db
      .prepare(`SELECT ${SPACE_COLUMNS} FROM clara_spaces WHERE id = ?`)
      .get(spaceID) as SpaceRow | undefined
    return row ? this.recordFromRow(row) : undefined
  }

  space(spaceID: string): SpaceState | undefined {
    return this.get(spaceID)?.space
  }

  findByName(name: string): SpaceState | undefined {
    const row = this.db
      .prepare(`SELECT ${SPACE_COLUMNS} FROM clara_spaces WHERE name = ? COLLATE NOCASE`)
      .get(name.trim()) as SpaceRow | undefined
    return row ? toSpaceState(row) : undefined
  }

  create(input: { name?: string; icon?: ClaraSpace['icon']; startupScript?: string }): SpaceState {
    const id = `s_${randomUUID()}`
    const now = Date.now()
    this.db
      .prepare(
        `INSERT INTO clara_spaces
           (id, name, icon_json, startup_script, archived_at,
            last_active_at, default_project_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, NULL, ?, NULL, ?, ?)`
      )
      .run(
        id,
        input.name?.trim() || null,
        input.icon === undefined ? null : JSON.stringify(input.icon),
        input.startupScript ?? null,
        now,
        now,
        now
      )
    return this.space(id) as SpaceState
  }

  update(
    spaceID: string,
    patch: {
      name?: string
      icon?: ClaraSpace['icon']
      startupScript?: string
      defaultProjectID?: string | null
    }
  ): SpaceState | undefined {
    const record = this.get(spaceID)
    if (!record) return undefined
    const space = record.space
    this.db
      .prepare(
        `UPDATE clara_spaces
            SET name = ?, icon_json = ?, startup_script = ?,
                default_project_id = ?, updated_at = ?
          WHERE id = ?`
      )
      .run(
        patch.name === undefined ? (space.name ?? null) : patch.name.trim() || null,
        patch.icon === undefined
          ? space.icon
            ? JSON.stringify(space.icon)
            : null
          : JSON.stringify(patch.icon),
        patch.startupScript === undefined
          ? (space.startupScript ?? null)
          : patch.startupScript.trim() || null,
        patch.defaultProjectID === undefined
          ? (space.defaultProjectID ?? null)
          : patch.defaultProjectID,
        Date.now(),
        spaceID
      )
    return this.space(spaceID)
  }

  setArchived(spaceID: string, archived: boolean): SpaceState | undefined {
    const result = this.db
      .prepare(
        `UPDATE clara_spaces
            SET archived_at = ?, updated_at = ?
          WHERE id = ?`
      )
      .run(archived ? Date.now() : null, Date.now(), spaceID)
    if (result.changes === 0) return undefined
    return this.space(spaceID)
  }

  /** Remove the space, its projects, and every local reference to them. */
  delete(spaceID: string): boolean {
    const write = this.db.transaction(() => {
      this.db
        .prepare(
          `UPDATE clara_threads
              SET space_id = NULL, project_id = NULL, location_id = NULL
            WHERE space_id = ?`
        )
        .run(spaceID)
      return this.db.prepare('DELETE FROM clara_spaces WHERE id = ?').run(spaceID).changes > 0
    })
    return write()
  }

  projects(spaceID: string): ProjectRecord[] {
    const rows = this.db
      .prepare(
        `SELECT ${PROJECT_COLUMNS}
           FROM clara_projects
          WHERE space_id = ?
          ORDER BY created_at ASC`
      )
      .all(spaceID) as ProjectRow[]
    return rows.map((row) => this.recordFromProjectRow(row))
  }

  project(projectID: string): ProjectRecord | undefined {
    const row = this.db
      .prepare(`SELECT ${PROJECT_COLUMNS} FROM clara_projects WHERE id = ?`)
      .get(projectID) as ProjectRow | undefined
    return row ? this.recordFromProjectRow(row) : undefined
  }

  projectState(projectID: string): ProjectState | undefined {
    const row = this.db
      .prepare(`SELECT ${PROJECT_COLUMNS} FROM clara_projects WHERE id = ?`)
      .get(projectID) as ProjectRow | undefined
    return row ? toProjectState(row) : undefined
  }

  locations(projectID: string): ProjectLocationState[] {
    const rows = this.db
      .prepare(
        `SELECT ${LOCATION_COLUMNS}
           FROM clara_project_locations
          WHERE project_id = ?
          ORDER BY created_at ASC`
      )
      .all(projectID) as LocationRow[]
    return rows.map(toLocationState)
  }

  location(locationID: string): ProjectLocationState | undefined {
    const row = this.db
      .prepare(`SELECT ${LOCATION_COLUMNS} FROM clara_project_locations WHERE id = ?`)
      .get(locationID) as LocationRow | undefined
    return row ? toLocationState(row) : undefined
  }

  /** Every location that resolves to a directory on any harness. */
  locationsForDirectory(directory: string): ProjectLocationState[] {
    const rows = this.db
      .prepare(
        `SELECT ${LOCATION_COLUMNS}
           FROM clara_project_locations
          WHERE canonical = ? OR directory = ?
          ORDER BY created_at ASC`
      )
      .all(directory, directory) as LocationRow[]
    return rows.map(toLocationState)
  }

  findLocationByCanonical(
    harnessID: string,
    canonical: string,
    spaceID?: string
  ): ProjectLocationState | undefined {
    const row = spaceID
      ? (this.db
          .prepare(
            `SELECT ${LOCATION_COLUMNS.split(',')
              .map((column) => `l.${column.trim()}`)
              .join(', ')}
               FROM clara_project_locations l
               JOIN clara_projects p ON p.id = l.project_id
              WHERE l.harness_id = ? AND (l.canonical = ? OR l.directory = ?) AND p.space_id = ?
              ORDER BY l.created_at ASC
              LIMIT 1`
          )
          .get(harnessID, canonical, canonical, spaceID) as LocationRow | undefined)
      : (this.db
          .prepare(
            `SELECT ${LOCATION_COLUMNS}
               FROM clara_project_locations
              WHERE harness_id = ? AND (canonical = ? OR directory = ?)
              ORDER BY created_at ASC
              LIMIT 1`
          )
          .get(harnessID, canonical, canonical) as LocationRow | undefined)
    return row ? toLocationState(row) : undefined
  }

  /**
   * Add one harness binding to a space. Locations with the same canonical path
   * collapse into one project; passing `projectID` attaches a different path to
   * an existing project instead.
   */
  addProject(spaceID: string, input: AddProjectInput): ProjectLocationState {
    const directory = input.directory.trim()
    if (!directory) throw new Error('A project directory is required')
    const now = Date.now()
    const existing = this.db
      .prepare(
        `SELECT ${LOCATION_COLUMNS.split(',')
          .map((column) => `l.${column.trim()}`)
          .join(', ')}
           FROM clara_project_locations l
           JOIN clara_projects p ON p.id = l.project_id
          WHERE l.harness_id = ? AND l.directory = ? AND p.space_id = ?`
      )
      .get(input.harnessID, directory, spaceID) as LocationRow | undefined
    if (existing) {
      const current = toLocationState(existing)
      const project = this.projectState(current.projectID)
      if (!project) {
        throw new Error('That directory is linked to a project that no longer exists')
      }
      if (input.projectID && input.projectID !== current.projectID) {
        throw new Error('That directory is already linked to another Clara project')
      }
      if (input.canonical || input.label || input.snapshot) {
        this.updateLocation(current.id, {
          ...(input.canonical !== undefined ? { canonical: input.canonical } : {}),
          ...(input.label !== undefined ? { label: input.label } : {}),
          ...(input.snapshot !== undefined ? { snapshot: input.snapshot } : {}),
        })
      }
      return this.location(current.id) as ProjectLocationState
    }

    const canonical = (input.canonical ?? directory).trim() || directory
    let project = input.projectID
      ? this.projectState(input.projectID)
      : input.separate
        ? undefined
        : this.projectAtPath(spaceID, input.deviceHarnessIDs ?? [input.harnessID], canonical, {
            repositoryKey: input.repositoryKey,
          })
    if (input.projectID && (!project || project.spaceID !== spaceID)) {
      throw new Error('That project is not in this Clara space')
    }
    if (!project) {
      const projectID = `p_${randomUUID()}`
      this.db
        .prepare(
          `INSERT INTO clara_projects
             (id, space_id, canonical, name, default_location_id, keep_separate,
              created_at, updated_at)
           VALUES (?, ?, ?, NULL, NULL, ?, ?, ?)`
        )
        .run(projectID, spaceID, canonical, input.separate ? 1 : 0, now, now)
      project = this.projectState(projectID) as ProjectState
      const space = this.space(spaceID)
      if (space && !space.defaultProjectID) {
        this.db
          .prepare('UPDATE clara_spaces SET default_project_id = ?, updated_at = ? WHERE id = ?')
          .run(projectID, now, spaceID)
      }
    }

    const locationID = `l_${randomUUID()}`
    this.db
      .prepare(
        `INSERT INTO clara_project_locations
           (id, project_id, harness_id, directory, canonical, label, snapshot_json,
            repository_key, created_at, updated_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        locationID,
        project.id,
        input.harnessID,
        directory,
        input.canonical ?? null,
        input.label ?? null,
        input.snapshot ? JSON.stringify(input.snapshot) : null,
        input.repositoryKey ?? null,
        now,
        now,
        now
      )
    this.addSpaceDevice(spaceID, [input.harnessID])
    if (!project.defaultLocationID) {
      this.db
        .prepare('UPDATE clara_projects SET default_location_id = ?, updated_at = ? WHERE id = ?')
        .run(locationID, now, project.id)
    }
    return this.location(locationID) as ProjectLocationState
  }

  removeLocation(spaceID: string, projectID: string, locationID: string): boolean {
    const location = this.location(locationID)
    if (!location || location.projectID !== projectID) return false
    const project = this.projectState(projectID)
    if (!project || project.spaceID !== spaceID) return false
    const write = this.db.transaction(() => {
      this.db
        .prepare(
          'UPDATE clara_threads SET project_id = NULL, location_id = NULL WHERE location_id = ?'
        )
        .run(locationID)
      this.db.prepare('DELETE FROM clara_project_locations WHERE id = ?').run(locationID)
      const remaining = this.locations(projectID)
      if (remaining.length === 0) {
        this.deleteProjectRow(spaceID, projectID)
      } else if (project.defaultLocationID === locationID) {
        this.db
          .prepare('UPDATE clara_projects SET default_location_id = ?, updated_at = ? WHERE id = ?')
          .run(remaining[0]?.id ?? null, Date.now(), projectID)
      }
      return true
    })
    return write()
  }

  /**
   * Hub-recorded threads that belong only to this project: the ones homed in it
   * and unhomed ones from its linked harness records, live or saved. A thread
   * whose harness record another Clara project also links is shared work and is
   * left out. `global` is a catch-all record, so it never decides ownership.
   */
  projectThreads(projectID: string): ProjectThread[] {
    const select = (table: string, id: string, threadID: string) =>
      this.db
        .prepare(
          `SELECT t.${id} AS public_id, t.harness_id, t.${threadID} AS thread_id,
                  t.harness_project_id
             FROM ${table} t
            WHERE (
                    t.project_id = ?
                    OR (
                      t.project_id IS NULL
                      AND t.harness_project_id <> 'global'
                      AND EXISTS (
                        SELECT 1 FROM harness_project_links own
                         WHERE own.harness_id = t.harness_id
                           AND own.harness_project_id = t.harness_project_id
                           AND own.project_id = ?
                      )
                    )
                  )
              AND NOT EXISTS (
                    SELECT 1 FROM harness_project_links other
                     WHERE other.harness_id = t.harness_id
                       AND other.harness_project_id = t.harness_project_id
                       AND other.harness_project_id <> 'global'
                       AND other.project_id <> ?
                  )`
        )
        .all(projectID, projectID, projectID) as Array<{
        public_id: string
        harness_id: string | null
        thread_id: string | null
        harness_project_id: string | null
      }>
    const threads = new Map<string, ProjectThread>()
    for (const row of [
      ...select('history_threads', 'thread_id', 'harness_thread_id'),
      ...select('clara_threads', 'id', 'thread_id'),
    ]) {
      threads.set(row.public_id, {
        publicID: row.public_id,
        ...(row.harness_id ? { harnessID: row.harness_id } : {}),
        ...(row.thread_id ? { threadID: row.thread_id } : {}),
        ...(row.harness_project_id ? { harnessProjectID: row.harness_project_id } : {}),
      })
    }
    return [...threads.values()]
  }

  /**
   * Remove one project with its locations, links, and Cases. Threads named in
   * `deleteThreads` lose their hub record and any Case they lead; every other
   * thread is only detached, because the foreign key would otherwise drop it.
   */
  removeProject(
    spaceID: string,
    projectID: string,
    deleteThreads: readonly ProjectThread[] = []
  ): boolean {
    const project = this.projectState(projectID)
    if (!project || project.spaceID !== spaceID) return false
    const write = this.db.transaction(() => {
      for (const thread of deleteThreads) {
        if (thread.harnessID && thread.threadID) {
          this.db
            .prepare('DELETE FROM clara_cases WHERE harness_id = ? AND thread_id = ?')
            .run(thread.harnessID, thread.threadID)
        }
        this.db.prepare('DELETE FROM clara_threads WHERE id = ?').run(thread.publicID)
      }
      this.db
        .prepare(
          'UPDATE clara_threads SET project_id = NULL, location_id = NULL WHERE project_id = ?'
        )
        .run(projectID)
      this.deleteProjectRow(spaceID, projectID)
      return true
    })
    return write()
  }

  /** Drop the project row and move the space default to the next project. */
  private deleteProjectRow(spaceID: string, projectID: string): void {
    this.db.prepare('DELETE FROM clara_projects WHERE id = ?').run(projectID)
    if (this.space(spaceID)?.defaultProjectID !== projectID) return
    const next = this.projects(spaceID)[0]?.project.id ?? null
    this.db
      .prepare('UPDATE clara_spaces SET default_project_id = ?, updated_at = ? WHERE id = ?')
      .run(next, Date.now(), spaceID)
  }

  updateProject(
    projectID: string,
    patch: {
      name?: string
      defaultLocationID?: string | null
    }
  ): ProjectState | undefined {
    const current = this.projectState(projectID)
    if (!current) return undefined
    this.db
      .prepare(
        `UPDATE clara_projects
            SET name = ?, default_location_id = ?, updated_at = ?
          WHERE id = ?`
      )
      .run(
        patch.name === undefined ? (current.name ?? null) : patch.name.trim() || null,
        patch.defaultLocationID === undefined
          ? (current.defaultLocationID ?? null)
          : patch.defaultLocationID,
        Date.now(),
        projectID
      )
    return this.projectState(projectID)
  }

  updateLocation(
    locationID: string,
    patch: {
      directory?: string
      canonical?: string | null
      label?: string | null
      snapshot?: HarnessProjectSnapshot | null
      repositoryKey?: string | null
    }
  ): ProjectLocationState | undefined {
    const current = this.location(locationID)
    if (!current) return undefined
    this.db
      .prepare(
        `UPDATE clara_project_locations
            SET directory = ?, canonical = ?, label = ?, snapshot_json = ?, repository_key = ?,
                last_seen_at = ?, updated_at = ?
          WHERE id = ?`
      )
      .run(
        patch.directory?.trim() || current.directory,
        patch.canonical === undefined ? (current.canonical ?? null) : patch.canonical,
        patch.label === undefined ? (current.label ?? null) : patch.label,
        patch.snapshot === undefined
          ? current.snapshot
            ? JSON.stringify(current.snapshot)
            : null
          : patch.snapshot
            ? JSON.stringify(patch.snapshot)
            : null,
        patch.repositoryKey === undefined ? (current.repositoryKey ?? null) : patch.repositoryKey,
        Date.now(),
        Date.now(),
        locationID
      )
    return this.location(locationID)
  }

  /** Drop links owned by this location that the harness no longer reports. */
  removeLocationLinksExcept(locationID: string, keepHarnessProjectIDs: string[]): number {
    if (keepHarnessProjectIDs.length === 0) {
      return this.db
        .prepare('DELETE FROM harness_project_links WHERE location_id = ? AND retained = 0')
        .run(locationID).changes
    }
    const placeholders = keepHarnessProjectIDs.map(() => '?').join(', ')
    return this.db
      .prepare(
        `DELETE FROM harness_project_links
          WHERE location_id = ? AND retained = 0
            AND harness_project_id NOT IN (${placeholders})`
      )
      .run(locationID, ...keepHarnessProjectIDs).changes
  }

  /**
   * Apply one resolved location atomically: move it to the project that owns its
   * canonical path, remove stale links, attach every matching harness record,
   * and store the harness snapshot. A record owned by another Clara project in
   * the same space is a conflict unless both are separate copies of one
   * repository; the same record may be linked from another space.
   */
  reconcileLocationLinks(input: ReconcileLocationLinksInput): ReconcileLocationLinksResult {
    const location = this.location(input.locationID)
    const spaceID = location
      ? (this.projectState(location.projectID)?.spaceID ?? undefined)
      : undefined
    const conflicts = spaceID
      ? input.harnessProjectIDs.filter((harnessProjectID) => {
          if (!location || harnessProjectID === GLOBAL_HARNESS_PROJECT) return false
          return this.linksForHarnessProject(input.harnessID, harnessProjectID).some(
            (link) =>
              link.space_id === spaceID &&
              link.project_id !== location.projectID &&
              !this.mayShareRecord(location, link, input.repositoryKey)
          )
        })
      : []
    if (conflicts.length > 0) return { linked: 0, conflicts }

    const write = this.db.transaction(() => {
      const current = this.location(input.locationID)
      if (!current) throw new Error('That location no longer exists')
      const canonical = input.canonical?.trim()
      const projectID = this.regroupLocation(
        { ...current, ...(input.repositoryKey ? { repositoryKey: input.repositoryKey } : {}) },
        canonical,
        input.deviceHarnessIDs ?? [current.harnessID]
      )
      this.removeLocationLinksExcept(input.locationID, input.harnessProjectIDs)
      for (const harnessProjectID of input.harnessProjectIDs) {
        this.linkHarnessProject({
          harnessID: input.harnessID,
          harnessProjectID,
          spaceID: this.projectState(projectID)?.spaceID ?? '',
          projectID,
          locationID: input.locationID,
        })
      }
      this.updateLocation(input.locationID, {
        ...(canonical ? { canonical } : {}),
        ...(input.snapshot === undefined ? {} : { snapshot: input.snapshot }),
        ...(input.repositoryKey === undefined ? {} : { repositoryKey: input.repositoryKey }),
      })
    })
    write()
    return { linked: input.harnessProjectIDs.length, conflicts: [] }
  }

  /**
   * A harness can give two folders one record, such as two clones of a
   * repository. Threads are then told apart by directory, so copies may share
   * the record until the person answers the merge prompt, or for good once they
   * keep them separate.
   */
  private mayShareRecord(
    location: ProjectLocationState,
    link: LinkRow,
    repositoryKey: string | undefined
  ): boolean {
    if (this.projectState(location.projectID)?.keepSeparate) return true
    if (link.project_id && this.projectState(link.project_id)?.keepSeparate) return true
    const other = link.location_id ? this.location(link.location_id) : undefined
    return Boolean((repositoryKey ?? location.repositoryKey) && other?.repositoryKey)
  }

  /**
   * Follow a location whose path resolved differently: join the project that
   * already has this folder on the same device, or update the canonical path of
   * a project with no other location. Only a project's sole location moves, so
   * a group the person made is never pulled apart. Returns its project id.
   */
  private regroupLocation(
    location: ProjectLocationState,
    canonical: string | undefined,
    deviceHarnessIDs: readonly string[]
  ): string {
    if (!canonical) return location.projectID
    const project = this.projectState(location.projectID)
    if (!project || project.canonical === canonical) return location.projectID
    if (this.locations(project.id).length > 1) return project.id
    const match = project.keepSeparate
      ? undefined
      : this.projectAtPath(project.spaceID, deviceHarnessIDs, canonical, {
          repositoryKey: location.repositoryKey,
          exceptProjectID: project.id,
        })
    if (match) {
      this.mergeProjects(match.id, project.id)
      return match.id
    }
    this.setProjectCanonical(project.id, canonical)
    return project.id
  }

  setProjectCanonical(projectID: string, canonical: string): void {
    this.db
      .prepare('UPDATE clara_projects SET canonical = ?, updated_at = ? WHERE id = ?')
      .run(canonical, Date.now(), projectID)
  }

  /**
   * The project that already has this folder on one device. Two folders can
   * report the same canonical path, so a known repository difference, such as
   * another folder of a monorepo, rules a match out.
   */
  projectAtPath(
    spaceID: string,
    deviceHarnessIDs: readonly string[],
    path: string,
    options: { repositoryKey?: string; exceptProjectID?: string } = {}
  ): ProjectState | undefined {
    const device = new Set(deviceHarnessIDs)
    return this.projects(spaceID).find(
      ({ project, locations }) =>
        project.id !== options.exceptProjectID &&
        locations.some(
          (item) =>
            device.has(item.harnessID) &&
            (item.canonical === path || item.directory === path) &&
            !(
              item.repositoryKey &&
              options.repositoryKey &&
              item.repositoryKey !== options.repositoryKey
            )
        )
    )?.project
  }

  /** Projects holding another copy of a repository that a new copy may join. */
  projectsForRepository(spaceID: string, repositoryKey: string): ProjectRecord[] {
    return this.projects(spaceID).filter(
      ({ project, locations }) =>
        !project.keepSeparate && locations.some((item) => item.repositoryKey === repositoryKey)
    )
  }

  /**
   * Move everything one project owns into another, then drop it. Every table
   * that names a project must move first: Cases cascade with the project row.
   */
  mergeProjects(targetID: string, sourceID: string): void {
    const write = this.db.transaction(() => {
      const target = this.projectState(targetID)
      const source = this.projectState(sourceID)
      if (!target || !source || targetID === sourceID || target.spaceID !== source.spaceID) {
        throw new Error('Those projects cannot be merged')
      }
      this.absorbProject(target, source)
      this.db
        .prepare('UPDATE clara_spaces SET default_project_id = ? WHERE default_project_id = ?')
        .run(targetID, sourceID)
    })
    write()
  }

  /**
   * Move a project with its locations, threads, retained history, and Cases to
   * another space. A project there that already holds one of its folders on the
   * same device absorbs it; another clone of the repository does not, because
   * only the person can answer that merge prompt.
   */
  moveProject(
    projectID: string,
    targetSpaceID: string,
    deviceHarnessIDs: (harnessID: string) => readonly string[]
  ): MoveProjectResult {
    const write = this.db.transaction((): MoveProjectResult => {
      const source = this.projectState(projectID)
      const targetSpace = this.space(targetSpaceID)
      if (!source || !targetSpace || source.spaceID === targetSpaceID) {
        throw new Error('That project cannot be moved to that space')
      }
      const locations = this.locations(projectID)
      const matches = new Set<string>()
      for (const location of locations) {
        const match = this.projectWithFolder(targetSpaceID, location, deviceHarnessIDs)
        if (match) matches.add(match)
      }
      if (matches.size > 1) return { status: 'conflict', projectIDs: [...matches] }
      const [matchID] = matches
      const owners = this.recordOwnersInSpace(projectID, targetSpaceID, matchID)
      if (owners.length > 0) return { status: 'conflict', projectIDs: owners }

      const { cases } = this.db
        .prepare('SELECT COUNT(*) AS cases FROM clara_cases WHERE project_id = ?')
        .get(projectID) as { cases: number }
      for (const table of [
        'harness_project_links',
        'clara_threads',
        'history_threads',
        'clara_cases',
      ]) {
        this.db
          .prepare(`UPDATE ${table} SET space_id = ? WHERE project_id = ?`)
          .run(targetSpaceID, projectID)
      }
      const now = Date.now()
      this.db
        .prepare('UPDATE clara_projects SET space_id = ?, updated_at = ? WHERE id = ?')
        .run(targetSpaceID, now, projectID)
      const match = matchID ? this.projectState(matchID) : undefined
      if (match) this.absorbProject(match, source)
      const movedID = match?.id ?? projectID

      this.addSpaceDevice(
        targetSpaceID,
        locations.map((item) => item.harnessID)
      )
      if (!targetSpace.defaultProjectID) this.setDefaultProject(targetSpaceID, movedID)
      if (this.space(source.spaceID)?.defaultProjectID === projectID) {
        this.setDefaultProject(source.spaceID, this.projects(source.spaceID)[0]?.project.id ?? null)
      }
      return { status: 'moved', projectID: movedID, merged: Boolean(match), cases }
    })
    return write()
  }

  /** The project in a space that already holds this location's folder. */
  private projectWithFolder(
    spaceID: string,
    location: ProjectLocationState,
    deviceHarnessIDs: (harnessID: string) => readonly string[]
  ): string | undefined {
    // One harness opens a directory once per space, whatever its repository.
    const exact = this.projects(spaceID).find(({ locations }) =>
      locations.some(
        (item) => item.harnessID === location.harnessID && item.directory === location.directory
      )
    )
    if (exact) return exact.project.id
    const device = deviceHarnessIDs(location.harnessID)
    const options = location.repositoryKey ? { repositoryKey: location.repositoryKey } : {}
    return (
      this.projectAtPath(spaceID, device, location.directory, options) ??
      (location.canonical
        ? this.projectAtPath(spaceID, device, location.canonical, options)
        : undefined)
    )?.id
  }

  /** Other projects in a space that own this project's harness records. */
  private recordOwnersInSpace(
    projectID: string,
    spaceID: string,
    exceptProjectID: string | undefined
  ): string[] {
    const owners = new Set<string>()
    for (const own of this.linksForProject(projectID)) {
      if (own.harness_project_id === GLOBAL_HARNESS_PROJECT || !own.location_id) continue
      const location = this.location(own.location_id)
      if (!location) continue
      for (const link of this.linksForHarnessProject(own.harness_id, own.harness_project_id)) {
        if (link.space_id !== spaceID || !link.project_id) continue
        if (link.project_id === exceptProjectID) continue
        if (!this.mayShareRecord(location, link, undefined)) owners.add(link.project_id)
      }
    }
    return [...owners]
  }

  private setDefaultProject(spaceID: string, projectID: string | null): void {
    this.db
      .prepare('UPDATE clara_spaces SET default_project_id = ?, updated_at = ? WHERE id = ?')
      .run(projectID, Date.now(), spaceID)
  }

  /**
   * Point everything the source owns at the target, then drop the source row.
   * Runs inside the caller's transaction; both projects are in one space.
   */
  private absorbProject(target: ProjectState, source: ProjectState): void {
    let defaultLocationID = source.defaultLocationID ?? null
    const kept = this.locations(target.id)
    for (const location of this.locations(source.id)) {
      const same = kept.find(
        (item) => item.harnessID === location.harnessID && item.directory === location.directory
      )
      if (!same) continue
      // A project holds a folder once per harness, so the target's location wins.
      for (const table of ['clara_threads', 'history_threads']) {
        this.db
          .prepare(`UPDATE ${table} SET location_id = ? WHERE location_id = ?`)
          .run(same.id, location.id)
      }
      this.db
        .prepare('UPDATE OR IGNORE harness_project_links SET location_id = ? WHERE location_id = ?')
        .run(same.id, location.id)
      // Links the target already had stay behind and cascade with the location.
      this.db.prepare('DELETE FROM clara_project_locations WHERE id = ?').run(location.id)
      if (defaultLocationID === location.id) defaultLocationID = same.id
    }
    for (const table of [
      'clara_project_locations',
      'harness_project_links',
      'clara_threads',
      'history_threads',
      'clara_cases',
    ]) {
      this.db
        .prepare(`UPDATE ${table} SET project_id = ? WHERE project_id = ?`)
        .run(target.id, source.id)
    }
    this.db
      .prepare(
        `UPDATE clara_projects
            SET name = COALESCE(name, ?), default_location_id = COALESCE(default_location_id, ?),
                updated_at = ?
          WHERE id = ?`
      )
      .run(source.name ?? null, defaultLocationID, Date.now(), target.id)
    this.db.prepare('DELETE FROM clara_projects WHERE id = ?').run(source.id)
  }

  setKeepSeparate(projectID: string, keepSeparate: boolean): void {
    this.db
      .prepare('UPDATE clara_projects SET keep_separate = ?, updated_at = ? WHERE id = ?')
      .run(keepSeparate ? 1 : 0, Date.now(), projectID)
  }

  /** Adapters whose devices the person added to a space. */
  spaceDeviceHarnessIDs(spaceID: string): string[] {
    const rows = this.db
      .prepare(
        `SELECT harness_id FROM clara_space_devices
          WHERE space_id = ? ORDER BY added_at ASC, harness_id ASC`
      )
      .all(spaceID) as Array<{ harness_id: string }>
    return rows.map((row) => row.harness_id)
  }

  addSpaceDevice(spaceID: string, harnessIDs: readonly string[]): void {
    const insert = this.db.prepare(
      `INSERT OR IGNORE INTO clara_space_devices (space_id, harness_id, added_at)
       VALUES (?, ?, ?)`
    )
    const now = Date.now()
    for (const harnessID of harnessIDs) insert.run(spaceID, harnessID, now)
  }

  /** Take a device out of a space, with every location it holds there. */
  removeSpaceDevice(spaceID: string, harnessIDs: readonly string[]): void {
    const write = this.db.transaction(() => {
      for (const { project } of this.projects(spaceID)) {
        this.removeDeviceLocations(spaceID, project.id, harnessIDs)
      }
      const remove = this.db.prepare(
        'DELETE FROM clara_space_devices WHERE space_id = ? AND harness_id = ?'
      )
      for (const harnessID of harnessIDs) remove.run(spaceID, harnessID)
    })
    write()
  }

  /** Remove one project's locations on a device; the last one removes the project. */
  removeDeviceLocations(spaceID: string, projectID: string, harnessIDs: readonly string[]): number {
    const device = new Set(harnessIDs)
    const removed = this.locations(projectID).filter((item) => device.has(item.harnessID))
    for (const location of removed) this.removeLocation(spaceID, projectID, location.id)
    return removed.length
  }

  /** Keep the current links after a relink, so earlier threads stay listed. */
  retainLocationLinks(locationID: string): void {
    this.db
      .prepare(
        `UPDATE harness_project_links SET retained = 1
          WHERE location_id = ? AND harness_project_id <> '${GLOBAL_HARNESS_PROJECT}'`
      )
      .run(locationID)
  }

  setLocationMissing(locationID: string, missing: boolean): void {
    this.db
      .prepare(
        `UPDATE clara_project_locations
            SET missing_since = ${missing ? 'COALESCE(missing_since, ?)' : '?'}
          WHERE id = ?`
      )
      .run(missing ? Date.now() : null, locationID)
  }

  /** Attach a harness record unless another Clara project in the space owns it. */
  claimHarnessProject(input: {
    harnessID: string
    harnessProjectID: string
    spaceID: string
    projectID: string
    locationID: string
    lastSeenAt?: number
  }): boolean {
    const existing = this.linkForHarnessProject(
      input.harnessID,
      input.harnessProjectID,
      input.spaceID
    )
    if (existing) return existing.project_id === input.projectID
    this.linkHarnessProject(input)
    return true
  }

  /**
   * Low-level upsert that can reassign a harness record inside its location.
   * Prefer claimHarnessProject or reconcileLocationLinks so threads never move
   * between Clara projects by accident.
   */
  linkHarnessProject(input: {
    harnessID: string
    harnessProjectID: string
    spaceID: string
    projectID: string
    locationID: string
    lastSeenAt?: number
  }): void {
    this.db
      .prepare(
        `INSERT INTO harness_project_links
           (harness_id, harness_project_id, space_id, project_id, location_id, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(harness_id, harness_project_id, location_id) DO UPDATE SET
           space_id = excluded.space_id,
           project_id = excluded.project_id,
           last_seen_at = excluded.last_seen_at`
      )
      .run(
        input.harnessID,
        input.harnessProjectID,
        input.spaceID,
        input.projectID,
        input.locationID,
        input.lastSeenAt ?? Date.now()
      )
  }

  harnessProjectIds(harnessID: string, projectID: string): string[] {
    const rows = this.db
      .prepare(
        `SELECT harness_project_id
           FROM harness_project_links
          WHERE harness_id = ? AND project_id = ?
          ORDER BY harness_project_id`
      )
      .all(harnessID, projectID) as Array<{ harness_project_id: string }>
    return rows.map((row) => row.harness_project_id)
  }

  linksForSpace(spaceID: string): LinkRow[] {
    return this.db
      .prepare(
        `SELECT harness_id, harness_project_id, space_id, project_id, location_id, last_seen_at
           FROM harness_project_links
          WHERE space_id = ?
          ORDER BY harness_id, harness_project_id`
      )
      .all(spaceID) as LinkRow[]
  }

  linksForProject(projectID: string): LinkRow[] {
    return this.db
      .prepare(
        `SELECT harness_id, harness_project_id, space_id, project_id, location_id, last_seen_at
           FROM harness_project_links
          WHERE project_id = ?
          ORDER BY harness_id, harness_project_id`
      )
      .all(projectID) as LinkRow[]
  }

  linksForLocation(locationID: string): LinkRow[] {
    return this.db
      .prepare(
        `SELECT harness_id, harness_project_id, space_id, project_id, location_id, last_seen_at
           FROM harness_project_links
          WHERE location_id = ?
          ORDER BY harness_id, harness_project_id`
      )
      .all(locationID) as LinkRow[]
  }

  linksForHarnessProject(harnessID: string, harnessProjectID: string): LinkRow[] {
    return this.db
      .prepare(
        `SELECT harness_id, harness_project_id, space_id, project_id, location_id, last_seen_at
           FROM harness_project_links
          WHERE harness_id = ? AND harness_project_id = ?
          ORDER BY last_seen_at ASC, space_id ASC`
      )
      .all(harnessID, harnessProjectID) as LinkRow[]
  }

  linkForHarnessProject(
    harnessID: string,
    harnessProjectID: string,
    spaceID?: string
  ): LinkRow | undefined {
    const row = spaceID
      ? (this.db
          .prepare(
            `SELECT harness_id, harness_project_id, space_id, project_id, location_id, last_seen_at
               FROM harness_project_links
              WHERE harness_id = ? AND harness_project_id = ? AND space_id = ?
              ORDER BY last_seen_at ASC
              LIMIT 1`
          )
          .get(harnessID, harnessProjectID, spaceID) as LinkRow | undefined)
      : (this.db
          .prepare(
            `SELECT harness_id, harness_project_id, space_id, project_id, location_id, last_seen_at
               FROM harness_project_links
              WHERE harness_id = ? AND harness_project_id = ?
              ORDER BY last_seen_at ASC, space_id ASC
              LIMIT 1`
          )
          .get(harnessID, harnessProjectID) as LinkRow | undefined)
    return row
  }

  projectForHarnessProject(
    harnessID: string,
    harnessProjectID: string,
    spaceID?: string
  ): ProjectState | undefined {
    const row = this.db
      .prepare(
        `SELECT ${PROJECT_COLUMNS.split(',')
          .map((column) => `p.${column.trim()}`)
          .join(', ')}
           FROM harness_project_links l
           JOIN clara_projects p ON p.id = l.project_id
          WHERE l.harness_id = ? AND l.harness_project_id = ?
            ${spaceID ? 'AND l.space_id = ?' : ''}
          ORDER BY p.created_at ASC, p.id ASC
          LIMIT 1`
      )
      .get(
        ...(spaceID ? [harnessID, harnessProjectID, spaceID] : [harnessID, harnessProjectID])
      ) as ProjectRow | undefined
    return row ? toProjectState(row) : undefined
  }

  spaceForHarnessProject(
    harnessID: string,
    harnessProjectID: string,
    spaceID?: string
  ): SpaceState | undefined {
    const row = this.db
      .prepare(
        `SELECT ${SPACE_COLUMNS.split(',')
          .map((column) => `s.${column.trim()}`)
          .join(', ')}
           FROM harness_project_links l
           JOIN clara_spaces s ON s.id = l.space_id
          WHERE l.harness_id = ? AND l.harness_project_id = ?
            ${spaceID ? 'AND l.space_id = ?' : ''}
          ORDER BY s.created_at ASC, s.id ASC
          LIMIT 1`
      )
      .get(
        ...(spaceID ? [harnessID, harnessProjectID, spaceID] : [harnessID, harnessProjectID])
      ) as SpaceRow | undefined
    return row ? toSpaceState(row) : undefined
  }

  /**
   * The location a harness record belongs to. Copies of one repository can
   * share a record, so the folder that contains `directory` wins, then the
   * oldest link.
   */
  locationForHarnessProject(
    harnessID: string,
    harnessProjectID: string,
    spaceID?: string,
    directory?: string
  ): ProjectLocationState | undefined {
    const rows = this.db
      .prepare(
        `SELECT ${LOCATION_COLUMNS.split(',')
          .map((column) => `loc.${column.trim()}`)
          .join(', ')}
           FROM harness_project_links l
           JOIN clara_project_locations loc ON loc.id = l.location_id
          WHERE l.harness_id = ? AND l.harness_project_id = ?
            ${spaceID ? 'AND l.space_id = ?' : ''}
          ORDER BY loc.created_at ASC, loc.id ASC`
      )
      .all(
        ...(spaceID ? [harnessID, harnessProjectID, spaceID] : [harnessID, harnessProjectID])
      ) as LocationRow[]
    const locations = rows.map(toLocationState)
    if (!directory || locations.length < 2) return locations[0]
    let best = locations[0]
    let bestLength = 0
    for (const location of locations) {
      // The registered folder decides; a canonical path can name a shared root.
      const path = location.directory.replace(/[\\/]+$/, '')
      const contains =
        directory === path || directory.startsWith(`${path}/`) || directory.startsWith(`${path}\\`)
      if (contains && path.length > bestLength) {
        best = location
        bestLength = path.length
      }
    }
    return best
  }

  /**
   * Attach an unlinked harness record to every location with the same directory,
   * once per space. Returns the location in the requested space, or the oldest
   * match when no space is named.
   */
  linkMatchingLocation(
    harnessID: string,
    harnessProjectID: string,
    canonical: string,
    spaceID?: string
  ): ProjectLocationState | undefined {
    const rows = this.db
      .prepare(
        `SELECT ${LOCATION_COLUMNS}
           FROM clara_project_locations
          WHERE harness_id = ? AND (canonical = ? OR directory = ?)
          ORDER BY created_at ASC, id ASC`
      )
      .all(harnessID, canonical, canonical) as LocationRow[]

    let preferred: ProjectLocationState | undefined
    for (const row of rows) {
      const location = toLocationState(row)
      const project = this.projectState(location.projectID)
      if (!project) continue
      if (spaceID && project.spaceID !== spaceID) continue
      const claimed = this.claimHarnessProject({
        harnessID,
        harnessProjectID,
        spaceID: project.spaceID,
        projectID: location.projectID,
        locationID: location.id,
      })
      if (!claimed) continue
      if (spaceID) return location
      preferred = preferred ?? location
    }
    return preferred
  }

  touchSpaceActivity(spaceID: string, at: number): void {
    if (!Number.isFinite(at)) return
    this.db
      .prepare(
        `UPDATE clara_spaces
            SET last_active_at = MAX(COALESCE(last_active_at, 0), ?)
          WHERE id = ?`
      )
      .run(at, spaceID)
  }

  /** The Clara home already stored for a thread, when it has one. */
  threadLocation(
    harnessID: string,
    threadID: string
  ): { spaceID?: string; projectID?: string; locationID?: string } | undefined {
    const row = this.db
      .prepare(
        `SELECT space_id, project_id, location_id
           FROM clara_threads
          WHERE harness_id = ? AND thread_id = ?`
      )
      .get(harnessID, threadID) as
      { space_id: string | null; project_id: string | null; location_id: string | null } | undefined
    if (!row) return undefined
    return {
      ...(row.space_id ? { spaceID: row.space_id } : {}),
      ...(row.project_id ? { projectID: row.project_id } : {}),
      ...(row.location_id ? { locationID: row.location_id } : {}),
    }
  }

  /**
   * Re-home a thread to another Location in its current Project on the same
   * harness when the moved directory matches that Location's directory or
   * stored canonical path. Project, Space, and unmatched homes stay unchanged.
   */
  updateThreadLocationForDirectory(
    harnessID: string,
    threadID: string,
    directory: string
  ): ProjectLocationState | undefined {
    const home = this.threadLocation(harnessID, threadID)
    if (!home?.projectID) return undefined
    const locations = this.locations(home.projectID).filter(
      (location) => location.harnessID === harnessID
    )
    const match =
      locations.find((location) => location.directory === directory) ??
      locations.find((location) => location.canonical === directory)
    if (!match) return undefined
    if (home.locationID !== match.id) {
      this.db
        .prepare(
          `UPDATE clara_threads
              SET location_id = ?
            WHERE harness_id = ? AND thread_id = ? AND project_id = ?`
        )
        .run(match.id, harnessID, threadID, home.projectID)
    }
    return match
  }

  /** Forget Clara-side archive markers so harness state becomes authoritative again. */
  clearThreadArchive(spaceID: string): void {
    this.db.prepare('UPDATE clara_threads SET archived_at = NULL WHERE space_id = ?').run(spaceID)
  }

  private recordFromRow(row: SpaceRow): SpaceRecord {
    const space = toSpaceState(row)
    return {
      space,
      deviceHarnessIDs: this.spaceDeviceHarnessIDs(space.id),
      projects: this.projects(space.id),
    }
  }

  private recordFromProjectRow(row: ProjectRow): ProjectRecord {
    const project = toProjectState(row)
    return { project, locations: this.locations(project.id) }
  }
}

function toSpaceState(row: SpaceRow): SpaceState {
  return {
    id: row.id,
    ...(row.name ? { name: row.name } : {}),
    ...(row.icon_json ? { icon: parseObject(row.icon_json) as ClaraSpace['icon'] } : {}),
    ...(row.startup_script ? { startupScript: row.startup_script } : {}),
    ...(row.archived_at !== null ? { archivedAt: row.archived_at } : {}),
    ...(row.last_active_at !== null ? { lastActiveAt: row.last_active_at } : {}),
    ...(row.default_project_id ? { defaultProjectID: row.default_project_id } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function toProjectState(row: ProjectRow | ProjectState): ProjectState {
  if ('spaceID' in row) return row
  return {
    id: row.id,
    spaceID: row.space_id,
    canonical: row.canonical,
    ...(row.name ? { name: row.name } : {}),
    ...(row.default_location_id ? { defaultLocationID: row.default_location_id } : {}),
    ...(row.keep_separate ? { keepSeparate: true } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function toLocationState(row: LocationRow): ProjectLocationState {
  return {
    id: row.id,
    projectID: row.project_id,
    harnessID: row.harness_id,
    directory: row.directory,
    ...(row.canonical ? { canonical: row.canonical } : {}),
    ...(row.label ? { label: row.label } : {}),
    ...(row.snapshot_json
      ? { snapshot: parseObject(row.snapshot_json) as HarnessProjectSnapshot }
      : {}),
    ...(row.repository_key ? { repositoryKey: row.repository_key } : {}),
    ...(row.missing_since !== null ? { missingSince: row.missing_since } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.last_seen_at !== null ? { lastSeenAt: row.last_seen_at } : {}),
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
