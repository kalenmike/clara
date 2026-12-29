import { existsSync, readFileSync } from 'node:fs'
import { apiURL } from './config.ts'

export function caseApiURL(): string {
  const configured = process.env.CLARA_CASE_API_URL?.trim()
  return configured ? configured.replace(/\/$/, '') : apiURL()
}

export function caseToken(): string {
  const configured = process.env.CLARA_CASE_TOKEN?.trim()
  if (configured) return configured
  const file = process.env.CLARA_CASE_TOKEN_FILE?.trim()
  if (!file || !existsSync(file)) return ''
  return readFileSync(file, 'utf8').trim()
}
