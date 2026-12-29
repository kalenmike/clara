import type { SettingsSearchEntry, SettingsSearchGroup } from '@/features/settings/search'
import type { SettingsTab } from '@/features/settings/sections'
import { Button } from '@clara/ui/components/button'
import { List, ListItem, Text } from '@clara/ui/components/typography'
import { CaretRightIcon } from '@phosphor-icons/react'

export function SettingsSearchResults({
  query,
  groups,
  simplified,
  onOpenSection,
  onOpenEntry,
}: {
  query: string
  groups: readonly SettingsSearchGroup[]
  simplified: boolean
  onOpenSection: (section: SettingsTab) => void
  onOpenEntry: (entry: SettingsSearchEntry) => void
}) {
  const count = groups.reduce((sum, group) => sum + group.entries.length, 0)

  return (
    <div className="min-w-0 flex-1 space-y-5">
      <Text role="status" variant="caption" tone="muted">
        {count === 0
          ? `No settings match “${query.trim()}”.`
          : `${count} ${count === 1 ? 'setting' : 'settings'} found`}
      </Text>
      {groups.map(({ section, entries }) => (
        <section key={section.value} aria-label={section.label} className="space-y-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onOpenSection(section.value)}
            className="flex h-auto items-center justify-start gap-2 rounded-control px-1 font-medium outline-none hover:bg-none! hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <section.icon className="size-4 text-muted-foreground" />
            {section.label}
          </Button>
          <List
            plain
            className="divide-y overflow-hidden rounded-popover bg-card ring-1 ring-foreground/10"
          >
            {entries.map((entry) => (
              <ListItem key={entry.id}>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => onOpenEntry(entry)}
                  className="flex h-auto w-full items-center justify-start gap-3 rounded-none px-4 py-3 text-left font-normal outline-none hover:state-hover focus-visible:state-hover"
                >
                  <span className="min-w-0 flex-1">
                    <Text as="span" variant="body" className="block truncate">
                      {entry.title}
                    </Text>
                    {entry.description && (
                      <Text as="span" variant="caption" tone="muted" className="mt-0.5 block">
                        {entry.description}
                      </Text>
                    )}
                    {entry.detail && simplified && (
                      <Text as="span" variant="caption" tone="muted" className="mt-0.5 block">
                        Hidden by Simplify settings. Opening it turns that off.
                      </Text>
                    )}
                  </span>
                  <CaretRightIcon className="size-4 shrink-0 text-muted-foreground" />
                </Button>
              </ListItem>
            ))}
          </List>
        </section>
      ))}
    </div>
  )
}
