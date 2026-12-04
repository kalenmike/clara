import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { MessageAvatar } from '@/components/chat/message-row'
import { HarnessScopeProvider } from '@/features/harness/harness-scope'

function renderAgent(kind?: string) {
  return renderToStaticMarkup(
    <HarnessScopeProvider harnessID="harness-one" kind={kind}>
      <MessageAvatar role="agent" />
    </HarnessScopeProvider>
  )
}

describe('MessageAvatar', () => {
  it('uses the scoped harness mark for the agent', () => {
    expect(renderAgent('claude')).toContain('src="/assets/claude-code.svg"')
    expect(renderAgent('pi')).toContain('src="/assets/pi.svg"')

    const opencode = renderAgent('opencode')
    expect(opencode).toContain('src="/assets/opencode-light.svg"')
    expect(opencode).toContain('src="/assets/opencode-dark.svg"')
  })

  it('falls back to the bot mark when no harness kind is known', () => {
    const markup = renderAgent()

    expect(markup).not.toContain('<img')
    expect(markup).toContain('<svg')
  })

  it('ignores the harness kind for non-agent roles', () => {
    for (const role of ['user', 'automation', 'system'] as const) {
      const markup = renderToStaticMarkup(
        <HarnessScopeProvider harnessID="harness-one" kind="claude">
          <MessageAvatar role={role} />
        </HarnessScopeProvider>
      )

      expect(markup).not.toContain('<img')
      expect(markup).toContain('<svg')
    }
  })
})
