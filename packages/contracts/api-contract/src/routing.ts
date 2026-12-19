import { z } from 'zod'
import { claraRoutingScopeTypeSchema } from './routing-shared.ts'

export {
  claraRoutingScopeTypeSchema,
  claraRoutingScopeTypes,
  type ClaraRoutingScopeType,
} from './routing-shared.ts'

/** One persisted engine routing scope as the hub reads it. */
export const claraRoutingScopeSchema = z.object({
  scopeType: claraRoutingScopeTypeSchema,
  scopeId: z.string(),
  /** Empty when the scope inherits the value from a less specific layer. */
  adapter: z.string(),
  provider: z.string(),
  model: z.string(),
  updatedAt: z.string(),
})

export type ClaraRoutingScope = z.infer<typeof claraRoutingScopeSchema>

/** Engine routing defaults for one workspace. */
export const claraRoutingDefaultsSchema = z.object({
  workspace: z.string(),
  scopes: z.array(claraRoutingScopeSchema),
  /** Present when the engine is unreachable or a scope could not be read. */
  warning: z.string().optional(),
})

export type ClaraRoutingDefaults = z.infer<typeof claraRoutingDefaultsSchema>

/**
 * A routing edit. Empty selection values clear the scope row so it inherits
 * again. Sending an empty selection for an existing scope removes it.
 */
export const claraRoutingUpdateSchema = z.object({
  workspace: z.string().optional(),
  scopeType: claraRoutingScopeTypeSchema,
  scopeId: z.string().optional(),
  adapter: z.string().optional(),
  provider: z.string().optional(),
  model: z.string().optional(),
})

export type ClaraRoutingUpdate = z.infer<typeof claraRoutingUpdateSchema>

export const claraRoutingCatalogModelSchema = z.object({
  id: z.string(),
  name: z.string(),
  providerID: z.string(),
  enabled: z.boolean(),
})

export type ClaraRoutingCatalogModel = z.infer<typeof claraRoutingCatalogModelSchema>

export const claraRoutingCatalogProviderSchema = z.object({
  id: z.string(),
  name: z.string(),
  models: z.array(claraRoutingCatalogModelSchema),
})

export type ClaraRoutingCatalogProvider = z.infer<typeof claraRoutingCatalogProviderSchema>

/** The on-demand provider/model catalog for one harness kind. */
export const claraRoutingCatalogSchema = z.object({
  kind: z.string(),
  providers: z.array(claraRoutingCatalogProviderSchema),
  /** Present when no online adapter of that kind could provide models. */
  warning: z.string().optional(),
})

export type ClaraRoutingCatalog = z.infer<typeof claraRoutingCatalogSchema>
