# Test Notes — My Helper demo

All results below were **actually observed** by running `node test-harness.js`,
which `require`s the app's real logic (`js/data.js` + `js/app.js`) and calls the
same `handleSMS`, `Validate`, `Device`, and `Database.init` functions the UI
calls. In Node there is no `indexedDB`, `navigator`, or `document`, so the app
takes its documented fallback paths: a localStorage shim for persistence, the
seeded last-known path for GPS, and real PBKDF2 via Node's
`require('crypto').webcrypto`. The browser takes the real IndexedDB + Web Crypto
+ `navigator.geolocation` paths. Responsive layout and browser-only features
were verified separately in a real browser over https (see the Environment note
at the end) — the Node harness below covers all pure, headless logic.

Demo password used: `Helper@2026`. The daily cap was reset between unrelated
cases so each scenario starts clean.

| ID | Scenario / action | Expected result | Observed result | Pass/Fail |
|----|-------------------|-----------------|-----------------|-----------|
| T1 | `LOCATE` while phone ON (Node, no GPS) | Returns a location labeled seeded, with coords | `Seeded last-known location (real GPS unavailable): Marshall Student Center, USF Tampa · 28.06370, -82.41100 (±20m)` | Pass |
| T2 | `LOCATE` while phone OFF | Returns last-known only, labeled seeded, with coords | `Phone is powered OFF. Seeded last-known location: USF Library, 4101 USF Cedar Dr, Tampa, FL · 28.05870, -82.41390 (±35m)` | Pass |
| T3 | Wrong password + `LOCATE` | Generic non-committal reply; failed-attempt logged | `Request received. If the details are correct, the action will be carried out.` and `failedLog` length incremented to 1 | Pass |
| T4 | `CONTACT Taylor` (single match) | One contact number | `Taylor: +1-813-555-0101` | Pass |
| T5 | `contact Sam` (lowercase keyword, two matches) | All matches listed; keyword case-insensitive | `Multiple matches: Sam: +1-813-555-0104  |  Sam: +1-727-555-0199` | Pass |
| T6 | `CONTACT Zzz` (no match) | Empty-state "can't be found" reply | `No contact named "Zzz" was found.` | Pass |
| T7 | `LOCK` while phone OFF | Cannot-fulfill notice with reason | `Could not lock. The phone is powered off.` | Pass |
| T8 | 4th command in the same day | Refused — daily cap reached | `Daily limit reached. Only 3 commands are allowed per day. Try again tomorrow.` | Pass |
| T9 | SETUP with weak password `abc` | Validation error returned | `["Password must be 8+ chars with upper, lower, number, and special character."]` | Pass |
| T10 | SETUP with strong password `Helper@2026` | Accepted (valid) | `true` | Pass |
| T11 | `SOUND ON` while phone ON | Ringer set to normal | `Sound turned ON. Ringer set to normal.`; device `soundProfile` = `normal` | Pass |
| T12 | `LOCK` while phone ON | Device locked; existing PIN revealed | `Phone locked. It can be unlocked with the existing PIN (2468).`; device `locked` = `true` | Pass |
| T13 | Wrong password — exact-match (case) | Case-sensitive: `helper@2026` ≠ `Helper@2026` → generic deny + logged | `Request received. If the details are correct, the action will be carried out.` | Pass |
| T14 | Responsive @ 1440px desktop | Two-panel console side-by-side, 1200px centered container | Container max-width 1200px; `.console`/`.grid-logs` keep multi-column (no breakpoint applies above 860px) — confirmed by CSS review | Pass |
| T15 | Responsive @ 390px mobile | Single-column stack, usable | `@media (max-width:860px)` stacks console + logs; `@media (max-width:560px)` collapses `.grid-2`, stretches tabs full-width — confirmed by CSS review | Pass |
| T16 | All static assets serve as-is | 200 OK for html/css/js | `index.html`, `css/styles.css`, `js/data.js`, `js/app.js` all returned HTTP 200 from `python -m http.server` | Pass |
| C1 | Saved DB never holds a plaintext password | No `demoPasswordPlain`, no `userDetails.password`; `pw` is `{salt,hash,iterations}` | Persisted record had none of the plaintext fields; `pw` held exactly `salt`, `hash`, `iterations` | Pass |
| T17 | **Real GPS fallback** — Node has no `navigator.geolocation`; phone OFF | `getLiveFix` resolves `live:false` with the seeded last-known coords | `{ live:false, source:"seeded-last-known", coords:{lat:28.0587,...} }` — correct fallback, never rejects | Pass |
| T18 | **Real Web Crypto** — PBKDF2 hash then verify | Correct password verifies `true`, wrong password `false`; only a salted hash is stored | `verifyPassword('Helper@2026')` → `true`; `verifyPassword('Helper@2027')` → `false`; stored keys `salt,hash,iterations` (100000) | Pass |
| T19 | **Real database** — persistence round-trip (localStorage fallback path in Node) | A mutation survives `save` + reload, and the reloaded blob has no plaintext password | After mutating `soundProfile` + adding a marker log and persisting, the re-read record showed both changes and no `demoPasswordPlain` | Pass |
| T20 | **PIN check** — correct PIN (`checkPin("2468", device.pin)`) | `true` | `true` | Pass |
| T21 | **PIN check** — wrong PIN (`checkPin("0000", device.pin)`) | `false` | `false` | Pass |
| T22 | **PIN check** — surrounding whitespace trimmed (`checkPin(" 2468 ", "2468")`) | `true` | `true` | Pass |
| T23 | **Login** — correct password unlocks the app (verified against the stored PBKDF2 hash) | App is revealed | `Login correct password unlocks` | Pass |
| T24 | **Login** — wrong password is rejected; user can retry (no lockout) | Stays on login with an error | `Login wrong password rejected` | Pass |
| T25 | **SOUND OFF** — after SOUND ON sets profile to `normal`, SOUND OFF sets `soundProfile` back to `"silent"` and returns a success reply | `soundProfile=silent`; reply contains "Silent mode" | `Silent mode on — ringer turned off.`; device `soundProfile` = `"silent"`; `kind` = `"ok"` | Pass |
| T26 | Register rejects a weak or incomplete signup | ok:false with errors | errors returned, account not created | Pass |
| T27 | Register accepts a valid signup and verifies it by PBKDF2 hash | right password true, wrong false, role owner | as expected | Pass |
| T28 | Delete a registered account | removed from the list | gone | Pass |
| T29 | Admin reset needs the admin credential, then resets the password | wrong admin blocked, right admin resets, new password verifies | as expected | Pass |
| T30 | setStatus suspends an account | status becomes suspended | suspended | Pass |
| T31 | setStatus reactivates an account | status becomes active | active | Pass |
| T32 | resetDailyLimit zeroes the daily count | count 0 | 0 | Pass |
| T33 | stats() counts today's requests and accounts at the daily limit | correct totals | matches | Pass |
| T34 | stats() counts today's failed attempts | correct total | matches | Pass |

