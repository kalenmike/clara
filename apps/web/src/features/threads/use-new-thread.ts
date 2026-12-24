import { useCallback, useMemo } from 'react'
import type { ClaraProject, ClaraSpace } from '@clara/api-contract'
import { resolveNewThreadTarget } from '@/features/projects/new-thread-target'
import { useStartThread } from '@/features/threads/use-start-thread'
import { useThreads } from '@/features/threads/use-threads'
import { readLastLocation, readLastProject } from '@/lib/storage'

/**
 * The New thread action. It never asks: it opens the composer in the expected
 * project, where a draft can still change project, harness, and model.
 */
export function useNewThread(space: ClaraSpace | null | undefined) {
  const threads = useThreads(space?.id ?? null, '', Boolean(space)).data?.data
  const resolve = useCallback(
    (project?: ClaraProject) => {
      if (!space) return undefined
      const scope = project ? { ...space, defaultProjectID: undefined, projects: [project] } : space
      return resolveNewThreadTarget(scope, {
        lastProjectID: project?.id ?? readLastProject(space.id),
        lastLocationID: readLastLocation,
        threads,
      })
    },
    [space, threads]
  )
  const target = useMemo(() => resolve(), [resolve])
  const { startThread, pending } = useStartThread({
    spaceID: space?.id,
    space: space ?? undefined,
    location: target?.location,
  })
  const startNew = useCallback(
    (project?: ClaraProject) => {
      // Storage may have changed since the last render, so resolve on click.
      const next = resolve(project)
      if (next) void startThread(next.location, { fallback: next.fallback })
    },
    [resolve, startThread]
  )
  return { startNew, canStart: target !== undefined, pending }
}
