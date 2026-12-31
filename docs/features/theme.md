# Theme

## Summary

Clara chooses a color theme independently from light, dark, or system mode. It bundles
the Clara palette, whose violet accent matches the terminal app, and adds themes from
a JSON file, a pasted document, or the registry gallery; the registry also offers
Solarized, Tokyo Night, Gruvbox, Nord, Rose Pine, Catppuccin, and Aurora. Imported
themes are data, not CSS: only allowlisted color tokens are accepted, so a theme can
recolor the app but cannot inject a stylesheet. Optional `markdown-*` tokens recolor
Markdown headings, emphasis, links, code, quotes, lists, tables, and rules without
affecting the rest of the interface. An optional radius preset or custom pixel base
changes the shared corner shape without changing any CSS.

## User flow

1. Open **Settings → Appearance** and choose **Light**, **Dark**, or **System**.
2. Pick a palette from the swatch grid; Clara is bundled and imports join the grid.
3. On desktop, **Browse themes** opens the registry gallery: filter by source or
   provider, preview variants, and **Import theme**; Clara verifies the file and
   saves it in `<config>/themes/` (`~/.config/clara/themes`).
4. On desktop, **Import theme** uploads or pastes `.json`, previews both modes,
   and **Add theme** saves the file, selects it, and applies it immediately.
5. Remove a desktop-installed theme with its bin button; removing the active one
   falls back to Clara and updates the shared active theme. Reloading restores
   folder themes and selection; `ctrl+shift+x` then `t` toggles light/dark.
6. With **Theme** sync on, only the active theme document and light/dark mode
   reach other devices; installed files stay local. Browser/PWA clients have no
   theme folder and use Clara or the active shared theme; see [sync](sync.md).

## Core business rules

1. **Mode and palette are independent.** Every palette supplies both variants.
2. **Clara is the hardcoded base.** `:root` and `.dark` in `tokens.css` define it, so
   the app has styles before JavaScript runs, before a hub is paired, and in standalone
   surfaces. Selecting Clara clears every inline token. Its stored id stays `default`;
   imported and registry palettes apply at runtime, and `data-theme` records the
   selected id but no longer selects a CSS block.
3. **An imported theme is never CSS.** The document is versioned JSON with a `name`,
   a `light` map, and a `dark` map. Keys must be known color tokens; values are hex
   colors, CSS color functions, or `var(--token)` pointing at another allowlisted
   token. Semicolons, braces, quotes, backslashes, `@`, `!`, control characters,
   `url()`, `attr()`, and every other CSS construct are rejected. Both variants are
   required and must set `background`, `foreground`, `primary`, and
   `primary-foreground`; other tokens fall back to Clara. Optional `markdown-*`
   tokens use the same value rules, including a common `markdown-heading` color and
   per-level `markdown-heading-1` through `markdown-heading-6` overrides. An optional
   top-level `radius` sets the corner base once for both modes: `sharp` (0px),
   `harness` (4px, the default), `soft` (8px), or a `px` length from 0px to 24px.
   Shape values are validated as lengths, never as CSS, and are not light/dark tokens.
4. **Markdown theming stays inside Markdown.** The web client's Markdown roots carry
   the `.markdown` scope, including collapsed inline summaries (`markdown-inline`),
   and Markdown file previews use the same renderer. Embedded Lab uses the same
   tokens; standalone Lab keeps its own fallbacks. Markdown CSS consumes them only
   under those scopes, so a theme cannot restyle headings, links, or code elsewhere.
5. **Limits.** A name is 48 characters, a value 120, a theme 16 KB, one device keeps 20
   installed themes, and an import file is 64 KB. Installed ids are derived from the
   file's stable stem as `custom-` plus eight hex characters, or keep an existing
   `custom-<8hex>` stem, so a theme never shadows the bundled palette and the same
   installed file resolves the same id across devices.
