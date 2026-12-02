/* ui/setup.js — the first-run SETUP form + the demo reset controls.
 *
 * Owns:
 *   pwStrength(pw) — 0..5 score for the animated strength bar.
 *   initSetup()    — sync permission toggles, live password validation, and the
 *                    SETUP submit (owner register → hash password, store state).
 *   initReset()    — "Reset demo" (restore seed) and "Reset daily count".
 *
 * Globals used: $ / escapeHtml / toast (ui/helpers.js), Validate / Database
 * (models.js / storage.js), hashPassword (storage.js), logActivity (commands.js),
 * resetCap (commands.js), refreshAll (ui/device.js).
 */

"use strict";

/* ----- password-strength scoring (for the animated bar) ----- */
function pwStrength(pw) {
  if (!pw) return 0;
  let score = 0;
  if (pw.length >= 8) score++;
  if (/[A-Z]/.test(pw)) score++;
  if (/[a-z]/.test(pw)) score++;
  if (/[0-9]/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;
  return score; // 0..5
}

/* ----- SETUP form (first-run config) ----- */
function initSetup() {
  const p = Database.state.permissions;
  $("#perm-location").checked = p.location;
  $("#perm-ringer").checked = p.ringer;
  $("#perm-lock").checked = p.lock;
  $("#perm-contacts").checked = p.contacts;

  const pwInput = $("#setup-password");
  const hint = $("#pw-hint");
  const bar = $("#pw-bar");
  // Live strong-password validation + animated strength bar.
  pwInput.addEventListener("input", () => {
    const score = pwStrength(pwInput.value);
    bar.dataset.score = String(score);
    if (!pwInput.value) {
      hint.textContent = "";
      hint.className = "hint";
      return;
    }
    if (Validate.validatePassword(pwInput.value)) {
      hint.textContent = "Strong password ✓";
      hint.className = "hint ok";
    } else {
      hint.textContent =
        "Needs 8+ chars with upper, lower, number, and special character.";
      hint.className = "hint bad";
    }
  });

  $("#setup-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const payload = {
      name: $("#setup-name").value,
      phoneNumber: $("#setup-phone").value,
      password: $("#setup-password").value,
    };
    const errors = Validate.validateRegistration(payload);
    const errBox = $("#setup-errors");
    if (errors.length) {
      errBox.innerHTML = errors.map((x) => `<li>${escapeHtml(x)}</li>`).join("");
      errBox.className = "errors show";
      return;
    }
    errBox.className = "errors";
    errBox.innerHTML = "";

    // User.register — commit to the Database. The password is HASHED with real
    // crypto before storage; the plaintext never touches Database.state.
    const s = Database.state;
    s.userDetails.name = payload.name.trim();
    s.userDetails.phoneNumber = payload.phoneNumber.trim();
    s.userDetails.pw = await hashPassword(payload.password); // { salt, hash, iterations }
    s.permissions = {
      location: $("#perm-location").checked,
      ringer: $("#perm-ringer").checked,
      lock: $("#perm-lock").checked,
      contacts: $("#perm-contacts").checked,
    };
    s.features = {
      locate: $("#feat-locate").checked,
      sound: $("#feat-sound").checked,
      lock: $("#feat-lock").checked,
      contact: $("#feat-contact").checked,
    };
    Database.save();
    logActivity("SETUP completed. Owner registered and password hashed (PBKDF2).");

    $("#setup-done").className = "reply show ok";
    $("#setup-done").textContent =
      `Setup complete for ${s.userDetails.name}. Password stored as a salted hash. Send a test command from the Recovery console tab.`;
    refreshAll();
  });
}

/* ----- demo reset ----- */
function initReset() {
  $("#reset-demo").addEventListener("click", async () => {
    await Database.reset();
    initSetup(); // re-sync setup toggles to seed values
    const mp = $("#map-panel"); if (mp) mp.classList.remove("show");
    refreshAll();
    toast("Demo reset to default seed data.", "ok");
  });
  $("#reset-cap").addEventListener("click", () => {
    resetCap();
    refreshAll();
    toast("Daily command count reset to 0.", "ok");
  });
}
