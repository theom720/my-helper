/* app.js — "My Helper" demo logic.
 *
 * THREE capabilities here are genuinely real browser-native features, not
 * simulations:
 *   1. GPS     — LOCATE uses navigator.geolocation.getCurrentPosition for a
 *                real live fix, and falls back to the seeded last-known coords
 *                when permission is denied / unavailable / the phone is "off".
 *   2. CRYPTO  — the owner password is stored as a PBKDF2 salted hash via the
 *                Web Crypto API (crypto.subtle). We never store plaintext.
 *   3. DATABASE— persistence is IndexedDB (one object store holds the whole
 *                state), with a localStorage fallback when IndexedDB is absent.
 *
 * Still simulated (no server/carrier exists for a static page): the SMS
 * transport itself, and any MySQL/cross-device sync.
 *
 * The UML class model (User, Device, Validate, Database) is mirrored below as
 * plain objects so a student can point at the code and name the diagram box.
 *
 * ARCHITECTURE NOTE — async made simple:
 *   IndexedDB and crypto.subtle are async, but most of the app reads state
 *   synchronously. So Database.init() loads the WHOLE state into an in-memory
 *   Database.state ONCE at boot (and seeds the password hash). After that,
 *   every read is a plain sync read of Database.state, and save() just fires a
 *   write at IndexedDB without anyone awaiting it. Only two things stay async:
 *   boot (await Database.init()) and password verify/hash (await).
 *
 * ponytail: one flat module, no framework, no build. State is a single object.
 */

"use strict";

const STORE_KEY = "myHelperDemo.v1"; // localStorage key AND IndexedDB record key
const DB_NAME = "myHelperDemo";
const DB_STORE = "state";
const PBKDF2_ITERATIONS = 100000; // reasonable work factor; higher = slower to brute-force

/* ---------- crypto source (browser window.crypto, or Node webcrypto) ---------- */
// Feature-detect so the SAME code runs in the browser and in the Node harness.
const cryptoObj =
  (typeof globalThis !== "undefined" && globalThis.crypto && globalThis.crypto.subtle)
    ? globalThis.crypto
    : (typeof require !== "undefined" ? require("crypto").webcrypto : null);

/* ---------- small base64 <-> bytes helpers (so hashes survive JSON) ---------- */
function bytesToB64(bytes) {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  // btoa exists in browsers; Node 16+ has it globally too.
  return (typeof btoa !== "undefined")
    ? btoa(bin)
    : Buffer.from(bytes).toString("base64");
}
function b64ToBytes(b64) {
  if (typeof atob !== "undefined") {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(b64, "base64"));
}

/* ---------- REAL CRYPTO: PBKDF2 salted-hash of a password ----------
 * Returns { salt, hash, iterations } with salt/hash as base64 strings so the
 * whole thing serialises cleanly into JSON / IndexedDB. */
async function hashPassword(plain, saltBytes) {
  if (!cryptoObj || !cryptoObj.subtle) {
    throw new Error("Web Crypto (crypto.subtle) is unavailable.");
  }
  // Random 16-byte salt unless we're re-hashing against a stored salt (verify).
  const salt = saltBytes || cryptoObj.getRandomValues(new Uint8Array(16));
  const keyMaterial = await cryptoObj.subtle.importKey(
    "raw",
    new TextEncoder().encode(plain),
    { name: "PBKDF2" },
    false,
    ["deriveBits"]
  );
  const bits = await cryptoObj.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: PBKDF2_ITERATIONS, hash: "SHA-256" },
    keyMaterial,
    256 // 32-byte derived hash
  );
  return {
    salt: bytesToB64(salt),
    hash: bytesToB64(new Uint8Array(bits)),
    iterations: PBKDF2_ITERATIONS,
  };
}

// Verify a candidate password against a stored { salt, hash, iterations }.
async function verifyPassword(plain, stored) {
  if (!stored || !stored.salt || !stored.hash) return false;
  const recomputed = await hashPassword(plain, b64ToBytes(stored.salt));
  // Constant-ish time compare is overkill for a demo, but cheap and honest.
  return recomputed.hash === stored.hash;
}

/* ---------- REAL DATABASE: IndexedDB with a localStorage fallback ----------
 * The method surface (init/save/reset + Database.state) stays stable so the
 * rest of the app never has to know which backend is live. */

const hasIndexedDB = typeof indexedDB !== "undefined";
const hasLocalStorage = (() => {
  try { return typeof localStorage !== "undefined"; } catch { return false; }
})();

