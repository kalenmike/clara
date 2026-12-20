import type { GitCommit } from '@clara/api-contract'
import { forwardResultTo, type ForwardRequest } from './harness.ts'
import type { ApiDependencies } from './context.ts'
import { resolveHarnessForDirectory } from './harness-scope.ts'

export type GitLogInput = {
  directory: string
  harnessID?: string
  base: string
}

export async function loadGitLog(
  deps: ApiDependencies,
  input: GitLogInput,
  signal: AbortSignal
): Promise<GitCommit[]> {
  const search = new URLSearchParams()
  search.set('directory', input.directory)
  search.set('base', input.base)
  const request: ForwardRequest = {
    method: 'GET',
    path: '/git/log',
    search: `?${search.toString()}`,
  }
  const harnessID = resolveHarnessForDirectory(deps, input.directory, input.harnessID)
  return forwardResultTo<GitCommit[]>(deps, harnessID, request, signal)
}
