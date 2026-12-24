import type { ClaraModelRef } from '@clara/api-contract'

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
  /** The model and variant to switch to. */
  model?: ClaraModelRef
}

/** Stage an agent unless the thread already uses it. */
export function stageAgent(
  currentAgent: string | undefined,
  nextAgent: string
): string | undefined {
  return nextAgent === currentAgent ? undefined : nextAgent
}

/** The variant a reference uses; a missing one is the model's default. */
export function modelVariant(model: ClaraModelRef | undefined): string {
  return model?.variant ?? 'default'
}

/** Whether two references name the same model and variant. */
export function sameModel(left: ClaraModelRef | undefined, right: ClaraModelRef | undefined) {
  if (!left || !right) return left === right
  return (
    left.id === right.id &&
    left.providerID === right.providerID &&
    modelVariant(left) === modelVariant(right)
  )
}

/** Stage a model and variant unless the thread already uses them. */
export function stageModel(
  current: ClaraModelRef | undefined,
  next: { id: string; providerID: string; variant?: string }
): ClaraModelRef | undefined {
  const model: ClaraModelRef = {
    id: next.id,
    providerID: next.providerID,
    ...(next.variant && next.variant !== 'default' ? { variant: next.variant } : {}),
  }
  return sameModel(current, model) ? undefined : model
}