6. **Local libraries, one shared active document.** Desktop installed themes
   live as validated JSON files in `<config>/themes/`; installing writes and
   deleting removes a file, and startup/Appearance scans them with a local cache.
   `clara.activeTheme` caches one complete document (id, name, radius, and all
   light/dark and Markdown tokens). Theme sync carries only that document and
   `clara.theme` mode; the hub holds one active theme and never the library.
   Browser/PWA clients have no folder and offer only Clara plus the active shared
   theme. Applying sets allowlisted properties inline; a mode observer swaps
   variants. Radius presets set `data-radius`; custom bases set `--radius-base`;
   Clara clears both. Your message lines use the palette's primary accent color.
7. **Registry themes are data too.** The gallery reads the verified catalog through
   the hub, never a source URL. Shadowed themes cannot be imported; unsigned cards
   warn only the hash chain was verified. Import reuses the custom schema and limits,
   saves in the desktop folder, and derives a stable file-stem id so the same theme
   resolves alike across devices. Previews render a Markdown sample.
8. **Hover and selection are background-only.** The shared `state-hover` and
   `state-selected` utilities paint a translucent foreground fill over the component's
   existing background. The fill follows the palette's `foreground`, so it stays visible
   even when a palette repeats a surface colour for both a panel and its usual
   highlight. Components do not use `muted`, `accent`, or `sidebar-accent` as state
   fills. These layers are not theme tokens and custom themes do not set them.

## Edge cases

- **Invalid JSON, token, or radius** — the dialog lists the failing paths and nothing is stored.
- **Registry theme shadowed** — a higher-priority source wins that coordinate; the
  gallery says so and disables **Import theme**. Raise the source's priority or remove
  the other source to import it.
- **Registry theme invalid** — the card shows the failing paths and nothing is stored.
- **Registry gallery empty or unreachable** — the gallery says no verified theme is
  available and points at the hub panel's **Store**. Import a file instead when the hub
  cannot be reached.
- **CSS injection or unsupported color** — values with declaration syntax, remote
  resources, unsupported references, or a color the browser rejects are refused before
  storage.
- **Oversized file or list** — the import is refused and existing themes are untouched.
- **Partial theme** — missing core tokens use Clara; unset Markdown tokens keep the
  surface defaults in both preview and app.
- **Removal and concurrent selection** — deleting a local file affects only that
  device; if active, selection falls back to Clara and updates the shared active
  document while other devices keep their files. When two devices select at once
  the hub's active document wins and local libraries stay independent.
- **Browser/PWA and folder files** — browsers cannot save themes and show Clara
  or the cached active shared document. Invalid folder files are skipped and
  reported; an externally deleted active file falls back to Clara on refresh.
- **Unknown stored value or unavailable storage** — Clara uses its base palette; an
  import reports that the device could not store the theme file.
- **Two tabs open** — a change in one tab updates the other through the storage event.
- **Name with control, bidi, or zero-width characters** — rejected so a theme cannot
  spoof another label.

## Out of scope

- A visual theme editor, export, or sharing from the UI; importing VS Code, Neovim, or terminal schemes.
- Themeable fonts, font size, density, or Markdown typography; radius is limited to the base and corner roles.
- Per-Space, per-Project, per-thread, or per-agent themes.
- Theming diff colors or non-notification status colors; a conflict-resolution UI for concurrent list edits.
- Custom theme selection in the standalone panel or standalone lab; they keep Clara,
  while embedded surfaces inherit the web client's theme.

## Known gaps

