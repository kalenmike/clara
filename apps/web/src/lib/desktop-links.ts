import { toast } from '@clara/ui/components/sonner'
import { isDesktop } from './runtime'

type Invoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>
type TauriGlobal = {
  core?: {
    invoke?: Invoke
  }
}

const EXTERNAL_PROTOCOLS = new Set(['http:', 'https:'])

/**
 * Resolve an anchor href to an external URL. App routes and unsupported schemes
 * stay in the webview; only web and mail links leave it.
 */
export function externalURLForAnchor(href: string, base: string, appOrigin: string): string | null {
  let url: URL
  try {
    url = new URL(href, base)
  } catch {
    return null
  }
  if (url.protocol === 'mailto:') return url.href
  if (!EXTERNAL_PROTOCOLS.has(url.protocol)) return null
  if (url.origin === appOrigin) return null
  return url.href
}

function openInSystemBrowser(url: string): void {
  const invoke = (window as unknown as { __TAURI__?: TauriGlobal }).__TAURI__?.core?.invoke
  if (!invoke) {
    toast.error('Could not open the link in your browser.')
    return
  }
  void invoke('open_external_url', { url }).catch(() => {
    toast.error('Could not open the link in your browser.')
  })
}

function routeExternalLink(event: MouseEvent): void {
  if (event.defaultPrevented) return
  if (event.button !== 0 && event.button !== 1) return
  const target = event.target
  if (!(target instanceof Element)) return
  const anchor = target.closest<HTMLAnchorElement>('a[href]')
  if (!anchor || anchor.hasAttribute('download')) return
  const url = externalURLForAnchor(anchor.href, window.location.href, window.location.origin)
  if (!url) return
  event.preventDefault()
  openInSystemBrowser(url)
}

/**
 * Some WebViews silently drop target="_blank" requests before the shell's
 * new-window handler sees them. In the desktop build, route external link
 * clicks through the shell's opener command instead. Browsers keep their
 * native new-tab behavior.
 */
export function installDesktopExternalLinks(): () => void {
  if (!isDesktop || typeof document === 'undefined') return () => {}
  const onClick = (event: MouseEvent) => routeExternalLink(event)
  const onAuxClick = (event: MouseEvent) => {
    if (event.button === 1) routeExternalLink(event)
  }
  document.addEventListener('click', onClick)
  document.addEventListener('auxclick', onAuxClick)
  return () => {
    document.removeEventListener('click', onClick)
    document.removeEventListener('auxclick', onAuxClick)
  }
}
