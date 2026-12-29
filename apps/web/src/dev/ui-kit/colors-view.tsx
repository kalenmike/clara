import { BUILT_IN_THEMES, type StoredTheme, type ThemeTokenName } from '@clara/theme'
import { Badge } from '@clara/ui/components/badge'
import { Card } from '@clara/ui/components/card'
import { cn } from '@clara/ui/lib/utils'
import { COLOR_TOKEN_GROUPS, MARKDOWN_COLOR_TOKENS } from './color-tokens'

const BASE_THEME = BUILT_IN_THEMES[0]

function tokenValue(
  theme: StoredTheme,
  name: ThemeTokenName,
  variant: 'light' | 'dark'
): string | undefined {
  return theme[variant][name] ?? BASE_THEME?.[variant][name]
}

function ColorSwatch({ name, value }: { name: ThemeTokenName; value?: string }) {
  return (
    <div
      data-color-token={name}
      className="flex min-w-0 items-center gap-3 rounded-lg border border-border bg-card p-2.5"
      title={value ? `--${name}: ${value}` : `--${name}: not set`}
    >
      <span
        aria-hidden="true"
        className={cn(
          'size-10 shrink-0 rounded-md border border-foreground/10',
          !value && 'bg-muted/30'
        )}
        style={value ? { backgroundColor: `var(--${name})` } : undefined}
      />
      <div className="min-w-0">
        <code className="block truncate font-mono text-[11px]">--{name}</code>
        <code className="mt-0.5 block truncate font-mono text-[10px] text-muted-foreground">
          {value ?? 'not set'}
        </code>
      </div>
    </div>
  )
}

export function ColorsView({ theme, dark }: { theme: StoredTheme; dark: boolean }) {
  const variant = dark ? 'dark' : 'light'
  const total = COLOR_TOKEN_GROUPS.reduce((sum, group) => sum + group.tokens.length, 0)

  return (
    <div id="colors" className="space-y-8">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Colors</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          Every theme color token in the {theme.name} palette ({variant} mode), with a live swatch
          for each CSS variable. Switch themes or mode from the header to preview another palette.
        </p>
      </div>

      {COLOR_TOKEN_GROUPS.map((group) => (
        <section key={group.id} className="space-y-3">
          <div className="flex items-center gap-2">
            <h3 className="text-base font-semibold">{group.label}</h3>
            <Badge variant="outline">{group.tokens.length}</Badge>
          </div>
          <Card className="grid gap-2 p-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {group.tokens.map((name) => (
              <ColorSwatch key={name} name={name} value={tokenValue(theme, name, variant)} />
            ))}
          </Card>
        </section>
      ))}

      <details className="rounded-lg border border-border bg-card p-4">
        <summary className="cursor-pointer text-sm font-medium">
          Markdown override tokens ({MARKDOWN_COLOR_TOKENS.length})
        </summary>
        <p className="mt-1 text-xs text-muted-foreground">
          Optional per-theme prose tokens. Unset values fall back to the surrounding text and
          borders.
        </p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {MARKDOWN_COLOR_TOKENS.map((name) => (
            <ColorSwatch key={name} name={name} value={tokenValue(theme, name, variant)} />
          ))}
        </div>
      </details>

      <p className="font-mono text-[10px] text-muted-foreground">
        {total} core color tokens · declared by the active theme
      </p>
    </div>
  )
}