// Open (and upgrade) the IndexedDB database, resolving to the db handle.
function openIDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function idbGet(db, key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DB_STORE, "readonly");
    const req = tx.objectStore(DB_STORE).get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function idbPut(db, key, value) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DB_STORE, "readwrite");
    tx.objectStore(DB_STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

const Database = {
  state: null,
  _db: null, // cached IndexedDB handle when that backend is used

  // Load the whole state ONCE, seed the password hash, persist back the cleaned
  // state (so plaintext never lingers). Everything after boot is sync.
  async init() {
    let loaded = null;

    if (hasIndexedDB) {
      try {
        this._db = await openIDB();
        loaded = await idbGet(this._db, STORE_KEY);
      } catch {
        this._db = null; // fall through to localStorage / seed
      }
    }
    if (!loaded && hasLocalStorage) {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) loaded = JSON.parse(raw);
    }

    // First run (nothing stored): deep-clone the SEED and seed the pw hash.
    if (!loaded) {
      this.state = JSON.parse(JSON.stringify(SEED));
      await this._seedPassword();
      await this._persist(); // write the cleaned (hashed, no-plaintext) state
    } else {
      this.state = loaded;
      // Defensive: if a stored state somehow lacks a hash, seed it now.
      if (!this.state.userDetails.pw && this.state.demoPasswordPlain) {
        await this._seedPassword();
        await this._persist();
      }
    }
    return this.state;
  },

  // Hash SEED.demoPasswordPlain into userDetails.pw, then DELETE the plaintext
  // so it can never be persisted. (CONTRACT: saved DB has no plaintext pw.)
  async _seedPassword() {
    const s = this.state;
    if (s.demoPasswordPlain) {
      s.userDetails.pw = await hashPassword(s.demoPasswordPlain);
      delete s.demoPasswordPlain;
    }
  },

  // Internal: await an actual persist (used at boot). Picks the live backend.
  async _persist() {
    const snapshot = JSON.parse(JSON.stringify(this.state));
    delete snapshot.demoPasswordPlain; // belt-and-suspenders: never store plaintext
    if (this._db) {
      try { await idbPut(this._db, STORE_KEY, snapshot); return; } catch { /* fall back */ }
    }
    if (hasLocalStorage) localStorage.setItem(STORE_KEY, JSON.stringify(snapshot));
  },

  // Public save(): fire-and-forget. Callers do NOT await this (keeps them sync).
  save() {
    // Don't let a storage rejection crash the UI flow.
    this._persist().catch(() => {});
  },

  // Restore factory seed (re-hashes the demo password fresh).
  async reset() {
    this.state = JSON.parse(JSON.stringify(SEED));
    await this._seedPassword();
    await this._persist();
    return this.state;
  },
};

/* ---------- helpers ---------- */
const now = () => new Date();
const stamp = (d = now()) =>
  d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
const clockTime = (d = now()) =>
  d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
const todayKey = (d = now()) => d.toISOString().slice(0, 10); // YYYY-MM-DD

/* ---------- Validate (mirrors the Validate class) ---------- */
const Validate = {
  // Strong password: upper + lower + number + special, min 8.
  validatePassword(pw) {
    return (
      typeof pw === "string" &&
      pw.length >= 8 &&
      /[A-Z]/.test(pw) &&
      /[a-z]/.test(pw) &&
      /[0-9]/.test(pw) &&
      /[^A-Za-z0-9]/.test(pw)
    );
  },
  // Registration needs a name, a phone number, and a strong password.
  validateRegistration({ name, phoneNumber, password }) {
    const errors = [];
    if (!name || !name.trim()) errors.push("Owner name is required.");
    if (!phoneNumber || !phoneNumber.trim())
      errors.push("Owner phone number is required.");
    if (!this.validatePassword(password))
      errors.push(
        "Password must be 8+ chars with upper, lower, number, and special character."
      );
    return errors;
  },
  // A command "requirement" is valid only if the password matches EXACTLY.
  // Now ASYNC: it hashes the supplied password and compares against the stored
  // salted hash (real crypto), instead of a plaintext ===.
  async validateRequirement(suppliedPassword) {
    return verifyPassword(suppliedPassword, Database.state.userDetails.pw);
  },
};

/* ---------- logging ---------- */
function logActivity(message) {
  Database.state.activityLog.unshift({ time: stamp(), message });
  Database.save();
}
function logFailure(reason, rawText) {
  Database.state.failedLog.unshift({ time: stamp(), reason, rawText });
  Database.save();
}
// Record one chat-thread entry. dir = "in" (inbound command) or "out" (reply).
function logMessage(fromNumber, rawText, dir) {
  Database.state.messagesList.unshift({
    time: stamp(),
    from: fromNumber,
    text: rawText,
    dir: dir || "in",
  });
  Database.save();
}

/* ---------- SMS daily cap (max 3 valid commands/day) ---------- */
function capReached() {
  const c = Database.state.smsCount;
  if (c.date !== todayKey()) return false; // new day, counter stale
  return c.count >= 3;
}
function bumpCap() {
  const c = Database.state.smsCount;
  if (c.date !== todayKey()) {
    c.date = todayKey();
    c.count = 0;
  }
  c.count += 1;
  Database.save();
}
function resetCap() {
  Database.state.smsCount = { date: null, count: 0 };
  Database.save();
}

/* ---------- REAL GPS: get a live fix, else fall back to seeded coords ----------
 * Resolves to { coords:{lat,lon,accuracy}, live:boolean, label, source }.
 *   live=true  → real navigator.geolocation fix.
 *   live=false → seeded last-known coords (permission denied / off / no API).
 * Never rejects: a lost-phone console must always answer with *something*. */
