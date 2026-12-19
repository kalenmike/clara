import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  clearPanelLoginToken,
  getPanelLoginToken,
  getPanelUsername,
  PANEL_LOGIN_STORAGE_KEY,
  PANEL_USERNAME_STORAGE_KEY,
  rememberLoginToken,
  rememberPanelUsername,
  setPanelLoginToken,
  type PanelLoginStorage,
} from './panel-login.ts'

type MemoryStorage = PanelLoginStorage & { values: Map<string, string> }

function memoryStorage(initial: Record<string, string> = {}): MemoryStorage {
  const values = new Map(Object.entries(initial))
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value)
    },
    removeItem: (key) => {
      values.delete(key)
    },
  }
}

function blockedStorage(): PanelLoginStorage {
  const fail = (): never => {
    throw new Error('storage is blocked')
  }
  return { getItem: fail, setItem: fail, removeItem: fail }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('panel login token store', () => {
  it('stores one token under a single login key by default', () => {
    const local = memoryStorage()
    const session = memoryStorage()

    setPanelLoginToken('first', { local, session })

    expect(PANEL_LOGIN_STORAGE_KEY).toBe('clara.panel.login')
    expect(session.values.get(PANEL_LOGIN_STORAGE_KEY)).toBe('first')
    expect(local.values.size).toBe(0)
    expect(getPanelLoginToken(local, session)).toBe('first')
  })

  it('keeps a remembered token in localStorage and drops the tab copy', () => {
    const local = memoryStorage()
    const session = memoryStorage({ [PANEL_LOGIN_STORAGE_KEY]: 'stale' })

    setPanelLoginToken('remembered', { remember: true, local, session })

    expect(local.values.get(PANEL_LOGIN_STORAGE_KEY)).toBe('remembered')
    expect(session.values.size).toBe(0)
    expect(getPanelLoginToken(local, session)).toBe('remembered')
  })

  it('switches back to sessionStorage when remember is off', () => {
    const local = memoryStorage({ [PANEL_LOGIN_STORAGE_KEY]: 'stale' })
    const session = memoryStorage()

    setPanelLoginToken('tab-only', { local, session })

    expect(session.values.get(PANEL_LOGIN_STORAGE_KEY)).toBe('tab-only')
    expect(local.values.size).toBe(0)
  })

  it('prefers the remembered token when both stores hold one', () => {
    const local = memoryStorage({ [PANEL_LOGIN_STORAGE_KEY]: 'remembered' })
    const session = memoryStorage({ [PANEL_LOGIN_STORAGE_KEY]: 'tab' })

    expect(getPanelLoginToken(local, session)).toBe('remembered')
  })

  it('clears the token from both stores', () => {
    const local = memoryStorage({ [PANEL_LOGIN_STORAGE_KEY]: 'remembered' })
    const session = memoryStorage({ [PANEL_LOGIN_STORAGE_KEY]: 'tab' })

    clearPanelLoginToken({ local, session })

    expect(getPanelLoginToken(local, session)).toBeNull()
    expect(local.values.size).toBe(0)
    expect(session.values.size).toBe(0)
  })

  it('clears the token when given a blank value', () => {
    const local = memoryStorage()
    const session = memoryStorage({ [PANEL_LOGIN_STORAGE_KEY]: 'stale' })

    setPanelLoginToken('   ', { local, session })

    expect(getPanelLoginToken(local, session)).toBeNull()
  })

  it('survives a missing or blocked storage', () => {
    const blocked = blockedStorage()

    expect(getPanelLoginToken(undefined, undefined)).toBeNull()
    expect(getPanelLoginToken(blocked, blocked)).toBeNull()
    expect(() => setPanelLoginToken('token', { local: blocked, session: blocked })).not.toThrow()
    expect(() => clearPanelLoginToken({ local: blocked, session: blocked })).not.toThrow()
  })

  it('defaults to the browser stores and keeps remember in localStorage', () => {
    const session = memoryStorage()
    const local = memoryStorage()
    vi.stubGlobal('sessionStorage', session)
    vi.stubGlobal('localStorage', local)

    setPanelLoginToken('tab-token')
    expect(session.values.get(PANEL_LOGIN_STORAGE_KEY)).toBe('tab-token')
    expect(local.values.size).toBe(0)

    setPanelLoginToken('device-token', { remember: true })
    expect(local.values.get(PANEL_LOGIN_STORAGE_KEY)).toBe('device-token')
    expect(session.values.size).toBe(0)
    expect(getPanelLoginToken()).toBe('device-token')

    clearPanelLoginToken()
    expect(getPanelLoginToken()).toBeNull()
  })
})

describe('panel login token lifecycle', () => {
  it('stores a remembered sign-in response for the device', () => {
    const local = memoryStorage()
    const session = memoryStorage()

    expect(
      rememberLoginToken({ loginToken: 'login-token', remember: true }, { local, session })
    ).toBe('login-token')
    expect(local.values.get(PANEL_LOGIN_STORAGE_KEY)).toBe('login-token')
    expect(session.values.size).toBe(0)
  })

  it('keeps a non-remembered sign-in for the tab only', () => {
    const local = memoryStorage()
    const session = memoryStorage()

    rememberLoginToken({ loginToken: 'tab-token' }, { local, session })

    expect(session.values.get(PANEL_LOGIN_STORAGE_KEY)).toBe('tab-token')
    expect(local.values.size).toBe(0)
  })

  it('reads the typed hub API login result token property', () => {
    const local = memoryStorage()
    const session = memoryStorage()

    expect(rememberLoginToken({ token: 'hub-token', remember: true }, { local, session })).toBe(
      'hub-token'
    )
    expect(local.values.get(PANEL_LOGIN_STORAGE_KEY)).toBe('hub-token')
    expect(session.values.size).toBe(0)
  })

  it('ignores a response without a token, as a served panel sends', () => {
    const local = memoryStorage()
    const session = memoryStorage({ [PANEL_LOGIN_STORAGE_KEY]: 'login-token' })

    // A panel served by the hub service answers without a token; its cookie
    // keeps working and the stored value is untouched.
    expect(rememberLoginToken({}, { local, session })).toBeNull()
    expect(getPanelLoginToken(local, session)).toBe('login-token')
  })

  it('replaces the token on setup and password changes, then drops it on sign-out', () => {
    const local = memoryStorage()
    const session = memoryStorage()

    rememberLoginToken({ loginToken: 'setup-token', remember: true }, { local, session })
    rememberLoginToken({ loginToken: 'changed-token', remember: true }, { local, session })
    expect(getPanelLoginToken(local, session)).toBe('changed-token')

    clearPanelLoginToken({ local, session })
    expect(getPanelLoginToken(local, session)).toBeNull()

    // invalidate() clears as well, so a rejected login leaves no token.
    rememberLoginToken({ loginToken: 'expired-token' }, { local, session })
    clearPanelLoginToken({ local, session })
    expect(getPanelLoginToken(local, session)).toBeNull()
  })
})

describe('panel username recall', () => {
  it('remembers the sign-in name without treating it as a secret', () => {
    const local = memoryStorage()

    rememberPanelUsername('  admin  ', local)

    expect(local.values.get(PANEL_USERNAME_STORAGE_KEY)).toBe('admin')
    expect(getPanelUsername(local)).toBe('admin')
  })

  it('is independent of sign-out', () => {
    const local = memoryStorage({ [PANEL_LOGIN_STORAGE_KEY]: 'token' })
    const session = memoryStorage()

    rememberPanelUsername('admin', local)
    clearPanelLoginToken({ local, session })

    expect(getPanelUsername(local)).toBe('admin')
  })

  it('survives blocked or missing storage', () => {
    expect(getPanelUsername(undefined)).toBeNull()
    expect(() => rememberPanelUsername('admin', blockedStorage())).not.toThrow()
  })
})
