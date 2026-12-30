import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { findSizingViolations } from '../src/commands/check-sizing.mjs'

function workspace(t) {
  const root = mkdtempSync(join(tmpdir(), 'clara-sizing-'))
  t.onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  return root
}

function write(root, path, content) {
  const full = join(root, path)
  mkdirSync(dirname(full), { recursive: true })
  writeFileSync(full, content)
}

it('flags arbitrary px layout, spacing, sizing, transform, and type utilities', (t) => {
  const root = workspace(t)
  write(
    root,
    'packages/ui/src/example.tsx',
    [
      '<div className="h-[18px] w-[32px] size-[19px] min-w-[96px] max-w-[356px]" />',
      '<div className="p-[4px] px-[8px] gap-[6px] inset-[2px] top-[3px] -inset-[1px]" />',
      '<div className="translate-y-[calc(-50%_-_2px)] text-[13px] leading-[18px]" />',
      '<div className="data-[size=default]:h-[18.4px] md:min-w-[96px]" />',
      '// h-[12px] in a comment stays ignored',
    ].join('\n')
  )

  const found = findSizingViolations(root)
  expect(found.some((violation) => violation.token === 'h-[18px]')).toBe(true)
  expect(found.some((violation) => violation.token === 'w-[32px]')).toBe(true)
  expect(found.some((violation) => violation.token === 'size-[19px]')).toBe(true)
  expect(found.some((violation) => violation.token === 'min-w-[96px]')).toBe(true)
  expect(found.some((violation) => violation.token === 'max-w-[356px]')).toBe(true)
  expect(found.some((violation) => violation.token === 'p-[4px]')).toBe(true)
  expect(found.some((violation) => violation.token === 'gap-[6px]')).toBe(true)
  expect(found.some((violation) => violation.token === 'inset-[2px]')).toBe(true)
  expect(found.some((violation) => violation.token === '-inset-[1px]')).toBe(true)
  expect(found.some((violation) => violation.token.startsWith('translate-y-['))).toBe(true)
  expect(found.some((violation) => violation.token === 'text-[13px]')).toBe(true)
  expect(found.some((violation) => violation.token === 'leading-[18px]')).toBe(true)
  expect(found.some((violation) => violation.token === 'h-[18.4px]')).toBe(true)
  expect(found.every((violation) => violation.rule === 'arbitrary-px-layout-utility')).toBe(true)
  expect(found).toHaveLength(16)
})

it('allows fixed-detail px utilities and scale-aware rem values', (t) => {
  const root = workspace(t)
  write(
    root,
    'packages/ui/src/example.tsx',
    [
      '<div className="border-[1.5px] ring-[3px] outline-[2px] shadow-[0_4px_12px] rounded-[4px]" />',
      '<div className="focus-visible:ring-[3px] ring-offset-[2px] divide-x-[1px] stroke-[2px]" />',
      '<div className="h-[1.15rem] w-8 max-w-[calc(100%-2rem)] gap-1.5 text-[0.85em]" />',
      '<div className="size-[19px]" />',
    ].join('\n')
  )

  const found = findSizingViolations(root)
  expect(found.map((violation) => violation.token)).toEqual(['size-[19px]'])
})

it('ignores CSS files and files outside the shared UI package', (t) => {
  const root = workspace(t)
  write(
    root,
    'packages/ui/src/components/sonner.css',
    '.a { box-shadow: 0 4px 12px; background-size: 0% 2px; }\n'
  )
  write(root, 'packages/theme/src/tokens.css', ':root { --x: 32px; }\n')
  write(root, 'apps/web/src/example.tsx', '<div className="h-[18px]" />\n')
  write(root, 'docs/example.md', 'h-[18px]\n')
  expect(findSizingViolations(root)).toEqual([])
})
