import { useMemo } from 'react'
import type { ClaraRunningTool, ClaraThread } from '@clara/api-contract'
import { useRunningTools } from '@/features/running/use-running-tools'

const NO_WORK: ClaraRunningTool[] = []

/** Background work the harness still runs for one thread, even while it is idle. */
export function useThreadBackgroundWork(thread: ClaraThread | undefined): ClaraRunningTool[] {
  const threadID = thread?.id
  const harnessID = thread?.harnessID
  const { data } = useRunningTools(thread?.spaceID ? [thread.spaceID] : [])
  return useMemo(
    () =>
      data?.data.filter(
        (tool) => tool.background && tool.thread.id === threadID && tool.harnessID === harnessID
      ) ?? NO_WORK,
    [data, harnessID, threadID]
  )
}
