/* app.js — thin bootstrap for "My Helper".
 *
 * The logic now lives in focused modules loaded before this file (see the
 * <script> order in index.html): data.js, storage.js, models.js, commands.js,
 * then ui/*. This file only boots them in the browser: await Database.init(),
 * then wire every controller in the same order the old monolith did.
 *
 * No module.exports guard — the Node harness requires the logic modules
 * directly, never this bootstrap (there is no document in Node).
 *
 * ponytail: a bootstrap does one thing — order the init calls. Nothing else.
 */

"use strict";

if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", async () => {
    await Database.init(); // loads state + seeds pw hash + drops plaintext
    initTabs();
    initGrid();            // animated gravity-well grid background
    initConsole();         // #sms-form submit + LOCATE map
    initDevice();          // PIN pad/unlock, quick chips, power toggle
    initSetup();
    initReset();
    initLogin();           // owner login gate (after Database.init seeds the pw hash)
    // Browser-native polish (each feature-detects and fails silently):
    initServiceWorker();   // offline caching + installability
    initInstall();         // "Install app" buttons (masthead + landing)
    initLanding();         // public landing shows first, then reveals the gate
    initOfflineStatus();   // "Works offline" indicator
    initNotifications();   // opt-in OS notifications
    initLiveClock();       // real ticking status-bar clock
    initVisibilityPause(); // stop the ring when the tab is hidden
    await Accounts.init();   // isolated multi-account layer (register / roles / admin)
    initAccounts();          // Account tab: register, list, admin recovery
    refreshAll();
  });
}
