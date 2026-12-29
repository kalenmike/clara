import { MagnifyingGlassIcon, MoonIcon, SunIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { Input } from '@clara/ui/components/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@clara/ui/components/select'
import { Heading, Text } from '@clara/ui/components/typography'
import type { KitRadius } from './use-kit-theme'

type KitHeaderProps = {
  total: number
  visible: number
  missingDemos: number
  query: string
  onQueryChange: (value: string) => void
  view?: string
  themeId: string
  themes: readonly { id: string; name: string }[]
  onThemeChange: (themeId: string) => void
  radius: KitRadius
  radii: readonly { id: KitRadius; label: string }[]
  onRadiusChange: (radius: string) => void
  dark: boolean
  onToggleTheme: () => void
}

function KitHeaderControls({
  query,
  onQueryChange,
  themeId,
  themes,
  onThemeChange,
  radius,
  radii,
  onRadiusChange,
  dark,
  onToggleTheme,
  showSearch,
}: Omit<KitHeaderProps, 'total' | 'visible' | 'missingDemos' | 'view'> & {
  showSearch: boolean
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {showSearch ? (
        <div className="relative">
          <MagnifyingGlassIcon
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="Filter components or exports"
            aria-label="Filter components"
            className="w-64 pl-8"
          />
        </div>
      ) : null}
      <Select value={themeId} onValueChange={onThemeChange}>
        <SelectTrigger size="sm" aria-label="Color theme" className="w-36">
          <SelectValue placeholder="Theme" />
        </SelectTrigger>
        <SelectContent>
          {themes.map((theme) => (
            <SelectItem key={theme.id} value={theme.id}>
              {theme.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select value={radius} onValueChange={onRadiusChange}>
        <SelectTrigger size="sm" aria-label="Corner radius" className="w-28">
          <SelectValue placeholder="Radius" />
        </SelectTrigger>
        <SelectContent>
          {radii.map((option) => (
            <SelectItem key={option.id} value={option.id}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button type="button" variant="outline" size="sm" onClick={onToggleTheme}>
        {dark ? (
          <SunIcon className="size-3.5" aria-hidden="true" />
        ) : (
          <MoonIcon className="size-3.5" aria-hidden="true" />
        )}
        {dark ? 'Light' : 'Dark'}
      </Button>
    </div>
  )
}

export function KitHeader(props: KitHeaderProps) {
  const { total, visible, missingDemos, view, ...controls } = props

  return (
    <header className="shrink-0 border-b border-border bg-background px-6 py-4">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
        <div>
          <Text as="p" variant="micro" tone="muted" weight="semibold" overline>
            Dev only
          </Text>
          <Heading level={1} variant="title" className="tracking-normal">
            Clara UI kit
          </Heading>
          <Text as="p" variant="caption" tone="muted" className="mt-0.5">
            {view ? (
              <>{view} · rendered with the active theme</>
            ) : (
              <>
                Auto-discovered from packages/ui ·{' '}
                {visible === total ? `${total} modules` : `${visible} of ${total} modules`} ·{' '}
                {missingDemos === 0 ? 'all demos present' : `${missingDemos} missing demos`}
              </>
            )}
          </Text>
        </div>
        <KitHeaderControls {...controls} showSearch={!view} />
      </div>
    </header>
  )
}
