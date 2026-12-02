/* accounts.js — self-contained multi-account layer: registration, roles
 * (owner / admin), and admin-assisted password recovery.
 *
 * Deliberately kept SEPARATE from the core single-owner Database and the
 * recovery-console login, so adding accounts can never break the main flow.
 * It persists to its OWN localStorage key and reuses the real PBKDF2
 * (hashPassword / verifyPassword) and the Validate rules from the rest of the app.
 *
 * Browser: a classic <script> loaded after storage.js + models.js, so
 * Validate / hashPassword / verifyPassword are already window globals.
 * Node harness: require()d after those, which publishes the same names on
 * globalThis first — so the free references below resolve in both places.
 */

"use strict";

const ACCOUNTS_KEY = "myHelperAccounts.v1";

// A demo admin, shown openly (fake). Its password is hashed on first load and
// the plaintext is never stored.
const ADMIN_DEMO = {
  name: "Site Admin",
  phone: "+1-813-555-0100",
  email: "admin@myhelper.example",
  password: "Admin@2026",
};

const Accounts = {
  list: [],

  // Load saved accounts, or seed the demo admin on first run.
  async init() {
    let raw = null;
    try { raw = localStorage.getItem(ACCOUNTS_KEY); } catch {}
    if (raw) { try { this.list = JSON.parse(raw) || []; } catch { this.list = []; } }
    if (!this.list.some((a) => a.role === "admin")) {
      this.list.unshift({
        id: "acc-admin",
        name: ADMIN_DEMO.name, phone: ADMIN_DEMO.phone, email: ADMIN_DEMO.email,
        role: "admin",
        pw: await hashPassword(ADMIN_DEMO.password), // real PBKDF2 salted hash
        failedLog: [], createdAt: "seeded",
      });
      this._save();
    }
    return this.list;
  },

  _save() {
    try { localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(this.list)); } catch {}
  },

  // Public view of the accounts (never leaks the hash).
  all() {
    return this.list.map((a) => ({
      id: a.id, name: a.name, phone: a.phone, email: a.email,
      role: a.role, failed: (a.failedLog || []).length,
    }));
  },

  find(phone) { return this.list.find((a) => a.phone === phone); },

  // Register a new account. Validates with the same rules as setup, hashes the
  // password with PBKDF2, and never stores plaintext. Returns {ok} or {ok:false, errors}.
  async register({ name, phoneNumber, email, password }, role = "owner") {
    const errors = Validate.validateRegistration({ name, phoneNumber, password });
    if (!email || !/.+@.+\..+/.test(email)) errors.push("Enter a valid email address.");
    if (this.find(phoneNumber)) errors.push("An account with that phone number already exists.");
    if (errors.length) return { ok: false, errors };
    const acc = {
      id: "acc-" + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36),
      name, phone: phoneNumber, email, role,
      pw: await hashPassword(password),
      failedLog: [], createdAt: new Date().toISOString(),
    };
    this.list.push(acc); this._save();
    return { ok: true, account: { id: acc.id, name, phone: phoneNumber, email, role } };
  },

  // Verify a login against a stored account; a wrong password is logged.
  async verify(phone, password) {
    const acc = this.find(phone);
    if (!acc) return { ok: false, reason: "no-account" };
    const ok = await verifyPassword(password, acc.pw);
    if (!ok) {
      acc.failedLog = acc.failedLog || [];
      acc.failedLog.push({ at: new Date().toISOString(), note: "wrong password" });
      this._save();
    }
    return { ok, role: ok ? acc.role : null };
  },

  // Remove an account by id. Refuses to delete the last admin.
  remove(id) {
    const target = this.list.find((a) => a.id === id);
    if (target && target.role === "admin" &&
        this.list.filter((a) => a.role === "admin").length <= 1) {
      return { ok: false, reason: "last-admin" };
    }
    const before = this.list.length;
    this.list = this.list.filter((a) => a.id !== id);
    this._save();
    return { ok: this.list.length < before };
  },

  // Admin-only recovery: verify the admin password, then reset an account's
  // password and clear its failed-attempt log.
  async adminReset(adminPassword, accountId, newPassword) {
    const admin = this.list.find((a) => a.role === "admin");
    if (!admin || !(await verifyPassword(adminPassword, admin.pw))) {
      return { ok: false, reason: "admin-auth" };
    }
    const acc = this.list.find((a) => a.id === accountId);
    if (!acc) return { ok: false, reason: "no-account" };
    if (!Validate.validatePassword(newPassword)) {
      return { ok: false, errors: ["The new password is not strong enough."] };
    }
    acc.pw = await hashPassword(newPassword);
    acc.failedLog = [];
    this._save();
    return { ok: true };
  },
};

/* ---------- Node test-harness export (ignored in the browser) ---------- */
if (typeof module !== "undefined" && module.exports) {
  module.exports = { Accounts, ACCOUNTS_KEY, ADMIN_DEMO };
}
