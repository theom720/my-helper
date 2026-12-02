# My Helper

Recover a lost phone over SMS — text it a command from any other phone to locate, lock, silence-override, or pull a contact. No internet required.

**[Live demo](https://theom720.github.io/my-helper/)** · [Source](https://github.com/theom720/my-helper)

![Console view — a LOCATE command returns GPS coordinates](assets/screenshots/console.png)

## What it is

My Helper is a browser-only lost-phone recovery app, implemented directly from a UML specification. It runs entirely in the browser, requires no server, and ships as an installable offline PWA.

## Highlights

- **Owner login** — an unlock screen mapped to the UML *Login* use case, gating the app behind the owner password and reusing the same PBKDF2 verify as the SMS flow (no weaker check)
- **SMS command flow** — LOCATE, SOUND ON, SOUND OFF, LOCK, and CONTACT commands, each gated by a per-command password
- **Real browser tech** — Geolocation API, Web Crypto (PBKDF2 password hashing), IndexedDB, installable offline PWA (service worker + manifest), Web Audio ringtone, Vibration API
- Functional **lock-screen PIN pad** with wrong-attempt handling
- **Animated device preview** showing the phone UI

## Engineering notes

**Built from UML.** The app maps directly from UML class/component/sequence diagrams: `User`, `Device`, `Validate`, and `Database` JS objects correspond to the spec classes; `handleSMS()` implements the command-dispatch sequence diagram step by step.

**Real vs. simulated — clearly labeled.** Everything that can run on a static site runs for real: GPS fix, crypto hash, IndexedDB storage, service worker, audio, vibration. The two things that genuinely require a server — SMS carrier transport and a server-side database — are simulated and clearly labeled throughout; they're never presented as live.

**Security choices.** Passwords are stored only as salted PBKDF2 hashes (never plaintext). Wrong-command attempts receive a generic non-committal reply — the app never confirms or denies to an intruder — while still writing a timestamped audit log entry.

## Run it locally

```bash
python -m http.server 8000
# then open http://localhost:8000
```

No build step required.

## Tech

Vanilla HTML/CSS/JS · PWA (service worker + manifest) · Web Crypto · IndexedDB · Geolocation · Web Audio · Tested with a Node harness (26 checks) + headless-browser render pass

## What I'd build next

- Real backend: SMS gateway + server database to make the simulated pieces live
- Multi-device sync so the same account works across phones
- Account recovery flow for a forgotten password