function getLiveFix({ phoneOn }) {
  const d = Database.state.device;
  const seededLast = {
    coords: d.lastKnownCoords,
    live: false,
    source: "seeded-last-known",
    label: d.lastKnownLocation,
  };

  // Phone powered off → we can't get a live fix; answer last-known immediately.
  if (!phoneOn) return Promise.resolve(seededLast);

  // No geolocation API (Node harness, or an old browser) → seeded fallback,
  // but label it as the seeded "live" position so the on-phone state still
  // reflects where the device last reported itself.
  if (typeof navigator === "undefined" || !navigator.geolocation) {
    return Promise.resolve({
      coords: d.liveCoords,
      live: false,
      source: "seeded-live",
      label: d.liveLocation,
    });
  }

  // Real browser path: ask for a genuine live fix.
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          coords: {
            lat: pos.coords.latitude,
            lon: pos.coords.longitude,
            accuracy: Math.round(pos.coords.accuracy),
          },
          live: true,
          source: "live-gps",
          label: "Your current device location (real GPS fix)",
        });
      },
      // PERMISSION_DENIED / POSITION_UNAVAILABLE / TIMEOUT all land here.
      () => resolve(seededLast),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }
    );
  });
}

/* ---------- Device operations (mirror the Device class) ---------- */
const Device = {
  // LOCATE is now async because a real GPS fix is async.
  async accessLocation() {
    const d = Database.state.device;
    const fix = await getLiveFix({ phoneOn: d.poweredOn });
    // Persist the coordinates we resolved so the map panel can read them.
    d.resolvedCoords = fix.coords;
    d.resolvedLive = fix.live;
    Database.save();

    const coordStr = `${fix.coords.lat.toFixed(5)}, ${fix.coords.lon.toFixed(5)} (±${fix.coords.accuracy}m)`;
    if (fix.live) {
      return { ok: true, text: `Real live fix — ${fix.label} · ${coordStr}`, fix };
    }
    if (!d.poweredOn) {
      return {
        ok: true,
        text: `Phone is powered OFF. Seeded last-known location: ${fix.label} · ${coordStr}`,
        fix,
      };
    }
    return {
      ok: true,
      text: `Seeded last-known location (real GPS unavailable): ${fix.label} · ${coordStr}`,
      fix,
    };
  },
  modifySoundProfile() {
    const d = Database.state.device;
    if (!d.poweredOn) {
      return { ok: false, text: "Could not turn sound on — the phone is powered OFF." };
    }
    d.soundProfile = "normal";
    Database.save();
    return { ok: true, text: "Sound turned ON — ringer set to normal." };
  },
  silencePhone() {
    // SOUND OFF: set silent and stop any active ringtone. Guard: phone must be on.
    const d = Database.state.device;
    if (!d.poweredOn) {
      return { ok: false, text: "Could not silence — the phone is powered OFF." };
    }
    d.soundProfile = "silent";
    Database.save();
    // stopRing() is defined in the browser UI block below; it's a no-op / undefined
    // in Node (the harness only tests Device state, not Web Audio). Guard it here
    // so this method works in both environments without errors.
    if (typeof stopRing === "function") stopRing();
    return { ok: true, text: "Silent mode on — ringer turned off." };
  },
  lockMobile() {
    const d = Database.state.device;
    if (!d.poweredOn) {
      return { ok: false, text: "Could not lock — the phone is powered OFF." };
    }
    d.locked = true;
    Database.save();
    return {
      ok: true,
      text: `Phone locked. It can be unlocked with the existing PIN (${d.pin}).`,
    };
  },
  fetchContactDetails(nameArg) {
    const d = Database.state.device;
    if (!nameArg) {
      return { ok: false, text: "No contact name given. Use: CONTACT <name>" };
    }
    const q = nameArg.trim().toLowerCase();
    const hits = d.contacts.filter((c) => c.name.toLowerCase() === q);
    if (hits.length === 0) {
      return { ok: true, text: `No contact named "${nameArg}" was found.`, empty: true };
    }
    if (hits.length > 1) {
      const list = hits.map((c) => `${c.name}: ${c.number}`).join("  |  ");
      return { ok: true, text: `Multiple matches — ${list}` };
    }
    return { ok: true, text: `${hits[0].name}: ${hits[0].number}` };
  },
};

/* ---------- command parser ----------
 * SMS format: "<password> <COMMAND> [arg]"
 * - password is the first whitespace-delimited token, matched EXACTLY
 * - command keyword is case-insensitive
 * - "SOUND ON" is two words; everything after the command is the arg
 */
function parseCommand(text) {
  const trimmed = (text || "").trim();
  if (!trimmed) return null;
  const firstSpace = trimmed.indexOf(" ");
  if (firstSpace === -1) return { password: trimmed, command: "", arg: "" };
  const password = trimmed.slice(0, firstSpace);
  const rest = trimmed.slice(firstSpace + 1).trim();
  const upper = rest.toUpperCase();

  if (upper === "SOUND ON" || upper.startsWith("SOUND ON ")) {
    return { password, command: "SOUND ON", arg: rest.slice(8).trim() };
  }
  if (upper === "SOUND OFF" || upper.startsWith("SOUND OFF ")) {
    return { password, command: "SOUND OFF", arg: rest.slice(9).trim() };
  }
  const sp = rest.indexOf(" ");
  if (sp === -1) return { password, command: rest.toUpperCase(), arg: "" };
  return {
    password,
    command: rest.slice(0, sp).toUpperCase(),
    arg: rest.slice(sp + 1).trim(),
  };
}

