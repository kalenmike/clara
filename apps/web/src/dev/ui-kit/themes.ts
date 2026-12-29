import { BUILT_IN_THEMES, parseThemeFile, type StoredTheme } from '@clara/theme'

type RawThemeMap = Record<string, unknown>

// The registry's theme files are the single source of truth. Vite reads them
// from the registry directory so editing a theme there updates the switcher.
const registryThemeFiles = import.meta.glob('../../../../registry/themes/clara/*.json', {
  eager: true,
  import: 'default',
}) as unknown as RawThemeMap

function loadRegistryThemes(): StoredTheme[] {
  return Object.entries(registryThemeFiles)
    .map(([path, raw]) => {
      const file = path.split('/').pop() ?? path
      const id = file.replace(/\.json$/, '')
      const parsed = parseThemeFile(raw, { checkBrowserSupport: false })
      if (!parsed.ok) {
        const details = parsed.errors.map((error) => `${error.path} ${error.message}`).join('; ')
        throw new Error(`Invalid registry theme ${file}: ${details}`)
      }
      return { id, ...parsed.value }
    })
    .sort((left, right) => left.name.localeCompare(right.name))
}

export const KIT_THEMES: readonly StoredTheme[] = [...BUILT_IN_THEMES, ...loadRegistryThemes()]
