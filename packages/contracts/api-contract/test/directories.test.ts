import { describe, expect, it } from 'vitest'
import {
  claraDirectoryListOutputSchema,
  claraDirectorySchema,
  type ClaraDirectory,
  type ClaraDirectoryListOutput,
} from '../src/index.ts'

describe('directory contracts', () => {
  it('accepts directory list outputs and keeps unknown fields', () => {
    const parsed = claraDirectoryListOutputSchema.parse({
      path: '/home',
      parent: '/',
      home: '/home/user',
      data: [{ name: 'docs', path: '/home/docs', hidden: true }],
      truncated: true,
      extra: 'kept',
    }) as ClaraDirectoryListOutput & { extra?: string }
    expect(parsed.extra).toBe('kept')
    expect(parsed.data[0]?.name).toBe('docs')
  })

  it('accepts a created directory', () => {
    const parsed = claraDirectorySchema.parse({
      name: 'projects',
      path: '/home/projects',
      extra: true,
    }) as ClaraDirectory & { extra?: boolean }
    expect(parsed).toMatchObject({ name: 'projects', path: '/home/projects', extra: true })
  })

  it('requires name and path on each entry', () => {
    expect(
      claraDirectoryListOutputSchema.safeParse({ path: '/home', home: '/home/user', data: [] })
        .success
    ).toBe(true)
    expect(claraDirectoryListOutputSchema.safeParse({ path: '/home', data: [] }).success).toBe(
      false
    )
    expect(claraDirectorySchema.safeParse({ name: 'projects' }).success).toBe(false)
  })
})
