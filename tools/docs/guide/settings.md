---
title: Settings
description: Appearance, preferences, voice, notifications, sync, shortcuts, and advanced controls.
sidebar_position: 8
---

# Settings

Open **Settings** from the icon links at the bottom of the Space sidebar.
Settings opens full-window, so the Space sidebar is not shown; the header's
close button returns to the thread or Space view you opened it from, or to the
session's remembered thread when opened directly. Switching sections keeps that
return target. The page has nine sections: Appearance, Spaces,
Preferences, Voice, Models, Notifications, Sync, Shortcuts, and Advanced. On larger
screens they form a left sidebar beside the settings; on a phone they become a
section menu.

## Search settings

Type in **Search settings** above the sections to find a section or any setting
inside one, including your Spaces, installed themes, and shortcuts. Choose a
result, or press Enter for the first, to jump to that setting. Press Escape to
clear the search. If **Simplify settings** hides a result, opening it turns
simplification off. Individual models are not searched; browse them under
**Models**.

## Simplify settings

The filter icon in the header opens **Simplify settings**, which is on by
default. It keeps the common controls and hides the detail rows most people do
not change:

- Notifications shows one Attention sounds switch instead of four state switches and
  a volume slider.
- Advanced shows only Reconnect, Disconnect, the surface label and app version
  with its build commit, update state, and the cache reset.
- Other sections keep their main controls.

Simplification is only a view filter. Turning it on or off never clears a
setting.

## Appearance

Choose **Light**, **Dark**, or **System** mode, then pick a palette. Clara is
bundled, and every palette has light and dark variants. Clara uses the same
violet accent as the terminal app, and paints the logo mark with that app's
violet-to-teal brand gradient. Imported palettes tint the mark with their own
text color instead.

Choose **Browse themes** to open the registry gallery, where the official source
also offers Solarized, Tokyo Night, Gruvbox, Nord, Rose Pine, Catppuccin, and
Aurora. It reads the verified
themes your hub can serve, filters by source and provider, and previews the light
and dark result. **Import theme** saves the theme file in this device's Clara
config folder, selects it, and keeps it available after you switch away. A theme
that a higher-priority source shadows is shown but cannot be imported, and
an unsigned theme is marked because the hub verified its hash chain but not a
signature. If the gallery is empty, add a registry source in the panel's
**Store** or import a file instead.

To add your own, choose **Import theme**, then upload a theme file or paste its
JSON. Clara checks the document, shows the problems it finds, and previews the
light and dark result before you add it. Only the known color tokens and an optional radius are
accepted; stylesheets, selectors, remote resources, and unknown tokens are
rejected. A theme may set only a few colors; anything it leaves out follows
Clara. Set `"radius"` to `sharp` (square, 0px), `harness` (4px, the default),
`soft` (8px), or a pixel base from `0px` to `24px` to round controls, cards,
popovers, and containers together; circular dots and avatars stay round.
Markdown colors are optional too: keys beginning with `markdown-`
recolor headings, bold and italic text, links, code, quotes, tables, and rules
in messages, Markdown files, and Clara Lab without changing the rest of the
app. Hover and selected rows and controls shade themselves with the active
theme's text color, so the state stays visible even when a palette uses the same
color for a panel and its usual highlight. Installed themes from the Clara
config folder appear automatically. Use the bin button on an installed theme to
delete its file from the config folder.

```json
{
  "schemaVersion": 1,
  "name": "Mine",
  "radius": "soft",
  "light": {
    "background": "#ffffff",
    "foreground": "#111111",
    "primary": "#0055ff",
    "primary-foreground": "#ffffff",
    "markdown-heading": "#0055ff"
  },
  "dark": {
    "background": "#000000",
    "foreground": "#eeeeee",
    "primary": "#33aaff",
    "primary-foreground": "#000000",
    "markdown-heading": "#33aaff"
  }
}
```

