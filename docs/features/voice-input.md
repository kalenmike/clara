# Voice input

## Summary

Voice input adds a microphone button to the composer that turns speech into draft
text and never sends it. It is off by default and turns on in Settings only after
a check proves it works on that device. It runs in the web client and the PWA.

## User flow

1. Open **Settings → Preferences → Voice input**. The card says where the audio
   goes before anything is turned on.
2. Turn on **Use voice input**. Clara asks for the microphone and runs a short
   recognition test. If it fails, the switch stays off and the card says why voice
   input is not available.
3. Choose a microphone where the browser allows it.
4. In the composer, hold the microphone button beside the paperclip, talk, and let
   go. Or tap it, talk, and tap again.
5. Edit the added text and send it as usual.

## Core business rules

1. The button renders only while the setting is on and the browser still has
   speech recognition. The setting is device-local and never synced.
2. A press of 300 ms or more is a hold that ends on release. A shorter press keeps
   listening until the next press. Enter or Space on the button toggles.
3. Words are appended to the end of the draft state, so the editor needs no focus
   and the caret does not matter.
4. Nothing is sent automatically. Send, Enter, and the send menu are blocked until
   listening ends.
5. Audio goes only to the browser's own speech service, which may be remote. The
   card names Google, Apple, or Microsoft when the browser is known. The hub and
   relay never receive audio.
6. The microphone menu appears only when the check finds that the browser can
   record from a chosen device; otherwise the card says the system default is used.

## Edge cases

- **Hold released before listening starts** — cancels, so a permission prompt
  cannot leave the microphone on.
- **Pause in speech** — browsers end recognition after a phrase. Clara restarts it
  after speech and finishes after silence.
- **Error while listening** — words already heard are kept and a toast explains the
  error. The setting stays on.
- **Page hidden** — listening finishes and the text is added.
- **Thread or tab changed** — the words heard so far are saved in the original
  thread's draft.
- **Chosen microphone missing** — the menu marks it as not connected, and a press
  reports it instead of recording from another device.
- **iPhone home-screen app** — iOS may refuse recognition there; the check then
  reports it as not available.

## Out of scope

- The desktop app and external dictation apps
- Sending by voice, spoken commands, or a language choice
- Transcribing on the hub

## Technical appendix

<details>
<summary>Code and references</summary>

- `apps/web/src/features/voice/provider.ts` defines the provider interface;
  `browser-provider.ts` implements it with the Web Speech API
- `press-gesture.ts` decides hold, tap, and toggle; `use-dictation.ts` joins it to
  the provider; `append-dictation.ts` adds the text
- Setting: `clara.voiceInput` in `voice-settings.ts`
- Controls: `components/chat/voice-input-button.tsx` and
  `components/settings/voice-input-card.tsx`
- Every host of the web client must send `microphone=(self)` in
  `Permissions-Policy`: `apps/web/public/_headers` and
  `apps/cli/src/serve/static.ts`. The hub panel and Lab keep it blocked.
- Related: [composer](chat/composer.md), [settings](settings.md)

</details>