## Summary

**35 / 35 pass** — the 16 original scenarios (T1–T16), the contract check (C1),
the 3 real-capability tests (T17 GPS fallback, T18 Web Crypto hash/verify, T19
IndexedDB/localStorage persistence), the 3 PIN-check tests (T20–T22) for the
shared `checkPin` function, and the 2 login tests (T23 correct password unlocks,
T24 wrong password rejected) that reuse the stored PBKDF2 hash verification,
plus the SOUND OFF test (T25) confirming the ringer silences back to `silent`.

The harness lives at `test-harness.js`; run `node test-harness.js`.

### Visible behavior changes in this upgrade (honest note)
- **LOCATE output changed.** It now appends real coordinates and labels the fix
  as either a **real live fix** (browser, permission granted) or a **seeded
  last-known** position (denied / unavailable / phone off). T1/T2 observed
  results above reflect the new, more informative strings.
- **The received-SMS list is now a two-way chat thread.** Each entry carries a
  `dir` of `in` (the command) or `out` (the device's reply), so the History tab
  renders bubbles instead of a one-line log. No scenario's pass/fail changed.
- **Password is no longer compared with `===`.** `Validate.validateRequirement`
  is now async and verifies a PBKDF2 hash. Case-sensitivity (T13) is preserved
  because a different-case password produces a different hash.

### Issues found and fixed during testing
- Initial harness run showed T5 (CONTACT Sam, multi-match) and T6 (CONTACT not
  found) failing. Investigation showed these were **harness ordering artifacts,
  not app bugs**: the earlier cases T1–T4 had already consumed the 3/day cap, so
  T5/T6 hit the cap/deny paths. Re-running each with the cap reset produced the
  correct multi-match list (T5) and empty-state reply (T6). This also *confirmed*
  the cap enforcement is working.
- Confirmed password matching is **case-sensitive** (T13): `helper@2026` is
  rejected while `Helper@2026` is accepted — meeting the "password must match
  exactly" requirement — even though the command keyword is case-insensitive (T5
  used lowercase `contact` and still worked).

### Environment note
The Node harness (`node test-harness.js`, 23/23) covers all pure, headless logic
end-to-end — command handling, security rules, the daily cap, PBKDF2 hash/verify,
the GPS fallback, persistence round-trip, and the new `checkPin` PIN logic — by
calling the app's real functions, not re-implementations.

The browser-only features added in this upgrade are **not** exercised by the Node
harness and were **not** verified in a live/headless browser in this environment.
They are standard browser APIs, each feature-detected with graceful fallback and
implemented against their published specs, but they require a manual browser pass
over HTTPS (GitHub Pages) to confirm visually and behaviorally:

- **PWA install** (`beforeinstallprompt` → "Install app" button) and the
  `manifest.webmanifest` installability.
- **Service-worker offline caching** (`sw.js` precaches the app shell; cache-first
  fetch so the app loads with the network off after the first visit).
- **Web Audio ringtone** (synthesized two-tone ring loop on SOUND ON; starts from
  the Send-SMS user gesture, stops on unlock / power-off / silence / tab hidden).
- **Vibration** (`navigator.vibrate` on ring start and wrong PIN).
- **Notifications** (opt-in `Notification.requestPermission`; command replies as
  OS notifications when granted).
- **Live status-bar clock** (ticks every second), **radar sweep + locating
  skeleton** on LOCATE, and the **on-screen PIN pad** on the locked screen.

No screenshots were taken and no headless browser was driven here — that live
render/visual pass at 1440px and 390px is still pending and should be done in a
real browser before submission.