**Use animated background** shows the falling glyphs behind the start view and
your threads. It is on by default; turn it off for a plain background. The
choice applies to this device only. See
[Background animation](chat.md#background-animation).

**Message text size** changes the size of text inside thread messages. Use the
five-position slider to choose two steps smaller or larger than **Default**,
which matches Clara's original message size. Prose, headings, lists, tables,
code, and tool output scale together; sender names, timestamps, action buttons,
the thread header, and the composer keep their size. Folded summaries use the
same size as open messages. The setting applies to this device only and saves
as you move the slider.

**Interface size** scales the whole interface with the same five-position slider,
from **Extra small** to **Extra large** around **Default**. Text, controls,
spacing, icons, and panel widths scale together across Clara, the bundled hub
panel, and Clara Lab, while corners, borders, and shadows stay crisp. The
setting applies to this device only and saves as you move the slider. The
standalone Lab page keeps its own Interface size control in its Settings view.

Theme files are stored on this device in its Clara config folder; Clara's
bundled palette is built in. The selected palette's accent color marks the left
edge of your messages. On desktop, installing a theme saves it there so you can
switch back to it later, and deleting it removes the file. Turn on **Theme** in
**Settings → Sync** to share your current light/dark mode and active theme
(including its radius and Markdown colors) with your other paired devices.
Installed theme libraries stay on each device. Browser and installed PWA
clients can use only Clara or the active shared theme. Press `ctrl+shift+x` then
`t` to toggle light and dark without changing the palette.

The hub panel opened from Clara at `/hub` uses this theme, radius, and mode. The
server-served panel keeps its own Light, Dark, and System switch. Clara Lab at
`/lab` uses the same theme, radius, and mode. The standalone lab service has no
client to follow, so it follows your system's light or dark setting with
Clara's palette and default radius.

The panel and lab use the same controls as the main client, so buttons, fields,
cards, and dialogs look and behave the same across surfaces.

## Spaces

**Spaces** lists every active Space, with its Project summary, last activity,
and active and archived thread counts. The filter beside **New space** reveals
archived Spaces. Choose a card to open that Space's detail in place; the back
arrow returns to the list. Renaming, adding a Project, archiving, and deleting
all happen here. See [Spaces and threads](spaces-and-threads.md).

## Preferences

- **Default mode** — one choice for every harness: **Default**, **Plan**, **Act**,
  or **Last used**. New threads follow it; existing threads keep their mode. Last
  used follows each harness and falls back to Plan when that mode is gone, then
  Act when the harness has no Plan mode.
- **YOLO** — approve every permission request from every harness, including
  plans. Off by default, and it applies to all your devices. See
  [Approve everything](chat.md#approve-everything-with-yolo).
- **Snooze time** — how long a snoozed thread stays away before it returns to
  Attention. It applies to all your devices.
- **Resume interrupted threads** — off by default. When an adapter comes back,
  Clara continues the threads that were cut off when it stopped. See
  [Resume interrupted threads](spaces-and-threads.md#resume-interrupted-threads).
- **Attention dimming** — **Dim Attention threads after**. Older Attention rows fade in the
  sidebar after a day, three days, a week, two weeks, or thirty days, or stay at
  full strength with **Off**. Dimming changes only their appearance; it never
  snoozes or archives them.
- **Cost display** — **Estimate missing costs**. Positive reported costs are always shown; a zero cost is estimated when the switch is on, and estimates are marked with `~`.
- **Closing with running threads** — desktop only. Choose what happens to running work — threads, subthreads, and background jobs such as backgrounded shell commands, monitors, and background subagents — when you close or quit Clara: **Ask every time**, **End all threads**, or **Leave running** (the default). **End all threads** stops running threads, subthreads, and background jobs that can be stopped; jobs an adapter cannot stop keep running and Clara tells you so. **Don’t ask again** in the prompt saves the option you close with. The choice stays on this computer and is not synced. If closing stops a subthread and [Resume interrupted threads](spaces-and-threads.md#resume-interrupted-threads) is on, the top-level parent thread resumes next time you open Clara Desktop to continue and restart the stopped delegated work; subthreads never resume on their own, background jobs stay stopped, and forked threads count as top-level. See [Close with running threads](desktop.md#close-with-running-threads).

## Voice

Voice input, voice output, and wake word each stay on this device and are never
synced.

- **Voice input** — off by default. Clara checks your microphone and speech
  recognition when you turn it on and tells you if it is not available. The card
  says where the audio goes. In the desktop app, choose the dictation app to use. Where it is possible,
  choose a microphone; otherwise the system default is used. The choice stays on
  this device. See [Dictate with voice input](composer.md#dictate-with-voice-input).
- **Voice output** — off by default and available in Clara Web, the PWA, and
  Clara Desktop when connected to a hub. The hub provides the speech service
  (today Blab); choose voice, speed, and whether playback streams to this device
  or plays on the speech service computer, preview the voice, and turn on
  **Always speak response** to read new assistant replies in the open thread.
  Spoken replies highlight each word as it is read. The choice stays on this
  device. See [Voice output](voice-output.md).
- **Wake word** — desktop only and off by default. Requires voice input to be
  enabled first. Choose the wake service (today Blab), model, and threshold;
  Clara checks Blab before turning it on. Say the wake phrase in an open thread
  to start voice input in the active composer; Blab monitors that speech and
  ends wake-started dictation on silence, while manual microphone dictation
  keeps its pause/resume behavior. Words append to the draft. An optional
  **Send automatically after wake dictation** switch, off by default, sends a
  fresh wake-started draft after silence, but never a draft with existing text,
  attachments, edits, or a waiting question. Manual voice input stays in the
  draft unless you hold the microphone or shortcut to send. The microphone is used only while listening or monitoring,
  audio stays on this computer and never goes to your hub or relay, and the
  choice stays on this device. See [Wake word](wake-word.md).

## Models

Choose **All harnesses** or one paired harness, hide providers and models from
the composer, filter by free or paid, and read capabilities, limits, prices, and
variants. Hiding a model on one harness does not hide it on another. See
[Models and usage](models-and-usage.md).

## Notifications

Turn on desktop notifications, Attention sounds, UI sounds, push notifications, and
test alerts. See [Notifications](notifications.md).

## Sync

When the hub allows it, Sync shows per-category switches for Theme, Preferences,
Models, Notifications, and Spaces. Each device stores its own choices. Enabling a
category can pull the hub's value and fill missing keys from this device.

**Spaces** shares the Spaces pinned in your sidebar, their order, and the Space
you used last. Another device opens on that Space the next time it starts; its
current screen never moves.

A separate **Single setting** section shares **Orchestrator mode** on its own. It
is not part of any category: enabling it shares only the choice to use the
engine surface, never another preference.

The Sync section is hidden when the hub disables settings sync.

## Shortcuts

The Shortcuts tab starts with the **Use Vim navigation keys** switch for sidebar
navigation, followed by the **Show shortcut hints** switch. The reference card
below lists the leader key and every shortcut. The Vim choice syncs with your
other clients when preference sync is on. This tab is hidden on touch-first
devices. See [Shortcuts](shortcuts.md).

## Advanced

The Advanced section contains the server connection, the surface label and app
version with its build commit and update state, and recovery actions:

- **Reconnect** proves the transport again without forgetting the device.
- **Disconnect** forgets the device in this browser.
- **Update and reload** installs a ready app update.
- **Clear cached app data** resets the service worker and caches. Pairing,
  settings, and drafts are untouched. A toast reports progress and the result,
  then Clara reloads after a short pause.

Hover the Clara mark in the app header to see the same surface, version, and
build time without opening Settings.

If the hub is unreachable, the error stays visible even in simplified mode.

## Related

- [Connect a device](connect.md)
- [Notifications](notifications.md)
- [Troubleshooting](troubleshooting.md)
