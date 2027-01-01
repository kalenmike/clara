import type { PanelControls, PanelHarnessMutationResponse } from '@clara/shared-types'
import type { HarnessManager } from '../harness/manager.ts'
import { harnessList, harnessState } from '../panel/harness.ts'

export function harnessMutation(
  harness: HarnessManager,
  controls: PanelControls
): PanelHarnessMutationResponse {
  const control = controls.features.find((feature) => feature.name === 'opencode')
  return {
    harnesses: harnessList(harness),
    harness: harnessState(harness, control ?? { desired: false, effective: false }),
  }
}