/* ---------- PIN check (pure, exported so the harness can assert it) ----------
 * Both the on-screen keypad and the text unlock form route through this ONE
 * function, so the lock-screen and the console unlock path can never disagree.
 * Trims whitespace, then compares the entered PIN to the device PIN exactly. */
function checkPin(entered, actual) {
  return String(entered).trim() === String(actual).trim();
}

const GENERIC_DENY =
  "Request received. If the details are correct, the action will be carried out.";

/* Process one inbound SMS. ASYNC now (password verify + GPS are async).
 * Returns { reply, kind } where kind styles the UI. */
async function handleSMS(fromNumber, text) {
  logMessage(fromNumber, text, "in"); // every inbound SMS is stored, valid or not
  const parsed = parseCommand(text);

  // Rule #1: wrong/missing password => generic, non-committal reply +
  // ALWAYS log a timestamped failed attempt. Never confirm/deny validity.
  const authed = parsed ? await Validate.validateRequirement(parsed.password) : false;
  if (!authed) {
    logFailure("Password did not match (or was missing).", text);
    logMessage(fromNumber, GENERIC_DENY, "out");
    return { reply: GENERIC_DENY, kind: "warn" };
  }

  // Rule #2: daily cap of 3 valid commands.
  if (capReached()) {
    logFailure("Daily command cap reached (3/day).", text);
    const msg = "Daily limit reached — only 3 commands are allowed per day. Try again tomorrow.";
    logMessage(fromNumber, msg, "out");
    return { reply: msg, kind: "warn" };
  }

  let result;
  switch (parsed.command) {
    case "LOCATE":
      result = await Device.accessLocation();
      break;
    case "SOUND ON":
      result = Device.modifySoundProfile();
      break;
    case "SOUND OFF":
      result = Device.silencePhone();
      break;
    case "LOCK":
      result = Device.lockMobile();
      break;
    case "CONTACT":
      result = Device.fetchContactDetails(parsed.arg);
      break;
    default: {
      // Valid password but unknown command — still a real authenticated
      // request, so it counts and is logged, but nothing happened.
      bumpCap();
      logActivity(`Unknown command ignored: "${parsed.command}"`);
      const msg = `Password accepted, but "${parsed.command}" is not a known command. Try LOCATE, SOUND ON, SOUND OFF, LOCK, or CONTACT <name>.`;
      logMessage(fromNumber, msg, "out");
      return { reply: msg, kind: "warn" };
    }
  }

  bumpCap(); // authenticated command consumed one of the 3 daily slots
  logActivity(`${parsed.command}${parsed.arg ? " " + parsed.arg : ""} → ${result.text}`);
  logMessage(fromNumber, result.text, "out");
  return { reply: result.text, kind: result.ok ? "ok" : "warn" };
}

/* ======================================================================
 *  UI wiring  (browser only — guarded so Node can require this file)
 * ==================================================================== */

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );
}

/* ----- toast notifications ----- */
function toast(text, kind) {
  const host = $("#toasts");
  if (!host) return;
  const el = document.createElement("div");
  el.className = "toast " + (kind || "");
  el.textContent = text;
  host.appendChild(el);
  // Trigger the enter transition, then auto-dismiss.
  requestAnimationFrame(() => el.classList.add("show"));
  setTimeout(() => {
    el.classList.remove("show");
    setTimeout(() => el.remove(), 300);
  }, 4200);
}

/* ----- tabs ----- */
function initTabs() {
  $$(".tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      $$(".tab").forEach((b) => {
        b.classList.toggle("active", b === btn);
        b.setAttribute("aria-selected", b === btn ? "true" : "false");
      });
      const target = btn.dataset.tab;
      $$(".panel").forEach((p) => p.classList.toggle("active", p.id === target));
    });
  });
}

