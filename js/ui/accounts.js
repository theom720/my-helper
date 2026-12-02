/* ui/accounts.js — the Account tab controller.
 *
 * Renders three things against the self-contained Accounts layer (accounts.js):
 *   1. a registration form (create an owner account),
 *   2. the list of accounts on this device (with role + delete),
 *   3. an admin recovery panel (reset a locked-out account's password).
 *
 * Globals used: $ / $$ / toast (ui/helpers.js), Accounts (accounts.js),
 * Validate (models.js). No core login/console state is touched here.
 */

"use strict";

function initAccounts() {
  const listEl = typeof $ !== "undefined" ? $("#account-list") : null;
  if (!listEl) return; // panel not present → nothing to wire

  const esc = (s) =>
    String(s == null ? "" : s).replace(/[&<>"]/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  const sel = $("#admin-account");

  function render() {
    const accts = Accounts.all();
    listEl.innerHTML = accts.length
      ? accts.map((a) => `
          <div class="acct-row">
            <div>
              <b>${esc(a.name)}</b>
              <span class="pill ${a.role === "admin" ? "good" : "warn"}">${esc(a.role)}</span><br />
              <span class="muted small">${esc(a.phone)} · ${esc(a.email)}${a.failed ? ` · ${a.failed} failed` : ""}</span>
            </div>
            <button class="btn danger" data-del="${esc(a.id)}">Delete</button>
          </div>`).join("")
      : '<p class="muted small">No accounts yet.</p>';

    if (sel) {
      const owners = accts.filter((a) => a.role !== "admin");
      sel.innerHTML = owners.length
        ? owners.map((a) => `<option value="${esc(a.id)}">${esc(a.name)} (${esc(a.phone)})</option>`).join("")
        : '<option value="">No owner accounts to reset</option>';
    }

    listEl.querySelectorAll("[data-del]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const r = Accounts.remove(btn.dataset.del);
        if (!r.ok && r.reason === "last-admin") toast("You cannot delete the last admin.", "warn");
        else if (r.ok) toast("Account deleted.", "ok");
        render();
      });
    });
  }

  // Live strong-password hint on the registration field.
  const regPw = $("#reg-password");
  const regHint = $("#reg-hint");
  if (regPw && regHint) {
    regPw.addEventListener("input", () => {
      if (!regPw.value) { regHint.textContent = ""; regHint.className = "hint"; return; }
      const good = Validate.validatePassword(regPw.value);
      regHint.textContent = good ? "Strong password" : "Needs upper, lower, number, special, and 8+ characters.";
      regHint.className = "hint " + (good ? "good" : "bad");
    });
  }

  // Register a new owner account.
  const regForm = $("#register-form");
  if (regForm) {
    regForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const errsEl = $("#reg-errors");
      const res = await Accounts.register({
        name: $("#reg-name").value.trim(),
        phoneNumber: $("#reg-phone").value.trim(),
        email: $("#reg-email").value.trim(),
        password: $("#reg-password").value,
      });
      if (!res.ok) {
        errsEl.innerHTML = res.errors.map((x) => `<li>${esc(x)}</li>`).join("");
        return;
      }
      errsEl.innerHTML = "";
      regForm.reset();
      if (regHint) { regHint.textContent = ""; regHint.className = "hint"; }
      toast("Account created. You could now log in from any phone.", "ok");
      render();
    });
  }

  // Admin recovery: reset a selected account's password.
  const adminForm = $("#admin-form");
  if (adminForm) {
    adminForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const msg = $("#admin-msg");
      const res = await Accounts.adminReset(
        $("#admin-pw").value,
        $("#admin-account").value,
        $("#admin-newpw").value
      );
      if (res.ok) {
        msg.textContent = "Password reset. The owner can log in with the new password.";
        msg.className = "good";
        $("#admin-newpw").value = "";
        render();
      } else if (res.reason === "admin-auth") {
        msg.textContent = "Wrong admin password.";
        msg.className = "bad";
      } else if (res.errors) {
        msg.textContent = res.errors.join(" ");
        msg.className = "bad";
      } else {
        msg.textContent = "Could not reset that account.";
        msg.className = "bad";
      }
    });
  }

  render();
}
