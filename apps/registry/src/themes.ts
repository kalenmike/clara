import { readdirSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { REGISTRY_PRODUCT_ID_PATTERN, REGISTRY_VERSION_PATTERN } from '@clara/registry'
import { parseThemeFile } from '@clara/theme'
import type { ThemeSource } from './types.ts'

const DEFAULT_THEME_VERSION = '1.0.0'

/**
 * Read and validate every theme in a source directory. The file name is the
 * registry product id; an optional `version` field selects the package version.
 */
export function loadThemes(directory: string): ThemeSource[] {
  let entries
  try {
    entries = readdirSync(directory, { withFileTypes: true })
  } catch (cause) {
    if (isMissing(cause)) return []
    throw cause
  }

  const themes: ThemeSource[] = []
  const seen = new Set<string>()
  for (const entry of entries
    .filter((candidate) => candidate.isFile() && candidate.name.endsWith('.json'))
    .sort((left, right) => left.name.localeCompare(right.name))) {
    const file = entry.name
    const id = basename(file, '.json')
    if (!REGISTRY_PRODUCT_ID_PATTERN.test(id)) {
      throw new Error(`Theme file ${file} must use a lowercase id as its file name.`)
    }
    if (seen.has(id)) throw new Error(`Duplicate theme id ${id}.`)
    seen.add(id)

    const bytes = readFileSync(join(directory, file))
    let raw: unknown
    try {
      raw = JSON.parse(bytes.toString('utf8'))
    } catch (cause) {
      throw new Error(`Theme ${file} is not valid JSON: ${errorMessage(cause)}`, { cause })
    }
    if (!isRecord(raw)) throw new Error(`Theme ${file} must be a JSON object.`)
    if (raw.id !== undefined && raw.id !== id) {
      throw new Error(`Theme ${file} declares id ${String(raw.id)}; the file name must match.`)
    }

    const parsed = parseThemeFile(raw, { checkBrowserSupport: false })
    if (!parsed.ok) {
      const details = parsed.errors.map((error) => `${error.path} ${error.message}`).join('; ')
      throw new Error(`Theme ${file} is invalid: ${details}`)
    }

    const version = raw.version === undefined ? DEFAULT_THEME_VERSION : raw.version
    if (typeof version !== 'string' || !REGISTRY_VERSION_PATTERN.test(version)) {
      throw new Error(`Theme ${file} version must be a semver string.`)
    }

    themes.push({ id, version, name: parsed.value.name, file, bytes })
  }
  return themes
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isMissing(cause: unknown): boolean {
  return isRecord(cause) && cause.code === 'ENOENT'
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}
