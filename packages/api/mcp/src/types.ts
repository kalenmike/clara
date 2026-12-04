export type SessionListQuery = {
  limit?: number
  order?: 'asc' | 'desc'
  search?: string
  parentID?: string
  archived?: boolean
  directory?: string
  /** One Clara project (a directory grouped across harnesses). */
  project?: string
  /** One Clara space; fans out across every project in it. */
  space?: string
  subpath?: string
  cursor?: string
}

export type MessageType =
  | 'compaction'
  | 'user'
  | 'synthetic'
  | 'agent-switched'
  | 'model-switched'
  | 'location-switched'
  | 'system'
  | 'skill'
  | 'shell'
  | 'assistant'
  | 'idle'

export type MessageListQuery = {
  order?: 'asc' | 'desc'
  limit?: number
  cursor?: string
  type?: MessageType
}

export type FileFindQuery = {
  directory?: string
  query: string
  type?: 'file' | 'directory'
  limit?: number
}

export type FileListQuery = {
  directory?: string
  path?: string
}

export type FileReadQuery = {
  directory?: string
  path: string
}

export type VcsDiffQuery = {
  directory?: string
  mode: 'working' | 'branch' | 'committed'
  base?: string
  context?: number
}

export type GitLogQuery = {
  directory: string
  since: number
  until?: number
}

/**
 * Read-only view of the Clara hub API. The MCP never exposes mutations.
 */
export interface ClaraApiReadBackend {
  info(): Promise<unknown>
  openapi(): Promise<unknown>
  harnessInfo(harnessID: string): Promise<unknown>
  spaces(input?: { archived?: boolean }): Promise<unknown>
  sessions(input?: SessionListQuery): Promise<unknown>
  activeSessions(): Promise<unknown>
  session(sessionID: string): Promise<unknown>
  messages(sessionID: string, input?: MessageListQuery): Promise<unknown>
  permissions(input?: { directory?: string }): Promise<unknown>
  forms(sessionID: string): Promise<unknown>
  inbox(sessionID: string): Promise<unknown>
  agents(harnessID: string): Promise<unknown>
  models(harnessID: string): Promise<unknown>
  providers(harnessID: string): Promise<unknown>
  commands(harnessID: string): Promise<unknown>
  skills(input: { harnessID: string; directory?: string }): Promise<unknown>
  references(input: { harnessID: string; directory?: string }): Promise<unknown>
  location(directory?: string): Promise<unknown>
  files(input: FileFindQuery): Promise<unknown>
  fileList(input: FileListQuery): Promise<unknown>
  fileRead(input: FileReadQuery): Promise<unknown>
  vcs(directory?: string): Promise<unknown>
  vcsBase(directory?: string): Promise<unknown>
  vcsStatus(directory?: string): Promise<unknown>
  vcsDiff(input: VcsDiffQuery): Promise<unknown>
  worktrees(input?: { space?: string; project?: string }): Promise<unknown>
  gitLog(input: GitLogQuery): Promise<unknown>
}
