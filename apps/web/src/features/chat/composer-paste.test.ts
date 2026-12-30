import { describe, expect, it, vi } from 'vitest'
import {
  addPromptFiles,
  clipboardPasteAction,
  clipboardPasteNeedsNativeImage,
  extractClipboardPaste,
  pastedFileName,
  promptFileFailureNotice,
  readPromptFiles,
  type ClipboardFileItemLike,
  type ClipboardFileLike,
} from './composer-paste'

type TestFile = ClipboardFileLike & { readonly id: string }

function file(id: string, name = '', type = 'image/png'): TestFile {
  return { id, name, type }
}

function item(result: TestFile | null): ClipboardFileItemLike<TestFile> {
  return { kind: 'file', getAsFile: () => result }
}

describe('composer paste extraction', () => {
  it('collects files from file items', () => {
    const first = file('a', 'one.png')
    const second = file('b', 'two.jpg', 'image/jpeg')
    const paste = extractClipboardPaste({
      items: [{ kind: 'string', getAsFile: () => first }, item(first), item(null), item(second)],
    })
    expect(paste.files).toEqual([first, second])
    expect(paste.text).toBe('')
  })

  it('falls back to the files list when no item yields a file', () => {
    const legacy = file('legacy', 'fallback.png')
    const fromNonFile = extractClipboardPaste({
      items: [{ kind: 'string', getAsFile: () => file('ignored') }, item(null)],
      files: [legacy],
    })
    const fromMissingItems = extractClipboardPaste({ files: [legacy] })

    expect(fromNonFile.files).toEqual([legacy])
    expect(fromMissingItems.files).toEqual([legacy])
  })

  it('does not duplicate a file exposed through both items and files', () => {
    const shared = file('shared', 'shot.png')
    const paste = extractClipboardPaste({
      items: [item(shared)],
      files: [shared],
    })
    expect(paste.files).toEqual([shared])
    expect(paste.files).toHaveLength(1)
  })
})

describe('composer paste text and resilience', () => {
  it('reads plain text with or without files', () => {
    const legacy = file('legacy', 'note.txt', 'text/plain')
    expect(extractClipboardPaste({ getData: () => 'hello' }).text).toBe('hello')
    expect(
      extractClipboardPaste({
        items: [{ kind: 'string', getAsFile: () => null }],
        getData: (format) => (format === 'text/plain' ? 'with files' : 'other'),
      })
    ).toEqual({ files: [], text: 'with files' })
    expect(extractClipboardPaste({ files: [legacy] }).text).toBe('')
    expect(extractClipboardPaste(null)).toEqual({ files: [], text: '' })
  })

  it('ignores null file items and missing item lists', () => {
    const good = file('good', 'good.png')
    expect(
      extractClipboardPaste({
        items: [item(null), item(good), item(null)],
        files: [file('unused', 'unused.png')],
      }).files
    ).toEqual([good])
  })

  it('treats throwing clipboard access as absent data', () => {
    const fallback = file('fallback', 'fallback.png')
    const blocked = {
      get items(): never {
        throw new Error('items blocked')
      },
      files: [fallback],
      getData: () => {
        throw new Error('text blocked')
      },
    }
    expect(extractClipboardPaste(blocked)).toEqual({ files: [fallback], text: '' })

    const good = file('good', 'good.png')
    const unsafeItems = {
      items: [
        {
          get kind(): never {
            throw new Error('kind blocked')
          },
          getAsFile: () => good,
        },
        {
          kind: 'file',
          getAsFile: () => {
            throw new Error('file blocked')
          },
        },
        item(good),
      ],
      files: [file('unused', 'unused.png')],
    }
    expect(extractClipboardPaste(unsafeItems)).toEqual({ files: [good], text: '' })
  })
})

describe('clipboard paste decisions', () => {
  it('attaches file-only pastes and consumes the event', () => {
    const paste = extractClipboardPaste({ files: [file('only', 'shot.png')] })
    expect(clipboardPasteAction(paste)).toEqual({ attachFiles: true, consumeEvent: true })
  })

  it('attaches files from mixed pastes while leaving text insertion to the browser', () => {
    const pasted = file('mixed', 'shot.png')
    const paste = extractClipboardPaste({
      items: [item(pasted)],
      getData: (format) => (format === 'text/plain' ? 'caption text' : ''),
    })
    expect(clipboardPasteAction(paste)).toEqual({ attachFiles: true, consumeEvent: false })
  })

  it('asks the desktop shell for an image only when the paste is empty', () => {
    expect(clipboardPasteNeedsNativeImage({ files: [], text: '' })).toBe(true)
    expect(clipboardPasteNeedsNativeImage({ files: [], text: 'hello' })).toBe(false)
    expect(clipboardPasteNeedsNativeImage({ files: [file('shot')], text: '' })).toBe(false)
  })

  it('leaves text-only and empty pastes to native behavior', () => {
    const textOnly = extractClipboardPaste({ getData: () => 'hello' })
    expect(clipboardPasteAction(textOnly)).toEqual({ attachFiles: false, consumeEvent: false })
    expect(clipboardPasteAction({ files: [], text: '' })).toEqual({
      attachFiles: false,
      consumeEvent: false,
    })
  })
})

