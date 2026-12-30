import { AttentionEmptyMark } from '@clara/ui/patterns/attention-empty-mark'
import type { SidebarSection } from '@/lib/storage'

/** A muted dotted tray marks an empty Attention section; other empty sections stay blank. */
export function SidebarSectionEmptyState({ section }: { section: SidebarSection }) {
  if (section !== 'attention') return null

  return <AttentionEmptyMark />
}
