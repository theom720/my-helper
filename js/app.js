/* app.js — "My Helper" demo logic.
 *
 * Simulated only. No real SMS, GPS, MySQL, or authentication.
 * All state lives in localStorage under one key. The UML class model
 * (User, Device, Validate, Database) is mirrored below as plain objects
 * so a student can point at the code and name the diagram box.
 *
 * ponytail: one flat module, no framework, no build. State is a single
 * object persisted as JSON — the "Database" is localStorage.
 */

"use strict";

const STORE_KEY = "myHelperDemo.v1";

/* ---------- Database (simulated via localStorage) ---------- */
const Database = {
  state: null,
  load() {
    const raw = localStorage.getItem(STORE_KEY);
    // deep-clone SEED so a reset is always clean
    this.state = raw ? JSON.parse(raw) : JSON.parse(JSON.stringify(SEED));
    return this.state;
  },
  save() {
    localStorage.setItem(STORE_KEY, JSON.stringify(this.state));
  },
  reset() {
    this.state = JSON.parse(JSON.stringify(SEED));
    this.save();
    return this.state;
  },
};

/* ---------- helpers ---------- */
const now = () => new Date();
const stamp = (d = now()) =>
  d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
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
  validateRequirement(suppliedPassword) {
    return suppliedPassword === Database.state.userDetails.password;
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
function logMessage(fromNumber, rawText) {
  // Device.receiveSMS / storeSMS — record every inbound SMS.
  Database.state.messagesList.unshift({ time: stamp(), from: fromNumber, text: rawText });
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

/* ---------- Device operations (mirror the Device class) ---------- */
const Device = {
  accessLocation() {
    const d = Database.state.device;
    // LOCATE: live location if ON, else last known (rule #3).
    if (d.poweredOn) {
      return { ok: true, text: `Live location: ${d.liveLocation}` };
    }
    return {
      ok: true,
      text: `Phone is powered OFF. Last known location: ${d.lastKnownLocation}`,
    };
  },
  modifySoundProfile() {
    const d = Database.state.device;
    // SOUND ON needs the phone powered on to ring (rule #3).
    if (!d.poweredOn) {
      return {
        ok: false,
        text: "Could not turn sound on — the phone is powered OFF.",
      };
    }
    d.soundProfile = "normal";
    Database.save();
    return { ok: true, text: "Sound turned ON — ringer set to normal." };
  },
  lockMobile() {
    const d = Database.state.device;
    if (!d.poweredOn) {
      return {
        ok: false,
        text: "Could not lock — the phone is powered OFF.",
      };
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
  const sp = rest.indexOf(" ");
  if (sp === -1) return { password, command: rest.toUpperCase(), arg: "" };
  return {
    password,
    command: rest.slice(0, sp).toUpperCase(),
    arg: rest.slice(sp + 1).trim(),
  };
}

const GENERIC_DENY =
  "Request received. If the details are correct, the action will be carried out.";

/* Process one inbound SMS. Returns { reply, kind } where kind styles the UI. */
function handleSMS(fromNumber, text) {
  logMessage(fromNumber, text); // every SMS is stored, valid or not
  const parsed = parseCommand(text);

  // Rule #1: wrong/missing password => generic, non-committal reply +
  // ALWAYS log a timestamped failed attempt. Never confirm/deny validity.
  if (!parsed || !Validate.validateRequirement(parsed.password)) {
    logFailure("Password did not match (or was missing).", text);
    return { reply: GENERIC_DENY, kind: "warn" };
  }

  // Rule #2: daily cap of 3 valid commands.
  if (capReached()) {
    logFailure("Daily command cap reached (3/day).", text);
    return {
      reply: "Daily limit reached — only 3 commands are allowed per day. Try again tomorrow.",
      kind: "warn",
    };
  }

  let result;
  switch (parsed.command) {
    case "LOCATE":
      result = Device.accessLocation();
      break;
    case "SOUND ON":
      result = Device.modifySoundProfile();
      break;
    case "LOCK":
      result = Device.lockMobile();
      break;
    case "CONTACT":
      result = Device.fetchContactDetails(parsed.arg);
      break;
    default:
      // Valid password but unknown command — still a real authenticated
      // request, so it counts and is logged, but nothing happened.
      bumpCap();
      logActivity(`Unknown command ignored: "${parsed.command}"`);
      return {
        reply: `Password accepted, but "${parsed.command}" is not a known command. Try LOCATE, SOUND ON, LOCK, or CONTACT <name>.`,
        kind: "warn",
      };
  }

  bumpCap(); // authenticated command consumed one of the 3 daily slots
  logActivity(`${parsed.command}${parsed.arg ? " " + parsed.arg : ""} → ${result.text}`);
  return { reply: result.text, kind: result.ok ? "ok" : "warn" };
}

/* ======================================================================
 *  UI wiring
 * ==================================================================== */

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );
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

/* ----- target phone preview ----- */
function renderDevice() {
  const d = Database.state.device;
  $("#dev-power").textContent = d.poweredOn ? "ON" : "OFF";
  $("#dev-power").className = "val " + (d.poweredOn ? "good" : "bad");
  $("#dev-lock").textContent = d.locked ? "LOCKED" : "UNLOCKED";
  $("#dev-lock").className = "val " + (d.locked ? "bad" : "good");
  $("#dev-sound").textContent = d.soundProfile === "normal" ? "NORMAL" : "SILENT";
  $("#dev-sound").className = "val " + (d.soundProfile === "normal" ? "good" : "");
  $("#dev-loc").textContent = d.poweredOn ? d.liveLocation : d.lastKnownLocation;
  // PIN-unlock control only matters while locked
  $("#unlock-row").style.display = d.locked ? "flex" : "none";
  $("#dev-screen").classList.toggle("locked", d.locked);
}

/* ----- logs ----- */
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

  $("#sms-log").innerHTML = msgs.length
    ? msgs.map((e) => `<li><time>${e.time}</time><span><b>${escapeHtml(e.from)}</b> — ${escapeHtml(e.text)}</span></li>`).join("")
    : `<li class="empty">No SMS received yet.</li>`;

  const c = Database.state.smsCount;
  const used = c.date === todayKey() ? c.count : 0;
  $("#cap-status").textContent = `${used} / 3 commands used today`;
}

/* ----- reply bubble ----- */
function showReply(text, kind) {
  const box = $("#reply");
  box.textContent = text;
  box.className = "reply show " + (kind || "");
}

function refreshAll() {
  renderDevice();
  renderLogs();
}

/* ----- recovery console: send SMS ----- */
function initConsole() {
  $("#sms-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const from = $("#from-number").value.trim() || "+1-000-000-0000";
    const pw = $("#password").value;
    const cmd = $("#command").value.trim();
    if (!cmd) {
      showReply("Type a command first, e.g. LOCATE or CONTACT Taylor.", "warn");
      return;
    }
    // The borrowed phone sends one SMS: "<password> <command>"
    const smsText = `${pw} ${cmd}`.trim();
    const { reply, kind } = handleSMS(from, smsText);
    showReply(reply, kind);
    refreshAll();
  });

  // Quick-fill command buttons
  $$(".quick").forEach((b) =>
    b.addEventListener("click", () => {
      $("#command").value = b.dataset.cmd;
      $("#command").focus();
    })
  );

  // PIN unlock on the target phone preview
  $("#unlock-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const entered = $("#pin-input").value.trim();
    const d = Database.state.device;
    if (entered === d.pin) {
      d.locked = false;
      Database.save();
      logActivity("Device unlocked on-device with correct PIN.");
      showReply("Phone unlocked with the correct PIN.", "ok");
    } else {
      showReply("Wrong PIN — phone stays locked.", "warn");
    }
    $("#pin-input").value = "";
    refreshAll();
  });

  // Power toggle (demo control to exercise powered-off paths)
  $("#power-toggle").addEventListener("click", () => {
    const d = Database.state.device;
    d.poweredOn = !d.poweredOn;
    Database.save();
    refreshAll();
  });
}

