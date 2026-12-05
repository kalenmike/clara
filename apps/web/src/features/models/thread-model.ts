import type { ClaraModelRef } from '@clara/api-contract'

type ThreadModelState = 'ready' | 'missing' | 'hidden'

/**
 * A thread model is usable only when both halves of its reference are present.
 * The composer treats a missing or hidden model as a hard send block.
 */
export function threadModelState(
  model: Pick<ClaraModelRef, 'id' | 'providerID'> | undefined,
  hidden: boolean
): ThreadModelState {
  if (!model?.id || !model.providerID) return 'missing'
  return hidden ? 'hidden' : 'ready'
}
