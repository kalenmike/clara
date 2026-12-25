# Voice output

## Summary

Voice output reads assistant replies aloud and highlights each word as it is spoken. It works in every Clara web and desktop client connected to a hub, is off by default, and is stored on each device. The hub owns the speech service (today Blab, a separate Clara-agnostic server); each client chooses the voice, speed, playback destination, and whether new replies are spoken automatically. Audio either plays on the computer running the speech service (`output: "device"`, no audio streamed) or streams through the hub to the requesting client (`output: "stream"`, played with Web Audio).

## User flow

1. Install Blab separately on the hub computer and enable Clara's optional `voice` service (`clara services voice start`), or run Blab yourself and let the hub find its configuration. Blab listens on `127.0.0.1:8880` by default and keeps its bearer token in its own configuration.
2. Open **Settings → Preferences → Voice output** in any connected Clara client. The card shows the hub-defined speech service (name, version, and description) and the playback options it offers.
3. Choose **Playback**: **This device** streams speech audio from the hub to this browser or app; **Speech service device** plays on the computer running the speech service and streams no audio. Choose the latter when Clara and the speech service run on the same computer.
4. Turn on **Use voice output**. Clara checks the hub's speech service and fills the card with its voices and speed range; the switch turns on only after the check succeeds. A saved voice, speed, or playback option the service no longer offers falls back with an inline note.
5. Choose a **Voice**, move the **Speed** slider, and optionally press **Preview voice** to hear "Hi, I'm Clara, your voice assistant is now active." Turn on **Always speak response** to read new replies as they finish in the thread on screen.
6. In the thread, hover an assistant reply and press the speaker button in its rail, or use the message menu on a narrow layout, to play or stop it. A folded reply unfolds when it starts speaking; its words dim while waiting and return to normal one by one as they are spoken.

## Core business rules

1. Voice output works in any client connected to a hub, including Clara Web, the PWA, and Clara Desktop. The setting is device-local under `clara.voiceOutput` and never synced. The terminal client has no voice output.
2. The hub defines the speech service and owns its endpoint and token. Clients name only a voice, speed, and output; they never send a URL, token, path, or command. The card displays the service by name and description rather than offering a backend picker today.
3. Blab is a separate, Clara-agnostic standalone server that Clara neither bundles nor imports. The optional `voice` service starts an externally installed Blab (`CLARA_VOICE_COMMAND` or `blab` on PATH) on `CLARA_VOICE_PORT` (default `8880`) and checks its `GET /health`. The hub reads `BLAB_URL`/`BLAB_TOKEN` first, then Blab's own configuration (`BLAB_CONFIG_DIR`, `CLARA_VOICE_CONFIG_DIR`, XDG config, or `~/.config/blab/config.json`). A missing executable or failed start reports an actionable error without crashing the hub or supervisor.
4. Enabling requires a successful hub capability check; failure leaves the switch off with the error and **Retry**. Changing Playback stops speech. The card only offers outputs the service advertises and that the client supports: streamed playback needs Web Audio.
5. Preview and enabling warm the browser's shared speech AudioContext from the user gesture so later streamed replies can play. Browsers still apply autoplay rules: a streamed reply that arrives before any user interaction is blocked with a message asking the user to press Preview voice or play again. Host (`device`) playback never needs a client AudioContext.
6. One speech plays at a time: starting another, disabling voice output, changing Playback, or leaving the thread stops the current utterance. Stopping aborts the client stream and asks the hub to stop the utterance, so host-device playback halts too.
7. The message rail offers play/stop only on assistant messages with speakable text while voice output is enabled and checked. **Always speak response** reads only newly finalized assistant replies in the active visible thread. Streaming partials, history on load, switch, or reconnect, non-assistant rows, and background threads never speak. A finalized reply without text stays eligible until its rendered message has text, so a late history refresh still speaks it once. Manual play causes no duplicate auto-speech; edited or regenerated replies are not re-spoken.
8. Speech sends the rendered Markdown text of the reply, with text parts joined in order, not the raw Markdown source. Code blocks are not read aloud: each becomes a short spoken placeholder — "TypeScript code here.", "C code here.", "Shell script here.", or "Code block here." for an unlabeled fence. Placeholder words have nothing to highlight; inline code stays spoken and highlighted.
9. A speaking reply unfolds if folded, and its rendered words are marked pending (dimmed). Each word returns to normal at its start time from the service's segment timings; there is no extra current-word emphasis. Folding a reply mid-speech keeps it speaking and unfolding shows progress. Preview speech never highlights.
10. For `device` output, Blab emits each `segment` just before playing that segment and the client anchors the highlight clock on segment arrival. For `stream` output, segment events can arrive ahead of audio; the client schedules Web Audio chunks on the utterance timeline and drives the same highlight driver from the player's actual heard position. Streamed completion waits until all scheduled client audio finishes even if the hub's event stream has already ended. Ending, stopping, cancelling, an error, a thread change, or a playback change clears the highlight. Highlighting is visual and never changes copied, selected, or read-out text; find matches can show alongside.

## Edge cases

