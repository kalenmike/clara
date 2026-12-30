import { z } from 'zod'

export const claraHubYoloSettingsSchema = z
  .strictObject({
    /** The hub approves every permission request from every harness while true. */
    enabled: z.boolean(),
  })
  .meta({ id: 'ClaraHubYoloSettings' })

export type ClaraHubYoloSettings = z.infer<typeof claraHubYoloSettingsSchema>
