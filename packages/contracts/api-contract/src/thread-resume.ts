import { z } from 'zod'

/** Whether the hub restarts threads whose run was cut off by an outage. */
export const claraHubThreadResumeSettingsSchema = z
  .strictObject({ enabled: z.boolean() })
  .meta({ id: 'ClaraHubThreadResumeSettings' })

export type ClaraHubThreadResumeSettings = z.infer<typeof claraHubThreadResumeSettingsSchema>
