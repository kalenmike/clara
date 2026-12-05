// The SDK workspace exports its TypeScript source, and that source is authored
// against the DOM lib for browser clients. This example deliberately omits the
// DOM lib because it proves a Node-only host, so bind the handful of ambient
// names the SDK source references to Node's own implementations.
//
// At runtime Node 22 provides WebCrypto and WebSocket. `requestAnimationFrame`
// is genuinely absent, and the SDK already guards it with a typeof check before
// falling back to a timer.

export {}

declare global {
  type Crypto = import('node:crypto').webcrypto.Crypto
  type CryptoKey = import('node:crypto').webcrypto.CryptoKey
  type BufferSource = ArrayBufferView | ArrayBuffer
  type RequestInfo = Request | string
  var requestAnimationFrame: ((callback: () => void) => number) | undefined
}

// The SDK passes a narrowed `ArrayBufferView` to `TextDecoder.decode`. Node's
// declaration spells the accepted input as the stricter `NodeJS.ArrayBufferView`
// union, so add the plain lib shape as an overload.
declare module 'util' {
  interface TextDecoder {
    decode(input?: ArrayBufferView | ArrayBuffer | null, options?: { stream?: boolean }): string
  }
}
