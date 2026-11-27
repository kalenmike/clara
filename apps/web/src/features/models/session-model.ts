import type { ClaraModelRef } from '@clara/api-contract'

type SessionModelState = 'ready' | 'missing' | 'hidden'

/**
 * A session model is usable only when both halves of its reference are present.
 * The composer treats a missing or hidden model as a hard send block.
 */
export function sessionModelState(
  model: Pick<ClaraModelRef, 'id' | 'providerID'> | undefined,
  hidden: boolean
): SessionModelState {
  if (!model?.id || !model.providerID) return 'missing'
  return hidden ? 'hidden' : 'ready'
}