/* ----- target phone mockup ----- */
function renderDevice() {
  const d = Database.state.device;
  const screen = $("#dev-screen");

  // Status bar clock stays live-ish (re-rendered on every action).
  const clk = $("#dev-clock");
  if (clk) clk.textContent = clockTime();

  // Pick which screen state to show: off / locked / ringing / home.
  let mode = "home";
  if (!d.poweredOn) mode = "off";
  else if (d.locked) mode = "locked";
  else if (d.soundProfile === "normal") mode = "ringing";
  screen.dataset.mode = mode;

  // Readouts (mirrors of device state, for the "home" card).
  $("#dev-power").textContent = d.poweredOn ? "ON" : "OFF";
  $("#dev-power").className = "val " + (d.poweredOn ? "good" : "bad");
  $("#dev-lock").textContent = d.locked ? "LOCKED" : "UNLOCKED";
  $("#dev-lock").className = "val " + (d.locked ? "bad" : "good");
  $("#dev-sound").textContent = d.soundProfile === "normal" ? "NORMAL" : "SILENT";
  $("#dev-sound").className = "val " + (d.soundProfile === "normal" ? "good" : "");
  $("#dev-loc").textContent = d.poweredOn ? d.liveLocation : d.lastKnownLocation;

  // PIN-unlock control only matters while locked. BUG FIX: the old code used
  // "#unlock-row", which doesn't exist; the real element id is "unlock-form".
  $("#unlock-form").style.display = d.locked ? "flex" : "none";

  // --- Stateful quick-command chips ---
  // SOUND chip: show the OPPOSITE action from current state so the label is
  // always "what clicking Send will do".
  const soundChip = $("#chip-sound");
  if (soundChip) {
    if (d.soundProfile === "silent") {
      soundChip.textContent = "SOUND ON";
      soundChip.dataset.cmd  = "SOUND ON";
    } else {
      soundChip.textContent = "SOUND OFF";
      soundChip.dataset.cmd  = "SOUND OFF";
    }
  }

  // LOCK chip: when unlocked show LOCK (normal fill-command behavior).
  // When locked show UNLOCK with a tooltip; clicking it focuses the PIN pad
  // instead of filling a command (no remote-unlock command exists by design).
  const lockChip = $("#chip-lock");
  if (lockChip) {
    if (d.locked) {
      lockChip.textContent          = "UNLOCK";
      lockChip.dataset.cmd          = ""; // cleared so the click handler branches
      lockChip.dataset.pinFocus     = "true";
      lockChip.title                = "Unlock with the device PIN";
    } else {
      lockChip.textContent          = "LOCK";
      lockChip.dataset.cmd          = "LOCK";
      lockChip.dataset.pinFocus     = "";
      lockChip.title                = "";
    }
  }

  // Keep the real ringtone in sync with the rendered state (ring iff the
  // ringing screen is showing). No-op outside the browser / when audio blocked.
  if (typeof syncRing === "function") syncRing();
}

/* ----- map panel: "locating…" skeleton while GPS resolves ----- */
function showLocating() {
  const panel = $("#map-panel");
  if (!panel) return;
  panel.classList.add("show", "locating"); // .locating runs the radar sweep + skeleton
  const addr = $("#map-addr"); if (addr) addr.textContent = "Locating…";
  const coords = $("#map-coords"); if (coords) coords.textContent = "— , —";
}

/* ----- map panel (LOCATE result) ----- */
function renderMap(fix) {
  const panel = $("#map-panel");
  if (!panel) return;
  panel.classList.add("show");
  panel.classList.remove("locating"); // resolved → stop the skeleton/sweep
  panel.classList.toggle("live", !!fix.live);
  $("#map-coords").textContent =
    `${fix.coords.lat.toFixed(5)}, ${fix.coords.lon.toFixed(5)}`;
  $("#map-acc").textContent = `±${fix.coords.accuracy} m`;
  $("#map-addr").textContent = fix.label;
  $("#map-kind").textContent = fix.live ? "REAL LIVE FIX" : "SEEDED LAST-KNOWN";
  $("#map-kind").className = "map-kind " + (fix.live ? "live" : "seed");
}

/* ----- logs & SMS chat thread ----- */
function renderLogs() {
  const act = Database.state.activityLog;
  const fail = Database.state.failedLog;
  const msgs = Database.state.messagesList;

  $("#activity-log").innerHTML = act.length
    ? act.map((e) => `<li><time>${e.time}</time><span>${escapeHtml(e.message)}</span></li>`).join("")
    : `<li class="empty">No authenticated commands yet.</li>`;

  $("#failed-log").innerHTML = fail.length
    ? fail.map((e) => `<li><time>${e.time}</time><span>${escapeHtml(e.reason)}</span></li>`).join("")
    : `<li class="empty">No failed attempts logged.</li>`;

  // SMS as a real chat thread. messagesList is newest-first, so render reversed
  // for natural top-to-bottom reading; dir drives bubble side.
  const thread = $("#sms-thread");
  if (msgs.length) {
    thread.innerHTML = msgs
      .slice()
      .reverse()
      .map(
        (e) => `
      <div class="bubble ${e.dir === "out" ? "out" : "in"}">
        <div class="bubble-text">${escapeHtml(e.text)}</div>
        <div class="bubble-meta">${e.dir === "out" ? "device" : escapeHtml(e.from)} · ${e.time}</div>
      </div>`
      )
      .join("");
    thread.scrollTop = thread.scrollHeight;
  } else {
    thread.innerHTML = `<div class="thread-empty">No messages yet. Send a command from the console.</div>`;
  }

  const c = Database.state.smsCount;
  const used = c.date === todayKey() ? c.count : 0;
  $("#cap-status").textContent = `${used} / 3 commands used today`;
}

function refreshAll() {
  renderDevice();
  renderLogs();
}

