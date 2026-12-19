import { z } from 'zod'

export const adapterInstallMethodSchema = z.enum(['local', 'ssh', 'docker'])

export const adapterInstallTransportSchema = z.enum(['local', 'relay', 'docker'])

export const claraHarnessPairingRequestSchema = z.object({
  kind: z.string().trim().min(1).max(64),
  /** Where the adapter will run; the hub uses it to choose the transport. */
  method: adapterInstallMethodSchema.optional(),
  /** How the adapter reaches the hub. Overrides the transport derived from method. */
  transport: adapterInstallTransportSchema.optional(),
  /** A direct WebSocket URL; allowed only for local and Docker transport. */
  wsUrl: z.string().trim().min(1).max(2_048).optional(),
  opencodeUrl: z.string().trim().min(1).max(2_048).optional(),
  harnessPath: z
    .string()
    .min(1)
    .max(2_048)
    .refine(
      (value) =>
        value.trim().length > 0 &&
        ![...value].some((character) => {
          const code = character.charCodeAt(0)
          return code <= 0x1f || code === 0x7f
        }),
      { message: 'The harness path is invalid' }
    )
    .optional(),
  /** Choose a specific resolved registry source instead of the winner. */
  registryId: z.string().trim().min(1).max(32).optional(),
})

export type ClaraHarnessPairingRequest = z.infer<typeof claraHarnessPairingRequestSchema>

export const claraHarnessPairingSchema = z.object({
  id: z.string(),
  kind: z.string(),
  label: z.string(),
  code: z.string(),
  transport: z.enum(['local', 'docker', 'relay']),
  wsUrl: z.string(),
  room: z.string(),
  fingerprint: z.string(),
  expiresAt: z.string(),
  createdAt: z.string(),
})

export type ClaraHarnessPairing = z.infer<typeof claraHarnessPairingSchema>

export const claraAdapterInstallArtifactSchema = z.object({
  url: z.string(),
  sha256: z.string(),
  size: z.number().optional(),
})

export const claraAdapterInstallManifestSchema = z.object({
  schemaVersion: z.literal(1),
  harness: z.string(),
  version: z.string(),
  publishedAt: z.string().optional(),
  install: z.string(),
  installSha256: z.string(),
  artifacts: z.record(z.string(), claraAdapterInstallArtifactSchema),
})

export type ClaraAdapterInstallManifest = z.infer<typeof claraAdapterInstallManifestSchema>

export const claraAdapterInstallManifestResponseSchema = z.object({
  manifest: claraAdapterInstallManifestSchema,
  /** The registry source and provider that supplied the winning candidate. */
  registryId: z.string().optional(),
  provider: z.string().optional(),
  sourceUrl: z.string().optional(),
})

export type ClaraAdapterInstallManifestResponse = z.infer<
  typeof claraAdapterInstallManifestResponseSchema
>

export const claraHarnessPairingResponseSchema = z.object({
  pairing: claraHarnessPairingSchema,
  manifest: claraAdapterInstallManifestSchema.optional(),
  command: z.string().optional(),
  deepLink: z.string(),
  /** The registry source and provider the offer resolved to. */
  registryId: z.string().optional(),
  provider: z.string().optional(),
  sourceUrl: z.string().optional(),
})

export type ClaraHarnessPairingResponse = z.infer<typeof claraHarnessPairingResponseSchema>
