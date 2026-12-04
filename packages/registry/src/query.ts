/** Query parsing for package resolution. */

import {
  isRegistrySection,
  REGISTRY_PRODUCT_ID_PATTERN,
  REGISTRY_SOURCE_ID_PATTERN,
  REGISTRY_SECTIONS,
  type RegistrySection,
} from './types.ts'

export type RegistryQuery = {
  registry?: string
  provider?: string
  section?: RegistrySection
  product: string
}

export class RegistryQueryError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RegistryQueryError'
  }
}

/**
 * Parse one of:
 *   product
 *   section/product
 *   provider/section/product
 *   registry/provider/section/product
 */
export function parseRegistryQuery(input: string | RegistryQuery): RegistryQuery {
  if (typeof input !== 'string') return normalizeQuery(input)
  const parts = input
    .split('/')
    .map((part) => part.trim())
    .filter((part) => part.length > 0)

  if (parts.length === 1) return { product: expectProduct(parts[0]!) }
  if (parts.length === 2) {
    return { section: expectSection(parts[0]!), product: expectProduct(parts[1]!) }
  }
  if (parts.length === 3) {
    return {
      provider: expectId(parts[0]!, 'provider'),
      section: expectSection(parts[1]!),
      product: expectProduct(parts[2]!),
    }
  }
  if (parts.length === 4) {
    return {
      registry: expectId(parts[0]!, 'registry'),
      provider: expectId(parts[1]!, 'provider'),
      section: expectSection(parts[2]!),
      product: expectProduct(parts[3]!),
    }
  }
  throw new RegistryQueryError(
    `Invalid registry query "${input}". Use product, section/product, provider/section/product, or registry/provider/section/product.`
  )
}

export function formatRegistryQuery(query: RegistryQuery): string {
  return [query.registry, query.provider, query.section, query.product]
    .filter((part): part is string => Boolean(part))
    .join('/')
}

function normalizeQuery(query: RegistryQuery): RegistryQuery {
  if (!query.product) throw new RegistryQueryError('A registry query needs a product.')
  const result: RegistryQuery = { product: expectProduct(query.product) }
  if (query.registry !== undefined) result.registry = expectId(query.registry, 'registry')
  if (query.provider !== undefined) result.provider = expectId(query.provider, 'provider')
  if (query.section !== undefined) result.section = expectSection(query.section)
  return result
}

function expectProduct(value: string): string {
  return expectId(value, 'product')
}

function expectId(value: string, label: string): string {
  if (!REGISTRY_PRODUCT_ID_PATTERN.test(value) || !REGISTRY_SOURCE_ID_PATTERN.test(value)) {
    throw new RegistryQueryError(
      `Invalid ${label} "${value}". Use 1-32 lowercase letters, numbers, or dashes.`
    )
  }
  return value
}

function expectSection(value: string): RegistrySection {
  if (!isRegistrySection(value)) {
    throw new RegistryQueryError(
      `Invalid section "${value}". Use one of ${REGISTRY_SECTIONS.join(', ')}.`
    )
  }
  return value
}