/* ----- recovery console: send SMS ----- */
function initConsole() {
  $("#sms-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const from = $("#from-number").value.trim() || "+1-000-000-0000";
    const pw = $("#password").value;
    const cmd = $("#command").value.trim();
    if (!cmd) {
      toast("Type a command first, e.g. LOCATE or CONTACT Taylor.", "warn");
      return;
    }
    // This click is a real user gesture — the one chance to unlock the
    // AudioContext so a later SOUND ON can actually make noise (autoplay policy).
    ensureAudio();

    // The borrowed phone sends one SMS: "<password> <command>"
    const smsText = `${pw} ${cmd}`.trim();
    const sendBtn = $("#send-btn");
    sendBtn.disabled = true;            // brief guard while the async work runs
    sendBtn.classList.add("sending");   // shows a "Sending…" state via CSS
    const isLocate = cmd.toUpperCase().startsWith("LOCATE");
    // LOCATE can take up to 8s for a real GPS fix — show a locating skeleton.
    if (isLocate) showLocating();

    const { reply, kind } = await handleSMS(from, smsText);
    sendBtn.disabled = false;
    sendBtn.classList.remove("sending");

    // If this was a LOCATE, light up the map panel from the resolved coords.
    const dev = Database.state.device;
    if (isLocate && dev.resolvedCoords) {
      renderMap({
        coords: dev.resolvedCoords,
        live: dev.resolvedLive,
        label: dev.resolvedLive
          ? "Current device location (real GPS fix)"
          : (dev.poweredOn ? dev.liveLocation : dev.lastKnownLocation),
      });
    }

    toast(reply, kind);
    notify(reply);  // also surface as a real OS notification if the user opted in
    refreshAll();
  });

  // Quick-fill command buttons.
  // UNLOCK chip (chip-lock when device is locked) scrolls to and focuses the
  // on-device PIN pad instead of filling a command — there is intentionally no
  // remote-unlock command; unlocking is PIN-only.
  $$(".quick").forEach((b) =>
    b.addEventListener("click", () => {
      if (b.dataset.pinFocus === "true") {
        // Switch to Recovery console tab so the phone mockup is visible, then
        // scroll the PIN input into view and focus it.
        const consoleTab = document.querySelector('[data-tab="panel-console"]');
        if (consoleTab) consoleTab.click();
        const pinInput = $("#pin-input");
        if (pinInput) {
          pinInput.scrollIntoView({ behavior: "smooth", block: "center" });
          pinInput.focus();
        }
        return; // do NOT fill the command box
      }
      if (b.dataset.cmd) {
        $("#command").value = b.dataset.cmd;
        $("#command").focus();
      }
    })
  );

  // PIN unlock on the target phone mockup. Both the on-screen pad and this form
  // submit land here, so they share one verify (checkPin).
  $("#unlock-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const entered = $("#pin-input").value;
    const d = Database.state.device;
    if (checkPin(entered, d.pin)) {
      d.locked = false;
      stopRing(); // unlocking silences any active ring
      Database.save();
      logActivity("Device unlocked on-device with correct PIN.");
      toast("Phone unlocked with the correct PIN.", "ok");
    } else {
      // Wrong PIN: shake the pad, buzz if supported, and clear the entry.
      buzz([40, 30, 40]);
      const pad = $("#pin-pad");
      if (pad) { pad.classList.remove("shake"); void pad.offsetWidth; pad.classList.add("shake"); }
      toast("Wrong PIN — phone stays locked.", "warn");
    }
    $("#pin-input").value = "";
    refreshAll();
  });

  // Build the on-screen PIN pad once.
  initPinPad();

  // Power toggle (demo control to exercise powered-off paths)
  $("#power-toggle").addEventListener("click", () => {
    const d = Database.state.device;
    d.poweredOn = !d.poweredOn;
    Database.save();
    refreshAll();
  });
}

/* ----- password-strength scoring (for the animated bar) ----- */
function pwStrength(pw) {
  if (!pw) return 0;
  let score = 0;
  if (pw.length >= 8) score++;
  if (/[A-Z]/.test(pw)) score++;
  if (/[a-z]/.test(pw)) score++;
  if (/[0-9]/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;
  return score; // 0..5
}

/* ----- SETUP form (first-run config) ----- */
function initSetup() {
  const p = Database.state.permissions;
  $("#perm-location").checked = p.location;
  $("#perm-ringer").checked = p.ringer;
  $("#perm-lock").checked = p.lock;
  $("#perm-contacts").checked = p.contacts;

  const pwInput = $("#setup-password");
  const hint = $("#pw-hint");
  const bar = $("#pw-bar");
  // Live strong-password validation + animated strength bar.
  pwInput.addEventListener("input", () => {
    const score = pwStrength(pwInput.value);
    bar.dataset.score = String(score);
    if (!pwInput.value) {
      hint.textContent = "";
      hint.className = "hint";
      return;
    }
    if (Validate.validatePassword(pwInput.value)) {
      hint.textContent = "Strong password ✓";
      hint.className = "hint ok";
    } else {
      hint.textContent =
        "Needs 8+ chars with upper, lower, number, and special character.";
      hint.className = "hint bad";
    }
  });

  $("#setup-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const payload = {
      name: $("#setup-name").value,
      phoneNumber: $("#setup-phone").value,
      password: $("#setup-password").value,
    };
    const errors = Validate.validateRegistration(payload);
    const errBox = $("#setup-errors");
    if (errors.length) {
      errBox.innerHTML = errors.map((x) => `<li>${escapeHtml(x)}</li>`).join("");
      errBox.className = "errors show";
      return;
    }
    errBox.className = "errors";
    errBox.innerHTML = "";

    // User.register — commit to the Database. The password is HASHED with real
    // crypto before storage; the plaintext never touches Database.state.
    const s = Database.state;
    s.userDetails.name = payload.name.trim();
    s.userDetails.phoneNumber = payload.phoneNumber.trim();
    s.userDetails.pw = await hashPassword(payload.password); // { salt, hash, iterations }
    s.permissions = {
      location: $("#perm-location").checked,
      ringer: $("#perm-ringer").checked,
      lock: $("#perm-lock").checked,
      contacts: $("#perm-contacts").checked,
    };
    s.features = {
      locate: $("#feat-locate").checked,
      sound: $("#feat-sound").checked,
      lock: $("#feat-lock").checked,
      contact: $("#feat-contact").checked,
    };
    Database.save();
    logActivity("SETUP completed — owner registered and password hashed (PBKDF2).");

    $("#setup-done").className = "reply show ok";
    $("#setup-done").textContent =
      `Setup complete for ${s.userDetails.name}. Password stored as a salted hash. Send a test command from the Recovery console tab.`;
    refreshAll();
  });
}

