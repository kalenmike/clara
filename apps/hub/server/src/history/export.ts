import { createHash, randomUUID } from 'node:crypto'
import {
  closeSync,
  createReadStream,
  createWriteStream,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createGunzip, createGzip } from 'node:zlib'
import { claraThreadMessageSchema, type ClaraThreadMessage } from '@clara/api-contract'
import { toHistoryThread } from './dto.ts'
import type { HistoryExportRecord, HistoryStore, HistoryThreadRecord } from './store.ts'

const EXPORT_DIR_MODE = 0o700
const EXPORT_FILE_MODE = 0o600
const SAFE_SEGMENT = /^[A-Za-z0-9._-]{1,128}$/

export type HistoryExportScope = {
  spaceID?: string
  projectID?: string
  harnessID?: string
}

export type HistoryExportInput = {
  scope?: HistoryExportScope
  /** Clear message rows after the files are written and verified. Default true. */
  clear?: boolean
}

export class HistoryExportBusyError extends Error {
  readonly code = 'history_export_busy'
}

export class HistoryExportEmptyError extends Error {
  readonly code = 'history_export_empty'
}

export type HistoryExporterOptions = {
  store: HistoryStore
  dataDir: string
  log?: (message: string, detail?: unknown) => void
}

/**
 * Write retained transcripts as per-thread NDJSON gzip files, then clear the
 * message rows while keeping the thread tombstone and watermarks. Per-thread
 * files keep a later tombstone render from decompressing the whole export.
 */
export class HistoryExporter {
  private readonly store: HistoryStore
  private readonly root: string
  private readonly log?: (message: string, detail?: unknown) => void
  private readonly tasks = new Set<Promise<void>>()
  private exporting = false

  constructor(options: HistoryExporterOptions) {
    this.store = options.store
    this.root = join(options.dataDir, 'history', 'exports')
    this.log = options.log
  }

  start(input: HistoryExportInput = {}): HistoryExportRecord {
    this.recoverInterrupted()
    if (this.exporting) throw new HistoryExportBusyError('A history export is already running.')
    const threads = this.store.listForExport(input.scope ?? {})
    if (threads.length === 0) {
      throw new HistoryExportEmptyError('There is no complete retained history to export.')
    }
    const record = this.store.createExport({
      id: randomUUID(),
      createdAt: Date.now(),
      status: 'writing',
      scope: input.scope ?? {},
    })
    this.exporting = true
    const task = this.run(record.id, threads, input.clear ?? true)
      .catch((cause) => {
        this.log?.('history export failed', cause)
      })
      .finally(() => {
        this.exporting = false
        this.tasks.delete(task)
      })
    this.tasks.add(task)
    return record
  }

  list(limit = 50): HistoryExportRecord[] {
    return this.store.listExports(limit)
  }

  get(id: string): HistoryExportRecord | undefined {
    return this.store.export(id)
  }

  /** The on-disk file for one exported thread, or undefined when it is gone. */
  threadFile(exportID: string, threadID: string): string | undefined {
    const entry = this.store.exportThread(exportID, threadID)
    if (!entry || !existsSync(entry.path)) return undefined
    const path = resolve(entry.path)
    if (!path.startsWith(`${resolve(this.root)}${sep}`)) return undefined
    return path
  }

  /** Read one exported thread back for a read-only render or raw download. */
  async threadMessages(
    exportID: string,
    threadID: string
  ): Promise<ClaraThreadMessage[] | undefined> {
    const path = this.threadFile(exportID, threadID)
    if (!path) return undefined
    const messages: ClaraThreadMessage[] = []
    const input = createReadStream(path).pipe(createGunzip())
    let buffer = ''
    for await (const chunk of input) {
      buffer += chunk.toString('utf8')
      let newline = buffer.indexOf('\n')
      while (newline >= 0) {
        const line = buffer.slice(0, newline).trim()
        buffer = buffer.slice(newline + 1)
        if (line) {
          const parsed = JSON.parse(line) as { type?: string; message?: unknown }
          if (parsed.type === 'message') {
            const result = claraThreadMessageSchema.safeParse(parsed.message)
            if (result.success) messages.push(result.data)
          }
        }
        newline = buffer.indexOf('\n')
      }
    }
    const tail = buffer.trim()
    if (tail) {
      const parsed = JSON.parse(tail) as { type?: string; message?: unknown }
      if (parsed.type === 'message') {
        const result = claraThreadMessageSchema.safeParse(parsed.message)
        if (result.success) messages.push(result.data)
      }
    }
    return messages
  }

  async stop(): Promise<void> {
    await Promise.allSettled([...this.tasks])
  }

  /** A hub stop during an export leaves a writing record; fail and clean it. */
  private recoverInterrupted(): void {
    for (const record of this.store.listExports(200)) {
      if (record.status !== 'writing') continue
      this.store.deleteExportThreads(record.id)
      this.store.updateExport(record.id, {
        status: 'failed',
        completedAt: Date.now(),
        error: 'The hub stopped during the export.',
      })
      try {
        rmSync(join(this.root, record.id), { recursive: true, force: true })
      } catch {
        // The partial directory can be removed later; the record is enough.
      }
    }
  }

