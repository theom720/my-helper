/* ui/landing.js — the public landing screen + the section tabs.
 *
 * initLanding() gates what shows FIRST: landing visible, login gate + app hidden.
 *   "Open the demo" hides the landing and reveals the (unchanged) login gate;
 *   the masthead logo returns to the landing. No login/app logic is touched.
 * initTabs() wires the Setup / Console / History / Guide tab switching.
 *
 * Globals used: $ / $$ (ui/helpers.js).
 */

"use strict";

/* ----- tabs ----- */
function initTabs() {
  $$(".tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      $$(".tab").forEach((b) => {
        b.classList.toggle("active", b === btn);
        b.setAttribute("aria-selected", b === btn ? "true" : "false");
      });
      const target = btn.dataset.tab;
      $$(".panel").forEach((p) => p.classList.toggle("active", p.id === target));
    });
  });
}

/* ----- public landing / home screen ----- */
function initLanding() {
  const landing = $("#landing");
  const gate = $("#login-gate");
  const open = $("#landing-open");
  const home = $("#home-btn");
  if (!landing || !gate) return;

  const showLanding = () => { landing.hidden = false; gate.hidden = true; };

  // Start on the landing, with the login gate hidden underneath it.
  showLanding();

  // "Open the demo" → reveal the existing login gate (still prefilled).
  if (open) {
    open.addEventListener("click", () => {
      landing.hidden = true;
      gate.hidden = false;
      const pw = $("#login-password");
      if (pw) pw.focus();
    });
  }

  // Logo = Home: back to the landing from anywhere.
  if (home) home.addEventListener("click", showLanding);
}
