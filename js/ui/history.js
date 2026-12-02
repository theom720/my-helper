/* ui/history.js — renders the activity log, failed-attempts log, SMS chat
 * thread, and the daily-cap status readout from Database.state.
 *
 * Exposes renderLogs() as a global (called by refreshAll in ui/device.js and
 * by the console after each send). Uses $ / escapeHtml from ui/helpers.js and
 * todayKey from models.js, both globals in the browser.
 */

"use strict";

/* ----- logs & SMS chat thread ----- */
function renderLogs() {
  const act = Database.state.activityLog;
  const fail = Database.state.failedLog;
  const msgs = Database.state.messagesList;

  $("#activity-log").innerHTML = act.length
    ? act.map((e) => `<li><time>${e.time}</time><span>${escapeHtml(e.message)}</span></li>`).join("")
    : `<li class="empty">No authenticated commands yet.</li>`;

  $("#failed-log").innerHTML = fail.length
    ? fail.map((e) => `<li><time>${e.time}</time><span>${escapeHtml(e.reason)}</span></li>`).join("")
    : `<li class="empty">No failed attempts logged.</li>`;

  // SMS as a real chat thread. messagesList is newest-first, so render reversed
  // for natural top-to-bottom reading; dir drives bubble side.
  const thread = $("#sms-thread");
  if (msgs.length) {
    thread.innerHTML = msgs
      .slice()
      .reverse()
      .map(
        (e) => `
      <div class="bubble ${e.dir === "out" ? "out" : "in"}">
        <div class="bubble-text">${escapeHtml(e.text)}</div>
        <div class="bubble-meta">${e.dir === "out" ? "device" : escapeHtml(e.from)} · ${e.time}</div>
      </div>`
      )
      .join("");
    thread.scrollTop = thread.scrollHeight;
  } else {
    thread.innerHTML = `<div class="thread-empty">No messages yet. Send a command from the console.</div>`;
  }

  const c = Database.state.smsCount;
  const used = c.date === todayKey() ? c.count : 0;
  $("#cap-status").textContent = `${used} / 3 commands used today`;
}
