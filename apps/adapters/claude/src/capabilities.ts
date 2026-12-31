/** Capabilities advertised to the hub for the Claude Code adapter. */
export const CLAUDE_CAPABILITIES = {
  projects: { list: true, update: true, archive: false, unarchive: false, delete: false },
  threads: {
    list: true,
    create: true,
    update: true,
    delete: true,
    fork: true,
    move: true,
    view: true,
    prompt: true,
    synthetic: true,
    command: true,
    interrupt: true,
    compact: true,
    agent: true,
    mode: true,
    model: true,
    context: true,
  },
  messages: true,
  forms: true,
  inbox: true,
  /** Lists running background work at `/harness/v1/threads/background`. */
  background: true,
  /** Stops one background task at `/harness/v1/threads/:threadID/background/:workID/stop`. */
  backgroundStop: true,
  permissions: true,
  catalog: {
    agents: true,
    models: true,
    providers: true,
    commands: true,
    skills: true,
    references: true,
  },
  files: { find: true, list: true, read: true, artifacts: true },
  directories: { list: true, create: true },
  vcs: true,
  git: true,
  events: true,
  maintenance: { update: true },
  host: { metrics: true },
  /** Reports subscription plan usage at `/harness/v1/usage`. */
  usage: true,
  /** Depends on the model and settings, so each thread reports `todoTool`. */
  todos: false,
}
