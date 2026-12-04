export const ADAPTER_KINDS = ['opencode', 'claude', 'pi'] as const
export type AdapterKind = (typeof ADAPTER_KINDS)[number]

export function isAdapterKind(value: string): value is AdapterKind {
  return (ADAPTER_KINDS as readonly string[]).includes(value)
}