- **Voice service not installed, not running, or fails to start** — the hub reports the capability or start error; the card explains it and leaves the switch off. `clara services voice start` fails with guidance to install Blab or set `CLARA_VOICE_COMMAND`.
- **Client disconnected from the hub** — the switch stays off, current speech stops, the capability check clears, and the card explains that Clara is not connected to a hub.
- **Service check fails** — a stopped service, refused token, not-ready answer, or unreadable response leaves the switch off with the error and **Retry**; a preview runs the check first and stays silent with the error inline.
- **Two hub clients using host playback** — host (`device`) playback is centralized on Blab: if it is busy, the request reports busy and does not interrupt the other speaker. Streamed utterances each use their own hub and Blab session.
- **Saved choices gone** — a missing voice or speed falls back with a note; an unsupported playback option falls back to an advertised one with a note.
- **Web Audio unavailable or blocked** — streamed output reports that this browser cannot play streamed audio or that autoplay was blocked and suggests Preview voice, play again, or Speech service device. Device playback still works without Web Audio.
- **Reply stopped mid-sentence** — aborts the client request, asks the hub to stop the utterance, stops scheduled sources, clears the highlight, and ignores late events from the stopped utterance.
- **Reply folded when speech starts** — it unfolds first; refolding mid-speech leaves speech running, and unfolding re-applies current progress.
- **Reply with code blocks** — they become spoken placeholders and never dim or highlight; a code-only reply has no highlighted words.
- **Words the service drops** — text Blab removes before speaking (such as a bare URL or emoji) stays dimmed until the utterance ends or stops.
- **Speech fails or the connection closes** — a reply shows a toast; preview shows it inline. Clara clears the active speech and the button returns to play; the setting stays on.
- **Page reloaded or playback changed** — current speech stops; a reload rechecks the hub service and shows errors. Browser autoplay may require a fresh gesture after a reload.

## Out of scope

- Backends beyond Blab today, a hub-side backend picker, or presets
- Streaming speech before a reply is finalized
- Syncing voice output settings across devices
- Choosing a specific output device on the client or host
- Extra current-word emphasis
- Voice output in the terminal client

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Setting `clara.voiceOutput` (`voice-output-settings.ts`): `enabled`, `alwaysSpeak`, `output` (`stream` default or `device`), legacy `backend` default `blab`, per-backend `selected` voice/speed; off by default, device-local, never synced. `useVoiceOutput` binds the active SDK connection generation into the controller and clears speech/check state on disconnect.
- Hub API (`docs/architecture/api.md`): `GET /v1/voice/capabilities` returns the normalized backend identity, voices, defaults, speed range, sample rate, outputs, and audio format. `POST /v1/voice/speech` accepts `{ utteranceId, text, voice?, speed?, output? }` and streams `application/x-ndjson`: `started`, `segment`, `audio` (stream only, base64 `f32le` chunks with `seq`/`timestamp`), `ended`, `cancelled`, or `error`. `POST /v1/voice/speech/:utteranceId/stop` asks Blab to stop; aborting the request also stops it and closes the Blab socket. Hub voice errors use `voice_not_configured`, `voice_unavailable`, `voice_unauthorized`, `voice_not_ready`, `voice_unsupported_voice`, `voice_invalid_speed`, and `voice_unsupported_output`.
- Hub adapter `apps/hub/server/src/voice/` resolves Blab's endpoint/token, validates capabilities, opens one Blab WebSocket per utterance, sends `start`/`append`/`end`, decodes Blab's reserved binary audio frames, and forwards normalized events with bounded streaming and abort handling. `device` requests receive events only and never audio bytes.
- Optional `voice` service: `@clara/service-control` composition and `apps/cli/src/serve/voice.ts` spawn Blab without a shell; status, logs, host action routes, and the panel Services card include it.
- Client feature module `apps/web/src/features/voice-output/`: `provider.ts` speech types and error mapping; `hub-provider.ts` session over `client.voice`; `speech-player.ts` Web Audio f32le scheduling and playback position; `voice-output-controller.ts` capability checks, playback/voice fallbacks, one active utterance, and segment forwarding; `speech-highlight.ts` / `speech-highlight-dom.ts` read-along state with an optional playback clock; token wrapping stays in `markdown-speech.ts` and `markdown.tsx`; `auto-speak.ts` / `use-auto-speak.ts` new-reply speech; `message-speech.ts` message control gate and speech plan.
- Highlighting: `speech-plan.ts` projects each text part through the renderer's remark pipeline, substitutes code-placeholder phrases, joins blocks and parts, and maps speech code-point offsets to rendered block offsets. Code block placeholders never dim or highlight; inline code stays highlighted.
- Settings card `components/settings/voice-output-card.tsx` under **Settings → Preferences** after voice input; search entry `voice-output` in `features/settings/search.ts`.
- Blab (separate standalone project at `~/Projects/blab`): HTTP JSON on port `8880`, WebSocket `/v1/speech` with `start`/`append`/`end`/`stop`, `output: "device" | "stream"`, `started`/`segment`/`ended`/`cancelled`/`error` events, and binary audio frames for stream output (4-byte big-endian header length, JSON header with utteranceId/seq/encoding/sampleRate/channels/timestamp, raw f32le chunks of at most 4800 samples).
- Preview phrase `PREVIEW_PHRASE`: "Hi, I'm Clara, your voice assistant is now active."
- Related: [voice input](voice-input.md), [settings](settings.md), [chat](chat/index.md), [desktop](desktop.md), [hub service](hub-service.md)

</details>
