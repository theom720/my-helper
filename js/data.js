/* data.js — seed / sample data for the "My Helper" demo.
 *
 * Everything here is FAKE. No real secrets, phones, or locations.
 * This is the factory default state restored by "Reset demo".
 *
 * NOTE ON THE PASSWORD (changed in the real-crypto upgrade):
 * The seed no longer stores a stored-password field at all. It carries a
 * one-time `demoPasswordPlain` that the app hashes with the Web Crypto API
 * (PBKDF2) on first load, writes the salted hash into `userDetails.pw`, and
 * then DROPS the plaintext before anything is persisted. So the saved
 * database never contains a plaintext password — only a salted hash.
 * The plaintext here is a demo credential shown openly in the Demo guide.
 */

const SEED = {
  // Database.userDetails — the owner registered BEFORE the phone was lost.
  userDetails: {
    name: "Jamie Rivera",
    phoneNumber: "+1-813-555-0147", // owner's normal number (the lost phone)
    email: "jamie.rivera@example.edu",
    // Hashed at boot from demoPasswordPlain → { salt, hash, iterations }.
    // Starts null; filled in by Database.init(). Never a plaintext password.
    pw: null,
  },

  // One-time plaintext used only to seed the hash on first load, then deleted.
  // This is the DEMO password: upper + lower + number + special, 8+.
  demoPasswordPlain: "Helper@2026",

  // Device state — the lost phone as it sits right now.
  device: {
    body: "Pixel-class handset",
    creationTime: "2026-01-15T09:00:00",
    soundProfile: "silent",        // "silent" | "normal"
    locked: false,                 // not locked yet
    lastKnownLocation: "USF Library, 4101 USF Cedar Dr, Tampa, FL",
    // Seeded last-known coordinates (used when real GPS is unavailable).
    lastKnownCoords: { lat: 28.0587, lon: -82.4139, accuracy: 35 },
    poweredOn: true,               // phone is currently ON
    pin: "2468",                   // demo unlock PIN (shown in Demo guide)
    liveLocation: "Marshall Student Center, USF Tampa",
    liveCoords: { lat: 28.0637, lon: -82.4110, accuracy: 20 }, // seeded "live"
    contacts: [
      { name: "Taylor", number: "+1-813-555-0101" },
      { name: "Alex", number: "+1-813-555-0102" },
      { name: "Jordan", number: "+1-813-555-0103" },
      // Two share a first name to demonstrate multiple-match handling:
      { name: "Sam", number: "+1-813-555-0104" },
      { name: "Sam", number: "+1-727-555-0199" },
    ],
  },

  // Simulated permission grants set during SETUP.
  permissions: {
    location: true,
    ringer: true,
    lock: true,
    contacts: true,
  },

  // Which features the owner enabled during SETUP.
  features: {
    locate: true,
    sound: true,
    lock: true,
    contact: true,
  },

  // Database.requirementList — authenticated command/activity log.
  activityLog: [],
  // Separate timestamped failed-attempt log (security requirement #1).
  failedLog: [],
  // Database.messagesList — every SMS the device "received".
  // Each entry: { time, from, text, dir } where dir is "in" (command) or
  // "out" (device reply) so the UI can render a real chat thread.
  messagesList: [],

  // SMS cap bookkeeping (max 3 valid commands per calendar day).
  smsCount: { date: null, count: 0 },
};

// Export for the Node test harness (ignored in the browser).
if (typeof module !== "undefined" && module.exports) {
  module.exports = { SEED };
}
