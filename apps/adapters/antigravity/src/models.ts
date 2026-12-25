import type { ClaraModel, ClaraModelRef } from '@clara/api-contract'
import type { AcpSessionState } from './acp/types.ts'

export const PROVIDER_ID = 'antigravity'

/** Used until a session reports the real window of its selected model. */
const DEFAULT_CONTEXT = 1_048_576
const DEFAULT_OUTPUT = 65_536

/**
 * Antigravity lists `<model>-<level>` IDs beside separate model and thinking
 * level options. Clara shows one model with its levels as variants.
 */
export function toModels(state: AcpSessionState, context = DEFAULT_CONTEXT): ClaraModel[] {
  const option = state.configOptions?.find((item) => item.id === 'model')
  const available = state.models?.availableModels ?? []
  return (option?.options ?? []).map(({ value, name }) => ({
    id: value,
    modelID: value,
    providerID: PROVIDER_ID,
    canonical: value,
    name: name ?? value,
    capabilities: { tools: true, input: ['text', 'image'], output: ['text'] },
    variants: available
      .filter(({ modelId }) => modelId.startsWith(`${value}-`))
      .map(({ modelId }) => modelId.slice(value.length + 1))
      // A longer model name can share this prefix; levels are single words.
      .filter((level) => !level.includes('-'))
      .map((id) => ({ id })),
    time: { released: 0 },
    cost: [],
    status: 'active',
    enabled: true,
    limit: { context, output: DEFAULT_OUTPUT },
  }))
}

export function modelRef(model: string, effort?: string): ClaraModelRef {
  return { id: model, providerID: PROVIDER_ID, ...(effort ? { variant: effort } : {}) }
}

export function optionValue(
  state: Pick<AcpSessionState, 'configOptions'>,
  id: string
): string | undefined {
  return state.configOptions?.find((option) => option.id === id)?.currentValue
}
