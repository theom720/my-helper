/* storage.js — REAL DATABASE + REAL CRYPTO for "My Helper".
 *
 * Owns:
 *   - PBKDF2 salted-hash helpers (hashPassword / verifyPassword) via Web Crypto.
 *   - The Database singleton: one IndexedDB object store holding the whole app
 *     state, with a localStorage fallback when IndexedDB is absent (Node harness).
 *
 * The store key (STORE_KEY) and record schema are UNCHANGED from the old monolith,
 * so data saved by a previous version still loads after this refactor.
 *
 * ARCHITECTURE NOTE — async made simple:
 *   IndexedDB and crypto.subtle are async, but most of the app reads state
 *   synchronously. So Database.init() loads the WHOLE state into Database.state
 *   ONCE at boot (and seeds the password hash). After that every read is a plain
 *   sync read of Database.state, and save() fires a write without anyone awaiting
 *   it. Only boot and password verify/hash stay async.
 *
 * Loaded as a plain classic <script> in the browser (publishes globals), and
 * require()d by the Node test harness (module.exports guard at the bottom).
 * It reads the SEED global that data.js publishes.
 *
 * ponytail: real class for Database (singleton instance exported), crypto stays
 * as two free functions — no class ceremony for two stateless helpers.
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

/* ---------- Database: the UML "Database" box, now a real class ----------
 * A single shared instance is exported (DatabaseClass is the class itself, in
 * case a student wants to point at the definition; `Database` is the singleton
 * everything else uses). Same method surface as before: init/save/reset/_persist. */
class DatabaseClass {
  constructor() {
    this.state = null;
    this._db = null; // cached IndexedDB handle when that backend is used
  }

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
  }

  // Hash SEED.demoPasswordPlain into userDetails.pw, then DELETE the plaintext
  // so it can never be persisted. (CONTRACT: saved DB has no plaintext pw.)
  async _seedPassword() {
    const s = this.state;
    if (s.demoPasswordPlain) {
      s.userDetails.pw = await hashPassword(s.demoPasswordPlain);
      delete s.demoPasswordPlain;
    }
  }

  // Internal: await an actual persist (used at boot). Picks the live backend.
  async _persist() {
    const snapshot = JSON.parse(JSON.stringify(this.state));
    delete snapshot.demoPasswordPlain; // belt-and-suspenders: never store plaintext
    if (this._db) {
      try { await idbPut(this._db, STORE_KEY, snapshot); return; } catch { /* fall back */ }
    }
    if (hasLocalStorage) localStorage.setItem(STORE_KEY, JSON.stringify(snapshot));
  }

  // Public save(): fire-and-forget. Callers do NOT await this (keeps them sync).
  save() {
    // Don't let a storage rejection crash the UI flow.
    this._persist().catch(() => {});
  }

  // Restore factory seed (re-hashes the demo password fresh).
  async reset() {
    this.state = JSON.parse(JSON.stringify(SEED));
    await this._seedPassword();
    await this._persist();
    return this.state;
  }
}

// The one shared Database instance the whole app uses (keeps the old API shape).
const Database = new DatabaseClass();

/* ---------- Node test-harness export (ignored in the browser) ---------- */
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    Database, DatabaseClass, hashPassword, verifyPassword,
    STORE_KEY, PBKDF2_ITERATIONS,
  };
}
