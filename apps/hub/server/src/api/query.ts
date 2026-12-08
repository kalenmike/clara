import { z } from 'zod'

export const booleanQuery = z.enum(['true', 'false']).transform((value) => value === 'true')

export const optionalBooleanQuery = booleanQuery.optional()

export const positiveIntQuery = z.coerce.number().int().positive()

export const optionalPositiveIntQuery = positiveIntQuery.optional()
