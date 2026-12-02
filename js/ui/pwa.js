/* ui/pwa.js — browser-native feedback & PWA plumbing.
 *
 * Everything here feature-detects and fails silently where unsupported, so it
 * never breaks the core flow. Owns:
 *   ringtone (Web Audio): audioCtx / ringTimer / ensureAudio / playRingOnce /
 *     startRing / stopRing / syncRing  — a real two-tone ring synced to device state.
 *   buzz()                — real vibration where supported.
 *   notifications         — initNotifications() (opt-in) + notify() (surface a reply).
 *   initInstall()         — the "Install app" buttons (masthead + landing).
 *   initOfflineStatus()   — the "Works offline" indicator.
 *   initServiceWorker()   — register sw.js (offline caching + installability).
 *   initLiveClock()       — the ticking status-bar clock.
 *   initVisibilityPause() — stop the ring when the tab is hidden.
 *
 * Globals used: $ / $$ / toast (ui/helpers.js), clockTime (models.js),
 * syncRing (defined here). renderDevice/device.js guard-call syncRing/stopRing/
 * buzz/ensureAudio via typeof, so load order between UI files is irrelevant.
 */

"use strict";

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
        toast("Notifications not enabled. Replies still show in-app.", "warn");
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
  // Two install buttons share ONE deferred prompt: the in-app masthead button
  // and the landing-screen button. Whichever is present gets wired.
  const btns = [$("#install-btn"), $("#landing-install")].filter(Boolean);
  if (!btns.length) return;
  let deferredPrompt = null;

  const showAll = (show) => btns.forEach((b) => { b.hidden = !show; });

  // The browser fires this when the app is installable; we stash it and show
  // our own button(s) instead of the default mini-infobar.
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e;
    // Don't show it if the app is already running as an installed PWA.
    const installed = window.matchMedia("(display-mode: standalone)").matches;
    if (!installed) showAll(true);
  });

  btns.forEach((btn) =>
    btn.addEventListener("click", async () => {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();          // show the real OS install dialog
      await deferredPrompt.userChoice;  // wait for the user's choice
      deferredPrompt = null;
      showAll(false);                   // a prompt can only be used once
    })
  );

  // If it installs successfully, make sure the buttons are gone.
  window.addEventListener("appinstalled", () => showAll(false));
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
      text.textContent = navigator.onLine ? "Works offline" : "Offline (cached)";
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
