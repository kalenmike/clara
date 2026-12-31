# Settings

## Summary

Settings groups every Clara preference into nine sections: Appearance, Spaces,
Preferences, Voice, Models, Notifications, Sync, Shortcuts, and Advanced. On screens
wider than a phone they form a left sidebar beside the cards; on a phone the
same list becomes a section menu. A search field above the sections finds any
setting by name. A device-local simplify switch keeps the
common controls in view and hides the detail rows that most people leave alone.

## User flow

1. Open **Settings** from the icon links at the bottom of the Space sidebar. It
   opens as a full-window surface: the Space sidebar and its banners are not
   shown, and the header's close button returns to the chat route Settings was opened
   from, or to the session's remembered thread when opened directly. Switching sections
   or opening a Space detail keeps that return route.
2. The page opens on **Appearance** with mode, color theme, and the
   **Use animated background** switch.
   **Browse themes** opens the registry gallery; **Import theme** adds a file.
3. Use the sections to reach **Spaces** for the All Spaces list and a selected
   Space's detail, **Preferences** for the default mode, [YOLO](chat/yolo.md), snooze time, Attention dimming,
   and cost display,
   **Voice** for [voice input](voice-input.md), [voice output](voice-output.md), and [wake word](wake-word.md),
   **Models** for provider and model visibility, **Notifications** for alerts and
   sounds, **Sync** for per-category settings sync, **Shortcuts** for the
   keyboard reference, and **Advanced** for the server connection and app build.
   On larger screens the sections sit in a left sidebar beside the cards; on a
   phone that sidebar becomes a section menu.
4. Type in **Search settings** above the sections to find a section or a setting
   inside one. Matches replace the cards; choose one, or press Enter for the
   first, to jump to that control. Escape or the clear button ends the search.
5. Press the filter icon in the header to open **Filter settings**.
6. **Simplify settings** is on by default. Turn it off to see the full page.
7. With it on, the Notifications card shows one Attention sounds switch instead of
   the four-state breakdown and volume slider, the Server card shows only
   Reconnect and Disconnect, and the App card shows only the version, update
   state, and cache reset.
8. Reload Clara or open it later; the same simplify choice is restored. The Sync
   section is hidden when the hub admin disables settings sync, and the
   Shortcuts section is hidden on touch-first devices.

## Core business rules

1. The simplify choice is stored locally under `clara.simplifySettings` and
   defaults to on for everyone, including people who never open the filter.
2. Sections change only the layout, not the stored preferences. Switching
   sections or simplifying the page never clears a setting.
3. In simplified mode, the primary **Attention notification sounds** switch applies
   its new value to all four Attention states in one action. Turning it on also
   restores the volume to 70%; turning it off leaves the volume alone. Turning
   simplify on by itself leaves the four stored state choices untouched.
4. Simplified Server keeps the recovery actions and any reconnect error, while
   hiding connection details. Simplified App keeps the version, update state,
   update action, and the clear-cache recovery action, while hiding build and
   runtime details.
5. The Sync section contains category switches plus an isolated **Single
   setting** section. Each device stores its own choices; enabling a category or
   single setting can pull or push values, but the section itself is never
   synchronized. See [sync](sync.md).
6. The Models section hides providers and models from the composer per harness. It
   lists every paired harness or filters to one; the whole per-harness group is
   stored locally and syncs with the Models category; see [models](models.md).
7. Every remaining control behaves the same as before. Simplification is a view
   filter, not a second settings model.
8. The **Cost display** switch is stored locally under `clara.costDisplay`, defaults to off, and is part of the Preferences sync category. A reported cost above zero always wins; when the reported cost is zero, the switch enables a harness or model-price estimate.
   The right sidebar's Thread info shows **Unavailable** when neither a cost nor an estimate exists, while conversation telemetry hides cost. The **Attention dimming** choice is stored under `clara.inboxDimAfter`, defaults to Off, and is part of the same Preferences sync category. The composer header's **Verbosity** choice is stored under `clara.verbosity`, defaults to both extra levels off, and is part of the same Preferences sync category. The **Voice** section holds the device-local **Voice input** (`clara.voiceInput`), **Voice output** (`clara.voiceOutput`), and **Wake word** settings, which never sync; voice output is available in every connected web or desktop client and stores its playback choice (`stream` or `device`) per device. The desktop-only **Closing with running threads** choice is stored under `clara.closeWarning` as `ask`, `end`, or `leave`, defaults to `leave`, and never syncs; the earlier `on` and `off` values read as `ask` and `leave`. **Leave running** closes without checking. **End all threads** stops running threads and subthreads plus stoppable background jobs without asking, shows progress, and keeps the dialog open only if some work does not stop. With **Ask every time**, a desktop window close or app quit asks the hub for closing work across online adapters — running primary threads, running subthreads, and harness background jobs (backgrounded shell commands, monitors, background subagents, and long-running tools) — and, if any exists, offers to stop all of it or leave it running while Clara closes, with an X to dismiss the prompt and stay open. Stoppable background jobs are included in **End all threads**; non-stoppable background jobs remain running and the dialog advises the user rather than offering retry or closing anyway, while failed thread stops keep the dialog open with retry or leave running. **Don’t ask again** saves the closing action that completes (`end` or `leave`). An unavailable connection or failed check closes normally, and the shell’s fallback covers an unresponsive web client. When closing stops a subthread, the hub records its top-level parent as closed for resume so that, with **Resume interrupted threads** on, the next client open resumes the parent and asks it to continue and restart stopped delegated subagent work; subthreads never resume independently, background jobs stay stopped, and forks count as top-level. With the setting off, stopped work stays stopped. Browser clients have no close prompt.
