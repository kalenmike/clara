import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { findRadiusViolations } from '../src/commands/check-radius.mjs'

function workspace(t) {
  const root = mkdtempSync(join(tmpdir(), 'clara-radius-'))
  t.onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  return root
}

function write(root, path, content) {
  const full = join(root, path)
  mkdirSync(dirname(full), { recursive: true })
  writeFileSync(full, content)
}

it('flags legacy, bare, arbitrary, and var-helper radius classes', (t) => {
  const root = workspace(t)
  write(
    root,
    'packages/ui/src/example.tsx',
    [
      '<div className="rounded rounded-md rounded-t-lg rounded-4xl rounded-[4px]" />',
      '<div className={"md:rounded-xl rounded-[calc(var(--radius)-3px)]"} />',
      '<div style={{ borderRadius: "var(--radius)" }} />',
    ].join('\n')
  )
  write(
    root,
    'apps/web/src/index.css',
    '.a { border-radius: 5px; }\n.b { border-radius: 12px 0 0 0; }\n'
  )

  const found = findRadiusViolations(root)
  expect(found.some((violation) => violation.token === 'rounded')).toBe(true)
  expect(found.some((violation) => violation.token === 'rounded-md')).toBe(true)
  expect(found.some((violation) => violation.token === 'rounded-t-lg')).toBe(true)
  expect(found.some((violation) => violation.token === 'rounded-4xl')).toBe(true)
  expect(found.some((violation) => violation.token === 'rounded-[4px]')).toBe(true)
  expect(found.some((violation) => violation.rule === 'legacy-radius-var')).toBe(true)
  expect(found.filter((violation) => violation.rule === 'raw-border-radius')).toHaveLength(2)
})

it('allows semantic roles, shapes, and structural inherit', (t) => {
  const root = workspace(t)
  write(
    root,
    'packages/ui/src/example.tsx',
    [
      '<div className="rounded-pane rounded-trace rounded-control rounded-popover" />',
      '<div className="rounded-t-popover rounded-full rounded-none rounded-[inherit]" />',
    ].join('\n')
  )
  write(
    root,
    'packages/panel/src/styles/shell.css',
    '.a { border-radius: var(--r-control); }\n.b { border-radius: 0; }\n.c { border-radius: 50%; }\n.d { border-radius: 9999px; }\n'
  )

  expect(findRadiusViolations(root)).toEqual([])
})

it('checks every UI surface root', (t) => {
  const root = workspace(t)
  write(root, 'tools/lab/src/example.tsx', 'const x = "rounded-lg"\n')
  const found = findRadiusViolations(root)
  expect(found.some((violation) => violation.file === 'tools/lab/src/example.tsx')).toBe(true)
})

it('ignores files outside the shared UI surfaces', (t) => {
  const root = workspace(t)
  write(root, 'apps/hub/server/src/example.ts', 'const rounded = "rounded-lg"\n')
  write(root, 'docs/example.md', 'rounded-lg\n')
  expect(findRadiusViolations(root)).toEqual([])
})
