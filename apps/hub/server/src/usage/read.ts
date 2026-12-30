import { claraPlanUsageOutputSchema, type ClaraPlanUsage } from '@clara/api-contract'
import type { HarnessManager } from '../harness/manager.ts'
import { locationQuery } from '../api/harness.ts'
import type { UsageReadInput } from './reminders.ts'

/** Read plan usage through the same adapter route the API exposes. */
export async function readAdapterPlanUsage(
  harness: HarnessManager,
  input: UsageReadInput,
  signal: AbortSignal
): Promise<ClaraPlanUsage | null> {
  const response = await harness.requestFor(
    input.harnessID,
    {
      method: 'GET',
      path: '/usage',
      search: locationQuery(input.directory),
    },
    signal
  )
  if (!response.ok) {
    const text = await response.text().catch(() => '')
    throw new Error(text.trim() || `The adapter responded with ${response.status}`)
  }
  const value: unknown = await response.json()
  const parsed = claraPlanUsageOutputSchema.safeParse(value)
  if (!parsed.success) throw new Error('The adapter returned invalid plan usage')
  return parsed.data.data
}
