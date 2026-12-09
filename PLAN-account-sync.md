# Plan: Google sign-in and account sync

Status: done. Phases 1-4 shipped in PRs 13, 14, 15 and the docs PR. Written 2026-12-08.

## Goal

Sign in with a Google account so your practice history and progress follow you
across browsers and devices. Signing in is optional: without an account the app
works exactly as it does today, entirely local.

## Decisions

- **Backend: Firebase.** Firebase Auth (Google provider) plus Firestore. The app
  stays a static site on Vercel; there's no server code of our own.
- **IndexedDB stays the working copy.** The app keeps reading and writing Dexie
  exactly as now, so it stays fast and fully offline. A sync layer copies
  changes to and from Firestore in the background. Firestore's own offline cache
  is off (memory cache only), so there's one local store, not two.
- **Firebase loads only when needed.** The SDK is imported dynamically the first
  time you press "Sign in", or at startup if you were signed in before. People
  who never sign in don't download it.
- **Merging is additive, so there's no "which copy wins?" prompt.** Sessions
  are only ever added, so two devices' histories union cleanly. Edits use the
  newest timestamp per field.

## What syncs

| Data | Today | Synced? | How it merges |
|---|---|---|---|
| Sessions (history) | Dexie `sessions` | Yes | Union by a stable `syncId`; note edits newest-wins; deletes via tombstones |
| Exercise progress | Dexie `exerciseProgress` | Derived, see below | Rebuilt from the merged session log, plus synced manual completions and resets |
| Per-set state (position, tempo, hand-set tempos, collapsed sections) | localStorage `metronome-set-states` | Yes | Newest-wins per set; `manualBpm` merges per exercise by its `at` time |
| Imported sets | Dexie `userSets` | Yes | Newest-wins per set; deletes via tombstones |
| MIDI hit logs | Dexie `hitLogs` | No (v1) | Large and per-hit; the session's performance summary does sync |
| MIDI drum map, latency calibration | localStorage `metronome-midi` | No | Device-specific by nature |
| Preferences, theme, Free-mode config, tours | localStorage | No (v1) | Candidates for later |

### Session identity

Sessions currently use Dexie's auto-increment `id`, which differs per device.
Each session gets a `syncId`, derived from the same fields the import dedupe
already uses: `startTime`, `mode` and `exerciseId`. Because it's deterministic,
a session that exists on two devices (for example, from importing the same
backup file on both) maps to the same Firestore document instead of
duplicating. Hit logs stay keyed by the local `id`.

### Progress becomes derived

`exerciseProgress` is a fold of sessions (`applySession`), plus two things that
aren't sessions: "Mark as completed" and "Reset progress". Syncing the progress
rows directly would double-count totals when two devices merge. Instead:

- Progress for a set is rebuilt from the merged session log.
- Manual completions sync as small records `{ setId, exerciseId, bpm, at }`,
  one per exercise. The newer record wins a merge; marking an exercise again
  folds in the earlier record's tempo unless there has been a reset since.
- A reset syncs as `{ setId, resetAt }`; the rebuild ignores sessions before it.
  This is what reset does today, since later sessions re-accumulate.

The Dexie table stays as a cache, so the UI code reading it doesn't change.

## Firestore layout

```
users/{uid}/sessions/{syncId}          Session fields + updatedAt (+ deleted: true)
users/{uid}/setStates/{setId}          SetState + updatedAt
users/{uid}/userSets/{setId}           UserSet + updatedAt (+ deleted: true)
users/{uid}/progressMarks/{key}        manual completions and set resets
```

`updatedAt` is a server timestamp, so the pull cursor isn't affected by device
clock differences.

Security rules: each user can read and write only `users/{their uid}/**`, with
basic size and shape checks. The rules file lives in the repo
(`firestore.rules`).

## Sync engine (`src/sync/`)

- **Outbox.** Every local write that should sync also adds an entry to a new
  Dexie `syncOutbox` table, in the same transaction. Pushes drain the outbox, so
  nothing is lost if the tab closes or the device is offline.
- **When it runs.** On sign-in, at startup, when the tab becomes visible again,
  when the browser comes back online, and a few seconds after a local change
  (debounced).
- **Pull.** Query each collection for `updatedAt > lastPulledAt`, merge into
  Dexie and localStorage, rebuild progress for the affected sets, and refresh
  the stores.
- **Pure merge functions** (`mergeSession`, `mergeSetState`, `rebuildProgress`)
  hold all of the conflict logic and are unit-tested without Firebase. The
  engine talks to Firestore through a small adapter interface, so tests can use
  an in-memory fake.

## Sign-in experience

- **Settings → Account:** "Sign in with Google", then your name and avatar,
  "Synced 2 min ago" (or "Offline, will sync later"), and "Sign out".
- **First sign-in** uploads everything this browser already has, then pulls
  whatever the account already has. On a second device, both histories merge.
- **Sign out** keeps this device's data by default, with an option to remove it,
  for shared computers.
- **Small indicator** in the sidebar (avatar plus sync state) once signed in.

## Setup you'd do in the Firebase console (about 15 minutes)

1. Create a Firebase project and add a web app.
2. Enable Authentication → Google provider.
3. Add the authorized domains: the Vercel domain and `localhost`.
4. Create a Firestore database in production mode.
5. Put the web config in Vercel environment variables (`VITE_FIREBASE_*`) and a
   local `.env.local`. These values identify the project but aren't secrets;
   the security rules are what protect the data. `.env.local` stays uncommitted.
6. Deploy the rules: `npx firebase deploy --only firestore:rules`.

## Risks and gotchas

- **Sign-in popups vs. redirects.** Popup sign-in is the default. When the app
  runs as an installed app on iOS, popups are unreliable, and redirect sign-in
  breaks in browsers that block third-party storage unless the auth domain
  is the app's own. The fix is a Vercel rewrite of `/__/auth/*` to the
  project's `firebaseapp.com` host, with `authDomain` set to the app's domain.
  Planned for phase 2.
- **Bundle size.** Auth plus Firestore is roughly 100 KB+ gzipped, which is why
  it loads lazily.
- **Free-tier limits** (50k reads / 20k writes per day) are far above one
  person's practice, even across several devices.
- **Scope change.** `CLAUDE.md` lists accounts and cloud sync as non-goals and
  says "No backend, no auth, no cloud sync"; the README privacy section promises
  no accounts. Both are updated as part of the work.

## Phases (one PR each)

1. **Local groundwork, no Firebase.** Dexie v5 migration: `syncId` backfill, a
   `syncOutbox` table, tombstones. Timestamps on set state, manual-completion
   and reset records, progress rebuilt from sessions. Pure merge functions with
   tests. No visible change; existing data migrates in place.
2. **Sign-in.** Lazy Firebase setup from env config, an Account section in
   Settings, sign in and out, the auth-domain rewrite. No data sync yet.
3. **Sync.** Push and pull engine, first-sign-in upload, sync status in Settings
   and the sidebar, retry and error handling. Tested with the in-memory fake,
   then by hand across two browsers.
4. **Docs and rules.** `firestore.rules`, README privacy section, `CLAUDE.md`
   scope, and a SPEC section on sync.

Later, if wanted: sync preferences; hit logs in Cloud Storage; live updates
while two devices are open at once (Firestore listeners).
