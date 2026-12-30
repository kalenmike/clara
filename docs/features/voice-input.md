# Voice input

## Summary

Voice input adds a microphone button and thread shortcut to the composer. A tap
leaves the words in the draft; holding sends when released. In Clara Desktop,
wake-started dictation can separately send a fresh draft when silence ends the
speech. Voice input is off by default and turns on in Settings only after a
check proves it works. The web client and PWA use browser speech recognition;
the desktop app uses an installed dictation app, today Hex on Linux.

## User flow

1. Open **Settings → Voice → Voice input**. The card says where the audio
   goes before anything is turned on.
   In the desktop app, choose the dictation app.
2. Turn on **Use voice input**. A browser asks for the microphone and runs a short
   recognition test; a dictation app must be running, ready, and idle. If it fails, the switch stays off and the card says why voice
   input is not available.
3. Choose a microphone where the browser or app allows it.
4. Hold the microphone button, talk, and release to send; tap, talk, and tap
   again to keep the words in the draft. `Ctrl+Shift+Space`
   (`Command+Shift+Space` on a Mac) does the same anywhere in the open thread.
5. Edit tap-added text and send normally. A hold sends the whole composer,
   including existing text and attachments, once the final words arrive.

## Core business rules

1. The button renders only while the setting is on and the browser still has
   speech recognition, or the desktop shell is present. The setting is device-local and never synced.
2. A press of 300 ms or more is a hold that stops and sends on release. A
   shorter press keeps listening until the next press, then stops without
   sending. Enter or Space on the focused button toggles. The thread shortcut
   uses the same hold and tap rules: `Ctrl+Shift+Space`, or
   `Command+Shift+Space` on a Mac.
3. Words are appended to the end of the draft state, so the editor needs no focus
   and the caret does not matter.
4. A held recording sends through the normal Send path after its final words
   arrive, including an existing draft and attachments. It stays in the draft
   when Send would need another decision: editing an earlier message, answering
   a waiting form, a slash command, a disabled or pending composer, or no ready
   model. Send, Enter, and the send menu stay blocked until listening and
   finishing end. The opt-in desktop wake path remains stricter: it sends only a
   fresh draft containing exactly the wake words.
5. Audio goes only to the browser's own speech service, which may be remote, or to
   the chosen dictation app. For a browser the card names Google, Apple, or Microsoft when the browser is known. The hub and
   relay never receive audio.
6. The microphone menu appears only when the check finds that the browser can
   record from a chosen device; otherwise the card says the system default is used.
   A dictation app keeps its own choice: changing it in Clara changes it for the
   whole app, and the card says so.
7. A dictation app hands its text to Clara, so nothing is pasted and focus does not
   matter. Clara ends or cancels only a recording it started.
8. The web client names a dictation app by ID. The shell runs a fixed command
   without a shell and never accepts a path, URL, or command from the page.
9. In Clara Desktop, [wake word](wake-word.md) starts the same dictation session
   in the active composer through the shared controller. Wake-started dictation
   keeps the Blab wake stream open in monitoring mode so silence ends it through
   that same controller's stop action; Blab stays latched until dictation is idle
   and then resumes wake listening. The existing microphone or stop control also
   ends it. Manual microphone-button dictation keeps pause/resume behavior
   without monitoring. Words append to the draft. With **Send automatically
   after wake dictation** on, a successful wake session finished by real silence
   uses the composer's normal send path only when the draft contains exactly the
   new words with no files, editing, waiting form, or slash command; the phase
   stays `finishing` until that send attempt settles. All other cases leave the
   draft for review.
10. The shortcut belongs to the open thread's composer. It works in that
    composer's field and ordinary thread content, but yields to dialogs, menus,
    sheets, popovers, other text fields, editors, the terminal, and active text
    composition. Losing window focus or hiding the page while the key is held
    stops recording and keeps the words in the draft without sending.

## Edge cases

- **Hold released before listening starts** — cancels, so a permission prompt
  cannot leave the microphone on.
