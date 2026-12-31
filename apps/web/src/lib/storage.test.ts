import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createThreadFilterCondition,
  createThreadFilterGroup,
  emptyThreadFilter,
} from '../features/threads/thread-filter'
import {
  clampComposerHeight,
  composerHeightMax,
  composerHeightMin,
  COMPOSER_HEIGHT_MAX,
  COMPOSER_HEIGHT_MIN,
  COMPOSER_HEIGHT_MIN_COMPACT,
  GROUP_THREADS_BY_PROJECT_KEY,
  migrateThreadIdKeys,
  nextComposerHeightOnToggle,
  normalizeActiveSpaceIDs,
  readGroupThreadsByProject,
  readProjectFilter,
  readSidebarSections,
  readSidePanelAccordions,
  readSidePanelTab,
  readThreadFilter,
  saveGroupThreadsByProject,
  saveProjectFilter,
  saveSidePanelAccordions,
  saveSidePanelTab,
  saveThreadFilter,
  THREAD_ID_VERSION,
  THREAD_ID_VERSION_KEY,
} from './storage'

const DESKTOP_WIDTH = 1200
const COMPACT_WIDTH = 500

describe('active space normalization', () => {
  it('drops empty and repeated IDs', () => {
    expect(normalizeActiveSpaceIDs(['a', '', 'a', 'b', 3, null])).toEqual(['a', 'b'])
  })

  it('keeps at most five spaces', () => {
    expect(normalizeActiveSpaceIDs(['a', 'b', 'c', 'd', 'e', 'f'])).toEqual([
      'a',
      'b',
      'c',
      'd',
      'e',
    ])
  })

  it('treats a missing or malformed value as empty', () => {
    expect(normalizeActiveSpaceIDs(undefined)).toEqual([])
    expect(normalizeActiveSpaceIDs('a')).toEqual([])
    expect(normalizeActiveSpaceIDs({ id: 'a' })).toEqual([])
  })
})

describe('composer height clamping', () => {
  it('starts at the three-line minimum', () => {
    expect(composerHeightMin(DESKTOP_WIDTH)).toBe(COMPOSER_HEIGHT_MIN)
  })

  it('keeps a height between the minimum and the viewport cap', () => {
    expect(clampComposerHeight(COMPOSER_HEIGHT_MIN, 900, DESKTOP_WIDTH)).toBe(COMPOSER_HEIGHT_MIN)
  })

  it('clamps below the minimum', () => {
    expect(clampComposerHeight(20, 900, DESKTOP_WIDTH)).toBe(COMPOSER_HEIGHT_MIN)
  })

  it('uses the taller compact minimum below the desktop breakpoint', () => {
    expect(composerHeightMin(COMPACT_WIDTH)).toBe(COMPOSER_HEIGHT_MIN_COMPACT)
    expect(clampComposerHeight(20, 900, COMPACT_WIDTH)).toBe(COMPOSER_HEIGHT_MIN_COMPACT)
  })

  it('caps at the hard maximum on a tall viewport', () => {
    expect(composerHeightMax(2000, DESKTOP_WIDTH)).toBe(COMPOSER_HEIGHT_MAX)
    expect(clampComposerHeight(1000, 2000, DESKTOP_WIDTH)).toBe(COMPOSER_HEIGHT_MAX)
  })

  it('leaves thread room on a short viewport', () => {
    expect(composerHeightMax(500, DESKTOP_WIDTH)).toBe(300)
    expect(clampComposerHeight(500, 500, DESKTOP_WIDTH)).toBe(300)
  })

  it('never goes below the minimum on a tiny viewport', () => {
    expect(composerHeightMax(280, DESKTOP_WIDTH)).toBe(COMPOSER_HEIGHT_MIN)
    expect(clampComposerHeight(COMPOSER_HEIGHT_MIN, 280, DESKTOP_WIDTH)).toBe(COMPOSER_HEIGHT_MIN)
    expect(composerHeightMax(280, COMPACT_WIDTH)).toBe(COMPOSER_HEIGHT_MIN_COMPACT)
    expect(clampComposerHeight(COMPOSER_HEIGHT_MIN, 280, COMPACT_WIDTH)).toBe(
      COMPOSER_HEIGHT_MIN_COMPACT
    )
  })

  it('rounds fractional heights', () => {
    expect(clampComposerHeight(320.6, 900, DESKTOP_WIDTH)).toBe(321)
  })
})

