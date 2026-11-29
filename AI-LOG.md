# AI Build Log — My Helper demo

Three representative, truthful entries from building this app with an AI coding
assistant. Each names the feature, the file, the intended behavior, the
constraint it had to respect, what the generated code did, what I reviewed and
fixed, and how I verified it.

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
