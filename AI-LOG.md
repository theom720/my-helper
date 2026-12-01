# AI Build Log — My Helper demo

Representative, truthful entries from building this app with an AI coding
assistant. Each names the feature, the file, the intended behavior, the
constraint it had to respect, what the generated code did, what I reviewed and
fixed, and how I verified it. Entries 1–3 cover the original build; entries 4–5
cover the offline-PWA and lock-screen PIN-pad upgrade.

---

## Entry 1 — Command parser and the security rules in `handleSMS`

**Prompt / step.** "Write the SMS command handler for `js/app.js`. SMS format is
`<password> <COMMAND> [arg]`. The command keyword is case-insensitive but the
password must match exactly. A wrong or missing password must return a *generic*
reply that never confirms or denies whether the password was valid, and must
still append a timestamped entry to a Failed-attempts log every time. Enforce a
max of 3 valid commands per calendar day; the 4th is refused."

**Constraint.** No frameworks, no libraries; the 'database' is `localStorage`.
The generic reply is a security requirement — it must be identical for
wrong-password and for cap-reached-after-auth so it cannot leak validity.

**Resulting code.** `parseCommand()` splits the first token as the password and
treats everything after the command word as the arg, with a special case for the
two-word `SOUND ON`. `handleSMS()` logs every inbound SMS first, then checks the
password via `Validate.validateRequirement` (strict `===`), logging a failure and
returning `GENERIC_DENY` on mismatch, then checks the daily cap.

**Reviewed / fixed.** The first version bumped the daily counter *before* the
command ran, so an unknown command still consumed a slot inconsistently. I moved
`bumpCap()` to run only after a recognized command executed, and gave unknown
commands their own branch that still counts and logs (a real authenticated
request) but returns a distinct message. I also confirmed `===` is used for the
password so matching is genuinely case-sensitive.

**Verified.** Ran a Node harness calling `handleSMS` directly: wrong password
returned the generic string and incremented `failedLog` (T3); `helper@2026` was
rejected while `Helper@2026` passed (T13); the 4th same-day command returned the
cap message (T8).

---

## Entry 2 — Strong-password validation on SETUP (`Validate` + live hint)

**Prompt / step.** "Add the `Validate` object mirroring the UML `Validate` class,
with `validatePassword` requiring upper + lower + number + special and min length
8, plus `validateRegistration` returning a list of human-readable errors. Wire a
live inline hint on the SETUP password field and block submit with the error list
if validation fails."

**Constraint.** Strong-password rule drives grading; the SETUP form must show an
inline validation error state, a success state, and must not submit invalid data.

**Resulting code.** Four regex tests plus a length check in `validatePassword`;
`validateRegistration` collects missing-name, missing-phone, and weak-password
errors. The SETUP `input` listener updates a `#pw-hint` element green/red live,
and the submit handler renders the error `<ul>` and returns early when non-empty.

**Reviewed / fixed.** The generated regex for "special character" originally only
matched a short set of punctuation; I broadened it to `[^A-Za-z0-9]` so any
non-alphanumeric counts, which is both simpler and more correct. I also made the
hint clear itself when the field is emptied so it doesn't show a stale red error.

**Verified.** Harness checks: `validateRegistration({password:'abc', ...})`
returned the weak-password error (T9) and `validatePassword('Helper@2026')`
returned `true` (T10). In-page, typing a weak value flips the hint red and blocks
submit; a strong value flips it green.

---

## Entry 3 — Target-phone preview, power toggle, and powered-off behavior

**Prompt / step.** "Build the live Target-phone preview as a phone mockup showing
power, lock, sound, and location, plus a demo power toggle. LOCATE while off must
return only last-known location; LOCK and SOUND ON while off must report that
they could not complete and why. The PIN-unlock control should appear only while
the phone is locked."

**Constraint.** Behavior rule #3 (valid-but-unfulfillable requests must explain
why) is graded; the preview must re-render after every action so state is always
truthful.

