import { z } from 'zod'

/** Registry source and provider identifiers are stable, lowercase ids. */
export const claraRegistrySourceIdSchema = z
  .string()
  .trim()
  .regex(/^[a-z0-9][a-z0-9-]{0,31}$/)

export const claraRegistryProviderSchema = z.string().trim().min(1).max(32)

export const claraRegistrySourceStatusSchema = z.enum([
  'ok',
  'unreachable',
  'invalid',
  'unsigned',
  'stale',
  'disabled',
  'unchecked',
])

export const claraRegistryCountsSchema = z.object({
  sections: z.number(),
  providers: z.number(),
  packages: z.number(),
  versions: z.number(),
  artifacts: z.number(),
  themes: z.number(),
  plugins: z.number(),
})

export const claraRegistrySourceSchema = z.object({
  id: claraRegistrySourceIdSchema,
  url: z.string(),
  priority: z.number(),
  trusted: z.boolean(),
  enabled: z.boolean(),
  publicKeyConfigured: z.boolean(),
  status: claraRegistrySourceStatusSchema,
  checkedAt: z.string().optional(),
  signed: z.boolean().optional(),
  verified: z.boolean().optional(),
  fromCache: z.boolean().optional(),
  stale: z.boolean().optional(),
  counts: claraRegistryCountsSchema.optional(),
  errors: z.array(z.string()),
})

export const claraRegistryShadowSchema = z.object({
  registryId: claraRegistrySourceIdSchema,
  version: z.string(),
})

/**
 * One verified theme file in the hub's catalog. The web client asks the hub for
 * the bytes separately so a custom registry is never fetched by the browser.
 */
export const claraThemeCatalogEntrySchema = z.object({
  registryId: claraRegistrySourceIdSchema,
  provider: claraRegistryProviderSchema,
  product: z.string(),
  version: z.string(),
  id: z.string(),
  name: z.string().optional(),
  variant: z.enum(['light', 'dark']).optional(),
  file: z.string(),
  sha256: z.string(),
  selected: z.boolean(),
  shadowedBy: claraRegistryShadowSchema.optional(),
  priority: z.number(),
  trusted: z.boolean(),
  signed: z.boolean(),
  stale: z.boolean(),
})

export type ClaraThemeCatalogEntry = z.infer<typeof claraThemeCatalogEntrySchema>

export const claraThemeCatalogSchema = z.object({
  provider: z.literal('clara'),
  checkedAt: z.string(),
  sources: z.array(claraRegistrySourceSchema),
  themes: z.array(claraThemeCatalogEntrySchema),
})

export type ClaraThemeCatalog = z.infer<typeof claraThemeCatalogSchema>

/** A theme document is registry-validated upstream; the API returns it verbatim. */
export const claraThemeFileSchema = z.record(z.string(), z.unknown())

export type ClaraThemeFile = z.infer<typeof claraThemeFileSchema>

/** Add or replace one registry source through the hub API. */
export const claraRegistrySourceCreateSchema = z.object({
  id: claraRegistrySourceIdSchema,
  url: z.string().trim().min(1),
  priority: z.number().int().optional(),
  trusted: z.boolean().optional(),
  enabled: z.boolean().optional(),
  /** `null` clears a stored key. */
  publicKey: z.string().nullable().optional(),
})

export type ClaraRegistrySourceCreate = z.infer<typeof claraRegistrySourceCreateSchema>

/** Edit one configured registry source. Omitted fields keep their values. */
export const claraRegistrySourceUpdateSchema = z.object({
  url: z.string().trim().min(1).optional(),
  priority: z.number().int().optional(),
  trusted: z.boolean().optional(),
  enabled: z.boolean().optional(),
  /** `null` clears a stored key. */
  publicKey: z.string().nullable().optional(),
})

export type ClaraRegistrySourceUpdate = z.infer<typeof claraRegistrySourceUpdateSchema>

/** The configured source list the panel and control plane read. */
export const claraRegistrySourcesSchema = z.object({
  /** Absolute path of `config.json`. */
  path: z.string(),
  provider: z.literal('clara'),
  checkedAt: z.string(),
  sources: z.array(claraRegistrySourceSchema),
  /** A config read error; the previously loaded config may still be used. */
  error: z.string().optional(),
})

export type ClaraRegistrySources = z.infer<typeof claraRegistrySourcesSchema>

/** Check one source and return its observed health. */
export const claraRegistrySourceResponseSchema = z.object({
  source: claraRegistrySourceSchema,
})

export type ClaraRegistrySourceResponse = z.infer<typeof claraRegistrySourceResponseSchema>

/** One package coordinate with the candidate that won across every source. */
export const claraRegistryPackageSchema = z.object({
  registryId: claraRegistrySourceIdSchema,
  provider: claraRegistryProviderSchema.optional(),
  section: z.enum(['core', 'interfaces', 'adapters', 'plugins', 'themes']),
  product: z.string(),
  name: z.string(),
  description: z.string().optional(),
  homepage: z.string().optional(),
  tags: z.array(z.string()).optional(),
  latestVersion: z.string(),
  publishedAt: z.string().optional(),
  versions: z.array(z.string()),
  sourceCount: z.number(),
  priority: z.number(),
  trusted: z.boolean(),
  signed: z.boolean(),
  stale: z.boolean(),
})

export type ClaraRegistryPackage = z.infer<typeof claraRegistryPackageSchema>

/** Every verified package coordinate the hub can expose to the Store. */
export const claraRegistryCatalogSchema = z.object({
  provider: z.literal('clara'),
  checkedAt: z.string(),
  packages: z.array(claraRegistryPackageSchema),
  sources: z.array(claraRegistrySourceSchema),
  error: z.string().optional(),
})

export type ClaraRegistryCatalog = z.infer<typeof claraRegistryCatalogSchema>
