import type { SettingsSearchEntry, SettingsSearchGroup } from '@/features/settings/search'
import type { SettingsTab } from '@/features/settings/sections'
import { Button } from '@clara/ui/components/button'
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
      <p role="status" className="text-xs text-muted-foreground">
        {count === 0
          ? `No settings match “${query.trim()}”.`
          : `${count} ${count === 1 ? 'setting' : 'settings'} found`}
      </p>
      {groups.map(({ section, entries }) => (
        <section key={section.value} aria-label={section.label} className="space-y-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onOpenSection(section.value)}
            className="flex h-auto items-center justify-start gap-2 rounded-md px-1 text-sm font-medium outline-none hover:bg-none! hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <section.icon className="size-4 text-muted-foreground" />
            {section.label}
          </Button>
          <ul className="divide-y overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10">
            {entries.map((entry) => (
              <li key={entry.id}>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => onOpenEntry(entry)}
                  className="flex h-auto w-full items-center justify-start gap-3 rounded-none px-4 py-3 text-left font-normal outline-none hover:state-hover focus-visible:state-hover"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{entry.title}</span>
                    {entry.description && (
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        {entry.description}
                      </span>
                    )}
                    {entry.detail && simplified && (
                      <span className="mt-0.5 block text-[11px] text-muted-foreground">
                        Hidden by Simplify settings. Opening it turns that off.
                      </span>
                    )}
                  </span>
                  <CaretRightIcon className="size-4 shrink-0 text-muted-foreground" />
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
