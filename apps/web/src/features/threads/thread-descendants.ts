import type { ClaraThread, ClaraThreadsResponse } from '@clara/api-contract'

type ChildPage = Pick<ClaraThreadsResponse, 'data' | 'cursor'>

export type ListThreadChildren = (parentID: string, cursor?: string) => Promise<ChildPage>

/** The server rejects page sizes above 100. */
export const THREAD_CHILD_PAGE_SIZE = 100

/**
 * Every thread below one thread, including nested sub-agent runs. The walk is
 * breadth-first so a running branch is reached before its siblings, and each
 * ID is visited once so a malformed parent link cannot loop forever. Forks
 * carry a parent ID but are separate top-level threads, so they are skipped.
 */
export async function collectThreadDescendants(
  list: ListThreadChildren,
  threadID: string
): Promise<ClaraThread[]> {
  const seen = new Set<string>([threadID])
  const descendants: ClaraThread[] = []
  let frontier = [threadID]

  while (frontier.length > 0) {
    const pages = await Promise.all(frontier.map((parentID) => listChildren(list, parentID, seen)))
    const next: string[] = []
    for (const children of pages) {
      for (const child of children) {
        descendants.push(child)
        next.push(child.id)
      }
    }
    frontier = next
  }

  return descendants
}

async function listChildren(
  list: ListThreadChildren,
  parentID: string,
  seen: Set<string>
): Promise<ClaraThread[]> {
  const children: ClaraThread[] = []
  let cursor: string | undefined

  do {
    const page = await list(parentID, cursor)
    for (const child of page.data) {
      if (child.fork || seen.has(child.id)) continue
      seen.add(child.id)
      children.push(child)
    }
    cursor = page.cursor?.next ?? undefined
  } while (cursor)

  return children
}