**Resulting code.** `renderDevice()` reads `Database.state.device` and paints the
`<dl>`, swapping the location between `liveLocation` and `lastKnownLocation` based
on `poweredOn`, and shows/hides the unlock form on `locked`. `Device.accessLocation`,
`modifySoundProfile`, and `lockMobile` each guard on `poweredOn` and return
`{ ok, text }`. A `#power-toggle` button flips power for demo purposes.

**Reviewed / fixed.** The first `renderDevice` left the unlock form visible after
a successful unlock because I only toggled it on lock; I made it driven purely by
the current `locked` flag each render, so unlock immediately hides it. I also added
a red outline on the phone screen while locked so the state reads at a glance.

**Verified.** Harness: LOCATE off → last-known string (T2); LOCK off → "Could not
lock — the phone is powered OFF." (T7); LOCK on → locked + PIN revealed, and the
device `locked` flag became `true` (T12); SOUND ON on → profile became `normal`
(T11).

---

## Entry 4 — Offline PWA: service worker + web manifest (`sw.js`, `manifest.webmanifest`)

**Prompt / step.** "Make the static app installable and fully offline. Add a
`manifest.webmanifest` (standalone display, dark theme/background, a maskable
icon) and a `sw.js` service worker that precaches the app shell and serves it
cache-first so the app loads with the network off after the first visit. Register
the worker with a relative URL so it scopes to `/my-helper/` on GitHub Pages, and
bump a cache version that cleans old caches on activate."

**Constraint.** Static files only — no Workbox, no build step, no new
dependency. The SMS transport and server stay **simulated**; the service worker
only makes the existing static files available offline, it adds no real
networking. Registration must never block or crash the app if unsupported.

**Resulting code.** `sw.js` defines `CACHE = "my-helper-v1"` and a `SHELL` array
(`"./"`, `index.html`, the CSS, both JS files, the manifest, the icon). `install`
does `cache.addAll(SHELL)` then `skipWaiting()`; `activate` deletes any cache
whose key isn't `CACHE` then `clients.claim()`; `fetch` answers GET requests
cache-first (`caches.match() || fetch()`), letting the cross-origin font fail
soft. `initServiceWorker()` in `app.js` registers `"sw.js"` (relative) behind a
`"serviceWorker" in navigator` guard, inside the existing `DOMContentLoaded`
block, with `.catch(() => {})`. The manifest references a single hand-authored
maskable `assets/icon.svg` (see below).

**Reviewed / fixed.** No PNG rasterizer (ImageMagick/`sharp`) was available in
the build environment, so instead of shipping broken PNG icon references I
hand-authored one crisp `assets/icon.svg` (the amber crosshair logo, art kept in
the maskable safe zone) and used `purpose: "any maskable"` with an
`apple-touch-icon` link — a valid, installable manifest with the lazy path. I
also confirmed the worker is registered with a **relative** URL, not a
leading-slash path, so its scope is the project subfolder on Pages and not the
domain root.

**Verified.** `node --check sw.js` and `node -e` JSON-parse of the manifest both
pass; the Node harness (23/23) still passes, confirming the new `app.js`
registration code is correctly guarded and never runs in Node. The offline
behavior itself — install prompt, cache-first load with the network off — is a
real browser feature verified against the spec and feature-detected; it is
**pending a manual browser pass over HTTPS** (no headless browser was driven in
this environment, and no screenshots were taken).

---

## Entry 5 — Functional lock-screen PIN pad and the shared `checkPin` verify (`app.js`)

**Prompt / step.** "Give the locked screen a real on-screen PIN pad (0–9, clear,
back) in addition to the existing text unlock form. Entering the correct PIN
(2468) unlocks with feedback; a wrong PIN shakes the pad and clears. Keep the
existing `#unlock-form` + `#pin-input` working because the console unlock path and
`renderDevice` rely on them. Extract the PIN comparison into a pure, exported
`checkPin(entered, actual)` so the harness can assert it, and route both the pad
and the form submit through it."

