import { readFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { writeJsonFile } from '@clara/adapter-runtime'
import type {
  ClaraThreadInboxSyntheticPayload,
  ClaraThreadInboxUserPayload,
} from '@clara/api-contract'

type Provenance =
  | { type: 'user'; origin: NonNullable<ClaraThreadInboxUserPayload['origin']> }
  | { type: 'synthetic'; payload: ClaraThreadInboxSyntheticPayload }

const adapterMessageID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

export class PromptProvenance {
  private readonly directory?: string
  private readonly memory = new Map<string, Provenance>()

  constructor(directory?: string) {
    this.directory = directory
  }

  record(id: string, value: Provenance): void {
    if (!this.directory) {
      this.memory.set(id, value)
      return
    }
    const path = join(this.directory, `${id}.json`)
    const pending = `${path}.tmp`
    writeJsonFile(pending, value)
    renameSync(pending, path)
  }

  read(id: string): Provenance | undefined {
    if (!this.directory) return this.memory.get(id)
    if (!adapterMessageID.test(id)) return undefined
    try {
      return JSON.parse(readFileSync(join(this.directory, `${id}.json`), 'utf8')) as Provenance
    } catch {
      return undefined
    }
  }
}