/* ----- SETUP form (first-run config) ----- */
function initSetup() {
  // Reflect current permissions/features into the toggles.
  const p = Database.state.permissions;
  $("#perm-location").checked = p.location;
  $("#perm-ringer").checked = p.ringer;
  $("#perm-lock").checked = p.lock;
  $("#perm-contacts").checked = p.contacts;

  const pwInput = $("#setup-password");
  const hint = $("#pw-hint");
  // Live strong-password validation feedback.
  pwInput.addEventListener("input", () => {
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

  $("#setup-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const payload = {
      name: $("#setup-name").value,
      phoneNumber: $("#setup-phone").value,
      password: $("#setup-password").value,
    };
    // Validate.validateRegistration (mirrors the class method)
    const errors = Validate.validateRegistration(payload);
    const errBox = $("#setup-errors");
    if (errors.length) {
      errBox.innerHTML = errors.map((x) => `<li>${escapeHtml(x)}</li>`).join("");
      errBox.className = "errors show";
      return;
    }
    errBox.className = "errors";
    errBox.innerHTML = "";

    // User.register — commit to the Database.
    const s = Database.state;
    s.userDetails.name = payload.name.trim();
    s.userDetails.phoneNumber = payload.phoneNumber.trim();
    s.userDetails.password = payload.password;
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
    logActivity("SETUP completed — owner registered and permissions granted.");

    $("#setup-done").className = "reply show ok";
    $("#setup-done").textContent =
      `Setup complete for ${s.userDetails.name}. Send a test command from the Recovery console tab.`;
    refreshAll();
  });
}

/* ----- demo reset ----- */
function initReset() {
  $("#reset-demo").addEventListener("click", () => {
    Database.reset();
    initSetup(); // re-sync setup toggles to seed values
    showReply("", "");
    $("#reply").className = "reply";
    refreshAll();
    alert("Demo reset to default seed data.");
  });
  $("#reset-cap").addEventListener("click", () => {
    resetCap();
    refreshAll();
    alert("Daily command count reset to 0.");
  });
}

/* ----- boot ----- */
document.addEventListener("DOMContentLoaded", () => {
  Database.load();
  initTabs();
  initConsole();
  initSetup();
  initReset();
  refreshAll();
});