**Constraint.** Must not regress the existing unlock path or the Node harness;
the new pure function has to be exported **and** stay callable in Node (no DOM at
module top level). The pad and the text form must agree — one verify, not two.

**Resulting code.** `checkPin(entered, actual)` is a three-line pure function
(trim both, compare exactly) added next to the other pure logic and added to
`module.exports`. The existing `#unlock-form` submit handler now calls
`checkPin(...)` instead of a raw `===`; on success it unlocks and calls
`stopRing()`, on failure it vibrates and toggles a `.shake` class on the pad.
`initPinPad()` builds the 12-key grid once, and its clicks write digits into the
read-only `#pin-input` and call `#unlock-form.requestSubmit()` at 4 digits — so
the pad drives the **same** handler and the **same** `checkPin`.

**Reviewed / fixed.** The first pad version called the unlock logic directly,
duplicating the compare; I changed it to feed `#pin-input` and `requestSubmit()`
the existing form instead, so there is exactly one verify path. I also made
`#pin-input` `readonly` (the pad is the input method) while keeping it present and
submittable so `renderDevice` and the console path are untouched.

**Verified.** Harness (23/23) asserts `checkPin`: correct PIN → `true` (T20),
wrong PIN → `false` (T21), surrounding whitespace trimmed → `true` (T22). The
visual pad behavior (shake on wrong PIN, auto-submit, vibration) is a browser
feature, feature-detected with fallback and **pending a manual browser pass** —
not verified headlessly here.

---

## Entry 6 — Owner login gate reusing the existing PBKDF2 verify (`app.js`, `index.html`, `styles.css`)

**Prompt / step.** "Add an owner Login screen (the UML *Login* use case) as a
full-screen gate shown on load. Correct owner password unlocks; wrong password
shows an inline error and lets the user retry. Add a header *Lock* button that
re-shows the gate. Reuse the existing real password check — do not add a weaker
one — and keep the diff minimal without touching the SMS command flow."

**Constraint.** The login must route through the same verification as the SMS
path (`Validate.validateRequirement` → `verifyPassword`, PBKDF2, case-sensitive)
— no second, weaker compare. Auth has to run *after* `Database.init()` seeds the
password hash. No new dependency; existing classes/variables reused.

**Resulting code.** A `#login-gate` overlay in `index.html` (logo, title, demo
badge, a `#login-password` field defaulting to the demo password, a
`Demo password:` hint, `#login-error`, an `Unlock` submit, and an *Enter demo*
button), plus a `#lock-btn` in the header. `initLogin()` wires one submit
handler that `await`s `Validate.validateRequirement(pw.value)` and hides the gate
on success or shows the inline error on failure; the *Enter demo* button fills
the demo password and calls `form.requestSubmit()` so it runs the **same** verify
path, and *Lock* re-shows the gate. `initLogin()` is called in the
`DOMContentLoaded` sequence right after `initReset()`, i.e. after
`await Database.init()`. A small appended CSS block styles the overlay, reusing
the existing `--red`, `.card`, `.btn`, and dark-gradient conventions.

**Reviewed / fixed.** First instinct was a local string compare in the login
handler; I dropped it and routed through `Validate.validateRequirement` instead,
so there is exactly one real (PBKDF2, case-sensitive) verify and the *Enter demo*
button reuses it via `requestSubmit()` rather than duplicating the logic. I also
made the error element `display:none` by default with a `.show` class so a stale
error never lingers between attempts, and confirmed the gate is wired after
`Database.init()` so the seeded hash exists when the first login runs.

**Verified.** Extended the Node harness to 25 checks: T23 asserts
`verifyPassword("Helper@2026", userDetails.pw) === true` (correct password
unlocks) and T24 asserts a wrong password → `false`. `node test-harness.js`
reports **25/25**. The visual overlay, focus handling, and *Lock* re-show are
browser behaviors **pending a manual browser pass** — not driven headlessly here.
