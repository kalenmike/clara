import { CheckIcon, MonitorIcon, MoonIcon, PaletteIcon, SunIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { usePanelTheme } from '../lib/theme-context.ts'
import { SectionCard } from '@clara/ui/patterns/section-card'

const MODES = [
  { value: 'light', label: 'Light', hint: 'Always light', icon: SunIcon },
  { value: 'dark', label: 'Dark', hint: 'Always dark', icon: MoonIcon },
  { value: 'system', label: 'System', hint: 'Follow your device', icon: MonitorIcon },
] as const

export function ThemeCard() {
  const { mode, setMode } = usePanelTheme()

  return (
    <SectionCard
      as="section"
      title="Appearance"
      description="Choose how the panel follows light or dark mode"
      icon={<PaletteIcon className="size-4" aria-hidden="true" />}
    >
      <div className="space-y-1">
        <div className="grid gap-2 sm:grid-cols-3" role="group" aria-label="Panel theme">
          {MODES.map((option) => {
            const selected = mode === option.value
            return (
              <Button
                key={option.value}
                type="button"
                variant="ghost"
                onClick={() => setMode(option.value)}
                aria-pressed={selected}
                className={`flex h-auto items-center justify-start gap-2 rounded-md border px-2.5 py-2 text-left font-normal whitespace-normal transition active:translate-y-0 ${
                  selected
                    ? 'border-primary bg-primary/10'
                    : 'border-border bg-card hover:border-ring hover:state-hover'
                }`}
              >
                <option.icon className="size-4 shrink-0 text-primary" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-medium text-foreground">{option.label}</span>
                  <span className="block text-[10px] text-muted-foreground/70">{option.hint}</span>
                </span>
                {selected ? (
                  <CheckIcon className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                ) : null}
              </Button>
            )
          })}
        </div>
        <p className="pt-2 text-[11px] text-muted-foreground">
          System follows your operating system setting. The choice is stored in this browser.
        </p>
      </div>
    </SectionCard>
  )
}