/* ----- demo reset ----- */
function initReset() {
  $("#reset-demo").addEventListener("click", async () => {
    await Database.reset();
    initSetup(); // re-sync setup toggles to seed values
    const mp = $("#map-panel"); if (mp) mp.classList.remove("show");
    refreshAll();
    toast("Demo reset to default seed data.", "ok");
  });
  $("#reset-cap").addEventListener("click", () => {
    resetCap();
    refreshAll();
    toast("Daily command count reset to 0.", "ok");
  });
}

/* ----- owner login gate: one verify path (Validate.validateRequirement → PBKDF2) ----- */
function initLogin() {
  const gate = $("#login-gate");
  const form = $("#login-form");
  const pw = $("#login-password");
  const demo = $("#login-demo");
  const err = $("#login-error");
  const lock = $("#lock-btn");
  if (!gate || !form) return;
  const showGate = () => { gate.hidden = false; err.classList.remove("show"); pw.focus(); };
  const hideGate = () => { gate.hidden = true; };
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const ok = await Validate.validateRequirement(pw.value); // case-sensitive PBKDF2 verify
    if (ok) { err.classList.remove("show"); hideGate(); }
    else { err.textContent = "Incorrect password — try again."; err.classList.add("show"); }
  });
  demo.addEventListener("click", () => { pw.value = "Helper@2026"; form.requestSubmit(); });
  lock.addEventListener("click", showGate);
  showGate(); // start locked
}

/* ======================================================================
 *  Real browser-native feedback: PIN pad, ringtone (Web Audio), vibration,
 *  notifications, install prompt, offline indicator, live clock, radar sweep.
 *  All of these are feature-detected and fail silently where unsupported, so
 *  they never break the core flow (and never run in the Node harness, which
 *  only ever calls the pure logic above).
 * ==================================================================== */

/* ----- functional on-screen PIN pad ----- */
function initPinPad() {
  const pad = $("#pin-pad");
  const input = $("#pin-input");
  if (!pad || !input) return;
  // Keys: digits 1-9, then Clear / 0 / Back.
  const keys = ["1","2","3","4","5","6","7","8","9","clear","0","back"];
  pad.innerHTML = keys
    .map((k) => {
      const label = k === "clear" ? "C" : k === "back" ? "⌫" : k;
      const cls = k === "clear" || k === "back" ? "pin-key alt" : "pin-key";
      return `<button type="button" class="${cls}" data-key="${k}" aria-label="${k === "clear" ? "Clear" : k === "back" ? "Backspace" : k}">${label}</button>`;
    })
    .join("");

  pad.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-key]");
    if (!btn) return;
    const k = btn.dataset.key;
    if (k === "clear") input.value = "";
    else if (k === "back") input.value = input.value.slice(0, -1);
    else if (input.value.length < 8) input.value += k;

    // Auto-submit the moment a full 4-digit PIN is entered (same verify path).
    if (input.value.length === 4) {
      $("#unlock-form").requestSubmit();
    }
  });
}

/* ----- vibration (real, where supported) ----- */
function buzz(pattern) {
  if (typeof navigator !== "undefined" && "vibrate" in navigator) {
    navigator.vibrate(pattern);
  }
}

/* ----- REAL ringtone via the Web Audio API ----- */
// One shared AudioContext (created lazily from a user gesture to satisfy the
// browser autoplay policy), plus the timer that schedules the repeating ring.
let audioCtx = null;
let ringTimer = null;

// Create or resume the AudioContext. MUST be called from a click/tap handler
// the first time, or the browser blocks it. Returns the context, or null.
function ensureAudio() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!audioCtx) audioCtx = new AC();
    if (audioCtx.state === "suspended") audioCtx.resume();
    return audioCtx;
  } catch {
    return null; // no Web Audio → fail silently, phone just won't make noise
  }
}

// Play one short two-tone "ring" (two beeps with a gain envelope so they don't click).
function playRingOnce() {
  const ctx = audioCtx;
  if (!ctx) return;
  const tones = [880, 660]; // two pitches = a classic two-tone ring
  tones.forEach((freq, i) => {
    const start = ctx.currentTime + i * 0.22;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    // Envelope: ramp up fast, fade out — avoids an audible click.
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.25, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.2);
    osc.connect(gain).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.2);
  });
}

