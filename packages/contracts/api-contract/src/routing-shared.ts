import { z } from 'zod'

export const claraRoutingScopeTypes = [
  'workspace',
  'space',
  'project',
  'package',
  'pipeline',
  'step',
] as const

export type ClaraRoutingScopeType = (typeof claraRoutingScopeTypes)[number]

export const claraRoutingScopeTypeSchema = z.enum(claraRoutingScopeTypes)
