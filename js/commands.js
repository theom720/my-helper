/* commands.js — the SMS command pipeline for "My Helper".
 *
 * This is the glue between an inbound SMS and the Device/Validate domain logic:
 *   - logActivity / logFailure / logMessage — write to the three state logs.
 *   - capReached / bumpCap / resetCap — the "max 3 valid commands/day" cap.
 *   - parseCommand — split "<password> <COMMAND> [arg]" into parts.
 *   - checkPin — the one shared PIN compare (lock screen + text unlock).
 *   - GENERIC_DENY — the non-committal reply for wrong/missing passwords.
 *   - handleSMS — process one inbound SMS end to end.
 *
 * Depends on globals from the files loaded before it: Database, Validate, Device,
 * stamp, todayKey (storage.js + models.js). In the browser those are plain
 * globals; in the Node harness they're published onto globalThis before this
 * file is require()d.
 *
 * ponytail: the log helpers stay free functions — the pipeline writes to the
 * same three arrays Device.storeSMS uses, no class ceremony needed here.
 */

"use strict";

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
    const msg = "Daily limit reached. Only 3 commands are allowed per day. Try again tomorrow.";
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

/* ---------- Node test-harness export (ignored in the browser) ---------- */
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    handleSMS, parseCommand, checkPin,
    capReached, bumpCap, resetCap, GENERIC_DENY,
    logActivity, logFailure, logMessage,
  };
}
