import type { ClaraModelRef } from '@clara/api-contract'

/** A model variant staged for the composer's next send. */
export type StagedVariant = {
  variant: string
  modelID: string
  providerID: string
}

/** A thread mode staged for the composer's next send. */
export type StagedMode = {
  mode?: 'plan' | 'act'
  optionID?: string
  label?: string
}

/** Choices in the composer that wait for the next send. */
export type ComposerStaging = {
  agent?: string
  mode?: StagedMode
  variant?: StagedVariant
}

/** Stage an agent unless the thread already uses it. */
export function stageAgent(
  currentAgent: string | undefined,
  nextAgent: string
): string | undefined {
  return nextAgent === currentAgent ? undefined : nextAgent
}

/**
 * Stage a model variant for the next send. The owning model is stored with it
 * so a later model switch can drop a variant that no longer belongs to it.
 */
export function stageVariant(
  model: ClaraModelRef | undefined,
  currentVariant: string,
  nextVariant: string
): StagedVariant | undefined {
  if (!model || nextVariant === currentVariant) return undefined
  return { variant: nextVariant, modelID: model.id, providerID: model.providerID }
}

/** A staged variant only applies while its model is still the thread's model. */
export function stagedVariantMatchesModel(
  staged: StagedVariant | undefined,
  model: ClaraModelRef | undefined
): boolean {
  if (!staged || !model) return false
  return staged.modelID === model.id && staged.providerID === model.providerID
}

/** The variant the composer shows for the next send. */
export function selectedVariant(
  staged: StagedVariant | undefined,
  model: ClaraModelRef | undefined
): string {
  if (staged && stagedVariantMatchesModel(staged, model)) return staged.variant
  return model?.variant ?? 'default'
}