describe('composer height double-click toggle', () => {
  it('collapses a taller dock to the minimum', () => {
    expect(nextComposerHeightOnToggle(320, COMPOSER_HEIGHT_MIN, 400)).toBe(COMPOSER_HEIGHT_MIN)
  })

  it('restores the last custom height from the minimum', () => {
    expect(nextComposerHeightOnToggle(COMPOSER_HEIGHT_MIN, COMPOSER_HEIGHT_MIN, 400)).toBe(400)
  })

  it('stays at the minimum when there is no custom height', () => {
    expect(nextComposerHeightOnToggle(COMPOSER_HEIGHT_MIN, COMPOSER_HEIGHT_MIN, null)).toBeNull()
  })

  it('ignores a custom height at or below the minimum', () => {
    expect(
      nextComposerHeightOnToggle(COMPOSER_HEIGHT_MIN, COMPOSER_HEIGHT_MIN, COMPOSER_HEIGHT_MIN)
    ).toBeNull()
  })
})

describe('group threads by project storage', () => {
  const store = new Map<string, string>()

  beforeEach(() => {
    store.clear()
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (name: string) => store.get(name) ?? null,
        setItem: (name: string, value: string) => {
          store.set(name, value)
        },
        removeItem: (name: string) => {
          store.delete(name)
        },
      },
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('reads false when the key is missing or invalid', () => {
    expect(readGroupThreadsByProject()).toBe(false)

    store.set(GROUP_THREADS_BY_PROJECT_KEY, 'off')
    expect(readGroupThreadsByProject()).toBe(false)

    store.set(GROUP_THREADS_BY_PROJECT_KEY, 'true')
    expect(readGroupThreadsByProject()).toBe(false)
  })

  it('reads true only when the stored value is on', () => {
    store.set(GROUP_THREADS_BY_PROJECT_KEY, 'on')

    expect(readGroupThreadsByProject()).toBe(true)
  })

  it('saves on for true and off for false', () => {
    saveGroupThreadsByProject(true)
    expect(store.get(GROUP_THREADS_BY_PROJECT_KEY)).toBe('on')

    saveGroupThreadsByProject(false)
    expect(store.get(GROUP_THREADS_BY_PROJECT_KEY)).toBe('off')
  })
})

describe('thread ID key migration', () => {
  const store = new Map<string, string>()

  function stubStorage(): void {
    vi.stubGlobal('window', {
      localStorage: {
        get length() {
          return store.size
        },
        key: (index: number) => [...store.keys()][index] ?? null,
        getItem: (name: string) => store.get(name) ?? null,
        setItem: (name: string, value: string) => {
          store.set(name, value)
        },
        removeItem: (name: string) => {
          store.delete(name)
        },
      },
    })
  }

  beforeEach(() => {
    store.clear()
    stubStorage()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('removes old drafts and composer tabs, then records the version', () => {
    store.set('clara.draft.adapter-one', 'old draft')
    store.set('clara.draft.adapter-two', 'another old draft')
    store.set('clara.composerTabs', '[{"threadID":"adapter-one"}]')
    store.set('clara.lastSpace', 'space-1')
    store.set('clara.theme', 'dark')

    migrateThreadIdKeys()

    expect(store.has('clara.draft.adapter-one')).toBe(false)
    expect(store.has('clara.draft.adapter-two')).toBe(false)
    expect(store.has('clara.composerTabs')).toBe(false)
    expect(store.get('clara.lastSpace')).toBe('space-1')
    expect(store.get('clara.theme')).toBe('dark')
    expect(store.get(THREAD_ID_VERSION_KEY)).toBe(THREAD_ID_VERSION)
  })

  it('migrates a v1 marker exactly once and keeps current drafts afterwards', () => {
    store.set(THREAD_ID_VERSION_KEY, '1')
    store.set('clara.draft.adapter-one', 'old draft')

    migrateThreadIdKeys()
    expect(store.has('clara.draft.adapter-one')).toBe(false)

    store.set('clara.draft.hub-thread', 'current draft')
    store.set('clara.composerTabs', '[{"threadID":"hub-thread"}]')
    migrateThreadIdKeys()

    expect(store.get('clara.draft.hub-thread')).toBe('current draft')
    expect(store.get('clara.composerTabs')).toBe('[{"threadID":"hub-thread"}]')
    expect(store.get(THREAD_ID_VERSION_KEY)).toBe(THREAD_ID_VERSION)
  })

  it('does nothing on the server', () => {
    vi.unstubAllGlobals()

    expect(() => migrateThreadIdKeys()).not.toThrow()
    expect(store.size).toBe(0)
  })

  it('stays quiet when storage cannot enumerate keys', () => {
    vi.stubGlobal('window', {
      localStorage: {
        getItem: () => null,
        setItem: () => undefined,
      },
    })

    expect(() => migrateThreadIdKeys()).not.toThrow()
  })

  it('runs when the module loads', async () => {
    store.set('clara.draft.adapter-one', 'old draft')

    vi.resetModules()
    await import('./storage')

    expect(store.has('clara.draft.adapter-one')).toBe(false)
    expect(store.get(THREAD_ID_VERSION_KEY)).toBe(THREAD_ID_VERSION)
  })
})

describe('project filter storage', () => {
  const store = new Map<string, string>()
  const key = 'clara.projectFilter:space_1'

  beforeEach(() => {
    store.clear()
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (name: string) => store.get(name) ?? null,
        setItem: (name: string, value: string) => {
          store.set(name, value)
        },
        removeItem: (name: string) => {
          store.delete(name)
        },
      },
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('round-trips a filter per space', () => {
    saveProjectFilter('space_1', ['project_a', 'project_b'])

    expect(store.get(key)).toBe('["project_a","project_b"]')
    expect(readProjectFilter('space_1')).toEqual(['project_a', 'project_b'])
  })

  it('reads a malformed or non-array value as all projects', () => {
    store.set(key, 'not json')
    expect(readProjectFilter('space_1')).toBeNull()

    store.set(key, 'null')
    expect(readProjectFilter('space_1')).toBeNull()

    store.set(key, '"project_a"')
    expect(readProjectFilter('space_1')).toBeNull()

    store.set(key, '{"id":"project_a"}')
    expect(readProjectFilter('space_1')).toBeNull()
  })

  it('dedupes and drops empty IDs when reading', () => {
    store.set(key, '["a","a","","b",3,null]')

    expect(readProjectFilter('space_1')).toEqual(['a', 'b'])
  })

  it('keeps an empty array distinct from all projects', () => {
    store.set(key, '[]')

    expect(readProjectFilter('space_1')).toEqual([])
  })

  it('removes the key when saving null', () => {
    saveProjectFilter('space_1', ['project_a'])
    expect(store.has(key)).toBe(true)

    saveProjectFilter('space_1', null)

    expect(store.has(key)).toBe(false)
    expect(readProjectFilter('space_1')).toBeNull()
  })

  it('keeps spaces independent', () => {
    saveProjectFilter('space_1', ['project_a'])

    expect(readProjectFilter('space_2')).toBeNull()
  })
})

describe('thread filter storage', () => {
  const store = new Map<string, string>()
  const key = 'clara.threadFilter.v1:space_1'
  const filter = createThreadFilterGroup({
    id: 'root',
    match: 'all',
    children: [
      createThreadFilterGroup({
        id: 'branch',
        match: 'any',
        children: [
          createThreadFilterCondition({
            id: 'project',
            field: 'project',
            operator: 'in',
            values: ['project_a', 'project_unknown'],
          }),
          createThreadFilterCondition({
            id: 'case',
            field: 'case',
            operator: 'has',
          }),
        ],
      }),
    ],
  })

  beforeEach(() => {
    store.clear()
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (name: string) => store.get(name) ?? null,
        setItem: (name: string, value: string) => {
          store.set(name, value)
        },
        removeItem: (name: string) => {
          store.delete(name)
        },
      },
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('round-trips a recursive filter per space and keeps unknown option IDs', () => {
    saveThreadFilter('space_1', filter)

    expect(store.get(key)).toBe(JSON.stringify(filter))
    expect(readThreadFilter('space_1')).toEqual(filter)
    expect(readThreadFilter('space_2')).toBeNull()
  })

  it('removes the key when saving null and reads empty or invalid JSON as no filter', () => {
    saveThreadFilter('space_1', filter)
    expect(store.has(key)).toBe(true)

    saveThreadFilter('space_1', null)
    expect(store.has(key)).toBe(false)
    expect(readThreadFilter('space_1')).toBeNull()

    store.set(key, 'not json')
    expect(readThreadFilter('space_1')).toBeNull()

    store.set(key, '{}')
    expect(readThreadFilter('space_1')).toBeNull()

    store.set(key, JSON.stringify(emptyThreadFilter()))
    expect(readThreadFilter('space_1')).toBeNull()
  })

  it('sanitizes malformed stored branches when reading', () => {
    store.set(
      key,
      JSON.stringify({
        type: 'group',
        id: 'root',
        match: 'all',
        children: [
          {
            type: 'condition',
            id: 'empty',
            field: 'project',
            operator: 'in',
            values: [],
          },
          {
            type: 'group',
            id: 'kept',
            match: 'any',
            children: [
              {
                type: 'condition',
                id: 'valid',
                field: 'case',
                operator: 'none',
                values: ['ignored'],
              },
            ],
          },
        ],
      })
    )

    const parsed = readThreadFilter('space_1')
    expect(parsed?.children).toHaveLength(1)
    expect(parsed?.children[0]).toMatchObject({
      id: 'kept',
      match: 'any',
      children: [{ id: 'valid', field: 'case', operator: 'none', values: [] }],
    })
  })

  it('removes the key when saving an empty filter', () => {
    store.set(key, JSON.stringify(filter))

    saveThreadFilter('space_1', emptyThreadFilter())

    expect(store.has(key)).toBe(false)
    expect(readThreadFilter('space_1')).toBeNull()
  })
})

describe('side panel tab storage', () => {
  const store = new Map<string, string>()

  beforeEach(() => {
    store.clear()
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (name: string) => store.get(name) ?? null,
        setItem: (name: string, value: string) => {
          store.set(name, value)
        },
      },
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('defaults to Info when no tab is stored', () => {
    expect(readSidePanelTab()).toBe('info')
  })

  it('round-trips the Info, Related, Activity, and Files tabs', () => {
    saveSidePanelTab('related')
    expect(store.get('clara.sidePanelTab')).toBe('related')
    expect(readSidePanelTab()).toBe('related')

    saveSidePanelTab('activity')
    expect(store.get('clara.sidePanelTab')).toBe('activity')
    expect(readSidePanelTab()).toBe('activity')

    saveSidePanelTab('files')
    expect(store.get('clara.sidePanelTab')).toBe('files')
    expect(readSidePanelTab()).toBe('files')

    saveSidePanelTab('info')
    expect(store.get('clara.sidePanelTab')).toBe('info')
    expect(readSidePanelTab()).toBe('info')
  })

  it('maps the retired Notes and Cases tabs to Related and legacy Terminal, Git, and unknown tabs to Info', () => {
    store.set('clara.sidePanelTab', 'notes')
    expect(readSidePanelTab()).toBe('related')

    store.set('clara.sidePanelTab', 'cases')
    expect(readSidePanelTab()).toBe('related')

    store.set('clara.sidePanelTab', 'terminal')
    expect(readSidePanelTab()).toBe('info')

    store.set('clara.sidePanelTab', 'git')
    expect(readSidePanelTab()).toBe('info')

    store.set('clara.sidePanelTab', 'unknown')
    expect(readSidePanelTab()).toBe('info')
  })

  it('remembers side panel accordions and keeps Git sub-accordions collapsed by default', () => {
    expect(readSidePanelAccordions()).toMatchObject({
      threadInfo: true,
      threadDetails: false,
      usage: true,
      git: true,
      toolCalls: true,
      gitCommits: false,
      artifacts: true,
      links: true,
      cases: true,
      files: true,
      notes: true,
      subagents: true,
      plan: true,
    })

    saveSidePanelAccordions({
      ...readSidePanelAccordions(),
      threadInfo: false,
      plan: false,
    })

    expect(readSidePanelAccordions()).toMatchObject({
      threadInfo: false,
      git: true,
      toolCalls: true,
      gitCommits: false,
      subagents: true,
      plan: false,
    })
  })

  it('ignores malformed stored accordion state', () => {
    store.set('clara.sidePanelAccordions', 'not-json')
    expect(readSidePanelAccordions().threadInfo).toBe(true)

    store.set('clara.sidePanelAccordions', JSON.stringify({ threadInfo: 'no', git: false }))
    expect(readSidePanelAccordions()).toMatchObject({ threadInfo: true, git: false })
  })
})

describe('sidebar section storage', () => {
  const store = new Map<string, string>()

  beforeEach(() => {
    store.clear()
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (name: string) => store.get(name) ?? null,
        setItem: (name: string, value: string) => {
          store.set(name, value)
        },
      },
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('reads state saved under the earlier section names', () => {
    store.set('clara.sidebarSections', JSON.stringify({ inbox: true, outbox: false }))

    expect(readSidebarSections()).toMatchObject({ attention: true, working: false })
  })

  it('prefers the current section names over the earlier ones', () => {
    store.set('clara.sidebarSections', JSON.stringify({ outbox: false, working: true }))

    expect(readSidebarSections().working).toBe(true)
  })
})
