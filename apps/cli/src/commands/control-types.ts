import type { HubApiClient } from '../hub/api.ts'

type Client = HubApiClient['client']

export type FeatureName = Parameters<Client['controls']['setFeature']>[0]['feature']
export type ConfigUpdate = Parameters<Client['config']['update']>[0]
export type HistoryUpdate = Parameters<Client['history']['updateSettings']>[0]
export type CasesUpdate = Parameters<Client['cases']['updateSettings']>[0]
export type CloudflareDeployInput = Parameters<Client['cloudflare']['deploy']>[0]
