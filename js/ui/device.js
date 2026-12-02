/* ui/device.js — the target-phone mockup controller.
 *
 * Owns:
 *   renderDevice()  — paint the phone screen (off / locked / ringing / home),
 *                     the state readouts, the PIN-unlock control, and the
 *                     stateful quick-command chips from Database.state.device.
 *   initPinPad()    — build the on-screen 1-9/clear/0/back keypad once.
 *   refreshAll()    — re-render device + logs (the one shared refresh the whole
 *                     UI calls). Declared here, used everywhere.
 *   PIN unlock + quick-chip + power-toggle wiring lives in initDevice().
 *
 * Globals used: $ / $$ / toast (ui/helpers.js), clockTime (models.js),
 * checkPin (commands.js), renderLogs (ui/history.js), and syncRing / stopRing /
 * buzz / ensureAudio (ui/pwa.js) — the latter are feature-guarded with
 * typeof === "function" so order between UI files never matters at runtime.
 */

"use strict";

/* ----- target phone mockup ----- */
function renderDevice() {
  const d = Database.state.device;
  const screen = $("#dev-screen");

  // Status bar clock stays live-ish (re-rendered on every action).
  const clk = $("#dev-clock");
  if (clk) clk.textContent = clockTime();

  // Pick which screen state to show: off / locked / ringing / home.
  let mode = "home";
  if (!d.poweredOn) mode = "off";
  else if (d.locked) mode = "locked";
  else if (d.soundProfile === "normal") mode = "ringing";
  screen.dataset.mode = mode;

  // Readouts (mirrors of device state, for the "home" card).
  $("#dev-power").textContent = d.poweredOn ? "ON" : "OFF";
  $("#dev-power").className = "val " + (d.poweredOn ? "good" : "bad");
  $("#dev-lock").textContent = d.locked ? "LOCKED" : "UNLOCKED";
  $("#dev-lock").className = "val " + (d.locked ? "bad" : "good");
  $("#dev-sound").textContent = d.soundProfile === "normal" ? "NORMAL" : "SILENT";
  $("#dev-sound").className = "val " + (d.soundProfile === "normal" ? "good" : "");
  $("#dev-loc").textContent = d.poweredOn ? d.liveLocation : d.lastKnownLocation;

  // PIN-unlock control only matters while locked.
  $("#unlock-form").style.display = d.locked ? "flex" : "none";

  // --- Stateful quick-command chips ---
  // SOUND chip: show the OPPOSITE action from current state so the label is
  // always "what clicking Send will do".
  const soundChip = $("#chip-sound");
  if (soundChip) {
    if (d.soundProfile === "silent") {
      soundChip.textContent = "SOUND ON";
      soundChip.dataset.cmd  = "SOUND ON";
    } else {
      soundChip.textContent = "SOUND OFF";
      soundChip.dataset.cmd  = "SOUND OFF";
    }
  }

  // LOCK chip: when unlocked show LOCK (normal fill-command behavior).
  // When locked show UNLOCK with a tooltip; clicking it focuses the PIN pad
  // instead of filling a command (no remote-unlock command exists by design).
  const lockChip = $("#chip-lock");
  if (lockChip) {
    if (d.locked) {
      lockChip.textContent          = "UNLOCK";
      lockChip.dataset.cmd          = ""; // cleared so the click handler branches
      lockChip.dataset.pinFocus     = "true";
      lockChip.title                = "Unlock with the device PIN";
    } else {
      lockChip.textContent          = "LOCK";
      lockChip.dataset.cmd          = "LOCK";
      lockChip.dataset.pinFocus     = "";
      lockChip.title                = "";
    }
  }

  // Keep the real ringtone in sync with the rendered state (ring iff the
  // ringing screen is showing). No-op outside the browser / when audio blocked.
  if (typeof syncRing === "function") syncRing();
}

function refreshAll() {
  renderDevice();
  renderLogs();
}

/* ----- functional on-screen PIN pad ----- */
function initPinPad() {
  const pad = $("#pin-pad");
  const input = $("#pin-input");
  if (!pad || !input) return;
  // Keys: digits 1-9, then Clear / 0 / Back.
  const keys = ["1","2","3","4","5","6","7","8","9","clear","0","back"];
  pad.innerHTML = keys
    .map((k) => {
      const label = k === "clear" ? "C" : k === "back" ? "⌫" : k;
      const cls = k === "clear" || k === "back" ? "pin-key alt" : "pin-key";
      return `<button type="button" class="${cls}" data-key="${k}" aria-label="${k === "clear" ? "Clear" : k === "back" ? "Backspace" : k}">${label}</button>`;
    })
    .join("");

  pad.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-key]");
    if (!btn) return;
    const k = btn.dataset.key;
    if (k === "clear") input.value = "";
    else if (k === "back") input.value = input.value.slice(0, -1);
    else if (input.value.length < 8) input.value += k;

    // Auto-submit the moment a full 4-digit PIN is entered (same verify path).
    if (input.value.length === 4) {
      $("#unlock-form").requestSubmit();
    }
  });
}

/* ----- PIN unlock form, quick-command chips, power toggle ----- */
function initDevice() {
  // PIN unlock on the target phone mockup. Both the on-screen pad and this form
  // submit land here, so they share one verify (checkPin).
  $("#unlock-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const entered = $("#pin-input").value;
    const d = Database.state.device;
    if (checkPin(entered, d.pin)) {
      d.locked = false;
      if (typeof stopRing === "function") stopRing(); // unlocking silences any active ring
      Database.save();
      logActivity("Device unlocked on-device with correct PIN.");
      toast("Phone unlocked with the correct PIN.", "ok");
    } else {
      // Wrong PIN: shake the pad, buzz if supported, and clear the entry.
      if (typeof buzz === "function") buzz([40, 30, 40]);
      const pad = $("#pin-pad");
      if (pad) { pad.classList.remove("shake"); void pad.offsetWidth; pad.classList.add("shake"); }
      toast("Wrong PIN. Phone stays locked.", "warn");
    }
    $("#pin-input").value = "";
    refreshAll();
  });

  // Quick-fill command buttons.
  // UNLOCK chip (chip-lock when device is locked) scrolls to and focuses the
  // on-device PIN pad instead of filling a command — there is intentionally no
  // remote-unlock command; unlocking is PIN-only.
  $$(".quick").forEach((b) =>
    b.addEventListener("click", () => {
      if (b.dataset.pinFocus === "true") {
        // Switch to Recovery console tab so the phone mockup is visible, then
        // scroll the PIN input into view and focus it.
        const consoleTab = document.querySelector('[data-tab="panel-console"]');
        if (consoleTab) consoleTab.click();
        const pinInput = $("#pin-input");
        if (pinInput) {
          pinInput.scrollIntoView({ behavior: "smooth", block: "center" });
          pinInput.focus();
        }
        return; // do NOT fill the command box
      }
      if (b.dataset.cmd) {
        $("#command").value = b.dataset.cmd;
        $("#command").focus();
      }
    })
  );

  // Build the on-screen PIN pad once.
  initPinPad();

  // Power toggle (demo control to exercise powered-off paths)
  $("#power-toggle").addEventListener("click", () => {
    const d = Database.state.device;
    d.poweredOn = !d.poweredOn;
    Database.save();
    refreshAll();
  });
}
