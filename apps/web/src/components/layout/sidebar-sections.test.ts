import { describe, expect, it } from 'vitest'
import {
  isPinnedSidebarSection,
  isSidebarSectionAlwaysExpanded,
  sidebarSectionCountLabel,
  sidebarSectionLabel,
  splitSidebarSections,
  visibleSidebarSections,
} from './sidebar-sections'

const sections = [
  { id: 'inbox' as const, label: 'Attention', threads: [] as string[] },
  { id: 'drafts' as const, label: 'Drafts', threads: [] as string[] },
  { id: 'outbox' as const, label: 'Working', threads: [] as string[] },
  { id: 'snoozed' as const, label: 'Snoozed', threads: [] as string[] },
  { id: 'archived' as const, label: 'Archived', threads: [] as string[] },
]

const ids = (list: readonly { id: string }[]) => list.map((section) => section.id)

describe('sidebarSectionLabel', () => {
  it('shows Attention and Working for the Inbox and Outbox sections', () => {
    expect(sidebarSectionLabel('inbox')).toBe('Attention')
    expect(sidebarSectionLabel('outbox')).toBe('Working')
    expect(sidebarSectionLabel('drafts')).toBe('Drafts')
    expect(sidebarSectionLabel('snoozed')).toBe('Snoozed')
    expect(sidebarSectionLabel('archived')).toBe('Archived')
  })
})

describe('splitSidebarSections', () => {
  it('keeps Inbox and Drafts in the scrolling list', () => {
    expect(ids(splitSidebarSections(sections).primary)).toEqual(['inbox', 'drafts'])
  })

  it('pins Outbox, Snoozed, and Archived in display order', () => {
    expect(ids(splitSidebarSections(sections).pinned)).toEqual(['outbox', 'snoozed', 'archived'])
  })

  it('marks only the bottom mailbox ids as pinned', () => {
    expect(isPinnedSidebarSection('inbox')).toBe(false)
    expect(isPinnedSidebarSection('drafts')).toBe(false)
    expect(isPinnedSidebarSection('outbox')).toBe(true)
    expect(isPinnedSidebarSection('snoozed')).toBe(true)
    expect(isPinnedSidebarSection('archived')).toBe(true)
  })

  it('keeps Inbox always expanded and the other sections collapsible', () => {
    expect(isSidebarSectionAlwaysExpanded('inbox')).toBe(true)
    expect(isSidebarSectionAlwaysExpanded('outbox')).toBe(false)
    expect(isSidebarSectionAlwaysExpanded('drafts')).toBe(false)
    expect(isSidebarSectionAlwaysExpanded('snoozed')).toBe(false)
    expect(isSidebarSectionAlwaysExpanded('archived')).toBe(false)
  })

  it('preserves the given order within each group', () => {
    const reversed = [...sections].reverse()
    expect(ids(splitSidebarSections(reversed).primary)).toEqual(['drafts', 'inbox'])
    expect(ids(splitSidebarSections(reversed).pinned)).toEqual(['archived', 'snoozed', 'outbox'])
  })
})

describe('sidebarSectionCountLabel', () => {
  it('hides an empty Inbox count', () => {
    expect(sidebarSectionCountLabel({ threads: [] }, { hideEmpty: true })).toBeNull()
  })

  it('keeps zero counts for sections that show them', () => {
    expect(sidebarSectionCountLabel({ threads: [] })).toBe('0')
  })

  it('prints a plain count and a paged count', () => {
    expect(sidebarSectionCountLabel({ threads: ['one', 'two'] })).toBe('2')
    expect(sidebarSectionCountLabel({ threads: ['one'], hasMore: true })).toBe('1+')
  })
})

describe('visibleSidebarSections', () => {
  it('keeps Inbox and Outbox when every section is empty', () => {
    expect(ids(visibleSidebarSections(sections))).toEqual(['inbox', 'outbox'])
  })

  it('shows each other section as soon as it holds a thread', () => {
    const withRows = sections.map((section) =>
      section.id === 'drafts' ? { ...section, threads: ['draft-1'] } : section
    )
    expect(ids(visibleSidebarSections(withRows))).toEqual(['inbox', 'drafts', 'outbox'])
  })

  it('keeps the given order and hides only the empty optional sections', () => {
    const mixed = sections.map((section) =>
      section.id === 'snoozed' || section.id === 'archived'
        ? { ...section, threads: [`${section.id}-1`] }
        : section
    )
    expect(ids(visibleSidebarSections(mixed))).toEqual(['inbox', 'outbox', 'snoozed', 'archived'])
  })
})
