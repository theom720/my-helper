# My Helper

Recover a lost phone over SMS — text it a command from any other phone to locate, lock, silence-override, or pull a contact. No internet required.

**[Live demo](https://theom720.github.io/my-helper/)** · [Source](https://github.com/theom720/my-helper)

![Console view — a LOCATE command returns GPS coordinates](assets/screenshots/console.png)

## What it is

My Helper is a browser-only lost-phone recovery app, implemented directly from a UML specification. It runs entirely in the browser, requires no server, and ships as an installable offline PWA.

## Highlights

- **Landing page** — a product home screen (hero, command cards, how-it-works) before the demo opens
- **Owner login** — an unlock screen mapped to the UML *Login* use case, reusing the same PBKDF2 verify as the SMS flow (no weaker check)
- **SMS command flow** — LOCATE, SOUND ON, SOUND OFF, LOCK, and CONTACT, each gated by a per-command password, with a live "how it handled it" checklist that walks the UML *sequence* diagram per command
- **Accounts + admin dashboard** — registration, owner/admin roles, and an admin dashboard with account status (suspend/reactivate), per-account daily limits, aggregate stats, and admin-assisted password recovery
- **Real browser tech** — Geolocation API, Web Crypto (PBKDF2 password hashing), IndexedDB, installable offline PWA (service worker + manifest), Web Audio ringtone, Vibration, opt-in notifications
- Functional **lock-screen PIN pad**, stateful toggle chips, and an animated device preview

## Engineering notes

**Built from UML.** The code mirrors the diagrams: real ES6 `User`, `Device`, `Validate`, and `Database` classes carry the Figure 12.6 method names, and the console's live checklist walks the sequence diagram (Send SMS → Read SMS → Verify password → Check requirement → Fulfil → Send details) as each command runs. The app is split into focused modules (storage, models, commands, per-screen UI) behind a slim bootstrap.

**Real vs. simulated — clearly labeled.** Everything that can run on a static site runs for real: GPS fix, crypto hash, IndexedDB storage, service worker, audio, vibration. The two things that genuinely require a server — SMS carrier transport and a server-side database — are simulated and clearly labeled throughout; they're never presented as live.

**Security choices.** Passwords are stored only as salted PBKDF2 hashes (never plaintext). Wrong-command attempts receive a generic non-committal reply — the app never confirms or denies to an intruder — while still writing a timestamped audit log entry.

## Run it locally

```bash
python -m http.server 8000
# then open http://localhost:8000
```

No build step required.

## Tech

Vanilla HTML/CSS/JS · modular ES6 classes · PWA (service worker + manifest) · Web Crypto · IndexedDB · Geolocation · Web Audio · Tested with a Node harness (35 checks) + headless-browser render pass

## What I'd build next

- Real backend: SMS gateway + server database to make the simulated pieces live
- Multi-device sync so the same account works across phones
- Push notifications the moment a command completes
