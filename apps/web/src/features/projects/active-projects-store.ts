import {
  ACTIVE_PROJECTS_KEY,
  normalizeActiveProjectIDs,
  readActiveProjects,
  saveActiveProjects,
} from '@/lib/storage'
import { sameProjectIDs } from '@/features/projects/active-projects'

let current: string[] | null = null
const listeners = new Set<() => void>()

function emit(): void {
  for (const listener of listeners) listener()
}

/** The shared selection, read once from storage and kept in sync across surfaces. */
export function getActiveProjects(): string[] {
  current ??= readActiveProjects()
  return current
}

export function setActiveProjects(next: readonly string[]): void {
  const normalized = normalizeActiveProjectIDs(next)
  if (sameProjectIDs(normalized, getActiveProjects())) return
  current = normalized
  saveActiveProjects(normalized)
  emit()
}

export function subscribeActiveProjects(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

if (typeof window !== 'undefined') {
  // Two Clara windows share the same device preference.
  window.addEventListener('storage', (event) => {
    if (event.key !== ACTIVE_PROJECTS_KEY) return
    current = readActiveProjects()
    emit()
  })
}
