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
