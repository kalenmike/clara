import { homedir } from 'node:os'
import { join, sep } from 'node:path'
import { threadWorktree, type ArtifactSource } from '@clara/adapter-runtime'
import type { ClaraThreadMessage } from '@clara/api-contract'
import type { OpenCodeAccess } from './opencode.ts'

const PAGE = 100
/** Folders under OpenCode's data directory that hold its own state. */
const STATE = ['bin', 'log', 'snapshot', 'storage', 'tool-output']

/** What the shared artifact search needs from a thread. */
export async function loadArtifactSource(
  opencode: OpenCodeAccess,
  threadID: string,
  signal: AbortSignal
): Promise<ArtifactSource> {
  const session = await opencode.client.session.get({ sessionID: threadID }, { signal })
  const messages: ClaraThreadMessage[] = []
  let cursor: string | undefined
  do {
    const page = await opencode.client.message.list(
      { sessionID: threadID, limit: PAGE, ...(cursor ? { cursor } : {}) },
      { signal }
    )
    messages.push(...(page.data as ClaraThreadMessage[]))
    const next = page.cursor.next ?? undefined
    // OpenCode names a next page even after the last one, which is then empty.
    cursor = page.data.length === 0 || next === cursor ? undefined : next
  } while (cursor)

  const data = join(
    process.env.XDG_DATA_HOME?.trim() || join(homedir(), '.local', 'share'),
    'opencode'
  )
  const state = STATE.map((name) => join(data, name) + sep)
  const directory = session.location.directory
  const worktree = threadWorktree(directory, threadID)
  return {
    messages,
    directory,
    ...(worktree ? { worktree } : {}),
    ignore: (path) => state.some((prefix) => path.startsWith(prefix)),
  }
}
