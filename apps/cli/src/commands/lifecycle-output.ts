import type { ClaraPaths } from '../paths.ts'
import type { LifecycleResult } from '../lifecycle/index.ts'
import { isServiceName } from '../service/specs.ts'
import { logTail } from '../service/lifecycle.ts'
import { dim } from '../ui/color.ts'
import { failure, success, warn } from '../ui/index.ts'

/** Print concise lifecycle outcomes and failures with service log tails. */
export function printLifecycleResult(result: LifecycleResult, paths: ClaraPaths): number {
  for (const item of result.items) {
    if (item.state === 'failed' || item.state === 'unreachable' || item.error !== undefined) {
      console.error(failure(`${item.kind} ${item.name}: ${item.error ?? item.state}`))
      if (item.kind === 'service' && isServiceName(item.name)) {
        const tail = logTail(paths, item.name, 15)
        if (tail) console.error(dim(`--- ${item.name} ---\n${tail}`))
      }
      continue
    }
    if (item.already) continue
    console.log(success(`${item.kind} ${item.name}: ${item.state}`))
  }
  if (result.survivors.length > 0) {
    console.error(warn(`Still running: ${result.survivors.join(', ')}.`))
  }
  if (result.ok === false) return result.code
  if (result.scope === 'all') {
    const labels: Record<string, string> = {
      start: 'Clara is running.',
      stop: 'Stopped all Clara resources.',
      restart: 'Clara restarted.',
    }
    console.log(success(labels[result.action] ?? `Clara ${result.action} complete.`))
  } else {
    const labels: Record<string, string> = {
      start: `Started ${result.scope}.`,
      stop: `Stopped ${result.scope}.`,
      restart: `Restarted ${result.scope}.`,
    }
    console.log(success(labels[result.action] ?? `${result.action} ${result.scope} complete.`))
  }
  return result.code
}