// Start the repeating ring loop (no-op if already ringing or no audio).
function startRing() {
  if (ringTimer) return;
  if (!ensureAudio()) return;
  playRingOnce();
  buzz([200, 100, 200]); // a short real buzz as the ring starts
  ringTimer = setInterval(playRingOnce, 1400); // repeat the two-tone ring
}

// Stop the ring loop. Safe to call anytime.
function stopRing() {
  if (ringTimer) { clearInterval(ringTimer); ringTimer = null; }
}

// Sync the ringtone to device state: ring only when powered on, unlocked, and
// the sound profile is "normal" (the same condition that shows the ringing screen).
function syncRing() {
  const d = Database.state.device;
  const shouldRing = d.poweredOn && !d.locked && d.soundProfile === "normal";
  if (shouldRing) startRing(); else stopRing();
}

/* ----- real OS notifications (opt-in only) ----- */
function initNotifications() {
  const btn = $("#notify-btn");
  if (!btn) return;
  // Hide the control entirely if the browser has no Notification API.
  if (typeof Notification === "undefined") { btn.hidden = true; return; }
  // If already granted, there's nothing to ask — hide the button.
  if (Notification.permission === "granted") btn.hidden = true;

  btn.addEventListener("click", async () => {
    try {
      const result = await Notification.requestPermission();
      if (result === "granted") {
        btn.hidden = true;
        toast("OS notifications enabled for command replies.", "ok");
      } else {
        toast("Notifications not enabled — replies still show in-app.", "warn");
      }
    } catch {
      toast("Notifications are not available in this browser.", "warn");
    }
  });
}

// Surface a command reply as a real OS notification, but only if the user
// already granted permission. Falls back to nothing (the toast still shows).
function notify(text) {
  if (typeof Notification === "undefined") return;
  if (Notification.permission !== "granted") return;
  try { new Notification("My Helper", { body: text }); } catch { /* ignore */ }
}

/* ----- PWA install prompt ----- */
function initInstall() {
  const btn = $("#install-btn");
  if (!btn) return;
  let deferredPrompt = null;

  // The browser fires this when the app is installable; we stash it and show
  // our own button instead of the default mini-infobar.
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e;
    // Don't show it if the app is already running as an installed PWA.
    const installed = window.matchMedia("(display-mode: standalone)").matches;
    if (!installed) btn.hidden = false;
  });

  btn.addEventListener("click", async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();          // show the real OS install dialog
    await deferredPrompt.userChoice;  // wait for the user's choice
    deferredPrompt = null;
    btn.hidden = true;                // a prompt can only be used once
  });

  // If it installs successfully, make sure the button is gone.
  window.addEventListener("appinstalled", () => { btn.hidden = true; });
}

/* ----- "Works offline" indicator ----- */
function initOfflineStatus() {
  const wrap = $("#offline-status");
  const text = $("#offline-text");
  if (!wrap || !text) return;

  // Reflect ready/online state: green + "Works offline" once the SW controls
  // the page; "Offline" when the network is down; "Online" before the SW is ready.
  const paint = () => {
    const swReady =
      typeof navigator !== "undefined" &&
      navigator.serviceWorker &&
      navigator.serviceWorker.controller;
    if (swReady) {
      wrap.classList.add("ready");
      text.textContent = navigator.onLine ? "Works offline" : "Offline — cached";
    } else {
      wrap.classList.remove("ready");
      text.textContent = navigator.onLine ? "Online" : "Offline";
    }
  };
  paint();
  window.addEventListener("online", paint);
  window.addEventListener("offline", paint);
  if (navigator.serviceWorker) {
    navigator.serviceWorker.ready.then(paint).catch(() => {});
    navigator.serviceWorker.addEventListener("controllerchange", paint);
  }
}

/* ----- live status-bar clock (ticks every second) ----- */
function initLiveClock() {
  const tick = () => { const c = $("#dev-clock"); if (c) c.textContent = clockTime(); };
  tick();
  setInterval(tick, 1000);
}

/* ----- register the service worker (relative URL → scopes to /my-helper/) ----- */
function initServiceWorker() {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  // Fire-and-forget; a failure here must never block the app.
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

/* ----- pause the ring when the tab is hidden (and resume on return) ----- */
function initVisibilityPause() {
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopRing();
    else syncRing();
  });
}

/* ----- boot: MUST await Database.init() before first render ----- */
if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", async () => {
    await Database.init(); // loads state + seeds pw hash + drops plaintext
    initTabs();
    initConsole();
    initSetup();
    initReset();
    initLogin();           // owner login gate (after Database.init seeds the pw hash)
    // New browser-native polish (each feature-detects and fails silently):
    initServiceWorker();   // offline caching + installability
    initInstall();         // "Install app" button
    initOfflineStatus();   // "Works offline" indicator
    initNotifications();   // opt-in OS notifications
    initLiveClock();       // real ticking status-bar clock
    initVisibilityPause(); // stop the ring when the tab is hidden
    refreshAll();
  });
}

/* ---------- Node test-harness export (ignored in the browser) ----------
 * Guard on module.exports so this stays a plain global script in the browser
 * (all functions above remain browser globals via normal script execution). */
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    Database, Validate, Device, handleSMS, parseCommand,
    hashPassword, verifyPassword, getLiveFix, checkPin,
    capReached, bumpCap, resetCap, GENERIC_DENY,
  };
}
