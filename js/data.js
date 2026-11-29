/* data.js — seed / sample data for the "My Helper" demo.
 *
 * Everything here is FAKE. No real secrets, phones, or locations.
 * This is the factory default state restored by "Reset demo".
 *
 * The password below is a DEMO credential shown openly in the Demo guide.
 * It intentionally satisfies the strong-password rule so LOCATE/LOCK/etc.
 * work out of the box with zero setup.
 */

const SEED = {
  // Database.userDetails — the owner registered BEFORE the phone was lost.
  userDetails: {
    name: "Jamie Rivera",
    phoneNumber: "+1-813-555-0147", // owner's normal number (the lost phone)
    email: "jamie.rivera@example.edu",
    password: "Helper@2026", // DEMO password: upper + lower + number + special, 8+
  },

  // Device state — the lost phone as it sits right now.
  device: {
    body: "Pixel-class handset",
    creationTime: "2026-01-15T09:00:00",
    soundProfile: "silent",        // "silent" | "normal"
    locked: false,                 // not locked yet
    lastKnownLocation: "USF Library, 4101 USF Cedar Dr, Tampa, FL",
    poweredOn: true,               // phone is currently ON
    pin: "2468",                   // demo unlock PIN (shown in Demo guide)
    liveLocation: "Marshall Student Center, USF Tampa",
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
  messagesList: [],

  // SMS cap bookkeeping (max 3 valid commands per calendar day).
  smsCount: { date: null, count: 0 },
};
