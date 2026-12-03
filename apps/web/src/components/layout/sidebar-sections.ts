import type { SidebarSection } from '@/lib/storage'

/** Parked or closed sessions group together below the scrolling list. */
const SIDEBAR_PINNED_SECTIONS: readonly SidebarSection[] = ['drafts', 'snoozed', 'archived']

/** Inbox is the landing list, so it cannot be collapsed or hidden. */
const SIDEBAR_ALWAYS_EXPANDED_SECTIONS: readonly SidebarSection[] = ['inbox']

export function isPinnedSidebarSection(section: SidebarSection): boolean {
  return SIDEBAR_PINNED_SECTIONS.includes(section)
}

export function isSidebarSectionAlwaysExpanded(section: SidebarSection): boolean {
  return SIDEBAR_ALWAYS_EXPANDED_SECTIONS.includes(section)
}

/**
 * Split sidebar sections for display without changing their order: Inbox and
 * Outbox scroll at the top, Drafts, Snoozed, and Archived stay pinned below.
 * Range selection and focus order still follow the rendered order.
 */
export function splitSidebarSections<T extends { id: SidebarSection }>(
  sections: readonly T[]
): { primary: T[]; pinned: T[] } {
  const primary: T[] = []
  const pinned: T[] = []
  for (const section of sections) {
    if (isPinnedSidebarSection(section.id)) pinned.push(section)
    else primary.push(section)
  }
  return { primary, pinned }
}
