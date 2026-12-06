type ThreadNode = {
  id: string
  fork?: unknown
}

type ThreadPage<T extends ThreadNode> = {
  data: readonly T[]
  cursor?: { next?: string | null } | null
}

export type ListThreadChildren<T extends ThreadNode> = (
  parentID: string,
  cursor?: string
) => Promise<ThreadPage<T>>

/** The server rejects page sizes above 100. */
export const THREAD_CHILD_PAGE_SIZE = 100

/**
 * Every thread below one thread, including nested sub-agent runs. The walk is
 * breadth-first so a running branch is reached before its siblings, and each
 * ID is visited once so a malformed parent link cannot loop forever. Forks
 * carry a parent ID but are separate top-level threads, so they are skipped.
 *
 * The optional `visited` set is shared across calls by callers that walk more
 * than one root. The function adds the root and every visited child to it.
 */
export async function collectThreadDescendants<T extends ThreadNode>(
  list: ListThreadChildren<T>,
  threadID: string,
  visited: Set<string> = new Set()
): Promise<T[]> {
  const seen = visited
  seen.add(threadID)
  const descendants: T[] = []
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

async function listChildren<T extends ThreadNode>(
  list: ListThreadChildren<T>,
  parentID: string,
  seen: Set<string>
): Promise<T[]> {
  const children: T[] = []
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