describe('prompt file attachments', () => {
  it('names unnamed files and keeps explicit names while reading', async () => {
    const files = [
      file('named', 'report.final.png', 'image/png'),
      file('unnamed-a', '', 'image/png'),
      file('unnamed-b', '', 'application/pdf'),
    ]
    const result = await readPromptFiles(files, async (entry) => `data:${entry.id}`)
    expect(result).toEqual({
      files: [
        { uri: 'data:named', name: 'report.final.png' },
        { uri: 'data:unnamed-a', name: 'pasted-image-2.png' },
        { uri: 'data:unnamed-b', name: 'pasted-file-3.pdf' },
      ],
      failedNames: [],
    })
  })

  it('retains readable files when another file fails to read', async () => {
    const files = [
      file('good-a', 'good.png'),
      file('bad', 'broken.png'),
      file('good-b', '', 'image/jpeg'),
    ]
    const result = await readPromptFiles(files, async (entry) => {
      if (entry.id === 'bad') throw new Error('read failed')
      return `data:${entry.id}`
    })
    expect(result.files).toEqual([
      { uri: 'data:good-a', name: 'good.png' },
      { uri: 'data:good-b', name: 'pasted-image-3.jpg' },
    ])
    expect(result.failedNames).toEqual(['broken.png'])
  })
})

describe('prompt file attachment failures', () => {
  it('reports partial read failures once with the existing toast copy', async () => {
    const attach = vi.fn()
    const notifyFailure = vi.fn()
    await addPromptFiles(
      [file('good', 'good.png'), file('bad', 'broken.png')],
      async (entry) => {
        if (entry.id === 'bad') throw new Error('read failed')
        return 'data:good'
      },
      attach,
      notifyFailure
    )

    expect(attach).toHaveBeenCalledTimes(1)
    expect(attach).toHaveBeenCalledWith([{ uri: 'data:good', name: 'good.png' }])
    expect(notifyFailure).toHaveBeenCalledTimes(1)
    expect(notifyFailure).toHaveBeenCalledWith({
      title: 'Could not attach file',
      description: 'broken.png',
    })
  })

  it('attaches nothing when every file fails to read', async () => {
    const attach = vi.fn()
    const notifyFailure = vi.fn()
    await addPromptFiles(
      [file('bad-a', 'first.png'), file('bad-b', 'second.png')],
      async () => {
        throw new Error('read failed')
      },
      attach,
      notifyFailure
    )

    expect(attach).not.toHaveBeenCalled()
    expect(notifyFailure).toHaveBeenCalledWith({
      title: 'Could not attach files',
      description: '2 files could not be read: first.png, second.png',
    })
  })

  it('does not report a failure toast when every read succeeds', async () => {
    const attach = vi.fn()
    const notifyFailure = vi.fn()
    await addPromptFiles(
      [file('one', 'one.png'), file('two', '')],
      async (entry) => `data:${entry.id}`,
      attach,
      notifyFailure
    )

    expect(attach).toHaveBeenCalledWith([
      { uri: 'data:one', name: 'one.png' },
      { uri: 'data:two', name: 'pasted-image-2.png' },
    ])
    expect(notifyFailure).not.toHaveBeenCalled()
    expect(promptFileFailureNotice([])).toBeNull()
  })

  it('summarizes multiple failed files in the toast notice', () => {
    expect(promptFileFailureNotice(['one.png', 'two.png'])).toEqual({
      title: 'Could not attach files',
      description: '2 files could not be read: one.png, two.png',
    })
  })
})

describe('pasted file names', () => {
  it('keeps an explicit filename unchanged', () => {
    expect(pastedFileName(file('named', 'report.final.png'), 0)).toBe('report.final.png')
    expect(pastedFileName(file('spaced', '  report.png  '), 4)).toBe('  report.png  ')
  })

  it('names unnamed images from their MIME type with distinct positions', () => {
    expect(pastedFileName(file('png', '', 'image/png'), 0)).toBe('pasted-image-1.png')
    expect(pastedFileName(file('png2', '', 'image/png'), 1)).toBe('pasted-image-2.png')
    expect(pastedFileName(file('jpeg', '', 'image/jpeg'), 2)).toBe('pasted-image-3.jpg')
    expect(pastedFileName(file('jpeg2', '', 'IMAGE/JPG; charset=binary'), 3)).toBe(
      'pasted-image-4.jpg'
    )
    expect(pastedFileName(file('gif', '', 'image/gif'), 4)).toBe('pasted-image-5.gif')
    expect(pastedFileName(file('webp', '', 'image/webp'), 5)).toBe('pasted-image-6.webp')
  })

  it('falls back to readable generic names', () => {
    expect(pastedFileName(file('unknown-image', '', 'image/tiff'), 0)).toBe('pasted-image-1.tiff')
    expect(pastedFileName(file('unknown-image', '', 'image/unknown'), 1)).toBe('pasted-image-2')
    expect(pastedFileName(file('text', '', 'text/plain'), 0)).toBe('pasted-file-1.txt')
    expect(pastedFileName(file('generic', '', 'application/octet-stream'), 1)).toBe('pasted-file-2')
    expect(pastedFileName({ name: '', type: '' }, 0)).toBe('pasted-file-1')
  })
})
