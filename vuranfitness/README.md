# Vuran Fitness

A personal workout tracker, installable as a PWA, served at https://berkayvuran.com/vuranfitness/.
Plain ES2022 modules with no build step and no framework. The backend is Supabase (Postgres with row level
security, e-mail sign-in for a single user). The only runtime dependency is the vendored supabase-js in
`vendor/supabase.js`, so the app boots offline after the first visit.

## Run locally

From the repository root:

```sh
python3 -m http.server 8000
```

Open http://127.0.0.1:8000/vuranfitness/?mock=1. The `mock=1` flag swaps the Supabase adapter for an
in-memory one, so no network traffic leaves the page. Without the flag the app talks to the real backend.

The service worker (`sw.js`, scope `/vuranfitness/`) precaches the whole shell (every file in its `SHELL` list)
as one release and serves it cache-first, so a launch never mixes files of two releases. While developing, use a
private window or DevTools, Application, "Update on reload".

## Deploy

Before every deploy run, from the repository root:

```sh
node vuranfitness/tools/bump-sw.mjs
```

It writes `VERSION` in `sw.js` from a hash of the shell files, which makes installed apps download the new release
as a whole. The test suite (`tests/sw.test.mjs`) fails when `VERSION` is stale or when a file under `app/`,
`styles/`, `vendor/` or `icons/` is missing from `SHELL`; a new file must be added to `SHELL` first.

## Tests

```sh
node --test 'vuranfitness/tests/*.test.mjs'   # engine and other unit tests (node:test)
node vuranfitness/tests/e2e/run.mjs      # Playwright end to end, mock adapter (iPhone 13 Mini WebKit + desktop Chromium)
```

## Backend setup (one time, by the owner, in this order)

1. Supabase, Authentication, Users: **Add user** (e-mail and password, tick "Auto Confirm User").
   Authentication, Sign In / Providers, Email: turn off "Allow new users to sign up".
2. SQL Editor: run `supabase/schema.sql` from this repo, then your program seed (a private SQL file kept
   outside the repo). The seed looks up the single user in `auth.users` and aborts unless exactly one exists.
   Besides `slots`, `rest` and `chart`, the program config may carry `restSeconds` (seconds per group and for
   warm-ups) and `warmupReps` (rep labels per warm-up count, e.g. `{"3": ["a","b","c"], "2": ["a","b"]}`); the
   app falls back to its own rest defaults and shows warm-up weights only when a key is missing.
3. Optional: store the credentials in the macOS Keychain as `claude-vuranfitness` (account = e-mail,
   password) so the end to end suite can also run against the real backend.

The workflow `.github/workflows/supabase-keepalive.yml` reads the public `heartbeat` table once a day so the
free Supabase project does not pause. It fails until step 2 has created that table.

## On-device checklist (iPhone)

Open https://berkayvuran.com/vuranfitness/ in Safari, Share, **Add to Home Screen**, then check:

- [ ] It opens full screen from the home screen icon (no Safari bars).
- [ ] The screen stays on during a session (Screen Wake Lock; in a home-screen app it needs iOS 18.4 or later).
- [ ] A set saved with Wi-Fi and mobile data off is kept, and syncs once the connection is back.
- [ ] The rest beeps are audible (the ring/silent switch can mute web audio, so check with it on ring).
- [ ] The status bar clock is readable on the light and the dark theme (status bar style "default").

Known limitation: iOS does not play the end-of-rest beep while the screen is locked or the app is in the
background. The wake lock is there so the screen does not lock during a session; the rest timer itself is
based on timestamps and stays correct either way.
