import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { selfEntry } from './service.ts'

/**
 * The hub-facing daemon entry of an adapter. Pass the `import.meta.url` of a
 * module that sits beside the adapter's `index` entry.
 */
export function adapterDaemonEntry(moduleUrl: string): string {
  // A compiled adapter is its own daemon entry.
  if (!selfEntry()) return process.execPath
  const source = fileURLToPath(new URL('./index.ts', moduleUrl))
  const built = fileURLToPath(new URL('./index.js', moduleUrl))
  return existsSync(built) ? built : source
}