9. The **Spaces** section carries the All Spaces list and its empty and
   archived filters. Opening a Space shows its detail in place with a back
   arrow to the list; `/spaces` redirects here, and `/s/:spaceId` opens the
   Space's start view. The settings button beside New thread on the start view
   opens the selected Space's detail directly. See [spaces](threads/spaces.md).
10. **Appearance** hosts the registry theme gallery; it filters by source and provider and imports a custom theme, including shadowed-aware rules. See [theme](theme.md).
11. **Resume interrupted threads** is an off-by-default hub setting; see [resuming](threads/resume.md). **Snooze time** is also a hub setting, not a device preference, so it applies to every client and is not part of settings sync. See [thread lifecycle](threads/lifecycle.md).
12. Search matches every typed word against a setting's text, related words, and
    section name. It covers Space names, installed themes, and shortcuts, but
    not individual models, and skips settings this device does not show.
    Opening a result hidden by Simplify settings turns simplification off.

## Edge cases

- **Storage unavailable** — private browsing or blocked storage keeps the choice
  in memory for the current tab and returns to the default (on) after a reload.
- **Two tabs open** — changing the switch in one tab updates the other through
  the browser storage event.
- **Partially muted Attention states** — a device that muted one state before
  simplification still shows the primary switch as on while Attention sounds are
  on. Toggling it off and back on applies the same value to every state.
- **Volume was lowered** — with the slider hidden, turning Attention sounds on from
  simplified mode sets the volume back to 70% so a previously quiet level does
  not hide the alert.
- **Reconnect failure** — the error alert stays visible in simplified mode so
  the person can act on it.
- **Update ready** — the update row and **Update and reload** button stay in simplified mode.
- **Touch-first device** — the Shortcuts section is absent, and the Notifications card keeps its existing desktop-only row
  rules.
- **Sync disabled by the hub** — the Sync section disappears and the active
  section falls back to Appearance. Re-enabling sync makes it available again.
- **Older stored values** — a missing or unknown simplify value counts as on;
  no migration is needed.
- **Cost display value unknown** — an absent or invalid `clara.costDisplay`
  value keeps estimating off; a synced value applies like any other preference.
  Older `estimated` values turn the switch on and `actual` values turn it off.
- **Hub without snooze settings** — an older hub leaves the Snooze time control disabled with a note that the hub may need an update.
- **Old links** — a saved `/spaces` link lands on the Spaces section. A saved `/s/:spaceId` link opens that Space's start view.

## Out of scope

- Syncing the simplify choice, the Sync category choices, or the server-owned
  sync cadence between devices.
- Per-section deep links or remembering the last open section.
- Reordering or customizing the section set.
- Hiding controls beyond the three simplified adjustments above.

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Route: `/settings`; `/spaces` redirects into the Spaces section, and
  `/s/:spaceId` is the Space start view.
- Spaces section: hosts the All Spaces list and the Space detail view; see
  [spaces](threads/spaces.md).
- Simplify: `clara.simplifySettings` (`on`/`off`; missing means on) in
  `src/features/settings/simplify-settings.ts` and `use-simplify-settings.ts`
- Snooze time card: `src/components/settings/snooze-card.tsx`; `GET/PATCH /v1/snooze`
- Cost display card: `src/components/settings/cost-card.tsx`; voice cards: `voice-input-card.tsx`, `voice-output-card.tsx`, `wake-word-card.tsx`
- Cost display storage: `clara.costDisplay` (`actual` means off, `estimated`
  means on, missing means `actual`), module in `src/features/cost/cost-display.ts`
- Cost estimation: `src/features/cost/estimate.ts`
- Sections and icons: `src/features/settings/sections.ts`
- Search: `src/features/settings/search.ts` holds the index; add an entry, with
  the control's DOM id as its `anchor`, for each new setting
- Filter control: `src/components/settings/settings-filter.tsx`
- Page and sections: `src/pages/settings-page.tsx`; the section list is a
  vertical `Tabs` list from `sm` up, and a dropdown below `sm`
- Models card: `src/components/settings/models-card.tsx`
- Model visibility: `src/features/models/visibility.ts`
- Sync card: `src/components/settings/sync-card.tsx`
- Sync categories and per-client preferences: `src/features/sync/`
- Simplified sound patch: `simplifiedAttentionSoundPatch` and
  `DEFAULT_SOUND_VOLUME` in `src/features/notifications/settings.ts`
- Animated background: `clara.matrixRain` (`on`/`off`; missing means on), device-local,
  in `src/features/background/matrix-rain-preference.ts`; the switch is in `theme-card.tsx`
- Theme card and gallery: `theme-card.tsx`, `theme-gallery-dialog.tsx`, `theme-gallery-card.tsx`, `src/features/theme/theme-gallery.ts`
- Related: [theme](theme.md), [registry](registry.md), [models](models.md), [notifications](notifications.md),
  [sync](sync.md), [shortcuts](shortcuts.md), [connection](connection.md), [install](install.md), [capabilities](capabilities.md), [voice input](voice-input.md), [voice output](voice-output.md), [wake word](wake-word.md)

</details>
