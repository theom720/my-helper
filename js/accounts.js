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

// Today's date key (YYYY-MM-DD). Reuses the shared todayKey() when present
// (browser globals / Node harness publish it), falling back to a local ISO slice.
const _today = () => (typeof todayKey === "function" ? todayKey() : new Date().toISOString().slice(0, 10));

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
        status: "active", dailyCount: { date: null, count: 0 },
      });
      this._save();
    }

    // Backfill new fields onto any older stored accounts so the dashboard works.
    for (const a of this.list) {
      if (a.status == null) a.status = "active";
      if (!a.dailyCount) a.dailyCount = { date: null, count: 0 };
    }
    this._save();

    // First-run demo owners so the dashboard shows real-looking numbers.
    // All obviously fake (example.com / 555 numbers / "Demo" names). Seeded once.
    if (!this.list.some((a) => a.role === "owner")) {
      const demoPw = await hashPassword("Demo@2026");
      this.list.push(
        {
          id: "acc-demo-1", name: "Jordan Demo-Owner",
          phone: "+1-813-555-0191", email: "jordan.demo@example.com", role: "owner",
          pw: demoPw, failedLog: [{ at: new Date().toISOString(), note: "wrong password" }],
          createdAt: new Date().toISOString(),
          status: "active", dailyCount: { date: _today(), count: 3 },
        },
        {
          id: "acc-demo-2", name: "Riley Demo-Owner",
          phone: "+1-813-555-0192", email: "riley.demo@example.com", role: "owner",
          pw: demoPw, failedLog: [],
          createdAt: new Date().toISOString(),
          status: "suspended", dailyCount: { date: _today(), count: 1 },
        }
      );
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
      status: a.status || "active",
      registered: a.createdAt,
      dailyCount: a.dailyCount || { date: null, count: 0 },
      failedLog: (a.failedLog || []).slice(), // copy, never the live array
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
      status: "active", dailyCount: { date: null, count: 0 },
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

  // Suspend or reactivate an account.
  setStatus(id, status) {
    if (status !== "active" && status !== "suspended") return { ok: false };
    const acc = this.list.find((a) => a.id === id);
    if (!acc) return { ok: false, reason: "no-account" };
    acc.status = status;
    this._save();
    return { ok: true, status };
  },

  // Zero out an account's daily request count for today.
  resetDailyLimit(id) {
    const acc = this.list.find((a) => a.id === id);
    if (!acc) return { ok: false, reason: "no-account" };
    acc.dailyCount = { date: _today(), count: 0 };
    this._save();
    return { ok: true };
  },

  // Aggregate dashboard metrics. Privacy-safe: only counts and statuses,
  // never message contents, locations, or device state.
  stats() {
    const today = _today();
    let active = 0, suspended = 0, requestsToday = 0, failedToday = 0, atLimit = 0;
    for (const a of this.list) {
      if ((a.status || "active") === "suspended") suspended++; else active++;
      const dc = a.dailyCount || { date: null, count: 0 };
      if (dc.date === today) {
        requestsToday += dc.count;
        if (dc.count >= 3) atLimit++;
      }
      for (const f of a.failedLog || []) {
        if (f.at && String(f.at).slice(0, 10) === today) failedToday++;
      }
    }
    return { total: this.list.length, active, suspended, requestsToday, failedToday, atLimit };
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
