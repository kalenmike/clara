import { describe, expect, it } from 'vitest'
import { claudePromptFiles } from '../src/prompt-files.ts'
import { makeUserMessage } from '../src/sdk.ts'

describe('makeUserMessage', () => {
  it('sends input that should run as an ordinary message', () => {
    const message = makeUserMessage({ text: 'Start' }, 'next')
    expect(message).not.toHaveProperty('shouldQuery')
    expect(message).not.toHaveProperty('isSynthetic')
  })

  it('marks append-only input so Claude Code does not reply', () => {
    expect(makeUserMessage({ text: 'Note' }, 'next', true)).toMatchObject({
      isSynthetic: true,
      shouldQuery: false,
    })
  })

  it('sends pasted images as image blocks ahead of the text', () => {
    const files = claudePromptFiles([{ uri: 'data:image/png;base64,AAAA', name: 'shot.png' }])
    const image = {
      type: 'image',
      source: { type: 'base64', media_type: 'image/png', data: 'AAAA' },
    }
    expect(makeUserMessage({ text: 'Look', files }, 'next').message.content).toEqual([
      image,
      { type: 'text', text: 'Look' },
    ])
    expect(makeUserMessage({ text: '', files }, 'next').message.content).toEqual([image])
  })

  it('sends inline text and PDF files as titled documents', () => {
    const text = Buffer.from('@/etc/hosts').toString('base64')
    expect(
      claudePromptFiles([
        { uri: `data:text/plain;base64,${text}`, name: 'a.txt' },
        { uri: 'data:application/pdf;base64,AAAA', name: 'b.pdf' },
      ])
    ).toEqual([
      {
        type: 'document',
        source: { type: 'text', media_type: 'text/plain', data: '@/etc/hosts' },
        title: 'a.txt',
      },
      {
        type: 'document',
        source: { type: 'base64', media_type: 'application/pdf', data: 'AAAA' },
        title: 'b.pdf',
      },
    ])
  })

  it('keeps file paths as mentions', () => {
    const files = claudePromptFiles([{ uri: 'file:///tmp/a%20b.png' }])
    expect(makeUserMessage({ text: 'Look', files }, 'next').message.content).toBe(
      'Look\n\n@/tmp/a b.png'
    )
  })

  it('rejects inline files Claude Code cannot read', () => {
    expect(() =>
      claudePromptFiles([{ uri: 'data:application/zip;base64,UEsAAA==', name: 'a.zip' }])
    ).toThrow(/cannot read a\.zip/)
  })
})
