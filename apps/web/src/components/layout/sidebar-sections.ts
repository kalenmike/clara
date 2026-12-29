import type { SidebarSection } from '@/lib/storage'

/** Labels shown in the sidebar; section ids keep the mailbox names. */
const SIDEBAR_SECTION_LABELS: Record<SidebarSection, string> = {
  inbox: 'Attention',
  drafts: 'Drafts',
  outbox: 'Working',
  snoozed: 'Snoozed',
  archived: 'Archived',
  spaces: 'Spaces',
}

export function sidebarSectionLabel(section: SidebarSection): string {
  return SIDEBAR_SECTION_LABELS[section]
}

/** Threads that are done, parked, or draft-only group below the scrolling list. */
const SIDEBAR_PINNED_SECTIONS: readonly SidebarSection[] = ['outbox', 'snoozed', 'archived']

/** Inbox and Outbox always show, even when they hold nothing. */
const SIDEBAR_ALWAYS_VISIBLE_SECTIONS: readonly SidebarSection[] = ['inbox', 'outbox']

/** Inbox is the landing list, so it cannot be collapsed or hidden. */
const SIDEBAR_ALWAYS_EXPANDED_SECTIONS: readonly SidebarSection[] = ['inbox']

export function isPinnedSidebarSection(section: SidebarSection): boolean {
  return SIDEBAR_PINNED_SECTIONS.includes(section)
}

export function isSidebarSectionAlwaysExpanded(section: SidebarSection): boolean {
  return SIDEBAR_ALWAYS_EXPANDED_SECTIONS.includes(section)
}

/**
 * The count for a section heading. Empty sections hide the count so no header
 * shows a bare 0.
 */
export function sidebarSectionCountLabel(section: {
  threads: readonly unknown[]
  hasMore?: boolean
}): string | null {
  const count = section.threads.length
  if (count === 0) return null
  return section.hasMore ? `${count}+` : String(count)
}

/** The heading text with its count inline after the label, e.g. `Attention · 11`. */
export function sidebarSectionHeading(label: string, count: string | null): string {
  return count === null ? label : `${label} · ${count}`
}

/**
 * Keep Inbox and Outbox visible and drop every other section until it holds a
 * thread. Hidden sections keep their saved collapse state for when they return.
 */
export function visibleSidebarSections<
  T extends { id: SidebarSection; threads: readonly unknown[] },
>(sections: readonly T[]): T[] {
  return sections.filter(
    (section) => section.threads.length > 0 || SIDEBAR_ALWAYS_VISIBLE_SECTIONS.includes(section.id)
  )
}

/**
 * Split sidebar sections for display without changing their order: Inbox and
 * Drafts scroll at the top, Outbox, Snoozed, and Archived stay pinned below.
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
