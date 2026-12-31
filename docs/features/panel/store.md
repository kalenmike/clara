---
title: Panel store
description: Registry source management and a read-only catalog of verified packages.
sidebar_position: 4
---

# Panel store

## Summary

The **Store** view is the panel's registry control surface and a read-only
catalog of every verified package. It sits in the rail's workspace group after
**Plugins**, so an admin can add, edit, check, enable, disable, and remove registry
sources and see which core, interface, adapter, theme, and plugin versions are
available without installing anything from the panel.

## User flow

1. Open **Store** from the activity rail's workspace group, after **Plugins**.
2. The sources section lists every configured source with its priority and
   package counts. A healthy, trusted, signed source has no badge; anything else
   (unreachable, invalid, disabled, untrusted, unsigned, or cached) is badged. **Add source**, **Edit**,
   **Check**, **Enable**, **Disable**, and **Remove** act on the shared source
   list; **official** stays present and enabled.
3. The catalog lists one winning row per package coordinate across **Core**,
   **Interfaces**, **Adapters**, **Themes**, and **Plugins**. Each row shows the
   name, description, latest version, current version where detectable, source
   and provider, an unsigned or cached badge when it applies, and how many other sources
   were shadowed.
4. Filter with **All**, **Core**, **Interfaces**, **Adapters**, **Themes**, and
   **Plugins**, or search by name and description.
5. Read the current version: **Core** uses the running hub version, **Adapters**
   use the newest paired adapter version for that kind, and interfaces, themes,
   and plugins show **—** when nothing reports one.
6. An **Update** badge appears on the **Core** and **Adapters** filter and on a
   row when a newer version is available than the current one.
7. Use **Refresh** to re-check enabled sources and rebuild the catalog. A source
   that cannot be reached keeps its last verified catalog and is marked stale.
8. Install from the surface that owns it: adapters from **Devices** pairing,
   interfaces from **Interfaces**, themes, and core from the CLI or **Settings**. Store never runs an
   install.

## Core business rules

1. **One winning row per coordinate.** The newest verified version across
   enabled trusted sources wins each `provider/section/product` coordinate;
   priority, `official`, and source id break exact version ties. Install and
   pairing resolution still uses source priority for its default winner. Other
   verified candidates are counted as shadowed. An untrusted source cannot
   publish the `clara` provider, so its packages are ignored.
2. **Sources are shared config.** Store and `clara registry` are two views of the
   same `~/.config/clara/config.json`. Official is always present and enabled,
   though its priority and trust may change.
3. **The catalog is verified and read-only.** Only packages whose hash chain and
   configured signatures pass appear; stale cached entries stay visible but
   labelled. Store shows no install buttons and no per-platform breakdown.
4. **Current version depends on the section.** Core compares the catalog with the
   running hub; adapters compare each kind with the newest paired adapter.
   Interfaces, themes, and plugins usually report no installed version, so they
   show **—** and never carry an update badge.
5. **Store manages registry sources; Devices manages adapters.** Adapter install
   actions are always offered from **Devices** pairing, and **Interfaces** manages
   desktop and terminal installs. Store is not an install view and never gates or
   starts an adapter.

## Edge cases

- **Source unreachable** — the source reads `unreachable`, the hub keeps serving
  the last verified catalog, and **Check** retries it.
- **Source invalid** — a schema, hash, or signature failed; its packages are
  withheld until it is fixed or removed.
- **Source unsigned** — the hash chain verified but no key is configured. This is
  expected for the local `dev` source and does not block packaging.
- **No verified packages** — the catalog shows an empty state that points at
  adding a source or checking an unreachable one.
- **Package shadowed** — the winning row stays listed with a shadowed count;
  raise this source's priority or remove the other source to change the winner.
- **Refresh fails or is still running** — the previous catalog stays on screen
  with its badges, and the error is reported on the source card.
- **Current version is unknown** — the cell shows **—**; no update badge is
  inferred for that section.
- **An adapter is paired or updated after load** — its badge changes on the next
  refresh, because current adapter versions come from paired harnesses.
- **A source is removed during a refresh** — the rebuild drops its packages; the
  installs it already performed are untouched.

## Out of scope

- Installing, updating, or uninstalling a package from Store
- Per-platform download breakdowns or install buttons
- Plugin activation; plugins resolve and report only
- A visual registry authoring or publishing UI
- A second provider or a provider-owned core package

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- The catalog is `GET /v1/registry/catalog?refresh=true`; without `refresh` it
  returns the cached catalog. The panel **Store** calls it through the hub API
  via `@clara/api-client`; the retired `/panel/api/v1/registries*` and
  `/panel/api/v1/store` routes return `404`, like every `/panel/api/v1/*` route.
  It reads the enabled sources from `~/.config/clara/config.json` and returns
  one entry per coordinate with the newest active version (priority breaks exact
  ties), shadowed count, trust, signature, and stale state.
- Source management is `GET|POST /v1/registry-sources`,
  `GET|PATCH|DELETE /v1/registry-sources/:id`, and
  `POST /v1/registry-sources/:id/check`, called directly by the panel through
  the hub API.
- Current versions are joined from the hub version for core and from the newest
  paired adapter per kind for adapters. Interfaces, themes, and plugins have no
  installed-version source and render **—**.
- Update badges compare the newest active version with the joined current
  version, using the publish time for development builds, and only apply to
  **Core** and **Adapters**. They are forward-only: a newer installed custom
  version is never badged for replacement by an older official release, and
  downgrades are an explicit CLI action with confirmation.
- Related: [index.md](index.md), [network.md](network.md),
  [controls.md](controls.md), [access.md](access.md),
  [registry.md](../registry.md), [harness-adapters.md](../harness-adapters.md)

</details>
