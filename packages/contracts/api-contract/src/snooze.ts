import { z } from 'zod'

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS

/** Mirrors `SNOOZE_DURATIONS_MS` in shared types, which this package cannot import. */
const SNOOZE_DURATIONS_MS: readonly number[] = [
  30 * MINUTE_MS,
  HOUR_MS,
  4 * HOUR_MS,
  DAY_MS,
  3 * DAY_MS,
  7 * DAY_MS,
]

export const claraHubSnoozeSettingsSchema = z
  .strictObject({
    durationMs: z
      .number()
      .int()
      .refine((value) => SNOOZE_DURATIONS_MS.includes(value), {
        message: `Must be one of ${SNOOZE_DURATIONS_MS.join(', ')} milliseconds`,
      }),
  })
  .meta({ id: 'ClaraHubSnoozeSettings' })

export type ClaraHubSnoozeSettings = z.infer<typeof claraHubSnoozeSettingsSchema>
