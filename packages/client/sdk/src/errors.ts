/** The hub and client disagree about the wire protocol. */
export class ClaraProtocolError extends Error {
  readonly expected: number
  readonly actual: number

  constructor(expected: number, actual: number) {
    super(
      `This client speaks Clara protocol ${expected}, but the hub reports ${actual}. ` +
        'Update the hub and this client to the same release, then pair again.'
    )
    this.name = 'ClaraProtocolError'
    this.expected = expected
    this.actual = actual
  }
}

/** A facade call was made before a connection was installed. */
export class ClaraNotConnectedError extends Error {
  constructor() {
    super('The Clara client is not connected yet. Wait for the connection to finish, then retry.')
    this.name = 'ClaraNotConnectedError'
  }
}
