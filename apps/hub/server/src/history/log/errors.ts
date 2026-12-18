export class TranscriptError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'TranscriptError'
  }
}

export class InvalidTranscriptInputError extends TranscriptError {
  constructor(message: string) {
    super(message)
    this.name = 'InvalidTranscriptInputError'
  }
}

export class ThreadExistsError extends TranscriptError {
  constructor(threadID: string) {
    super(`Transcript thread already exists: ${threadID}`)
    this.name = 'ThreadExistsError'
  }
}

export class ThreadNotFoundError extends TranscriptError {
  constructor(threadID: string) {
    super(`Transcript thread not found: ${threadID}`)
    this.name = 'ThreadNotFoundError'
  }
}

export class TranscriptLockedError extends TranscriptError {
  constructor(threadID: string, detail: string) {
    super(`Transcript thread is locked for writing: ${threadID} (${detail})`)
    this.name = 'TranscriptLockedError'
  }
}

export class RecordConflictError extends TranscriptError {
  readonly recordID: string

  constructor(recordID: string, detail: string) {
    super(`Transcript record ID ${recordID} was reused with different content: ${detail}`)
    this.name = 'RecordConflictError'
    this.recordID = recordID
  }
}

export class StaleBaseRevisionError extends TranscriptError {
  readonly baseRevision: number
  readonly currentRevision: number

  constructor(baseRevision: number, currentRevision: number) {
    super(`Stale history base revision ${baseRevision}; current revision is ${currentRevision}`)
    this.name = 'StaleBaseRevisionError'
    this.baseRevision = baseRevision
    this.currentRevision = currentRevision
  }
}

export class TranscriptIntegrityError extends TranscriptError {
  constructor(message: string) {
    super(message)
    this.name = 'TranscriptIntegrityError'
  }
}
