import type { CaseService } from './service.ts'

/**
 * The hub API routes are registered before the runtime controller builds its
 * Case service, so the route layer resolves the live service lazily through
 * this registry instead of copying it into the API dependency object.
 */
let current: CaseService | undefined

export function setCaseService(service: CaseService | undefined): void {
  current = service
}

export function getCaseService(): CaseService | undefined {
  return current
}
