/* ui/helpers.js — tiny shared DOM helpers for the browser UI layer.
 *
 * $ / $$        — querySelector / querySelectorAll-as-array shorthands.
 * escapeHtml    — escape user text before it goes into innerHTML.
 * toast         — pop a transient notification in the #toasts host.
 *
 * Loaded FIRST of the ui/* scripts because every other UI file uses these as
 * globals. No module.exports guard — the Node harness never loads the UI layer
 * (there is no document in Node).
 */

"use strict";

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );
}

/* ----- toast notifications ----- */
function toast(text, kind) {
  const host = $("#toasts");
  if (!host) return;
  const el = document.createElement("div");
  el.className = "toast " + (kind || "");
  el.textContent = text;
  host.appendChild(el);
  // Trigger the enter transition, then auto-dismiss.
  requestAnimationFrame(() => el.classList.add("show"));
  setTimeout(() => {
    el.classList.remove("show");
    setTimeout(() => el.remove(), 300);
  }, 4200);
}
