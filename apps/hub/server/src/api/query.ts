import { z } from 'zod'

const booleanQuery = z.enum(['true', 'false']).transform((value) => value === 'true')

export const optionalBooleanQuery = booleanQuery.optional()

const positiveIntQuery = z.coerce.number().int().positive()

export const optionalPositiveIntQuery = positiveIntQuery.optional()

const nonnegativeIntQuery = z.coerce.number().int().nonnegative()

export const optionalNonnegativeIntQuery = nonnegativeIntQuery.optional()
