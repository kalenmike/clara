import { InboxEmptyMark } from '@clara/ui/patterns/inbox-empty-mark'
import type { SidebarSection } from '@/lib/storage'

/** A muted dotted tray marks an empty Inbox; other empty sections stay blank. */
export function SidebarSectionEmptyState({ section }: { section: SidebarSection }) {
  if (section !== 'inbox') return null

  return <InboxEmptyMark />
}
