# My Helper — Lost-Phone Recovery Console (Demo)

A browser-only demo for an ISM3113 Systems Analysis & Design final project.
It simulates **My Helper**, a preinstalled phone app that lets an owner recover
a lost phone by texting SMS commands from any other phone — with no internet,
only SMS/cellular.

> **Demo environment.** Real browser capabilities are used wherever a static
> site allows: live **GPS** location (with permission), **Web Crypto** (PBKDF2)
> password hashing, **IndexedDB** storage, an installable **offline PWA**
> (service worker), a synthesized **Web Audio ringtone**, device **vibration**,
> and optional real **OS notifications**. Only the parts that genuinely need a
> backend are **simulated** — real SMS carrier transport and a server-side
> database. No real secrets are stored (the owner password is kept only as a
> salted hash).

## Purpose

After losing their phone, the owner texts a command (containing their password)
to the lost phone to **LOCATE** it, turn **SOUND ON**, **LOCK** it, or fetch a
**CONTACT**. The app is assumed to be installed and configured *before* the
phone is lost (see the Setup tab). This demo makes that interaction tangible so
an instructor can click through the whole flow with zero setup.

## Features

- **Setup & permissions** — first-run config: grant simulated permissions,
  set a strong password, register the owner phone, choose enabled features.
- **Recovery console** — a two-panel view: a *Borrowed phone* SMS sender on the
  left and a live *Target phone* preview on the right (lock state, sound
  profile, location, PIN unlock, power toggle).
- **History & privacy** — an Activity log (authenticated outcomes), a separate
  timestamped Failed-attempts log, the received-SMS list, and a "Reset demo".
- **Demo guide** — how to try it, the demo credentials, and the command list.

### Commands
SMS format: `<password> <COMMAND> [arg]` (keyword case-insensitive; password
must match exactly).

| Command | Does |
|---|---|
| `LOCATE` | Live location if the phone is on; last-known location if off. |
| `SOUND ON` | Ends silent mode, sets ringer to normal (needs phone on). |
| `LOCK` | Locks the device; the existing PIN unlocks it (needs phone on). |
| `CONTACT <name>` | Returns matching number(s); lists all on a tie; says so if none. |

### Behavior rules
- Every command must carry the password. Wrong/missing → a generic reply that
  never confirms or denies what was wrong, **and** a timestamped failed-attempt
  log entry every time.
- Max **3 commands per day**; the 4th is refused. "Reset daily count" clears it.
- Valid-but-impossible requests (LOCK / SOUND ON while off) explain why they
  could not complete.

## How to try it

No build step. Serve the folder with any static server:

```bash
python -m http.server 8000
# then open http://localhost:8000
```

Or just open `index.html` directly in a browser. Then:
1. Go to **Recovery console**.
2. Enter the demo password `Helper@2026` and a command, click **Send SMS**.
3. Watch the Target phone preview and the History tab update.
4. Try a wrong password (generic reply, logged under Failed attempts), and use
   the phone power button to test "phone off" behavior.

## Data and simulations

- Storage uses **IndexedDB** (a real in-browser database), with a `localStorage`
  fallback, under `myHelperDemo`. There is no server.
- The owner password is **never stored in plaintext** — it is hashed with the
  **Web Crypto API** (PBKDF2, salted) and only the hash is persisted.
- **LOCATE** can use the browser's **real Geolocation** (with your permission)
  for a live fix; if permission is denied or the phone is "off", it falls back
  to the seeded last-known location.
- The JS mirrors the project's UML class model: `User`, `Device`, `Validate`,
  and a `Database` object holding `userDetails`, `requirementList` (activity
  log), and `messagesList`.
- **Demo credentials (fake, safe to show):** password `Helper@2026`,
  device PIN `2468`, owner phone `+1-813-555-0147`, last-known location
  "USF Library, Tampa, FL". Sample contacts include two "Sam" entries to show
  multiple-match handling.

## Installable & offline (PWA)

- A `manifest.webmanifest` + `sw.js` service worker make the app **installable**
  (an "Install app" button appears when the browser offers it) and fully
  **offline-capable**: the service worker precaches the app shell and serves it
  cache-first, so after the first visit the app loads with the network off.
- A "Works offline" indicator in the header turns green once the service worker
  controls the page.

## Real device feedback

- **SOUND ON** plays a genuine, synthesized **two-tone ringtone** via the Web
  Audio API (started from the Send-SMS user gesture to satisfy autoplay rules),
  and stops on unlock / power-off / silence / when the tab is hidden.
- **Vibration** (`navigator.vibrate`) fires on ring start and on a wrong PIN,
  where the device/browser supports it.
- **Notifications** are **opt-in** — an "Enable notifications" button asks for
  permission on click (never on load); when granted, command replies also surface
  as real OS notifications.
- The locked screen has a **functional PIN pad** (and the text unlock field);
  both route through one shared `checkPin` verify.

## Limitations

- **Real in this demo:** client-side password hashing (Web Crypto / PBKDF2), an
  optional live location fix (browser Geolocation), a real in-browser database
  (IndexedDB), an installable **offline PWA** (service-worker app-shell caching),
  a synthesized **Web Audio ringtone**, device **vibration**, and optional real
  **OS notifications** — all feature-detected with graceful fallback.
- **Still simulated** — a static GitHub Pages site has no backend: real SMS
  carrier send/receive and a server-side database (e.g., MySQL) are not
  connected, and data is not shared across devices or browsers.
- There is **no data-retention/expiry control** — a deliberate design decision
  matching the interview requirement that stored data does not expire; the only
  control is a manual reset.

## Links

- Live: https://theom720.github.io/my-helper/
- Source: https://github.com/theom720/my-helper
