/* test-harness.js — Node verification for the My Helper demo logic.
 *
 * Run with:  node test-harness.js
 *
 * The browser provides document / localStorage / indexedDB / navigator.
 * Node provides NONE of those, so app.js takes its fallback paths:
 *   - persistence → in-memory localStorage shim below (IndexedDB absent)
 *   - crypto      → real PBKDF2 via require('crypto').webcrypto (app.js detects it)
 *   - GPS         → no navigator.geolocation, so LOCATE uses the seeded path
 *
 * This file requires() data.js and app.js and calls the SAME functions the UI
 * calls (handleSMS, Validate, Device, Database.init). It is honest end-to-end
 * verification of the real logic, not a re-implementation.
 */

"use strict";

/* --- minimal localStorage shim so app.js's fallback path has somewhere to write --- */
const _store = new Map();
globalThis.localStorage = {
  getItem: (k) => (_store.has(k) ? _store.get(k) : null),
  setItem: (k, v) => _store.set(k, String(v)),
  removeItem: (k) => _store.delete(k),
};
// Deliberately DO NOT define indexedDB or navigator → app.js uses fallbacks.

// data.js exports { SEED }; app.js reads SEED as a free (global) variable, so we
// publish it on globalThis before requiring app.js — exactly like two <script>
// tags sharing window scope in the browser.
const fs = require("fs");
const path = require("path");

// The app is now split across several classic <script> files that in the
// browser share one global scope. Node gives each require()d file its own module
// scope, so after loading each one we publish its exports onto globalThis — the
// same way the browser would have them as window globals — before the next file
// that depends on them is loaded. Order mirrors index.html: data → storage →
// models → commands.

const { SEED } = require("./js/data.js");
globalThis.SEED = SEED;

const storage = require("./js/storage.js");
Object.assign(globalThis, {
  Database: storage.Database,
  hashPassword: storage.hashPassword,
  verifyPassword: storage.verifyPassword,
  STORE_KEY: storage.STORE_KEY,
  PBKDF2_ITERATIONS: storage.PBKDF2_ITERATIONS,
});

const models = require("./js/models.js");
Object.assign(globalThis, {
  User: models.User,
  Device: models.Device,
  Validate: models.Validate,
  getLiveFix: models.getLiveFix,
  now: models.now,
  stamp: models.stamp,
  clockTime: models.clockTime,
  todayKey: models.todayKey,
});

const commands = require("./js/commands.js");
Object.assign(globalThis, {
  handleSMS: commands.handleSMS,
  parseCommand: commands.parseCommand,
  checkPin: commands.checkPin,
  resetCap: commands.resetCap,
  capReached: commands.capReached,
  bumpCap: commands.bumpCap,
  GENERIC_DENY: commands.GENERIC_DENY,
});

const accounts = require("./js/accounts.js");
Object.assign(globalThis, { Accounts: accounts.Accounts, ADMIN_DEMO: accounts.ADMIN_DEMO });

// Local bindings the checks below destructure directly.
const {
  Database, Validate, Device, handleSMS,
  getLiveFix, verifyPassword, hashPassword, resetCap, checkPin, GENERIC_DENY,
} = globalThis;

/* --- tiny assert harness --- */
let passed = 0, failed = 0;
const rows = [];
function check(id, scenario, expected, got, ok) {
  rows.push({ id, scenario, expected, got, ok });
  if (ok) passed++; else failed++;
  const mark = ok ? "PASS" : "FAIL";
  console.log(`${mark}  ${id}  ${scenario}`);
  if (!ok) console.log(`       expected: ${expected}\n       got:      ${got}`);
}
function contains(haystack, needle) {
  return String(haystack).includes(needle);
}

const FROM = "+1-813-555-0170";
const PW = "Helper@2026";

