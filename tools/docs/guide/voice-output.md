---
title: Voice output
description: Read assistant replies aloud with a speech service on your hub.
sidebar_position: 11.6
---

# Voice output

Voice output reads assistant replies aloud and highlights each word as it is
spoken. It works in Clara Web, the PWA, and Clara Desktop when connected to a
hub. It is off by default, and each device keeps its own choice.

The hub owns the speech service, today Blab. Audio can play on the computer
running the speech service or stream through the hub to the device you are
using.

## Install Blab and enable the voice service

Voice output uses Blab, a separate speech server that you install yourself. It
is not bundled with Clara, the desktop app, or the hub. Blab needs Python 3.11
or newer and `uv`, plus an audio output device on the computer that runs it.

In Blab's own project folder, install it with its speech dependencies:

```bash
uv sync --extra kokoro
```

Blab listens on `127.0.0.1:8880` by default. On its first start it creates its
own configuration and access token; the hub finds them automatically. You do
not need to paste an address or token into Clara. The first speech may take a
moment while the voice model loads.

Clara can start and stop Blab for you as the optional `voice` service when the
`blab` command is on your PATH (or `CLARA_VOICE_COMMAND` points to it):

```bash
clara services voice start
clara services voice status
```

You can also run Blab yourself (`uv run blab`) and leave the Clara service off.
The hub still finds a running Blab through its configuration.

## Turn on voice output

1. Open **Settings → Preferences → Voice output**. The card shows the speech
   service the hub provides.
2. Choose **Playback**:
   - **This device** streams speech audio from the hub to the browser or app you
     are using.
   - **Speech service device** plays on the computer running Blab and streams no
     audio. Choose this when Clara and Blab run on the same computer.
3. Turn on **Use voice output**. Clara checks that the hub's speech service
   answers; the switch stays off and shows an error with **Retry** if it does
   not.
4. Choose a **Voice** and move the **Speed** slider. These come from what the
   speech service offers. If a saved voice, speed, or playback option is no
   longer available, Clara falls back to one that is and says so.
5. Press **Preview voice** to hear "Hi, I'm Clara, your voice assistant is now
   active." Press **Stop** to stop it. Your browser may ask you to allow sound
   the first time you use **This device** playback.
6. Turn on **Always speak response** to read new assistant replies as they
   finish in the thread you are viewing.

The choice stays on this device and is never synced.

## Hear a reply

With voice output on and the check passed, an assistant reply with text shows a
speaker button in its hover bar, or under the message's **⋯** menu on a narrow
layout. Press it to hear the reply; press the stop button to stop. Starting
another reply stops the current one. Edited or regenerated replies are not
spoken automatically.

A reply that is folded opens when it starts speaking. Its words dim while
waiting, then return to normal one by one as they are spoken. If you fold it
again while it speaks, the speech continues; unfolding it shows where the
voice is. Code blocks are not read aloud: the voice says a short phrase in
their place, such as "TypeScript code here." or "Code block here." Inline code
is read and highlighted normally, and the preview voice in Settings does not
highlight anything.

Turning voice output off, changing Playback, or switching threads stops the
current speech. **Always speak response** only reads newly finished replies in
the open thread; older replies, replies still being written, and replies in
other threads do not play.

## Current limits

- Blab is the only speech service for now.
- Code blocks are announced in words rather than read aloud.
- Speech starts after a reply finishes, not while it is still streaming.
- A browser cannot play streamed audio until you interact with the page. Press
  **Preview voice** or play a reply once to allow sound; **Speech service
  device** playback does not need this.
- Blab plays on the speech service computer's default output; you cannot choose
  another output device yet.
- Voice output settings do not sync between devices.
- The terminal client does not have voice output.

## Related

- [Settings](settings.md)
- [Chat and approvals](chat.md)
- [Desktop app](desktop.md)
