/* models.js — the UML domain classes (Figure 12.6) for "My Helper".
 *
 * These are REAL ES6 classes, named and method-named after the class diagram so
 * a student can point at the code and name the diagram box:
 *
 *   User     — register(), login(), sendSMS(), showReceivedSMS()
 *   Device   — storeSMS(), receiveSMS(), fetchContactDetails(),
 *              modifySoundProfile(), accessLocation(), lockMobile(),
 *              sendRequestedDetails()  (+ silencePhone() for SOUND OFF)
 *   Validate — validateRegistration(), validateRequirement(), validatePassword()
 *
 * The real logic (GPS, sound, lock, contact lookup, crypto verify) lives in the
 * matching method. Behavior is identical to the old monolith.
 *
 * A single shared instance of each is exported (Device, Validate, User) so the
 * rest of the app keeps calling `Device.accessLocation()` etc. exactly as before.
 *
 * Loaded as a plain classic <script> (publishes globals) and require()d by the
 * Node harness. Depends on globals: Database, verifyPassword, hashPassword (from
 * storage.js). In the browser those are globals; in Node the harness wires them.
 *
 * ponytail: singletons, not factories — there is exactly one device and one
 * validator in this demo, so `new` once and share it.
 */

"use strict";

/* ---------- time helpers (shared by models + ui) ---------- */
const now = () => new Date();
const stamp = (d = now()) =>
  d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
const clockTime = (d = now()) =>
  d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
const todayKey = (d = now()) => d.toISOString().slice(0, 10); // YYYY-MM-DD

/* ---------- REAL GPS: get a live fix, else fall back to seeded coords ----------
 * Resolves to { coords:{lat,lon,accuracy}, live:boolean, label, source }.
 *   live=true  → real navigator.geolocation fix.
 *   live=false → seeded last-known coords (permission denied / off / no API).
 * Never rejects: a lost-phone console must always answer with *something*.
 * Kept as a free function (exported) because the harness asserts it directly. */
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

/* ---------- Validate (UML Validate class) ---------- */
class ValidateClass {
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
  }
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
  }
  // A command "requirement" is valid only if the password matches EXACTLY.
  // ASYNC: hashes the supplied password and compares against the stored salted
  // hash (real crypto), instead of a plaintext ===.
  async validateRequirement(suppliedPassword) {
    return verifyPassword(suppliedPassword, Database.state.userDetails.pw);
  }
}

/* ---------- Device (UML Device class) ---------- */
class DeviceClass {
  // Shorthand to the live device sub-state in the Database.
  get _d() { return Database.state.device; }

  // UML storeSMS / receiveSMS: the device records every SMS it receives into
  // messagesList (the chat thread). receiveSMS is the inbound entry point the
  // command pipeline calls; storeSMS is the lower-level append both dirs use.
  storeSMS(fromNumber, rawText, dir) {
    Database.state.messagesList.unshift({
      time: stamp(),
      from: fromNumber,
      text: rawText,
      dir: dir || "in",
    });
    Database.save();
  }
  receiveSMS(fromNumber, rawText) {
    this.storeSMS(fromNumber, rawText, "in");
  }
  // UML sendRequestedDetails: the device replies back over SMS (an "out" bubble).
  sendRequestedDetails(fromNumber, replyText) {
    this.storeSMS(fromNumber, replyText, "out");
  }

  // LOCATE — async because a real GPS fix is async. (UML accessLocation.)
  async accessLocation() {
    const d = this._d;
    const fix = await getLiveFix({ phoneOn: d.poweredOn });
    // Persist the coordinates we resolved so the map panel can read them.
    d.resolvedCoords = fix.coords;
    d.resolvedLive = fix.live;
    Database.save();

    const coordStr = `${fix.coords.lat.toFixed(5)}, ${fix.coords.lon.toFixed(5)} (±${fix.coords.accuracy}m)`;
    if (fix.live) {
      return { ok: true, text: `Real live fix: ${fix.label} · ${coordStr}`, fix };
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
  }

  // SOUND ON (UML modifySoundProfile).
  modifySoundProfile() {
    const d = this._d;
    if (!d.poweredOn) {
      return { ok: false, text: "Could not turn sound on. The phone is powered off." };
    }
    d.soundProfile = "normal";
    Database.save();
    return { ok: true, text: "Sound turned ON. Ringer set to normal." };
  }

  // SOUND OFF: set silent and stop any active ringtone. Guard: phone must be on.
  silencePhone() {
    const d = this._d;
    if (!d.poweredOn) {
      return { ok: false, text: "Could not silence. The phone is powered off." };
    }
    d.soundProfile = "silent";
    Database.save();
    // stopRing() lives in the browser UI (ui/pwa.js). It's undefined in Node
    // (the harness only tests Device state, not Web Audio), so guard it here so
    // this method works in both environments without errors.
    if (typeof stopRing === "function") stopRing();
    return { ok: true, text: "Silent mode on. Ringer turned off." };
  }

  // LOCK (UML lockMobile).
  lockMobile() {
    const d = this._d;
    if (!d.poweredOn) {
      return { ok: false, text: "Could not lock. The phone is powered off." };
    }
    d.locked = true;
    Database.save();
    return {
      ok: true,
      text: `Phone locked. It can be unlocked with the existing PIN (${d.pin}).`,
    };
  }

  // CONTACT <name> (UML fetchContactDetails).
  fetchContactDetails(nameArg) {
    const d = this._d;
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
      return { ok: true, text: `Multiple matches: ${list}` };
    }
    return { ok: true, text: `${hits[0].name}: ${hits[0].number}` };
  }
}

/* ---------- User (UML User class) ----------
 * The owner. register() commits owner details + a freshly hashed password to the
 * Database (no plaintext stored). login()/validateRequirement share one PBKDF2
 * verify path. sendSMS()/showReceivedSMS() are thin façades over the chat thread
 * so the UML surface is complete; the UI wiring calls these or the pipeline. */
class UserClass {
  // Register the owner: hash the password with real crypto, store owner details.
  // Returns the list of validation errors (empty array = success).
  async register({ name, phoneNumber, password, permissions, features }) {
    const errors = Validate.validateRegistration({ name, phoneNumber, password });
    if (errors.length) return errors;
    const s = Database.state;
    s.userDetails.name = name.trim();
    s.userDetails.phoneNumber = phoneNumber.trim();
    s.userDetails.pw = await hashPassword(password); // { salt, hash, iterations }
    if (permissions) s.permissions = permissions;
    if (features) s.features = features;
    Database.save();
    return [];
  }
  // Verify an owner password against the stored salted hash (login gate + SMS).
  async login(password) {
    return Validate.validateRequirement(password);
  }
  // Record an outbound command SMS "sent" from a borrowed phone.
  sendSMS(fromNumber, rawText) {
    Device.receiveSMS(fromNumber, rawText);
  }
  // The full chat thread the owner can review (newest-first, as stored).
  showReceivedSMS() {
    return Database.state.messagesList;
  }
}

/* ---------- shared singletons (keep the old `Device.foo()` call sites) ---------- */
const Validate = new ValidateClass();
const Device = new DeviceClass();
const User = new UserClass();

/* ---------- Node test-harness export (ignored in the browser) ---------- */
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    User, Device, Validate,
    UserClass, DeviceClass, ValidateClass,
    getLiveFix, now, stamp, clockTime, todayKey,
  };
}
