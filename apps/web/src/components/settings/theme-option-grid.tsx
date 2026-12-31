import { Button } from '@clara/ui/components/button'
import { Text } from '@clara/ui/components/typography'
import { cn } from '@clara/ui/lib/utils'
import type { ColorThemeOption } from '@/features/theme/color-theme'
import { CheckIcon, TrashIcon } from '@phosphor-icons/react'

type ThemeOptionGridProps = {
  themes: ColorThemeOption[]
  selected: string
  onSelect: (theme: string) => void
  onRemove: (theme: ColorThemeOption) => void
}

export function ThemeOptionGrid({ themes, selected, onSelect, onRemove }: ThemeOptionGridProps) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {themes.map((option) => {
        const active = selected === option.value
        return (
          <div
            key={option.value}
            className={cn(
              'flex items-stretch rounded-popover border transition-colors',
              active
                ? 'border-foreground/40 state-selected'
                : 'border-border bg-background hover:state-hover'
            )}
          >
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onSelect(option.value)}
              aria-pressed={active}
              className="flex h-auto min-w-0 flex-1 items-center justify-start gap-3 rounded-popover p-2 text-left hover:bg-none!"
            >
              <span className="flex shrink-0 gap-1" aria-hidden>
                {[option.preview.light, option.preview.dark].map(([background, primary], index) => (
                  <span
                    key={index}
                    className="size-6 rounded-control ring-1 ring-foreground/10"
                    style={{ backgroundColor: background }}
                  >
                    <span
                      className="m-1 block size-2 rounded-full"
                      style={{ backgroundColor: primary }}
                    />
                  </span>
                ))}
              </span>
              <Text as="span" variant="caption" weight="medium" className="min-w-0 flex-1 truncate">
                {option.label}
              </Text>
              {option.shared && (
                <Text
                  as="span"
                  variant="micro"
                  tone="muted"
                  className="shrink-0 rounded-trace border border-border px-1.5 py-0.5"
                >
                  Shared
                </Text>
              )}
              {active && <CheckIcon className="size-3.5 shrink-0" />}
            </Button>
            {option.custom && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => onRemove(option)}
                aria-label={`Remove ${option.label}`}
                title={`Remove ${option.label}`}
                className="flex h-auto w-8 items-center justify-center rounded-l-none rounded-r-popover text-muted-foreground hover:bg-none! hover:bg-destructive/10 hover:text-destructive"
              >
                <TrashIcon className="size-3.5" />
              </Button>
            )}
          </div>
        )
      })}
    </div>
  )
}
