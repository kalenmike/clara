import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { PROTOCOL_VERSION } from '@clara/shared-types/protocol'
import { featureEnabled } from '../../tools/build/feature-flags.mjs'
import { buildVersion, channelVersion } from '../../tools/build/version.mjs'

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)))

function git(args: string[]): string | undefined {
  try {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
  } catch {
    return undefined
  }
}

const commit = process.env.CLARA_COMMIT?.trim() || git(['rev-parse', '--short=8', 'HEAD']) || null
const dirtyFromEnv = process.env.CLARA_DIRTY
const dirty =
  dirtyFromEnv === undefined
    ? Boolean(git(['status', '--porcelain']))
    : dirtyFromEnv === '1' || dirtyFromEnv === 'true'
const builtAt = new Date().toISOString()

// The identity a page and its service worker compare before offering an update.
// A clean checkout is identified by its commit, so rebuilding the same code does
// not look like a new version; a dirty tree or a checkout without git can differ
// between builds, so it is identified by its build time. The values are compiled
// into both the app and the worker (a separate Vite build without
// `vite-env.d.ts`), so they are bare globals.
const buildId = commit ? (dirty ? `${commit}+${builtAt}` : commit) : builtAt
const buildIdentityDefine = {
  __CLARA_BUILD_ID__: JSON.stringify(buildId),
  __CLARA_BUILD_AT__: JSON.stringify(builtAt),
}

/**
 * Publish the health response as a file next to the app. The static hosts
 * (nginx, the packaged command, Pages) serve it at `/healthz`, so a probe sees
 * the version and protocol of the assets that are actually deployed, not the
 * ones the command assumes are installed.
 */
function healthFile(version: string): Plugin {
  return {
    name: 'clara-health',
    apply: 'build',
    buildStart() {
      this.emitFile({
        type: 'asset',
        fileName: 'healthz',
        source: JSON.stringify({
          ok: true,
          service: 'clara-web',
          version,
          protocol: PROTOCOL_VERSION,
        }),
      })
    },
  }
}

/** The checkout as it is now; read per request so the branch and count stay current. */
function readDevInfo() {
  const absolute = ['rev-parse', '--path-format=absolute']
  const gitDir = git([...absolute, '--git-dir'])
  // Read-only: a background status must not take the index lock from a commit.
  const changes = git(['--no-optional-locks', 'status', '--porcelain'])
  return {
    root,
    name: basename(root),
    // A linked worktree has its own git directory inside the common one.
    primary: gitDir !== undefined && gitDir === git([...absolute, '--git-common-dir']),
    branch: git(['branch', '--show-current']) || null,
    commit: git(['rev-parse', '--short=8', 'HEAD']) ?? null,
    changedFiles: changes === undefined ? null : changes.split('\n').filter(Boolean).length,
    startedAt: builtAt,
  }
}

/**
 * Serve the standalone UI kit root at `/__ui` under the dev server only. The
 * production build never reads `ui.html`, so the root and its demos cannot be
 * emitted into a shipped artifact.
 */
function claraDevUi(): Plugin {
  const htmlPath = fileURLToPath(new URL('./ui.html', import.meta.url))
  return {
    name: 'clara-dev-ui',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const pathname = request.url?.split('?', 1)[0]
        if (pathname !== '/__ui' && pathname !== '/__ui/') return next()
        const html = readFileSync(htmlPath, 'utf8')
        server.transformIndexHtml(pathname, html).then(
          (transformed) => {
            response.statusCode = 200
            response.setHeader('Content-Type', 'text/html')
            response.end(transformed)
          },
          (error: unknown) => next(error)
        )
      })
    },
  }
}

/**
 * Tell the developer tools which checkout this server runs from. It is served
 * rather than compiled in, so a local path can never reach a build.
 */
function claraDevInfo(): Plugin {
  return {
    name: 'clara-dev-info',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__clara/dev-info', (_request, response) => {
        response.setHeader('Content-Type', 'application/json')
        response.setHeader('Cache-Control', 'no-store')
        response.end(JSON.stringify(readDevInfo()))
      })
    },
    transformIndexHtml(html, context) {
      // `vite preview` also counts as serve, but it only serves built files.
      if (!context.server) return html
      return html.replace('<title>', () => `<title>[${basename(root)}] `)
    },
  }
}

