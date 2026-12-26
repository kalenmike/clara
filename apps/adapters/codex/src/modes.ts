import { renameSync } from 'node:fs'
import { join } from 'node:path'
import { AdapterError, readJsonFile, writeJsonFile } from '@clara/adapter-runtime'
import type { ClaraThreadMode, ClaraThreadModes } from '@clara/api-contract'

export type CodexMode = 'plan' | 'default'
export type ModeSelection = { mode?: 'plan' | 'act'; optionID?: string }

const options: ClaraThreadModes['options'] = [
  { id: 'plan', kind: 'plan', label: 'Plan' },
  { id: 'default', kind: 'act', label: 'Act' },
]

function isMode(value: unknown): value is CodexMode {
  return value === 'plan' || value === 'default'
}

export function requestedMode({ mode, optionID }: ModeSelection): CodexMode {
  const selection = optionID ?? mode
  if (selection === 'act') return 'default'
  if (isMode(selection)) return selection
  throw new AdapterError(400, 'invalid_request', 'Choose Plan or Act for Codex')
}

export class Modes {
  private readonly directory?: string
  private readonly selected = new Map<string, CodexMode>()

  constructor(directory?: string) {
    this.directory = directory
  }

  get(threadID: string): CodexMode | undefined {
    const file = this.file(threadID)
    if (!file) return this.selected.get(threadID)
    const mode = readJsonFile<unknown>(file)
    return isMode(mode) ? mode : undefined
  }

  set(threadID: string, mode: CodexMode): ClaraThreadMode {
    const file = this.file(threadID)
    if (file) {
      writeJsonFile(`${file}.tmp`, mode)
      renameSync(`${file}.tmp`, file)
    } else {
      this.selected.set(threadID, mode)
    }
    return this.current(threadID)
  }

  current(threadID: string): ClaraThreadMode {
    const mode = this.get(threadID) ?? 'default'
    const option = mode === 'plan' ? options[0] : options[1]
    return { kind: option.kind, label: option.label, optionID: option.id, planAvailable: true }
  }

  list(threadID: string): ClaraThreadModes {
    return { current: this.current(threadID), options }
  }

  private file(threadID: string): string | undefined {
    if (this.directory && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(threadID)) {
      return join(this.directory, `${threadID}.json`)
    }
    return undefined
  }
}
