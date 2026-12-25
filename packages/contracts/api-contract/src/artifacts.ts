import { z } from 'zod'
import { passthroughObject } from './schema.ts'

/** The largest artifact one read returns whole, in bytes. */
export const CLARA_ARTIFACT_MAX_BYTES = 5 * 1024 * 1024

/**
 * A file outside the project that a thread's agent made or changed. Clients
 * open it by `id`, which names the file and never where the bytes come from.
 */
export const claraArtifactSchema = passthroughObject({
  id: z.string(),
  name: z.string(),
  /** Absolute path on the harness machine. */
  path: z.string(),
  mime: z.string(),
  size: z.number(),
  modified: z.number(),
}).meta({ id: 'ClaraArtifact' })

export const claraArtifactListOutputSchema = passthroughObject({
  data: z.array(claraArtifactSchema),
  truncated: z.boolean().optional(),
}).meta({ id: 'ClaraArtifactListOutput' })

export const claraArtifactContentSchema = passthroughObject({
  ...claraArtifactSchema.shape,
  encoding: z.enum(['utf8', 'base64']),
  content: z.string(),
  /** The content is a prefix, or empty when the file is too large to send. */
  truncated: z.boolean(),
}).meta({ id: 'ClaraArtifactContent' })

export const claraArtifactReadOutputSchema = passthroughObject({
  data: claraArtifactContentSchema,
}).meta({ id: 'ClaraArtifactReadOutput' })

export type ClaraArtifact = z.infer<typeof claraArtifactSchema>
export type ClaraArtifactListOutput = z.infer<typeof claraArtifactListOutputSchema>
export type ClaraArtifactContent = z.infer<typeof claraArtifactContentSchema>
export type ClaraArtifactReadOutput = z.infer<typeof claraArtifactReadOutputSchema>