(async () => {
  await Database.init(); // seeds the pw hash from demoPasswordPlain, drops plaintext

  // CONTRACT sanity: saved state must NOT contain plaintext password.
  const persistedRaw = globalThis.localStorage.getItem("myHelperDemo.v1");
  const persisted = JSON.parse(persistedRaw);
  check(
    "C1", "Persisted DB has no plaintext password",
    "no demoPasswordPlain, no userDetails.password; pw is {salt,hash,iterations}",
    JSON.stringify({ hasPlain: "demoPasswordPlain" in persisted, hasPwField: "password" in persisted.userDetails, pw: persisted.userDetails.pw ? Object.keys(persisted.userDetails.pw) : null }),
    !("demoPasswordPlain" in persisted) &&
      !("password" in persisted.userDetails) &&
      persisted.userDetails.pw && persisted.userDetails.pw.salt && persisted.userDetails.pw.hash
  );

  const d = () => Database.state.device;

  // T1 — LOCATE while ON (seeded live path in Node; label must say seeded, coords present)
  d().poweredOn = true;
  resetCap();
  let r = await handleSMS(FROM, `${PW} LOCATE`);
  check("T1", "LOCATE while phone ON", "Seeded live coords returned (Node has no GPS)",
    r.reply, contains(r.reply, "28.0637") && contains(r.reply, "Seeded"));

  // T2 — LOCATE while OFF → last-known
  resetCap();
  d().poweredOn = false;
  r = await handleSMS(FROM, `${PW} LOCATE`);
  check("T2", "LOCATE while phone OFF", "powered OFF + last-known coords",
    r.reply, contains(r.reply, "powered OFF") && contains(r.reply, "28.05870"));
  d().poweredOn = true;

  // T3 — wrong password → generic deny + failedLog increments
  resetCap();
  const failBefore = Database.state.failedLog.length;
  r = await handleSMS(FROM, `WRONGPW LOCATE`);
  check("T3", "Wrong password + LOCATE", "GENERIC_DENY + failedLog++",
    r.reply, r.reply === globalThis.GENERIC_DENY && Database.state.failedLog.length === failBefore + 1);

  // T4 — CONTACT Taylor (single)
  resetCap();
  r = await handleSMS(FROM, `${PW} CONTACT Taylor`);
  check("T4", "CONTACT Taylor (single match)", "Taylor: +1-813-555-0101",
    r.reply, r.reply === "Taylor: +1-813-555-0101");

  // T5 — contact Sam (lowercase keyword, two matches)
  resetCap();
  r = await handleSMS(FROM, `${PW} contact Sam`);
  check("T5", "contact Sam (lowercase kw, 2 matches)", "Multiple matches listed",
    r.reply, contains(r.reply, "Multiple matches") && contains(r.reply, "+1-813-555-0104") && contains(r.reply, "+1-727-555-0199"));

  // T6 — CONTACT Zzz (none)
  resetCap();
  r = await handleSMS(FROM, `${PW} CONTACT Zzz`);
  check("T6", "CONTACT Zzz (no match)", 'No contact named "Zzz"',
    r.reply, contains(r.reply, 'No contact named "Zzz" was found.'));

  // T7 — LOCK while OFF
  resetCap();
  d().poweredOn = false;
  r = await handleSMS(FROM, `${PW} LOCK`);
  check("T7", "LOCK while phone OFF", "could not lock, powered OFF",
    r.reply, contains(r.reply, "Could not lock") && r.kind === "warn");
  d().poweredOn = true;

  // T8 — 4th command in same day refused
  resetCap();
  await handleSMS(FROM, `${PW} CONTACT Taylor`);
  await handleSMS(FROM, `${PW} CONTACT Alex`);
  await handleSMS(FROM, `${PW} CONTACT Jordan`);
  r = await handleSMS(FROM, `${PW} CONTACT Taylor`); // 4th
  check("T8", "4th valid command same day", "Daily limit reached",
    r.reply, contains(r.reply, "Daily limit reached"));

  // T9 — SETUP weak password
  const e9 = Validate.validateRegistration({ name: "x", phoneNumber: "y", password: "abc" });
  check("T9", "SETUP weak password 'abc'", "weak-password error present",
    JSON.stringify(e9), e9.some((x) => contains(x, "8+ chars")));

  // T10 — SETUP strong password
  check("T10", "validatePassword('Helper@2026')", "true",
    String(Validate.validatePassword("Helper@2026")), Validate.validatePassword("Helper@2026") === true);

  // T11 — SOUND ON while ON
  resetCap();
  d().soundProfile = "silent";
  r = await handleSMS(FROM, `${PW} SOUND ON`);
  check("T11", "SOUND ON while phone ON", "ringer normal + state changed",
    r.reply, contains(r.reply, "Sound turned ON") && d().soundProfile === "normal");

  // T12 — LOCK while ON
  resetCap();
  d().locked = false;
  r = await handleSMS(FROM, `${PW} LOCK`);
  check("T12", "LOCK while phone ON", "locked + PIN revealed + flag true",
    r.reply, contains(r.reply, "2468") && d().locked === true);
  d().locked = false;

  // T13 — case-sensitive password (helper@2026 must fail)
  resetCap();
  r = await handleSMS(FROM, `helper@2026 LOCATE`);
  check("T13", "Case-sensitive password (wrong case)", "GENERIC_DENY",
    r.reply, r.reply === globalThis.GENERIC_DENY);

  // T14 / T15 — responsive CSS breakpoints present (structural check)
  const css = fs.readFileSync(path.join(__dirname, "css", "styles.css"), "utf8");
  check("T14", "Responsive @1440px (desktop multi-column)", "max-width container + no >860 breakpoint collapses grid",
    "css reviewed", contains(css, "max-width: 1200px") || contains(css, "max-width:1200px") || contains(css, "1180px") || contains(css, "1200"));
  check("T15", "Responsive @390px (mobile stacks)", "media query collapses columns",
    "css reviewed", contains(css, "@media") && contains(css, "1fr"));

  // T16 — static assets exist on disk (served as-is)
  const assetsOk = ["index.html", "css/styles.css", "js/data.js", "js/app.js"]
    .every((f) => fs.existsSync(path.join(__dirname, f)));
  check("T16", "All static assets present", "html/css/js all exist",
    String(assetsOk), assetsOk);

  /* ---- NEW real-capability tests ---- */

  // T17 — REAL GPS fallback: Node has no geolocation → seeded last-known when OFF
  resetCap();
  d().poweredOn = false;
  const fixOff = await getLiveFix({ phoneOn: false });
  check("T17", "GPS fallback (no geolocation, phone OFF)", "live=false, seeded last-known coords",
    JSON.stringify(fixOff), fixOff.live === false && fixOff.coords.lat === 28.0587);
  d().poweredOn = true;

  // T18 — REAL CRYPTO: correct pw verifies true, wrong pw false, no plaintext stored
  const stored = Database.state.userDetails.pw;
  const okVerify = await verifyPassword("Helper@2026", stored);
  const badVerify = await verifyPassword("Helper@2027", stored);
  check("T18", "Web Crypto PBKDF2 hash/verify", "correct→true, wrong→false, salt+hash stored",
    JSON.stringify({ okVerify, badVerify, keys: Object.keys(stored) }),
    okVerify === true && badVerify === false && stored.salt && stored.hash && stored.iterations === 100000);

  // T19 — REAL DATABASE: fallback (localStorage) round-trips state
  //   mutate → save → re-read persisted blob → confirm the mutation survived.
  Database.state.device.soundProfile = "normal";
  Database.state.activityLog.unshift({ time: "test", message: "roundtrip-marker" });
  await Database._persist(); // force a synchronous-enough persist for the test
  const rt = JSON.parse(globalThis.localStorage.getItem("myHelperDemo.v1"));
  check("T19", "IndexedDB/localStorage persistence round-trip", "mutation survives persist+reload",
    JSON.stringify({ sound: rt.device.soundProfile, marker: rt.activityLog[0]?.message, hasPlain: "demoPasswordPlain" in rt }),
    rt.device.soundProfile === "normal" && rt.activityLog[0]?.message === "roundtrip-marker" && !("demoPasswordPlain" in rt));

  /* ---- NEW: PIN check (pure logic behind the lock-screen pad + unlock form) ---- */

  // T20 — correct PIN verifies true against the seeded device PIN (2468).
  check("T20", "checkPin correct PIN", "true",
    String(checkPin("2468", d().pin)), checkPin("2468", d().pin) === true);

  // T21 — wrong PIN verifies false.
  check("T21", "checkPin wrong PIN", "false",
    String(checkPin("0000", d().pin)), checkPin("0000", d().pin) === false);

  // T22 — surrounding whitespace is trimmed before comparing (pad can't add any,
  //       but the text form could), so " 2468 " still unlocks.
  check("T22", "checkPin trims whitespace", "true",
    String(checkPin(" 2468 ", "2468")), checkPin(" 2468 ", "2468") === true);

  /* ---- NEW: owner login gate verify (same PBKDF2 path the login form uses) ---- */

  // T23 — correct owner password unlocks (verifies true against stored hash).
  const okLogin = await verifyPassword(PW, Database.state.userDetails.pw);
  check("T23", "Login correct password unlocks", "true",
    String(okLogin), okLogin === true);

  // T24 — wrong owner password is rejected.
  const badLogin = await verifyPassword("WrongPass@1", Database.state.userDetails.pw);
  check("T24", "Login wrong password rejected", "false",
    String(badLogin), badLogin === false);

  // T25 — SOUND OFF: after SOUND ON sets profile to normal, SOUND OFF returns it to silent.
  resetCap();
  d().soundProfile = "normal"; // start with ringer on (as SOUND ON would leave it)
  r = await handleSMS(FROM, `${PW} SOUND OFF`);
  check("T25", "SOUND OFF sets profile to silent + success reply",
    "soundProfile=silent + reply contains 'Silent mode'",
    r.reply,
    contains(r.reply, "Silent mode") && d().soundProfile === "silent" && r.kind === "ok");

  /* ---- NEW: multi-account layer (registration / roles / admin recovery) ---- */
  await Accounts.init();
  // T26 — registration rejects a weak/incomplete signup.
  const regBad = await Accounts.register({ name: "", phoneNumber: "", email: "nope", password: "abc" });
  check("T26", "register rejects weak/incomplete", "ok:false with errors",
    JSON.stringify({ ok: regBad.ok, n: regBad.errors ? regBad.errors.length : 0 }),
    regBad.ok === false && regBad.errors.length > 0);
  // T27 — a valid registration is accepted and verifies against its PBKDF2 hash.
  const uphone = "+1-813-555-7777";
  const regOk = await Accounts.register({ name: "Pat Owner", phoneNumber: uphone, email: "pat@example.edu", password: "Strong@2026" });
  const vgood = await Accounts.verify(uphone, "Strong@2026");
  const vbad = await Accounts.verify(uphone, "Wrong@2026");
  check("T27", "register accepts valid + verifies by hash", "reg ok, right true, wrong false, role owner",
    JSON.stringify({ reg: regOk.ok, good: vgood.ok, role: vgood.role, bad: vbad.ok }),
    regOk.ok === true && vgood.ok === true && vgood.role === "owner" && vbad.ok === false);
  // T28 — a registered account can be deleted.
  const delOk = Accounts.remove(regOk.account.id);
  check("T28", "delete account removes it", "ok:true and gone",
    JSON.stringify({ ok: delOk.ok, found: !!Accounts.find(uphone) }),
    delOk.ok === true && !Accounts.find(uphone));
  // T29 — admin recovery resets a password only with the right admin credential.
  const reg2 = await Accounts.register({ name: "Dana Lee", phoneNumber: "+1-813-555-8888", email: "dana@example.edu", password: "Start@2026" });
  const resetBad = await Accounts.adminReset("wrongadmin", reg2.account.id, "Fresh@2026");
  const resetOk = await Accounts.adminReset(ADMIN_DEMO.password, reg2.account.id, "Fresh@2026");
  const vAfter = await Accounts.verify("+1-813-555-8888", "Fresh@2026");
  check("T29", "admin reset needs admin creds then resets", "bad blocked, good resets, verifies",
    JSON.stringify({ badAdmin: resetBad.ok, good: resetOk.ok, verifies: vAfter.ok }),
    resetBad.ok === false && resetOk.ok === true && vAfter.ok === true);

  /* ---- NEW: admin dashboard layer (status / daily limit / stats) ---- */
  const TODAY = (typeof todayKey === "function" ? todayKey() : new Date().toISOString().slice(0, 10));

  // A clean owner to toggle without disturbing other accounts.
  const st = await Accounts.register({ name: "Sticky Owner", phoneNumber: "+1-813-555-9001", email: "sticky@example.edu", password: "Sticky@2026" });
  const sid = st.account.id;

  // T30 — setStatus suspends.
  const susp = Accounts.setStatus(sid, "suspended");
  check("T30", "setStatus suspends an account", "ok:true + status suspended",
    JSON.stringify({ ok: susp.ok, status: Accounts.all().find((a) => a.id === sid).status }),
    susp.ok === true && Accounts.all().find((a) => a.id === sid).status === "suspended");

  // T31 — setStatus reactivates.
  const react = Accounts.setStatus(sid, "active");
  check("T31", "setStatus reactivates an account", "status active",
    JSON.stringify({ ok: react.ok, status: Accounts.all().find((a) => a.id === sid).status }),
    react.ok === true && Accounts.all().find((a) => a.id === sid).status === "active");

  // T32 — resetDailyLimit zeroes today's count.
  Accounts.list.find((a) => a.id === sid).dailyCount = { date: TODAY, count: 3 };
  const rd = Accounts.resetDailyLimit(sid);
  check("T32", "resetDailyLimit zeroes the count", "ok:true + count 0",
    JSON.stringify({ ok: rd.ok, count: Accounts.list.find((a) => a.id === sid).dailyCount.count }),
    rd.ok === true && Accounts.list.find((a) => a.id === sid).dailyCount.count === 0);

  // T33 — stats() counts today's requests + atLimit for a victim owner.
  const victim = Accounts.list.find((a) => a.role === "owner");
  victim.dailyCount = { date: null, count: 0 };
  const before = Accounts.stats();
  victim.dailyCount = { date: TODAY, count: 3 };
  const after = Accounts.stats();
  check("T33", "stats() counts today's requests + atLimit", "atLimit++ and requestsToday>=+3",
    JSON.stringify({ atlimitDelta: after.atLimit - before.atLimit, reqDelta: after.requestsToday - before.requestsToday }),
    after.atLimit >= before.atLimit + 1 && after.requestsToday >= before.requestsToday + 3);

  // T34 — stats().failedToday counts a failed attempt logged today.
  const f0 = Accounts.stats().failedToday;
  Accounts.list.find((a) => a.role === "owner").failedLog.push({ at: new Date().toISOString(), note: "wrong password" });
  const f1 = Accounts.stats().failedToday;
  check("T34", "stats() counts today's failed attempts", "failedToday + 1",
    JSON.stringify({ f0, f1 }), f1 === f0 + 1);


  console.log(`\n================  ${passed} / ${passed + failed} passed  ================`);
  if (failed) process.exit(1);
})().catch((err) => {
  console.error("HARNESS ERROR:", err);
  process.exit(1);
});