- The document `theme-color` and installed-app manifest background stay dark (`#0a0a0a`), so browser chrome may not match a light or custom palette.
- The Clara palette is written twice: `tokens.css` and the `default` entry in
  `themes.json` used for previews. A test compares both variants.

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Route: `/settings`; card: `src/components/settings/theme-card.tsx`; import dialog and preview: `custom-theme-dialog.tsx`, `use-theme-import.ts`, `theme-preview.tsx`; gallery: `theme-gallery-dialog.tsx`, `theme-gallery-card.tsx`, and `src/features/theme/theme-gallery.ts`
- Registry gallery data: the hub serves `GET /v1/themes` and `GET /v1/themes/:registryId/:provider/:product/:version/:file`; the browser reads them through `@clara/api-client`, never from a source URL. See [registry](../architecture/registry.md).
- Store, folder scan, and selection: `src/features/theme/color-theme.ts`, `src/features/theme/desktop-theme-files.ts`; schema, active payload, and tokens: `packages/theme/src/schema.ts`, `packages/theme/src/tokens.ts`; catalog: `packages/theme/src/themes.json` and `catalog.ts`
- Desktop Tauri commands: `theme_file_list`, `theme_file_write`, `theme_file_delete` under `<config>/themes/`
- Import document: `{ schemaVersion: 1, name, radius?, light, dark }`; both maps require `background`, `foreground`, `primary`, and `primary-foreground`. The guide's Settings page has a full example.
- Stored folder file: the same theme document written as `<file-stem>.json`; the device derives a stable `custom-…` id from the file stem (legacy `custom-<8hex>` stems keep their id).
- Active sync document: `{ "version": 1, "id", "theme": { "name", "radius?", "light", "dark" } }`
- Storage keys: `clara.theme` (mode), `clara.colorTheme` (local selected id), `clara.activeTheme` (cached active document, synced), `clara.installedThemes` (desktop folder cache); `clara.customThemes` is migrated once on desktop and never synced. Theme sync carries `clara.theme` and `clara.activeTheme`.
- Root markers: `class="dark"` (mode), `data-theme="<id>"` (palette marker), `data-radius="sharp|harness|soft|custom"`; palette values and custom radius bases are inline `--<token>` properties, never a generated stylesheet
- Tokens: background, foreground, card, popover, primary, secondary, muted, accent, destructive, `status-*`, border, input, ring, `chart-1`–`chart-5`, and `sidebar-*`, each with `-foreground` where the palette uses one
- Radius: `--radius-base` (4px default) drives `--r-pane` (0px), `--r-trace` (0.5×), `--r-control` (1×), and `--r-popover` (1.5×) in `tokens.css`; `theme.css` exposes `rounded-pane|trace|control|popover`; presets set `data-radius` on the root
- Interaction layers: `--state-hover` and `--state-selected` in `packages/theme/src/tokens.css`, derived from `foreground`; `packages/theme/src/theme.css` exposes them as `state-hover` and `state-selected` utilities
- Optional Markdown tokens: `markdown-text`, `markdown-heading` and `markdown-heading-1`–`markdown-heading-6`, `markdown-strong`, `markdown-emphasis`, `markdown-strikethrough`, `markdown-link` and `markdown-link-hover`, `markdown-list-marker`, `markdown-quote` and `markdown-quote-border`, `markdown-code` and `markdown-code-background`, `markdown-code-block`, `markdown-code-block-background`, `markdown-code-block-header-background`, `markdown-code-block-border`, `markdown-code-label`, `markdown-table-border`, `markdown-table-header`, `markdown-table-header-background`, and `markdown-rule`
- Markdown surface styles: `apps/web/src/index.css` under `.markdown` and `.markdown-inline`, `apps/web/src/components/chat/markdown.tsx`, and `packages/lab/src/styles.css` under `.lab-root .markdown`; preview sample in `apps/web/src/components/settings/theme-preview.tsx`
- Mode provider: `src/providers/theme-provider.tsx` (wraps `next-themes`); panel/lab tokens alias the semantic tokens and inherit the web client them
- Registry palettes: Solarized Light/Dark, Tokyo Night Day/Night, Gruvbox Light/Dark, Nord Light/Dark, Rosé Pine Dawn/Main, Catppuccin Latte/Mocha, and the Aurora sample; Clara is the hardcoded base in `tokens.css` and the `default` entry in `themes.json`
- Related: [sync](sync.md), [settings](settings.md), [shortcuts](shortcuts.md), [registry](../features/registry.md), [capabilities](capabilities.md)

</details>
