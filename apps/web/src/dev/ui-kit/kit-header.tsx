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
  dark: boolean
  onToggleTheme: () => void
}

function KitHeaderControls({
  query,
  onQueryChange,
  themeId,
  themes,
  onThemeChange,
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
          <p className="text-[10px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
            Dev only
          </p>
          <h1 className="text-xl font-semibold">Clara UI kit</h1>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {view ? (
              <>{view} · rendered with the active theme</>
            ) : (
              <>
                Auto-discovered from packages/ui ·{' '}
                {visible === total ? `${total} modules` : `${visible} of ${total} modules`} ·{' '}
                {missingDemos === 0 ? 'all demos present' : `${missingDemos} missing demos`}
              </>
            )}
          </p>
        </div>
        <KitHeaderControls {...controls} showSearch={!view} />
      </div>
    </header>
  )
}
