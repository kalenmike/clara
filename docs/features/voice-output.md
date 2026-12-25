# Voice output

## Summary

Voice output reads assistant replies aloud in Clara Desktop through a local
speech service, today Blab. It is off by default, available only in the desktop
app, and stored on that device; audio plays on the computer running the service
and never goes to the hub or relay.

## User flow

1. Install and start Blab separately on the computer running Clara Desktop. It
   listens on `127.0.0.1:8880` by default and keeps its bearer token in its own
   configuration.
2. Open **Settings → Preferences → Voice output**. On a non-desktop client the
   card says voice output is not available on that device.
3. Choose a **Speech service** (today Blab). Turn on **Use voice output**.
   Clara checks the service and fills the card with its voices and speed range;
   the switch turns on only after the check succeeds.
4. Choose a **Voice** and move the **Speed** slider. A saved voice or speed the
   service no longer offers falls back to the default voice or the nearest
   allowed speed, and the card says so.
5. Press **Preview voice** (or **Stop** while it plays) to hear
   "Hi, I'm Clara, your voice assistant is now active."
6. Optional: turn on **Always speak response** to read new assistant replies as
   they finish in the thread on screen.
7. In the thread, hover an assistant reply and press the speaker button in its
   rail, or use the message menu on a narrow layout, to play or stop it.

## Core business rules

1. Phase 1 is desktop-only. The setting is device-local under
   `clara.voiceOutput` and is never synced to the hub or other devices. The web
   client, PWA, and terminal cannot enable voice output.
2. Enabling requires a successful backend check; a failed check leaves the
   switch off and shows the error with **Retry**. Changing the speech service
   stops current speech and turns voice output off until the new service passes
   a check.
3. Blab is a separate, Clara-agnostic standalone server. Clara does not install
   or launch it. The desktop shell reads Blab's own configuration (default
   `~/.config/blab/config.json`, port `127.0.0.1:8880`) and drives it over its
   HTTP JSON capabilities endpoint and WebSocket event protocol. The web page
   names a backend by ID only and never sends a URL, token, path, or command.
4. Phase 1 audio is played on the server machine's output device (`output:
"device"`). Desktop and Blab must run on the same computer; audio never
   travels to the hub or relay. The protocol accepts incremental text and
   returns word timings for later highlighting (Phase 2), and reserves binary
   audio frames for future streaming (Phase 3); neither word highlighting nor
   streaming audio is active in Phase 1.
5. The message rail offers play/stop only on assistant messages with speakable
   text and only while voice output is enabled and its check passed. One speech
   plays at a time: starting another, disabling voice output, or leaving the
   thread stops the current one.
6. **Always speak response** reads only newly finalized assistant replies in the
   active visible thread. Streaming partial replies, existing history on load,
   thread switch, or reconnect, non-assistant rows, and background threads never
   speak. Live completion is observed directly, so a background window or a
   concurrent history refresh cannot drop a reply that finished on screen.
   Manual play does not cause a duplicate auto-speech, and replies to edited or
   regenerated messages are not re-spoken.

## Edge cases

- **Blab missing or not set up** — the check reports that Blab is not set up
  and suggests starting it once to create its configuration.
- **Service check fails** — a stopped or unreachable service, a refused token,
  a not-ready answer, or an unreadable response leaves the switch off and shows
  the error with **Retry**.
- **No voices offered** — the voice menu is disabled and says the service offers
  no voices; speed may still be adjustable.
- **Saved voice or speed gone** — the card uses the default voice and clamps the
  speed to the service range, with an inline status note.
- **Preview before a check fails** — the card runs the check first; if it fails,
  preview stays silent and shows the error inline.
- **Preview or reply stopped mid-sentence** — stops the current session and
  ignores late events from the stopped utterance.
- **Speech fails while playing** — a toast explains the error for a reply; the
  preview shows it inline. The setting stays on.
- **Service connection closes** — Clara reports the interruption and clears the
  active speech; the reply button returns to play.
- **Service changed or page reloaded with voice output on** — current speech
  stops, voice output turns off on a change, and a reload rechecks the saved
  service; a failed check turns voice output off and shows the error.
- **Non-desktop client** — the card states voice output is not available on this
  device.

## Out of scope

- Word highlighting while speaking (Phase 2)
- Streaming speech before an assistant reply is finalized
- A hub-managed voice service, audio streaming to the browser, or web client
  support (Phase 3)
- Speech backends other than host adapters, and backends beyond Blab today
- Syncing voice output settings across devices
- Choosing an output device

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Setting: `clara.voiceOutput` (`enabled`, `backend` default `blab`,
  `alwaysSpeak`, per-backend `selected` voice/speed) in
  `apps/web/src/features/voice-output/voice-output-settings.ts`; defaults off,
  device-local, never synced
- Feature module: `apps/web/src/features/voice-output/` — `provider.ts` defines
  the speech interface; `desktop-provider.ts` bridges Tauri commands and
  `speech-event`; `voice-output-controller.ts` caches checks, resolves
  voice/speed fallback, and runs one active utterance; `auto-speak.ts` and
  `use-auto-speak.ts` decide new-reply speech; `message-speech.ts` gates the
  message control
- Settings card: `apps/web/src/components/settings/voice-output-card.tsx`;
  placed under **Settings → Preferences** after voice input; search entry
  `voice-output` in `apps/web/src/features/settings/search.ts`
- Desktop shell: `apps/desktop/src-tauri/src/speech.rs` implements the
  `SpeechBackend` trait and lists `BACKENDS` (today `Blab`), exposes
  `speech_backends`, `speech_check`, `speech_start`, `speech_append`,
  `speech_end`, and `speech_stop`, and emits normalized `speech-event` payloads.
  It reads Blab's config (`BLAB_CONFIG_DIR`, `XDG_CONFIG_HOME`, or
  `~/.config/blab/config.json`; `BLAB_URL` and `BLAB_TOKEN` overrides), calls
  `GET /v1/capabilities`, and opens `WS /v1/speech`
- Blab (separate standalone project): HTTP JSON on port `8880` and WebSocket
  events on `/v1/speech`; `start`, `append`, `end`, and `stop` control frames
  with incremental text, and `started`, `segment` (cleaned text, source offsets,
  word timings), `ended`, `cancelled`, and `error` events. Binary audio frames
  are reserved for future streaming and are ignored in Phase 1
- Message rail: `apps/web/src/components/chat/message-actions.tsx` renders the
  play/stop action (hover rail on wide layouts, overflow menu below `md`);
  `message-list.tsx` and `chat-page.tsx` supply visibility, speaking state, and
  auto-speak wiring
- Preview phrase: `PREVIEW_PHRASE` in `voice-output-controller.ts` —
  "Hi, I'm Clara, your voice assistant is now active."
- Related: [voice input](voice-input.md), [settings](settings.md),
  [chat](chat/index.md), [desktop](desktop.md)

</details>
