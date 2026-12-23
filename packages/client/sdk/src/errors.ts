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

/** A paired device is saved here, but this runtime cannot decode its record or key. */
export class ClaraStoredDeviceError extends Error {
  constructor() {
    super(
      'This device has a saved pairing, but this version of the app cannot read it. ' +
        'Pair again, or go back to the version of Clara that last connected.'
    )
    this.name = 'ClaraStoredDeviceError'
  }
}