  private async run(
    exportID: string,
    threads: readonly HistoryThreadRecord[],
    clear: boolean
  ): Promise<void> {
    const dir = join(this.root, exportID)
    const threadDir = join(dir, 'threads')
    const exportedAt = Date.now()
    try {
      mkdirSync(threadDir, { recursive: true, mode: EXPORT_DIR_MODE })
      const exported: Array<{
        thread: HistoryThreadRecord
        path: string
        messages: ClaraThreadMessage[]
        sha256: string
        bytes: number
        lastSeq: number
      }> = []

      for (const thread of threads) {
        const messages = this.store.allMessages(thread.id)
        if (messages.length === 0) continue
        const path = join(threadDir, `${safeSegment(thread.id)}.jsonl.gz`)
        const bytes = await this.writeThread(path, thread, messages)
        const sha256 = await hashFile(path)
        this.store.addExportThread({
          exportID,
          threadID: thread.id,
          path,
          messageCount: messages.length,
          lastSeq: messages[messages.length - 1]!.seq,
          createdAt: exportedAt,
        })
        exported.push({
          thread,
          path,
          messages: messages.map((item) => item.message),
          sha256,
          bytes,
          lastSeq: messages[messages.length - 1]!.seq,
        })
      }

      if (exported.length === 0) {
        throw new HistoryExportEmptyError('There is no complete retained history to export.')
      }

      const manifest = {
        schemaVersion: 1,
        exportID,
        exportedAt,
        threadCount: exported.length,
        messageCount: exported.reduce((count, item) => count + item.messages.length, 0),
        threads: exported.map((item) => ({
          threadID: item.thread.id,
          harnessID: item.thread.harnessID,
          harnessThreadID: item.thread.harnessThreadID,
          path: item.path,
          messageCount: item.messages.length,
          lastSeq: item.lastSeq,
          sha256: item.sha256,
          bytes: item.bytes,
        })),
      }
      const manifestPath = join(dir, 'manifest.json')
      const manifestBytes = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`)
      await writeAtomic(manifestPath, manifestBytes)
      const totalBytes =
        exported.reduce((count, item) => count + item.bytes, 0) + statSync(manifestPath).size

      this.store.updateExport(exportID, {
        status: 'written',
        completedAt: Date.now(),
        path: dir,
        bytes: totalBytes,
        sha256: hashBytes(manifestBytes),
        threadCount: exported.length,
        messageCount: manifest.messageCount,
      })

      if (clear) {
        this.store.clearExported(
          exportID,
          exportedAt,
          exported.map((item) => {
            const last = item.messages[item.messages.length - 1]
            return {
              threadID: item.thread.id,
              ...(last ? { lastMessageID: last.id, lastMessageAt: last.time.created } : {}),
            }
          })
        )
        this.store.updateExport(exportID, { status: 'cleared', completedAt: Date.now() })
        try {
          this.store.vacuum()
        } catch (cause) {
          this.log?.('history vacuum failed', cause)
        }
      } else {
        for (const item of exported) {
          this.store.markExported(item.thread.id, exportID, exportedAt)
        }
      }
    } catch (cause) {
      this.store.deleteExportThreads(exportID)
      this.store.updateExport(exportID, {
        status: 'failed',
        completedAt: Date.now(),
        error: describeError(cause),
      })
      try {
        rmSync(dir, { recursive: true, force: true })
      } catch {
        // A failed export may leave a partial directory; the record is enough.
      }
      throw cause
    }
  }

  private async writeThread(
    path: string,
    thread: HistoryThreadRecord,
    messages: readonly { seq: number; message: ClaraThreadMessage }[]
  ): Promise<number> {
    const lines = [
      JSON.stringify({ type: 'thread', thread: toHistoryThread(thread) }),
      ...messages.map((item) =>
        JSON.stringify({ type: 'message', threadID: thread.id, message: item.message })
      ),
    ]
    const temp = `${path}.${process.pid}.tmp`
    await pipeline(
      Readable.from(lines.map((line) => `${line}\n`)),
      createGzip({ level: 9 }),
      createWriteStream(temp, { mode: EXPORT_FILE_MODE })
    )
    fsyncFile(temp)
    renameSync(temp, path)
    return statSync(path).size
  }
}

function safeSegment(value: string): string {
  return SAFE_SEGMENT.test(value) ? value : hashBytes(Buffer.from(value))
}

function hashBytes(value: Buffer): string {
  return createHash('sha256').update(value).digest('hex')
}

async function hashFile(path: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer)
  return hash.digest('hex')
}

function fsyncFile(path: string): void {
  const fd = openSync(path, 'r+')
  try {
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
}

async function writeAtomic(path: string, bytes: Buffer): Promise<void> {
  const temp = `${path}.${process.pid}.tmp`
  await pipeline(Readable.from([bytes]), createWriteStream(temp, { mode: EXPORT_FILE_MODE }))
  fsyncFile(temp)
  renameSync(temp, path)
}

function describeError(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}
