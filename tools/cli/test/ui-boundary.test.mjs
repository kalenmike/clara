import { ESLint } from 'eslint'
import { describe, expect, it } from 'vitest'
import { root as defaultRoot } from '../src/lib/router.mjs'
import { UI_SURFACE_ROOTS } from '../src/lib/ui-surfaces.mjs'

const eslint = new ESLint({ cwd: defaultRoot })

async function messagesFor(filePath, code) {
  const [result] = await eslint.lintText(code, { filePath })
  return result.messages
}

function ruleIds(messages) {
  return messages.map((message) => message.ruleId)
}

describe('surface UI kit boundary', () => {
  it.each(UI_SURFACE_ROOTS)('rejects hand-coded controls in %s', async (root) => {
    const messages = await messagesFor(
      `${root}/src/__ui_boundary_fixture__.tsx`,
      'export function Fixture() {\n  return <button>Run</button>\n}\n'
    )

    expect(ruleIds(messages)).toContain('clara-ui/no-surface-elements')
  })

  it('allows structural layout and shared components', async () => {
    const messages = await messagesFor(
      'apps/web/src/__ui_boundary_fixture__.tsx',
      [
        "import { Button } from '@clara/ui/components/button'",
        'export function Fixture() {',
        '  return (',
        '    <section aria-label="Example">',
        '      <div className="flex gap-2">',
        '        <span>Copy</span>',
        '        <Button>Run</Button>',
        '      </div>',
        '    </section>',
        '  )',
        '}',
        '',
      ].join('\n')
    )

    expect(messages).toEqual([])
  })

  it('ignores test fixtures', async () => {
    const messages = await messagesFor(
      'apps/web/src/__ui_boundary_fixture__.test.tsx',
      'export const Fixture = () => <button>Run</button>\n'
    )

    expect(messages).toEqual([])
  })

  it('rejects interactive roles and editable layout elements', async () => {
    const messages = await messagesFor(
      'packages/panel/src/__ui_boundary_fixture__.tsx',
      [
        'export function Fixture() {',
        '  return (',
        '    <>',
        '      <div role="button" tabIndex={0}>Run</div>',
        '      <span contentEditable>Edit</span>',
        '    </>',
        '  )',
        '}',
        '',
      ].join('\n')
    )

    expect(
      messages.filter((message) => message.ruleId === 'clara-ui/no-surface-interactive-role')
    ).toHaveLength(2)
  })

  it('rejects React dynamic element factories', async () => {
    const messages = await messagesFor(
      'packages/lab/src/__ui_boundary_fixture__.tsx',
      [
        "import { createElement } from 'react'",
        'export function Fixture() {',
        "  return createElement('button', null, 'Run')",
        '}',
        '',
      ].join('\n')
    )

    expect(ruleIds(messages)).toContain('clara-ui/no-surface-dynamic-elements')
  })

  it('rejects inline typography styling', async () => {
    const messages = await messagesFor(
      'apps/web/src/__ui_boundary_fixture__.tsx',
      'export const Fixture = () => <div style={{ fontSize: 12 }} />\n'
    )

    expect(ruleIds(messages)).toContain('clara-ui/no-surface-inline-typography')
  })

  it('rejects inline UI SVGs except the explicit non-UI graphics allowlist', async () => {
    const code = 'export const Fixture = () => <svg><path d="M0 0" /></svg>\n'

    expect(ruleIds(await messagesFor('apps/web/src/__ui_boundary_fixture__.tsx', code))).toContain(
      'clara-ui/no-surface-elements'
    )
    expect(
      ruleIds(await messagesFor('packages/panel/src/components/traffic-card.tsx', code))
    ).not.toContain('clara-ui/no-surface-elements')
  })

  it('rejects primitive libraries and package-internal imports', async () => {
    const messages = await messagesFor(
      'packages/panel/src/__ui_boundary_fixture__.tsx',
      [
        "import { Dialog } from '@base-ui/react'",
        "import { Button } from '@clara/ui/src/components/button'",
        'export const Fixture = () => null',
        '',
      ].join('\n')
    )

    expect(messages.filter((message) => message.ruleId === 'no-restricted-imports')).toHaveLength(2)
  })
})