export default defineConfig(({ command, mode }) => {
  // The desktop shell bundles the same app without the service worker, into its
  // own directory so a Tauri build can never leak into the deployed web build.
  const desktop = mode === 'desktop'
  // The version shown in the UI and published at /healthz. A release passes
  // CLARA_VERSION; a checkout build tags itself with the same short commit that
  // `clara status` reports. Each surface reads the channel that ships it: the
  // desktop app owns its version, while the web client ships inside the command.
  const packageVersion = channelVersion(root, desktop ? 'desktop' : 'core')
  const version = buildVersion({
    packageVersion,
    commit: process.env.CLARA_COMMIT?.trim().slice(0, 7) || git(['rev-parse', '--short=7', 'HEAD']),
  })

  return {
    plugins: [
      react(),
      tailwindcss(),
      claraDevUi(),
      claraDevInfo(),
      ...(desktop
        ? []
        : [
            healthFile(version),
            VitePWA({
              includeAssets: ['favicon.png', 'apple-touch-icon.png'],
              manifest: {
                id: '/',
                name: 'Clara',
                short_name: 'Clara',
                description:
                  'Clara brings clarity and order to your agent threads, wherever you work.',
                theme_color: '#0a0a0a',
                background_color: '#0a0a0a',
                display: 'standalone',
                start_url: '/',
                scope: '/',
                icons: [
                  { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
                  { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
                  {
                    src: '/icon-512-maskable.png',
                    sizes: '512x512',
                    type: 'image/png',
                    purpose: 'maskable',
                  },
                ],
              },
              strategies: 'injectManifest',
              // The plugin locates the custom worker as `<srcDir>/<filename>`.
              srcDir: 'src',
              filename: 'sw.ts',
              registerType: 'prompt',
              // Registration lives in src/features/pwa so the banner owns the lifecycle.
              injectRegister: false,
              injectManifest: {
                globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
                // A classic worker keeps `importScripts` available and avoids module
                // service worker support gaps on iOS.
                rollupFormat: 'iife',
              },
            }),
          ]),
    ],
    define: {
      'import.meta.env.CLARA_VERSION': JSON.stringify(version),
      'import.meta.env.CLARA_DESKTOP': JSON.stringify(desktop),
      'import.meta.env.CLARA_BUILD': JSON.stringify({
        mode: command === 'serve' ? 'dev' : 'build',
        surface: desktop ? 'desktop' : 'web',
        commit,
        dirty,
        builtAt,
      }),
      // The `/hub` route compiles the shared panel UI into this app. Its
      // Cloudflare relay deployment screen is a build-time feature, so the flag
      // follows the served panel's config rather than a runtime setting.
      __CLARA_CLOUDFLARE_DEPLOYMENT__: JSON.stringify(
        featureEnabled(process.env.ENABLE_CLOUDFLARE_DEPLOYMENT)
      ),
      // The same identity is compiled into the app and into the service worker
      // build, which lets them compare versions over a message.
      ...buildIdentityDefine,
    },
    build: {
      outDir: desktop ? 'dist-desktop' : 'dist',
      rollupOptions: {
        output: {
          // Routes split into their own chunks (see `src/router.tsx`), and the
          // rest is left to Rolldown's automatic chunking. Framework and
          // third-party libraries that change far less often than the app stay
          // in stable cacheable chunks so adding or removing a lazy route cannot
          // fold them into a route and push it over its size budget.
          manualChunks(id: string) {
            if (!id.includes('node_modules')) return undefined
            if (/\/node_modules\/(\.pnpm\/)?(react|react-dom|scheduler|react-router)@/.test(id)) {
              return 'vendor-react'
            }
            const pkg =
              /\/node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?((?:@[^/]+\/)?[^/]+)/.exec(
                id
              )?.[1] ?? ''
            // Icons are shared by nearly every screen and change independently
            // of route code. Keeping them together keeps the chat route under
            // its budget when a new panel or tab adds another icon.
            if (pkg === '@phosphor-icons/react') return 'vendor-icons'
            if (pkg === '@tanstack/virtual-core' || pkg === '@tanstack/react-virtual') {
              return 'vendor-virtual'
            }
            // The markdown pipeline is shared by chat and the thread panel and
            // changes independently of route code. Keep it in one cacheable
            // chunk so adding another lazy route cannot fold it into a route.
            if (
              /^(?:@ungap\/structured-clone|bail|ccount|comma-separated-tokens|decode-named-character-reference|escape-string-regexp|estree-util-[^/]+|extend|hast-util-[^/]+|html-url-attributes|inline-style-parser|is-plain-obj|longest-streak|markdown-table|mdast-util-[^/]+|micromark(?:-[^/]+)?|property-information|react-markdown|remark-[^/]+|space-separated-tokens|style-to-[^/]+|trim-lines|trough|unified|unist-util-[^/]+|vfile(?:-[^/]+)?|zwitch)$/.test(
                pkg
              )
            ) {
              return 'vendor-markdown'
            }
            return undefined
          },
        },
      },
    },
    resolve: {
      alias: {
        // The lab is a desktop-only surface. Replace its modules with stubs in
        // the web build so no lab code can reach the deployed artifact, even if
        // a future refactor keeps the route import in the module graph.
        ...(desktop
          ? {}
          : {
              '@clara/lab/styles.css': fileURLToPath(
                new URL('./src/lib/lab-absent.css', import.meta.url)
              ),
              '@clara/lab': fileURLToPath(new URL('./src/lib/lab-absent.ts', import.meta.url)),
              '@/pages/lab-page': fileURLToPath(
                new URL('./src/lib/lab-absent-page.tsx', import.meta.url)
              ),
              // First-run setup runs commands on the hub's machine, which only
              // the desktop shell can do.
              '@/components/desktop-onboarding/desktop-onboarding': fileURLToPath(
                new URL('./src/lib/desktop-onboarding-absent.tsx', import.meta.url)
              ),
            }),
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    server: {
      port: 5173,
      strictPort: true,
      watch: {
        // Docs are content only; editing them should not trigger a browser reload.
        ignored: ['**/docs/**'],
      },
    },
    preview: {
      port: 4173,
      strictPort: true,
    },
  }
})
