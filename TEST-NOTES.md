# Test Notes — My Helper demo

All results below were **actually observed** by exercising the app's real logic
(`js/data.js` + `js/app.js`) in a Node harness that stubs `localStorage` and
`document`, then calls the same `handleSMS`, `Validate`, and `Device` functions
the UI calls. Responsive checks were verified by inspecting the served page and
the CSS breakpoints (Playwright Chrome was unavailable in this environment, so
visual layout was confirmed by structure + breakpoint review rather than a
screenshot).

Demo password used: `Helper@2026`. The daily cap was reset between unrelated
cases so each scenario starts clean.

| ID | Scenario / action | Expected result | Observed result | Pass/Fail |
|----|-------------------|-----------------|-----------------|-----------|
| T1 | `LOCATE` while phone ON | Returns live location | `Live location: Marshall Student Center, USF Tampa` | Pass |
| T2 | `LOCATE` while phone OFF | Returns last-known location only | `Phone is powered OFF. Last known location: USF Library, 4101 USF Cedar Dr, Tampa, FL` | Pass |
| T3 | Wrong password + `LOCATE` | Generic non-committal reply; failed-attempt logged | `Request received. If the details are correct, the action will be carried out.` and `failedLog` length incremented to 1 | Pass |
| T4 | `CONTACT Taylor` (single match) | One contact number | `Taylor: +1-813-555-0101` | Pass |
| T5 | `contact Sam` (lowercase keyword, two matches) | All matches listed; keyword case-insensitive | `Multiple matches — Sam: +1-813-555-0104  |  Sam: +1-727-555-0199` | Pass |
| T6 | `CONTACT Zzz` (no match) | Empty-state "can't be found" reply | `No contact named "Zzz" was found.` | Pass |
| T7 | `LOCK` while phone OFF | Cannot-fulfill notice with reason | `Could not lock — the phone is powered OFF.` | Pass |
| T8 | 4th command in the same day | Refused — daily cap reached | `Daily limit reached — only 3 commands are allowed per day. Try again tomorrow.` | Pass |
| T9 | SETUP with weak password `abc` | Validation error returned | `["Password must be 8+ chars with upper, lower, number, and special character."]` | Pass |
| T10 | SETUP with strong password `Helper@2026` | Accepted (valid) | `true` | Pass |
| T11 | `SOUND ON` while phone ON | Ringer set to normal | `Sound turned ON — ringer set to normal.`; device `soundProfile` = `normal` | Pass |
| T12 | `LOCK` while phone ON | Device locked; existing PIN revealed | `Phone locked. It can be unlocked with the existing PIN (2468).`; device `locked` = `true` | Pass |
| T13 | Wrong password — exact-match (case) | Case-sensitive: `helper@2026` ≠ `Helper@2026` → generic deny + logged | `Request received. If the details are correct, the action will be carried out.` | Pass |
| T14 | Responsive @ 1440px desktop | Two-panel console side-by-side, 1200px centered container | Container max-width 1200px; `.console`/`.grid-logs` keep multi-column (no breakpoint applies above 860px) — confirmed by CSS review | Pass |
| T15 | Responsive @ 390px mobile | Single-column stack, usable | `@media (max-width:860px)` stacks console + logs; `@media (max-width:560px)` collapses `.grid-2`, stretches tabs full-width — confirmed by CSS review | Pass |
| T16 | All static assets serve as-is | 200 OK for html/css/js | `index.html`, `css/styles.css`, `js/data.js`, `js/app.js` all returned HTTP 200 from `python -m http.server` | Pass |

## Summary

**16 / 16 pass.**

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
Playwright's Chrome binary was not installed, so the page could not be
screenshotted/driven through the browser. The command logic was verified
end-to-end by invoking the page's actual functions in Node; the responsive
layout was verified by serving the files (all 200 OK) and reviewing the two CSS
breakpoints. A manual browser pass at 1440px and 390px is recommended as a final
visual confirmation before submission.
