import { useCallback, useState } from 'react'
import {
  readSidePanelAccordions,
  saveSidePanelAccordions,
  type SidePanelAccordion,
} from '@/lib/storage'

/** Open state for one side panel accordion, persisted across threads and remounts. */
export function usePersistentAccordion(section: SidePanelAccordion) {
  const [open, setOpenState] = useState(() => readSidePanelAccordions()[section])
  const setOpen = useCallback(
    (next: boolean) => {
      setOpenState(next)
      saveSidePanelAccordions({ ...readSidePanelAccordions(), [section]: next })
    },
    [section]
  )
  return [open, setOpen] as const
}
