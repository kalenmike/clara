import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type { ClaraSkill } from '@clara/api-contract'
import type { AcpCommand } from './acp/types.ts'

const MAX_SKILL_BYTES = 512 * 1024

/**
 * Antigravity lists skills among its slash commands without marking them. A
 * command is a skill when one of the documented skill directories defines it.
 */
export function findSkills(directory: string, commands: readonly AcpCommand[]): ClaraSkill[] {
  const files = new Map<string, { path: string; content: string }>()
  for (const root of skillRoots(directory)) {
    for (const entry of entries(root)) {
      const path = join(root, entry, 'SKILL.md')
      const content = readSkill(path)
      if (content === undefined) continue
      const name = /^name:\s*["']?([^"'\r\n]+)/m.exec(content.slice(0, 4_096))?.[1] ?? entry
      const key = normalize(name)
      if (!files.has(key)) files.set(key, { path, content })
    }
  }
  return commands.flatMap(({ name, description }) => {
    const file = files.get(normalize(name))
    return file ? [{ id: name, name, ...(description ? { description } : {}), ...file }] : []
  })
}

function skillRoots(directory: string): string[] {
  const roots: string[] = []
  // Workspace skills apply from the directory up to its repository root.
  for (let current = directory; ; current = dirname(current)) {
    roots.push(join(current, '.agents', 'skills'))
    if (existsSync(join(current, '.git')) || dirname(current) === current) break
  }
  const home = join(homedir(), '.gemini')
  return [
    ...roots,
    join(home, 'config', 'skills'),
    join(home, 'antigravity-cli', 'skills'),
    join(home, 'antigravity-cli', 'builtin', 'skills'),
  ]
}

function normalize(name: string): string {
  return name.trim().toLowerCase().replaceAll('_', '-')
}

function entries(path: string): string[] {
  try {
    return readdirSync(path).sort()
  } catch {
    return []
  }
}

function readSkill(path: string): string | undefined {
  try {
    return statSync(path).size <= MAX_SKILL_BYTES ? readFileSync(path, 'utf8') : undefined
  } catch {
    return undefined
  }
}
