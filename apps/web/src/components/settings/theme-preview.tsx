import { useEffect, useRef } from 'react'
import {
  ALL_THEME_TOKEN_NAMES,
  baseThemeTokens,
  resolveThemeRadius,
  THEME_RADIUS_PRESETS,
  type ThemeDefinition,
  type ThemeVariant,
} from '@clara/theme'
import {
  Blockquote,
  Em,
  Heading,
  InlineCode,
  Strong,
  Text,
  TextLink,
} from '@clara/ui/components/typography'

type ThemePreviewProps = {
  theme: ThemeDefinition
  mode: ThemeVariant
}

/**
 * A scoped sample of an imported theme. Only allowlisted tokens are set as
 * inline custom properties on this element; unspecified tokens fall back to the
 * hardcoded Clara palette.
 */
export function ThemePreview({ theme, mode }: ThemePreviewProps) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const element = ref.current
    if (!element) return

    const tokens = { ...baseThemeTokens(mode), ...theme[mode] }
    for (const name of ALL_THEME_TOKEN_NAMES) {
      const value = tokens[name]
      if (value) element.style.setProperty(`--${name}`, value)
    }
    element.style.setProperty(
      '--radius-base',
      theme.radius ? resolveThemeRadius(theme.radius) : THEME_RADIUS_PRESETS.harness
    )

    return () => {
      for (const name of ALL_THEME_TOKEN_NAMES) element.style.removeProperty(`--${name}`)
      element.style.removeProperty('--radius-base')
    }
  }, [theme, mode])

  return (
    <div
      ref={ref}
      className="overflow-hidden rounded-popover border border-border bg-background text-foreground"
    >
      <div className="flex items-center gap-1.5 border-b border-border bg-sidebar px-2 py-1.5 text-sidebar-foreground">
        <span className="size-1.5 rounded-full bg-primary" />
        <Text as="span" variant="micro" weight="medium">
          {mode === 'light' ? 'Light' : 'Dark'}
        </Text>
      </div>
      <div className="space-y-2 p-2">
        <div className="rounded-popover border border-border bg-card p-2 text-card-foreground">
          <Text as="div" variant="micro" weight="medium">
            Thread
          </Text>
          <Text as="div" variant="micro" tone="muted" className="mt-1">
            Working on the plan
          </Text>
          <div className="mt-2 h-1.5 w-3/4 rounded-control bg-muted" />
          <div className="mt-1 h-1.5 w-1/2 rounded-control bg-muted" />
        </div>
        <Text
          as="div"
          variant="inherit"
          className="markdown theme-preview-markdown rounded-popover border border-border p-2"
        >
          <Heading level={4}>Heading</Heading>
          <Text as="p" variant="inherit">
            Text with <Strong>bold</Strong>, <Em>italic</Em>, and <TextLink>a link</TextLink>.
          </Text>
          <Text as="p" variant="inherit">
            Inline <InlineCode className="markdown-inline-code">code</InlineCode>
          </Text>
          <Blockquote>Quoted note</Blockquote>
        </Text>
        <div className="flex items-center gap-1.5">
          <span className="rounded-control bg-primary px-2 py-1 text-primary-foreground">
            <Text as="span" variant="micro" weight="medium">
              Continue
            </Text>
          </span>
          <span className="rounded-control border border-border px-2 py-1">
            <Text as="span" variant="micro">
              Review
            </Text>
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="size-1.5 rounded-full bg-status-success" />
          <span className="size-1.5 rounded-full bg-status-warning" />
          <span className="size-1.5 rounded-full bg-status-info" />
          <span className="size-1.5 rounded-full bg-destructive" />
        </div>
      </div>
    </div>
  )
}
