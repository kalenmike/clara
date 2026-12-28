import type { StoredTheme, ThemeDefinition, ThemeTokenMap } from '@clara/theme'

/**
 * Catppuccin 1.1.0 used the popover surface colour for `border`, so borders
 * disappeared anywhere the background was `popover`. Match the whole old
 * palette rather than only its name, so a custom theme is never rewritten.
 */
const OLD_CATPPUCCIN_FINGERPRINT = '8f50b881'

export function upgradeThemeDefinition(theme: ThemeDefinition): ThemeDefinition {
  const dark = correctedDark(theme)
  return dark ? { ...theme, dark } : theme
}

export function upgradeStoredTheme(theme: StoredTheme): StoredTheme {
  const dark = correctedDark(theme)
  return dark ? { ...theme, dark } : theme
}

function correctedDark(theme: ThemeDefinition): ThemeTokenMap | null {
  if (
    theme.name !== 'Catppuccin' ||
    theme.dark.border !== '#313244' ||
    theme.dark.popover !== '#313244' ||
    themeFingerprint(theme) !== OLD_CATPPUCCIN_FINGERPRINT
  ) {
    return null
  }
  return { ...theme.dark, border: '#45475a' }
}

function themeFingerprint(theme: ThemeDefinition): string {
  const payload = JSON.stringify([
    theme.name,
    sortedEntries(theme.light),
    sortedEntries(theme.dark),
  ])
  let hash = 2166136261
  for (let index = 0; index < payload.length; index += 1) {
    hash ^= payload.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

function sortedEntries(tokens: ThemeTokenMap): Array<[string, string]> {
  return Object.entries(tokens)
    .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
}
