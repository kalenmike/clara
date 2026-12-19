export type LifecycleAction = 'start' | 'stop' | 'restart'
export type LifecycleScope = 'all' | 'services' | 'adapters' | 'runners'
export type LifecycleResourceKind = 'service' | 'adapter' | 'runner'
export type LifecycleResourceState = 'running' | 'stopped' | 'failed' | 'unreachable'

/** One resource outcome from a lifecycle operation. */
export type LifecycleItemResult = {
  kind: LifecycleResourceKind
  name: string
  state: LifecycleResourceState
  /** The persisted desired intent after the operation. */
  desired: boolean
  /** The resource already matched the requested state. */
  already: boolean
  error?: string
}

export type LifecycleResult = {
  action: LifecycleAction
  scope: LifecycleScope
  ok: boolean
  code: number
  items: LifecycleItemResult[]
  failures: LifecycleItemResult[]
  /** Resources still alive after a stop or failed stop phase. */
  survivors: string[]
}

export function isFailure(item: LifecycleItemResult): boolean {
  return item.state === 'failed' || item.state === 'unreachable'
}

export function lifecycleResult(
  action: LifecycleAction,
  scope: LifecycleScope,
  items: readonly LifecycleItemResult[],
  options: { survivors?: readonly string[] } = {}
): LifecycleResult {
  const failures = items.filter(isFailure)
  const survivors = options.survivors
    ? [...new Set(options.survivors)]
    : action === 'stop' || action === 'restart'
      ? failures.map((item) => item.name)
      : []
  const ok = failures.length === 0 && survivors.length === 0
  return { action, scope, ok, code: ok ? 0 : 1, items: [...items], failures, survivors }
}

export function combineResults(
  action: LifecycleAction,
  scope: LifecycleScope,
  results: readonly LifecycleResult[],
  options: { survivors?: readonly string[] } = {}
): LifecycleResult {
  const items = results.flatMap((result) => result.items)
  const failures = items.filter(isFailure)
  const survivors = [
    ...new Set([...results.flatMap((result) => result.survivors), ...(options.survivors ?? [])]),
  ]
  const ok = results.every((result) => result.ok) && failures.length === 0 && survivors.length === 0
  return { action, scope, ok, code: ok ? 0 : 1, items, failures, survivors }
}
