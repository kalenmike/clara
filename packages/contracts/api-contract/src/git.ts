import { z } from 'zod'

export const gitCommitSchema = z.object({
  hash: z.string(),
  authorName: z.string(),
  authorEmail: z.string(),
  authoredAt: z.string(),
  subject: z.string(),
  body: z.string(),
})

export type GitCommit = z.infer<typeof gitCommitSchema>

export const gitLogQuerySchema = z.object({
  directory: z.string().min(1),
  harnessID: z.string().min(1).optional(),
  base: z.string().regex(/^[0-9a-f]{4,64}$/i, 'Expected a commit hash'),
})

export type GitLogQuery = z.infer<typeof gitLogQuerySchema>
