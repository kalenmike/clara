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

/** The browser engine refuses to open the database that holds the paired device. */
export class ClaraDeviceStoreError extends Error {
  constructor(cause?: unknown) {
    super(
      'This version of the app cannot open the pairing data saved on this device. ' +
        'A newer version may have saved it. Go back to the version that last connected, ' +
        'or install a newer one; pairing again here will not work.',
      { cause }
    )
    this.name = 'ClaraDeviceStoreError'
  }
}
