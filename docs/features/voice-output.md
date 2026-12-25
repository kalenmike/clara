# Voice output

## Summary

Voice output reads assistant replies aloud in Clara Desktop through a local
speech service, today Blab, and highlights each word as it is spoken. It is off
by default, available only in the desktop app, and stored on that device; audio
plays on the computer running the service and never goes to the hub or relay.

## User flow

1. Install and start Blab separately on the computer running Clara Desktop. It
   listens on `127.0.0.1:8880` by default and keeps its bearer token in its own
   configuration.
2. Open **Settings → Preferences → Voice output**. On a non-desktop client the
   card says voice output is not available on that device.
3. Choose a **Speech service** (today Blab) and turn on **Use voice output**.
   Clara checks the service and fills the card with its voices and speed range;
   the switch turns on only after the check succeeds. A saved voice or speed the
   service no longer offers falls back to the default voice or nearest allowed
   speed with an inline note.
4. Choose a **Voice**, move the **Speed** slider, and optionally press
   **Preview voice** to hear "Hi, I'm Clara, your voice assistant is now
   active." Turn on **Always speak response** to read new replies as they finish
   in the thread on screen.
5. In the thread, hover an assistant reply and press the speaker button in its
   rail, or use the message menu on a narrow layout, to play or stop it. A
   folded reply unfolds when it starts speaking. Its words dim while waiting
   and return to normal one by one as they are spoken.

## Core business rules

1. Voice output is desktop-only. The setting is device-local under
   `clara.voiceOutput` and never synced; the web client, PWA, and terminal
   cannot enable it.
2. Enabling requires a successful backend check; failure leaves the switch off
   with the error and **Retry**. Changing the speech service stops speech and
   turns voice output off until the new service passes a check.
3. Blab is a separate, Clara-agnostic standalone server that Clara neither
   installs nor launches. The desktop shell reads Blab's own configuration
   (default `~/.config/blab/config.json`, port `127.0.0.1:8880`) and drives its
   HTTP JSON capabilities and WebSocket event protocol. The web page names a
   backend by ID only and never sends a URL, token, path, or command.
4. Audio plays on the server machine (`output: "device"`); desktop and Blab must
   run on the same computer, and audio never travels to the hub or relay. Blab's
   word timings drive read-along highlighting; binary audio frames remain
   reserved for Phase 3 streaming.
5. The message rail offers play/stop only on assistant messages with speakable
   text while voice output is enabled and checked. One speech plays at a time:
   starting another, disabling voice output, or leaving the thread stops it.
6. **Always speak response** reads only newly finalized assistant replies in the
   active visible thread. Streaming partials, existing history on load, switch,
   or reconnect, non-assistant rows, and background threads never speak. A
   finalized reply without text stays eligible until its rendered message has
   text, so a late history refresh still speaks it once. Manual play causes no
   duplicate auto-speech; edited or regenerated replies are not re-spoken.
7. Speech sends the rendered Markdown text of the reply, with text parts joined
   in order, not the raw Markdown source. Code blocks are not read aloud: each
   becomes a short spoken placeholder — "TypeScript code here.", "C code
   here.", "Shell script here.", or "Code block here." for an unlabeled fence.
   Placeholder words have nothing to highlight; inline code stays spoken and
   highlighted.
8. A speaking reply unfolds if folded, and its rendered words are marked pending
   (dimmed). Each word returns to normal at its start time from Blab's segment
   timings; there is no extra current-word emphasis. Folding a reply mid-speech
   keeps it speaking and unfolding shows progress. Preview speech never
   highlights.
9. Timing anchors when each `segment` event arrives, since Blab emits it just
   before that segment's audio starts. A new segment resyncs the clock; late
   timers in a background window catch up from elapsed time and clamp at the
   segment end. Ending, stopping, cancelling, an error, a thread change, or a
   backend change clears the highlight. Highlighting is visual and never
   changes copied, selected, or read-out text; find matches can show alongside.

## Edge cases

- **Blab missing, not set up, or unreachable** — the check explains what is
  wrong and suggests starting Blab once to create its configuration.
