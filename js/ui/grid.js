/* ui/grid.js — animated "gravity well" wireframe grid background.
 *
 * A faint green wireframe grid on a full-screen canvas that bends toward the
 * cursor like a gravity well and pulses behind it. Purely decorative: the
 * canvas is fixed, sits behind the content, ignores pointer events, and it
 * respects prefers-reduced-motion (falls back to a static grid, no animation).
 *
 * No dependencies. Classic <script>; initGrid() is called from the bootstrap.
 */

"use strict";

function initGrid() {
  const canvas = document.getElementById("grid-bg");
  if (!canvas || !canvas.getContext) return;
  const ctx = canvas.getContext("2d");
  const reduce = typeof matchMedia === "function" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches;

  const GAP = 44;            // grid spacing in CSS px
  const LINE = "rgba(34,197,94,0.2)";
  let w = 0, h = 0, dpr = 1;

  // The "well" eases toward the cursor; when idle it drifts on a slow path.
  const well = { x: innerWidth / 2, y: innerHeight / 2, tx: innerWidth / 2, ty: innerHeight / 2 };
  let idle = 0, last = 0;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = innerWidth; h = innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w + "px";
    canvas.style.height = h + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (reduce) drawStatic();
  }
  window.addEventListener("resize", resize);

  window.addEventListener("pointermove", (e) => {
    well.tx = e.clientX; well.ty = e.clientY; idle = 0;
  }, { passive: true });

  // Pull a point toward the well, scaled by an inverse-square falloff → the
  // lines bend into a smooth funnel around the cursor (the gravity well).
  function warp(px, py, strength, R2, out) {
    const dx = well.x - px, dy = well.y - py;
    const f = strength / (1 + (dx * dx + dy * dy) / R2);
    out[0] = px + dx * f;
    out[1] = py + dy * f;
  }

  const p = [0, 0];

  function drawStatic() {
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = "rgba(34,197,94,0.14)";
    ctx.lineWidth = 1;
    for (let y = 0; y <= h; y += GAP) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    for (let x = 0; x <= w; x += GAP) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
  }

  function frame(t) {
    if (!last) last = t;
    const dt = Math.min(50, t - last); last = t; idle += dt;

    // No cursor for a bit → drift the well so the background stays alive.
    if (idle > 2200) {
      const s = t * 0.00016;
      well.tx = w * (0.5 + 0.32 * Math.cos(s));
      well.ty = h * (0.5 + 0.26 * Math.sin(s * 1.3));
    }
    well.x += (well.tx - well.x) * 0.08;
    well.y += (well.ty - well.y) * 0.08;

    const pulse = 1 + 0.22 * Math.sin(t * 0.0035);
    const strength = 0.46 * pulse;        // how hard the grid bends
    const R = 200, R2 = R * R;           // reach of the well

    ctx.clearRect(0, 0, w, h);
    ctx.lineWidth = 1;
    ctx.strokeStyle = LINE;

    // PAD extra cells beyond every edge so the warp never pulls the grid off a corner.
    const PAD = 4;
    const nx = Math.ceil(w / GAP) + 1, ny = Math.ceil(h / GAP) + 1;
    for (let j = -PAD; j <= ny + PAD; j++) {        // horizontal lines
      ctx.beginPath();
      for (let i = -PAD; i <= nx + PAD; i++) { warp(i * GAP, j * GAP, strength, R2, p); i === -PAD ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1]); }
      ctx.stroke();
    }
    for (let i = -PAD; i <= nx + PAD; i++) {         // vertical lines
      ctx.beginPath();
      for (let j = -PAD; j <= ny + PAD; j++) { warp(i * GAP, j * GAP, strength, R2, p); j === -PAD ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1]); }
      ctx.stroke();
    }

    // Pulsing glow right behind the cursor.
    const gr = 72 + 26 * (0.5 + 0.5 * Math.sin(t * 0.0035));
    const g = ctx.createRadialGradient(well.x, well.y, 0, well.x, well.y, gr);
    g.addColorStop(0, "rgba(34,197,94,0.28)");
    g.addColorStop(1, "rgba(34,197,94,0)");
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(well.x, well.y, gr, 0, Math.PI * 2); ctx.fill();

    requestAnimationFrame(frame);
  }

  resize();
  if (reduce) { drawStatic(); return; }
  requestAnimationFrame(frame);
}
