import { useTheme } from 'next-themes'

import { Button } from '@clara/ui/components/button'
import { cn } from '@clara/ui/lib/utils'
import { CheckIcon, CircleHalfIcon, MonitorIcon, MoonIcon, SunIcon } from '@phosphor-icons/react'

const MODES = [
  { value: 'light', label: 'Light', icon: SunIcon },
  { value: 'dark', label: 'Dark', icon: MoonIcon },
  { value: 'system', label: 'System', icon: MonitorIcon },
] as const

export function ThemeModePicker() {
  const { theme: mode, setTheme } = useTheme()

  return (
    <div id="setting-theme-mode" className="space-y-2">
      <div className="flex items-center gap-2 text-xs font-medium">
        <CircleHalfIcon className="size-3.5 text-muted-foreground" /> Mode
      </div>
      <div className="flex flex-wrap gap-2">
        {MODES.map((option) => (
          <Button
            key={option.value}
            variant="outline"
            size="sm"
            onClick={() => setTheme(option.value)}
            aria-pressed={mode === option.value}
            className={cn(
              mode === option.value && 'border-foreground/40 state-selected hover:state-selected'
            )}
          >
            <option.icon className="size-4" />
            {option.label}
            {mode === option.value && <CheckIcon className="size-3.5" />}
          </Button>
        ))}
      </div>
    </div>
  )
}
