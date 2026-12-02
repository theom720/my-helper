/* sw.js — service worker for "My Helper".
 *
 * WHAT THIS DOES (in plain language):
 *   1. On install, it downloads and saves ("precaches") every file the app
 *      needs to run — the "app shell". That is index.html, the CSS, the two
 *      JS files, the manifest, and the icon.
 *   2. On every network request, it answers from the cache first. If the file
 *      is in the cache, the browser never has to touch the network — so the app
 *      works fully OFFLINE after the first visit.
 *   3. On activate, it deletes any older cache (from a previous version of the
 *      app) so stale files don't pile up.
 *
 * The SMS "transport" and the server are still SIMULATED — this just makes the
 * static files available offline; it does not add any real networking.
 *
 * ponytail: plain cache-first, no Workbox, no build. Bump CACHE to ship updates.
 */

"use strict";

// Change this string whenever the app files change, to force a fresh cache.
// v5: split the monolith js/app.js into storage/models/commands + ui/* modules,
// so the shell now lists every js file that index.html loads.
const CACHE = "my-helper-v10";

// The app shell: paths are relative so the worker scopes correctly under
// /my-helper/ on GitHub Pages. "./" is the start URL (index.html).
const SHELL = [
  "./",
  "index.html",
  "css/styles.css",
  "js/data.js",
  "js/storage.js",
  "js/models.js",
  "js/commands.js",
  "js/ui/helpers.js",
  "js/ui/history.js",
  "js/ui/device.js",
  "js/ui/console.js",
  "js/ui/setup.js",
  "js/ui/login.js",
  "js/ui/landing.js",
  "js/ui/pwa.js",
  "js/accounts.js",
  "js/ui/accounts.js",
  "js/ui/grid.js",
  "js/app.js",
  "manifest.webmanifest",
  "assets/icon.svg",
];

// INSTALL: open the cache and store every shell file up front.
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL))
  );
  // Activate this new worker immediately instead of waiting for old tabs to close.
  self.skipWaiting();
});

// ACTIVATE: delete any cache that isn't the current version.
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    )
  );
  // Take control of open pages right away so they use this worker.
  self.clients.claim();
});

// FETCH: try the cache first; if the file isn't cached, fall back to the network.
// We only handle GET (you can't meaningfully cache a POST). The Google Font link
// is a cross-origin request; if it's offline and uncached, it just fails softly
// and the app falls back to its system font stack — no crash.
self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  event.respondWith(
    caches.match(event.request).then((hit) => hit || fetch(event.request))
  );
});
