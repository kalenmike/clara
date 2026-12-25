import { mkdirSync } from 'node:fs'
import { agyEnv } from '../discover.ts'
import { AcpClient } from './client.ts'

const IDLE_MS = 5 * 60_000

/**
 * One shared `agy acp` child for work that runs no agent and creates no
 * session, such as listing and reading conversations. Tasks run one at a time,
 * because a session load replays history as notifications.
 *
 * A new or forked session keeps its process's directory as a second workspace
 * for good, and Auto mode approves edits in every workspace. Sessions are
 * therefore only created through `runIn`, and the shared child runs in an empty
 * directory so that a mistake here cannot expose the user's files.
 */
export class AcpControl {
  private readonly binary: string
  private readonly directory: string
  private client?: AcpClient
  private tail: Promise<unknown> = Promise.resolve()
  private idle?: NodeJS.Timeout
  private closed = false

  constructor(binary: string, directory: string) {
    this.binary = binary
    this.directory = directory
  }

  run<T>(task: (client: AcpClient) => Promise<T>): Promise<T> {
    const result = this.tail.then(async () => {
      clearTimeout(this.idle)
      try {
        return await task(await this.open())
      } finally {
        this.idle = setTimeout(() => void this.stop(), IDLE_MS)
        this.idle.unref?.()
      }
    })
    this.tail = result.catch(() => {})
    return result
  }

  /** Run a task that creates a session in a short-lived child started in `cwd`. */
  async runIn<T>(cwd: string, task: (client: AcpClient) => Promise<T>): Promise<T> {
    const client = await AcpClient.start({ binary: this.binary, cwd, env: agyEnv() })
    try {
      return await task(client)
    } finally {
      await client.close()
    }
  }

  /**
   * Stop the child after its running task; the next one starts a new child. A
   * process keeps listing conversations that another process deleted.
   */
  reset(): Promise<void> {
    const result = this.tail.then(() => this.stop())
    this.tail = result.catch(() => {})
    return result
  }

  async close(): Promise<void> {
    this.closed = true
    clearTimeout(this.idle)
    await this.stop()
  }

  private async open(): Promise<AcpClient> {
    if (this.closed) throw new Error('The adapter is shutting down')
    if (!this.client?.alive) {
      mkdirSync(this.directory, { recursive: true, mode: 0o700 })
      this.client = await AcpClient.start({
        binary: this.binary,
        cwd: this.directory,
        env: agyEnv(),
      })
    }
    return this.client
  }

  private async stop(): Promise<void> {
    const { client } = this
    this.client = undefined
    await client?.close()
  }
}

/** Release a session the shared child opened. Closing keeps its history. */
export async function closeSession(client: AcpClient, sessionId: string): Promise<void> {
  await client.request('session/close', { sessionId }).catch(() => {})
}
