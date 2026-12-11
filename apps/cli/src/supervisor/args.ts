import type { ServiceName } from '../ports.ts'
import { defaultServices } from '../service/lifecycle.ts'
import { isServiceName } from '../service/specs.ts'

/**
 * Resolve the hidden `__supervise` invocation.
 *
 * A login service starts the supervisor with no targets and expects the
 * default stack. An explicit but empty or unknown list stays empty so the
 * supervisor reports it instead of silently starting everything.
 */
export function superviseServices(args: readonly string[]): ServiceName[] {
  let values: string[] = []
  let explicit = false
  for (const arg of args) {
    if (arg.startsWith('--services=')) {
      explicit = true
      values = arg.slice('--services='.length).split(',')
      continue
    }
    if (arg === '--services') {
      explicit = true
      continue
    }
    if (arg.startsWith('-')) continue
    explicit = true
    values.push(arg)
  }

  if (!explicit) return defaultServices()
  return values.map((value) => value.trim()).filter(isServiceName)
}