- **Service check fails** — a stopped service, refused token, not-ready answer,
  or unreadable response leaves the switch off with the error and **Retry**; a
  preview runs the check first and stays silent with the error inline.
- **Voices or saved choice gone** — a missing voice disables the menu with a
  note; a saved voice or speed the service no longer offers falls back to the
  default voice or nearest allowed speed with an inline note.
- **Reply stopped mid-sentence** — stops the session, clears the highlight,
  and ignores late events from the stopped utterance.
- **Reply folded when speech starts** — it unfolds first; refolding mid-speech
  leaves speech running, and unfolding re-applies current progress.
- **Reply with code blocks** — they become spoken placeholders and never dim
  or highlight; a code-only reply has no highlighted words.
- **Words the service drops** — text Blab removes before speaking (such as a
  bare URL or emoji) stays dimmed until the utterance ends or stops.
- **Speech fails or the connection closes** — a reply shows a toast; preview
  shows it inline. Clara clears the active speech and the button returns to
  play; the setting stays on.
- **Service changed or page reloaded** — current speech stops; a change turns
  voice output off, and a reload rechecks the saved service and shows errors.

## Out of scope

- Streaming speech before a reply is finalized, and Phase 3 hub-managed voice
  service, browser audio streaming, or web client support
- Backends beyond Blab today, syncing settings, choosing an output device, or
  extra current-word emphasis

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Setting `clara.voiceOutput` (`voice-output-settings.ts`): `enabled`, `backend`
  default `blab`, `alwaysSpeak`, per-backend `selected` voice/speed; off by
  default, device-local, never synced
- Feature module `apps/web/src/features/voice-output/`: `provider.ts` speech
  interface; `desktop-provider.ts` Tauri bridge; `voice-output-controller.ts`
  checks, fallbacks, one active utterance, and segment forwarding to the
  highlight driver; `auto-speak.ts` / `use-auto-speak.ts` new-reply speech;
  `message-speech.ts` message control gate and speech plan
- Highlighting: `speech-plan.ts` projects each text part through the renderer's
  remark pipeline, substitutes `codeBlockPlaceholder` phrases for code blocks,
  joins blocks and parts, and maps speech code-point offsets to rendered block
  offsets. `markdown-speech.ts` wraps rendered tokens in
  `<span data-speech-token data-speech-start data-speech-end>`; `markdown.tsx`
  registers the speaking message root. `speech-highlight.ts` holds elapsed
  audio time and word timing (one timer per next word boundary, anchored on
  `segment` arrival, behind a clock function ready for Phase 3 audio
  positions); `speech-highlight-dom.ts` sets `data-speech-state="pending"` or
  `"spoken"` without re-rendering Markdown; styling is in `apps/web/src/index.css`.
  `chat-page.tsx` expands the speaking message via `useCollapsedMessages`;
  `message-item.tsx` computes its plan while speaking
- Settings card `components/settings/voice-output-card.tsx` under **Settings →
  Preferences** after voice input; search entry `voice-output` in
  `features/settings/search.ts`
- Desktop shell `apps/desktop/src-tauri/src/speech.rs`: `SpeechBackend` trait
  and `BACKENDS` (today `Blab`), `speech_*` Tauri commands, normalized
  `speech-event` payloads; reads Blab's config or `BLAB_URL`/`BLAB_TOKEN`,
  calls `GET /v1/capabilities`, opens `WS /v1/speech`
- Blab (separate standalone project): HTTP JSON on port `8880`, WebSocket
  `/v1/speech` with `start`/`append`/`end`/`stop` and `started`/`segment`
  (cleaned text, source offsets, word timings)/`ended`/`cancelled`/`error`;
  binary audio frames reserved and ignored today
- Message rail `components/chat/message-actions.tsx` renders play/stop (hover
  rail on wide layouts, overflow menu below `md`); `message-list.tsx` and
  `chat-page.tsx` supply visibility and auto-speak wiring
- Preview phrase `PREVIEW_PHRASE`: "Hi, I'm Clara, your voice assistant is now
  active."
- Related: [voice input](voice-input.md), [settings](settings.md),
  [chat](chat/index.md), [desktop](desktop.md)

</details>
