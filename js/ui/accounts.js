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

  // Today's key — same rule the stats layer uses.
  const today = () => (typeof todayKey === "function" ? todayKey() : new Date().toISOString().slice(0, 10));

  // Format a stored createdAt into a readable date (or "demo seed" for seeded/invalid).
  function fmtRegistered(x) {
    if (x === "seeded" || x == null) return "demo seed";
    const d = new Date(x);
    return isNaN(d.getTime()) ? "demo seed" : d.toLocaleDateString();
  }

  // Write the six aggregate numbers into their stat cards.
  function renderStats() {
    const s = Accounts.stats();
    const put = (id, n) => { const el = $("#" + id); if (el) el.textContent = String(n); };
    put("stat-total", s.total);
    put("stat-active", s.active);
    put("stat-suspended", s.suspended);
    put("stat-requests", s.requestsToday);
    put("stat-failed", s.failedToday);
    put("stat-atlimit", s.atLimit);
  }

  function render() {
    const accts = Accounts.all();
    const t = today();

    const rows = accts.map((a) => {
      const reqToday = (a.dailyCount && a.dailyCount.date === t) ? a.dailyCount.count : 0;
      const lastFail = a.failedLog && a.failedLog.length
        ? new Date(a.failedLog[a.failedLog.length - 1].at).toLocaleTimeString()
        : "—";
      const rolePill = a.role === "admin"
        ? ` <span class="pill good">${esc(a.role)}</span>` : "";
      const statusPill = `<span class="pill ${a.status === "suspended" ? "warn" : "good"}">${esc(a.status)}</span>`;

      let actions;
      if (a.role === "admin") {
        actions = `<button class="btn danger" data-del="${esc(a.id)}">Delete</button>`;
      } else {
        const toggleLabel = a.status === "active" ? "Suspend" : "Reactivate";
        actions =
          `<button class="btn" data-toggle-status="${esc(a.id)}" data-current="${esc(a.status)}">${toggleLabel}</button>` +
          `<button class="btn" data-reset-daily="${esc(a.id)}">Reset daily limit</button>` +
          `<button class="btn danger" data-del="${esc(a.id)}">Delete</button>`;
      }

      return `<tr>
        <td>${esc(a.name)}${rolePill}</td>
        <td>${esc(a.email)}</td>
        <td>${esc(a.phone)}</td>
        <td>${esc(fmtRegistered(a.registered))}</td>
        <td>${statusPill}</td>
        <td>${reqToday} of 3</td>
        <td>${a.failed} · ${esc(lastFail)}</td>
        <td>${actions}</td>
      </tr>`;
    }).join("");

    listEl.innerHTML = accts.length
      ? `<table class="data accounts-table">
          <thead><tr>
            <th>Name</th><th>Email</th><th>Phone</th><th>Registered</th>
            <th>Status</th><th>Requests today</th><th>Failed attempts</th><th>Actions</th>
          </tr></thead>
          <tbody>${rows}</tbody>
        </table>`
      : '<p class="muted small">No accounts yet.</p>';

    if (sel) {
      const owners = accts.filter((a) => a.role !== "admin");
      sel.innerHTML = owners.length
        ? owners.map((a) => `<option value="${esc(a.id)}">${esc(a.name)} (${esc(a.phone)})</option>`).join("")
        : '<option value="">No owner accounts to reset</option>';
    }

    renderStats();

    // Rebind row actions after each render (same pattern as the old data-del wiring).
    listEl.querySelectorAll("[data-del]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const r = Accounts.remove(btn.dataset.del);
        if (!r.ok && r.reason === "last-admin") toast("You cannot delete the last admin.", "warn");
        else if (r.ok) toast("Account deleted.", "ok");
        render();
      });
    });

    listEl.querySelectorAll("[data-toggle-status]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const next = btn.dataset.current === "active" ? "suspended" : "active";
        const r = Accounts.setStatus(btn.dataset.toggleStatus, next);
        if (r.ok) toast(next === "suspended" ? "Account suspended." : "Account reactivated.", "ok");
        else toast("Could not change account status.", "warn");
        render();
      });
    });

    listEl.querySelectorAll("[data-reset-daily]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const r = Accounts.resetDailyLimit(btn.dataset.resetDaily);
        if (r.ok) toast("Daily limit reset.", "ok");
        else toast("Could not reset the daily limit.", "warn");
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
