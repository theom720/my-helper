/* ui/console.js — the recovery console: send an SMS and show the LOCATE map.
 *
 * Owns:
 *   initConsole()  — wire the #sms-form submit: build "<password> <command>",
 *                    run handleSMS, toast + notify the reply, light the map on
 *                    a LOCATE, and refreshAll.
 *   showLocating() — the "locating…" skeleton shown while a real GPS fix runs.
 *   renderMap(fix) — paint the resolved coordinates/label into the map panel.
 *
 * Globals used: $ (ui/helpers.js), handleSMS (commands.js), refreshAll
 * (ui/device.js), ensureAudio / notify (ui/pwa.js, feature-guarded). The
 * device-side wiring (PIN pad, quick chips, power toggle) lives in initDevice().
 */

"use strict";

/* ----- map panel: "locating…" skeleton while GPS resolves ----- */
function showLocating() {
  const panel = $("#map-panel");
  if (!panel) return;
  panel.classList.add("show", "locating"); // .locating runs the radar sweep + skeleton
  const addr = $("#map-addr"); if (addr) addr.textContent = "Locating…";
  const coords = $("#map-coords"); if (coords) coords.textContent = "no fix yet";
}

/* ----- map panel (LOCATE result) ----- */
function renderMap(fix) {
  const panel = $("#map-panel");
  if (!panel) return;
  panel.classList.add("show");
  panel.classList.remove("locating"); // resolved → stop the skeleton/sweep
  panel.classList.toggle("live", !!fix.live);
  $("#map-coords").textContent =
    `${fix.coords.lat.toFixed(5)}, ${fix.coords.lon.toFixed(5)}`;
  $("#map-acc").textContent = `±${fix.coords.accuracy} m`;
  $("#map-addr").textContent = fix.label;
  $("#map-kind").textContent = fix.live ? "REAL LIVE FIX" : "SEEDED LAST-KNOWN";
  $("#map-kind").className = "map-kind " + (fix.live ? "live" : "seed");
}

/* ----- UML sequence checklist: light the steps the last command ran ----- */
function lightSequence(cmd, reply, kind) {
  const steps = document.querySelectorAll("#seq-steps li");
  if (!steps.length) return;
  const by = {};
  steps.forEach((li) => {
    li.classList.remove("on", "failed");
    by[li.dataset.step] = li;
  });
  const on = (k) => by[k] && by[k].classList.add("on");

  // Send + Read always happen.
  on("send");
  on("read");

  // Wrong password → stop after Verify (marked failed). GENERIC_DENY is the
  // generic wrong-password reply; fall back to its shape if the global is absent.
  const denied = (typeof GENERIC_DENY !== "undefined" && reply === GENERIC_DENY) ||
    (typeof GENERIC_DENY === "undefined" && kind === "warn" && /If the details are correct/.test(reply));
  if (denied) {
    on("verify");
    by.verify && by.verify.classList.add("failed");
    return; // nothing past Verify runs
  }

  // Password passed.
  on("verify");
  on("check");
  // Only a fully successful command fulfils and returns details.
  if (kind === "ok") { on("fulfil"); on("details"); }
}

/* ----- recovery console: send SMS ----- */
function initConsole() {
  $("#sms-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const from = $("#from-number").value.trim() || "+1-000-000-0000";
    const pw = $("#password").value;
    const cmd = $("#command").value.trim();
    if (!cmd) {
      toast("Type a command first, e.g. LOCATE or CONTACT Taylor.", "warn");
      return;
    }
    // This click is a real user gesture — the one chance to unlock the
    // AudioContext so a later SOUND ON can actually make noise (autoplay policy).
    if (typeof ensureAudio === "function") ensureAudio();

    // The borrowed phone sends one SMS: "<password> <command>"
    const smsText = `${pw} ${cmd}`.trim();
    const sendBtn = $("#send-btn");
    sendBtn.disabled = true;            // brief guard while the async work runs
    sendBtn.classList.add("sending");   // shows a "Sending…" state via CSS
    const isLocate = cmd.toUpperCase().startsWith("LOCATE");
    // LOCATE can take up to 8s for a real GPS fix — show a locating skeleton.
    if (isLocate) showLocating();

    const { reply, kind } = await handleSMS(from, smsText);
    sendBtn.disabled = false;
    sendBtn.classList.remove("sending");

    // If this was a LOCATE, light up the map panel from the resolved coords.
    const dev = Database.state.device;
    if (isLocate && dev.resolvedCoords) {
      renderMap({
        coords: dev.resolvedCoords,
        live: dev.resolvedLive,
        label: dev.resolvedLive
          ? "Current device location (real GPS fix)"
          : (dev.poweredOn ? dev.liveLocation : dev.lastKnownLocation),
      });
    }

    toast(reply, kind);
    if (typeof notify === "function") notify(reply);  // also surface as a real OS notification if opted in
    lightSequence(cmd, reply, kind);                  // light the UML sequence checklist
    refreshAll();
  });
}
