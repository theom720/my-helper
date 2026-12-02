/* ui/login.js — the owner login gate.
 *
 * initLogin() wires the gate's form to the SAME PBKDF2 verify the SMS pipeline
 * uses (Validate.validateRequirement), the "Enter demo" prefill, and the Lock
 * button that re-shows the gate. The gate starts hidden via the `hidden`
 * attribute; initLanding() reveals it when "Open the demo" is clicked.
 *
 * Globals used: $ (ui/helpers.js), Validate (models.js).
 */

"use strict";

/* ----- owner login gate: one verify path (Validate.validateRequirement → PBKDF2) ----- */
function initLogin() {
  const gate = $("#login-gate");
  const form = $("#login-form");
  const pw = $("#login-password");
  const demo = $("#login-demo");
  const err = $("#login-error");
  const lock = $("#lock-btn");
  if (!gate || !form) return;
  const showGate = () => { gate.hidden = false; err.classList.remove("show"); pw.focus(); };
  const hideGate = () => { gate.hidden = true; };
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const ok = await Validate.validateRequirement(pw.value); // case-sensitive PBKDF2 verify
    if (ok) { err.classList.remove("show"); hideGate(); }
    else { err.textContent = "Incorrect password. Try again."; err.classList.add("show"); }
  });
  demo.addEventListener("click", () => { pw.value = "Helper@2026"; form.requestSubmit(); });
  lock.addEventListener("click", showGate);
  // NOTE: no showGate() on boot — the public landing (initLanding) shows first
  // and reveals this gate when "Open the demo" is clicked. The gate still starts
  // hidden via the `hidden` attribute, so nothing shows the app early.
}
