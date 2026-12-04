import { describe, expect, it } from 'vitest'
import { parseClaraLocation, parseClaraSessions } from '../src/api/dto.ts'
import {
  normalizeHarnessLocation,
  normalizeHarnessSession,
  normalizeHarnessSessionsResponse,
} from '../src/harness/payload-compat.ts'

type PayloadRecord = Record<string, unknown>

function oldLocation(): PayloadRecord {
  return {
    directory: '/workspace/repo',
    project: { id: 'hp_old', directory: '/workspace/repo', canonical: '/workspace/repo' },
  }
}

function oldSession(): PayloadRecord {
  return {
    id: 'ses_old',
    projectID: 'hp_old',
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 2 },
    title: 'Legacy session',
    location: { directory: '/workspace/repo', workspaceID: 'ws_old' },
  }
}

describe('normalizeHarnessLocation', () => {
  it('copies a legacy project record to harnessProject', () => {
    const value = oldLocation()
    const normalized = normalizeHarnessLocation(value) as PayloadRecord

    expect(normalized.harnessProject).toEqual(value.project)
    expect(normalized.directory).toBe('/workspace/repo')
  })

  it('keeps the new harnessProject when both shapes are present', () => {
    const value = oldLocation()
    const harnessProject = { id: 'hp_new', directory: '/new', canonical: '/new' }
    const normalized = normalizeHarnessLocation({
      ...value,
      harnessProject,
    }) as PayloadRecord

    expect(normalized.harnessProject).toEqual(harnessProject)
  })

  it('leaves non-record values and records without a project alone', () => {
    expect(normalizeHarnessLocation(null)).toBeNull()
    const value = { directory: '/workspace/repo' }
    expect(normalizeHarnessLocation(value)).toBe(value)
  })

  it('does not mutate its input', () => {
    const value = oldLocation()
    const before = structuredClone(value)

    normalizeHarnessLocation(value)

    expect(value).toEqual(before)
    expect(value).not.toHaveProperty('harnessProject')
  })
})

describe('normalizeHarnessSession', () => {
  it('renames projectID and removes workspaceID from the location', () => {
    const normalized = normalizeHarnessSession(oldSession()) as PayloadRecord

    expect(normalized.harnessProjectID).toBe('hp_old')
    expect(normalized).not.toHaveProperty('projectID')
    expect(normalized.location).toEqual({ directory: '/workspace/repo' })
    expect(normalized.title).toBe('Legacy session')
  })

  it('keeps harnessProjectID and drops projectID when both are present', () => {
    const normalized = normalizeHarnessSession({
      ...oldSession(),
      harnessProjectID: 'hp_new',
      projectID: 'hp_old',
    }) as PayloadRecord

    expect(normalized.harnessProjectID).toBe('hp_new')
    expect(normalized).not.toHaveProperty('projectID')
  })

  it('preserves unknown fields', () => {
    const normalized = normalizeHarnessSession({
      ...oldSession(),
      custom: { nested: true },
    }) as PayloadRecord

    expect(normalized.custom).toEqual({ nested: true })
  })

  it('does not mutate its input', () => {
    const value = oldSession()
    const before = structuredClone(value)

    normalizeHarnessSession(value)

    expect(value).toEqual(before)
    expect(value).toHaveProperty('projectID', 'hp_old')
    expect(value.location).toEqual({ directory: '/workspace/repo', workspaceID: 'ws_old' })
  })
})

describe('normalizeHarnessSessionsResponse', () => {
  it('maps the data array and keeps the envelope', () => {
    const value = {
      data: [oldSession()],
      cursor: { previous: null, next: 'cursor-2' },
      harnesses: [{ harnessID: 'harness-a', ok: true }],
      extra: 'kept',
    }

    const normalized = normalizeHarnessSessionsResponse(value) as {
      data: PayloadRecord[]
      cursor: unknown
      harnesses: unknown
      extra: unknown
    }

    expect(normalized.data).toHaveLength(1)
    expect(normalized.data[0]?.harnessProjectID).toBe('hp_old')
    expect(normalized.data[0]).not.toHaveProperty('projectID')
    expect(normalized.cursor).toEqual(value.cursor)
    expect(normalized.harnesses).toEqual(value.harnesses)
    expect(normalized.extra).toBe('kept')
  })

  it('leaves a non-envelope value alone', () => {
    const value = { data: 'not-an-array' }
    expect(normalizeHarnessSessionsResponse(value)).toBe(value)
  })
})

describe('strict DTO parsers accept protocol 1 payloads', () => {
  it('parses a legacy session list', () => {
    const parsed = parseClaraSessions({
      data: [oldSession()],
      cursor: { previous: null, next: null },
    })

    expect(parsed.data).toHaveLength(1)
    expect(parsed.data[0]?.harnessProjectID).toBe('hp_old')
    expect(parsed.data[0]).not.toHaveProperty('projectID')
    expect(parsed.data[0]?.location).toEqual({ directory: '/workspace/repo' })
  })

  it('parses a legacy location', () => {
    const parsed = parseClaraLocation(oldLocation())

    expect(parsed.directory).toBe('/workspace/repo')
    expect(parsed.harnessProject).toEqual({
      id: 'hp_old',
      directory: '/workspace/repo',
      canonical: '/workspace/repo',
    })
  })
})
