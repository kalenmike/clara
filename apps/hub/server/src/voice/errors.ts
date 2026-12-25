/** A speech-service failure with the hub API status and error code to return. */
export class VoiceServiceError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'VoiceServiceError'
    this.status = status
    this.code = code
  }
}

export function isVoiceServiceError(cause: unknown): cause is VoiceServiceError {
  return cause instanceof VoiceServiceError
}
