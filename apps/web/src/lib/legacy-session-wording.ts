/**
 * The configurable session wording preference is retired. Clear its browser
 * value once on startup so a stale key cannot linger in local storage.
 */
export function removeLegacySessionWording(): void {
  try {
    window.localStorage.removeItem('clara.sessionWording')
  } catch {
    // Storage can be unavailable in private or restricted browser contexts.
  }
}
