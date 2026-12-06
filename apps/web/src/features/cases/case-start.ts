import type { ClaraCaseDetail, ClaraProject, ClaraProjectLocation } from '@clara/api-contract'
import { isLocationStartable, projectLocations } from '@/features/projects/project-locations'

export type CaseStartModel = { id: string; providerID: string }

/** Locations under the Case's Project that can start a thread right now. */
export function caseStartableLocations(
  project: ClaraProject | null | undefined
): ClaraProjectLocation[] {
  return projectLocations(project).filter(isLocationStartable)
}

/**
 * The options every Case thread start passes. Notes become unsent composer
 * text, including an empty string so an unrelated empty draft is never reused.
 */
export function caseStartThreadOptions(detail: ClaraCaseDetail, model?: CaseStartModel) {
  return {
    caseID: detail.case.id,
    draftText: detail.notes,
    ...(model ? { model } : {}),
  }
}
