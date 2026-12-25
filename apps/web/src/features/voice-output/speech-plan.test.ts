import { describe, expect, it } from 'vitest'
import {
  buildSpeechPlan,
  codeBlockPlaceholder,
  speechBlocksForPart,
  type SpeechPlan,
} from './speech-plan'

function tokensFor(plan: SpeechPlan, contentIndex: number, blockIndex: number) {
  const blocks = speechBlocksForPart(plan, contentIndex)
  return blocks?.find((block) => block.blockIndex === blockIndex)?.tokens ?? []
}

describe('speech plans', () => {
  it('uses rendered Markdown text with source offsets that match rendered tokens', () => {
    const markdown = 'Use `pnpm test` and **bold link** [guide](https://example.com).'
    const rendered = 'Use pnpm test and bold link guide.'
    const plan = buildSpeechPlan('m1', [{ contentIndex: 0, text: markdown }])
    const tokens = tokensFor(plan, 0, 0)

    expect(plan.text).toBe(rendered)
    expect(plan.parts[0]?.contentIndex).toBe(0)
    expect(tokens.map((token) => rendered.slice(token.renderedStart, token.renderedEnd))).toEqual([
      'Use',
      'pnpm',
      'test',
      'and',
      'bold',
      'link',
      'guide.',
    ])
    expect(tokens.map((token) => plan.text.slice(token.speechStart, token.speechEnd))).toEqual(
      tokens.map((token) => rendered.slice(token.renderedStart, token.renderedEnd))
    )
  })

  it('keeps text parts separate and preserves their content indexes', () => {
    const plan = buildSpeechPlan('m1', [
      { contentIndex: 0, text: 'First **part**' },
      { contentIndex: 2, text: 'Second `part`' },
    ])

    expect(plan.text).toBe('First part\n\nSecond part')
    expect(plan.parts.map((part) => part.contentIndex)).toEqual([0, 2])
    expect(tokensFor(plan, 0, 0)[0]?.speechStart).toBe(0)
    const second = tokensFor(plan, 2, 0)[0]
    expect(second?.speechStart).toBe(plan.text.indexOf('Second'))
  })

  it('replaces code blocks with language-aware speech placeholders and no tokens', () => {
    const plan = buildSpeechPlan('m1', [
      { contentIndex: 0, text: 'Intro\n\n```ts\nconst x = 1\n```\n\nOutro.' },
    ])
    const blocks = speechBlocksForPart(plan, 0)

    expect(plan.text).toBe('Intro\n\nTypeScript code here.\n\nOutro.')
    expect(blocks?.map((block) => block.blockIndex)).toEqual([0, 2])
    expect(tokensFor(plan, 0, 0).map((token) => token.id)).toEqual(['0'])
    const outro = tokensFor(plan, 0, 2)[0]
    expect(outro?.speechStart).toBe(plan.text.indexOf('Outro.'))
    expect(plan.text.slice(outro?.speechStart, outro?.speechEnd)).toBe('Outro.')
    // The placeholder has no rendered token range.
    expect(blocks?.flatMap((block) => block.tokens).some((token) => token.renderedStart < 0)).toBe(
      false
    )
  })

  it('handles code nested in a list block while mapping surrounding prose', () => {
    const markdown = '- Before\n\n  ```py\n  x = 1\n  ```\n\n  After'
    const plan = buildSpeechPlan('m1', [{ contentIndex: 0, text: markdown }])
    const tokens = tokensFor(plan, 0, 0)

    expect(plan.text).toBe('Before\nPython code here.\nAfter')
    expect(tokens.map((token) => token.id)).toEqual([
      String(plan.text.indexOf('Before')),
      String(plan.text.indexOf('After')),
    ])
    expect(tokens.map((token) => token.renderedStart)).toEqual([0, 13])
    expect(tokens.map((token) => token.renderedEnd)).toEqual([6, 18])
  })

  it('uses code point offsets for the speech timeline, like the server', () => {
    const plan = buildSpeechPlan('m1', [{ contentIndex: 0, text: 'Hi 😀 there' }])
    const token = tokensFor(plan, 0, 0).find((entry) => entry.renderedStart === 6)

    expect(token).toMatchObject({ renderedStart: 6, renderedEnd: 11 })
    expect(token?.speechStart).toBe(5)
    expect(token?.speechEnd).toBe(10)
  })

  it('labels known code fences and sanitizes unknown ones', () => {
    expect(codeBlockPlaceholder()).toBe('Code block here.')
    expect(codeBlockPlaceholder('ts')).toBe('TypeScript code here.')
    expect(codeBlockPlaceholder('C++')).toBe('C plus plus code here.')
    expect(codeBlockPlaceholder('c#')).toBe('C sharp code here.')
    expect(codeBlockPlaceholder('bash')).toBe('Shell script here.')
    expect(codeBlockPlaceholder(' brainfuck! ')).toBe('brainfuck code here.')
  })
})
