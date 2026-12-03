import { describe, expect, it } from 'vitest'
import { isPinnedSidebarSection, splitSidebarSections } from './sidebar-sections'

const sections = [
  { id: 'inbox' as const, label: 'Inbox' },
  { id: 'outbox' as const, label: 'Outbox' },
  { id: 'drafts' as const, label: 'Drafts' },
  { id: 'snoozed' as const, label: 'Snoozed' },
  { id: 'archived' as const, label: 'Archived' },
]

describe('sidebar sections', () => {
  it('keeps Inbox and Outbox in the scrolling list', () => {
    expect(splitSidebarSections(sections).primary.map((section) => section.id)).toEqual([
      'inbox',
      'outbox',
    ])
  })

  it('pins Drafts, Snoozed, and Archived in display order', () => {
    expect(splitSidebarSections(sections).pinned.map((section) => section.id)).toEqual([
      'drafts',
      'snoozed',
      'archived',
    ])
  })

  it('does not treat Inbox or Outbox as pinned', () => {
    expect(isPinnedSidebarSection('inbox')).toBe(false)
    expect(isPinnedSidebarSection('outbox')).toBe(false)
    expect(isPinnedSidebarSection('drafts')).toBe(true)
    expect(isPinnedSidebarSection('snoozed')).toBe(true)
    expect(isPinnedSidebarSection('archived')).toBe(true)
  })

  it('preserves the given order within each group', () => {
    const reversed = [...sections].reverse()
    expect(splitSidebarSections(reversed).primary.map((section) => section.id)).toEqual([
      'outbox',
      'inbox',
    ])
    expect(splitSidebarSections(reversed).pinned.map((section) => section.id)).toEqual([
      'archived',
      'snoozed',
      'drafts',
    ])
  })
})