- **Pause in speech** — browsers end recognition after a phrase. Clara restarts it
  after speech and finishes after silence.
- **Error while listening** — words already heard are kept and a toast explains the
  error. The setting stays on.
- **Hold cannot send, or a tap recording gets a second held press** — the words
  stay in the draft; a second press never turns a tap into a send gesture.
- **Page hidden** — listening finishes and the text is added.
- **Thread or tab changed** — the words heard so far are saved in the original
  thread's draft. A dictation app gives its words only after a stop, so there the
  recording is cancelled instead.
- **Dictation app missing, stopped, not set up, or already recording** — the card or
  a toast says which, and that recording is left alone.
- **Desktop window reloaded or closed** — a recording Clara started is cancelled.
- **Silence in a dictation app** — manual dictation continues until the button
  ends it. Wake-started dictation requests Blab speech monitoring and ends on
  Blab's terminal silence event; wake resumes only after the dictation session
  is idle, and only real silence after speech can trigger the opt-in automatic
  send of a fresh wake draft. `no-speech`, maximum length, manual stops, errors,
  existing drafts, and tap-finished manual dictation never qualify; a manual
  hold sends only through its own release gesture.
- **Wake monitor or listener failure** — any wake-started dictation is stopped
  safely, wake cleans up its listener and session, and the card keeps the
  setting on with the existing error and Retry behavior.
- **Chosen microphone missing** — the menu marks it as not connected, and a press
  reports it instead of recording from another device.
- **iPhone home-screen app** — iOS may refuse recognition there; the check then
  reports it as not available.

## Out of scope

- Dictation apps other than Hex, and Hex on macOS
- Apps that can only paste into the focused field; one would need the composer
  focused right before the paste
- Spoken commands, sending on a spoken confirmation, or a language choice
- Transcribing on the hub

## Technical appendix

<details>
<summary>Code and references</summary>

- `apps/web/src/features/voice/provider.ts` defines the provider interface;
  `browser-provider.ts` implements it with the Web Speech API and
  `desktop-provider.ts` with the shell's `dictation_*` commands
- Wake-started dictation in `features/wake/wake-controller.ts`: marks
  wake-origin before the shared controller `toggle`, calls `wake_monitor` instead
  of `wake_pause`, ends with a `silence` stop only for Blab's real silence after
  speech, keeps Blab latched through the dictation phase, and sends `wake_resume`
  once after `idle`. `dictation-controller.ts` publishes a successful completion with origin and
  finish reason and keeps `finishing` until an async follow-up settles;
  `wake-auto-send.ts` decides whether a completion may use the composer's normal
  send path without touching an existing or edited draft.
- `apps/desktop/src-tauri/src/dictation.rs` runs dictation apps. To add one,
  implement `DictationApp` and list it in `APPS` for its platforms
- Hex: `hex status --json`, `hex dictation start`, `stop --print`, `cancel`,
  `hex devices`, and `hex settings get|set microphone`
- `press-gesture.ts` decides hold, tap, and toggle; `use-dictation.ts` joins it to
  the provider; `append-dictation.ts` adds the text. A hold release marks the
  manual completion with `release: 'hold'`; `hold-to-send.ts` checks whether
  that completion may use the composer's normal send path, while
  `wake-auto-send.ts` keeps its strict fresh-draft rule.
- `voice-shortcut.ts` matches and scopes the thread shortcut;
  `use-voice-shortcut.ts` sends its press, release, and interrupt through the
  same dictation controller as the microphone button
- Setting: `clara.voiceInput` in `voice-settings.ts`
- Controls: `components/chat/voice-input-button.tsx` and
  `components/settings/voice-input-card.tsx`
- Every host of the web client must send `microphone=(self)` in
  `Permissions-Policy`: `apps/web/public/_headers` and
  `apps/cli/src/serve/static.ts`. The hub panel and Lab keep it blocked.
- Related: [desktop](desktop.md), [composer](chat/composer.md), [settings](settings.md)

</details>
