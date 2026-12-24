import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readDeviceID } from '../src/device-id.ts'

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'clara-device-'))
})

afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('readDeviceID', () => {
  it('creates one ID and returns it to every later reader', () => {
    const path = join(dir, 'clara', 'device.json')
    const id = readDeviceID(path)
    expect(id).toBeTruthy()
    expect(readDeviceID(path)).toBe(id)
  })

  it('reports none when the file cannot be created', () => {
    writeFileSync(join(dir, 'blocked'), '')
    expect(readDeviceID(join(dir, 'blocked', 'device.json'))).toBeUndefined()
  })
})
