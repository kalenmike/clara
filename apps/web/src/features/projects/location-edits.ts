import type { ClaraProjectLocation } from '@clara/api-contract'

export type LocationDraft = { label: string; directory: string }

export type LocationEdit = {
  locationID: string
  label?: string | null
  directory?: string
}

export function locationDraft(location: ClaraProjectLocation): LocationDraft {
  return { label: location.label ?? '', directory: location.directory }
}

/** The saved fields a draft changes, or nothing when it matches the location. */
export function locationEdit(
  location: ClaraProjectLocation,
  draft: LocationDraft
): LocationEdit | undefined {
  const label = draft.label.trim()
  const directory = draft.directory.trim()
  const edit: LocationEdit = {
    locationID: location.id,
    ...(label !== (location.label ?? '').trim() ? { label: label || null } : {}),
    ...(directory && directory !== location.directory ? { directory } : {}),
  }
  return edit.label === undefined && edit.directory === undefined ? undefined : edit
}
