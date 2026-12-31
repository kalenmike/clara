import type { ThemeDefinition } from '@clara/theme'
import { Text } from '@clara/ui/components/typography'
import { ThemePreview } from './theme-preview'

export function ThemeImportPreview({ theme }: { theme: ThemeDefinition }) {
  return (
    <div className="space-y-2">
      <Text variant="caption" weight="medium">
        {theme.name}
      </Text>
      <div className="grid gap-2 sm:grid-cols-2">
        <ThemePreview theme={theme} mode="light" />
        <ThemePreview theme={theme} mode="dark" />
      </div>
      <Text variant="caption" tone="muted">
        Unspecified tokens use the Clara palette and harness radius. The theme is saved in this
        device's config folder and joins Theme sync when it is selected.
      </Text>
    </div>
  )
}
