# InThePocket

*Practice. Groove. Improve.*

A drum practice tool combining a precision metronome with structured exercise mode for method-book practice. Built for the specific needs of drummers working through rudimental method books (Stick Control, Syncopation, Master Studies, etc.) but useful for any musician who needs a flexible metronome with session tracking.

**Status:** Active development. Free to use, no account required: your practice data stays in your browser unless you choose to sign in with Google to sync it across devices.

## Features

### Free mode — general-purpose metronome
- BPM, time signature, subdivision controls
- Configurable accent patterns
- Click dropout (scheduled or random) for internalizing tempo
- Tempo ramp for pushing speed gradually
- Rep counter with target reps and auto-stop
- Session logging with per-exercise tempo history

### Exercise mode — structured practice
- Pre-loaded exercise sets with drum notation
- Auto-advance through exercises on rep target
- Count-in between exercises
- Notation highlighting with the current note
- Multi-bar pattern support
- Per-exercise completion tracking
- Per-set position and tempo persistence

### Build or bring your own exercises
The app ships with a small set of foundational rudimental patterns. You can create your own sets two ways:

- **In-app editor** — build sets visually: add sections and exercises, set the meter/subdivision/tempo, and tap out the sticking on a click-to-edit grid with a live notation preview. Duplicate a bundled set to start from an editable copy. (Library → *New set*, or *Manage sets* → duplicate/edit.)
- **JSON import** — if you own a method book (Stick Control, Syncopation, Master Studies, etc.), transcribe your copy into a JSON file using the documented schema and import it. Imported sets stay in your browser — they are never uploaded to any server.

A schema reference is built into the app (Library → *Schema reference*) so you can transcribe without reading the source code.

## Tech Stack

- React + TypeScript + Vite
- Tailwind CSS
- Zustand (state)
- Dexie (IndexedDB)
- Firebase Auth + Firestore Lite (optional Google sign-in and sync; loaded only when used)
- VexFlow (notation rendering)
- Web Audio API (timing)
- @dnd-kit (drag-to-reorder in the editor)

All data is stored locally in your browser via IndexedDB and localStorage, and the app works offline. Signing in with Google is optional: it syncs your practice history, progress, per-set state and imported sets to your account so they follow you across browsers and devices. There's no server code of our own; sync uses Firebase. (The deployed version also uses anonymous Vercel Web Analytics for page-view counts — see [Privacy](#privacy).)

## Running Locally

```bash
git clone https://github.com/eric-cobb/drum-practice-metronome.git
cd drum-practice-metronome
npm install
npm run dev
```

Requires Node 18+ and a modern browser (Chrome, Firefox, Safari, or Edge from the last few years — Web Audio and IndexedDB are used). No installation needed to use the app once it's running.

The dev server runs on `localhost:5174` by default.

### Optional: Google sign-in and sync

Without Firebase config the app is local-only and the Account section in Settings is hidden. To turn sign-in and sync on, create a Firebase project (Authentication → Google provider; a Firestore database), then put its web config in `.env.local` (not committed):

```bash
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=...
VITE_FIREBASE_PROJECT_ID=...
VITE_FIREBASE_STORAGE_BUCKET=...
VITE_FIREBASE_MESSAGING_SENDER_ID=...
VITE_FIREBASE_APP_ID=...
```

Deploy the Firestore security rules (`firestore.rules`) once, after `npx firebase-tools login`, and update `.firebaserc` if you use your own project:

```bash
npm run deploy:rules
```

To develop against local emulators instead of a real project (needs Java), run `npm run emulators` in one terminal and `npm run dev:emulator` in another. See [`PLAN-account-sync.md`](./PLAN-account-sync.md) for how sync works.

## Building for Production

```bash
npm run build
npm run preview  # to preview the production build locally
```

The `dist/` folder contains a static site that can be hosted on any static-file host (GitHub Pages, Vercel, Netlify, Cloudflare Pages, etc.).

## Project Documentation

Architecture, specification, and design decisions are documented in:

- [`CLAUDE.md`](./CLAUDE.md) — project conventions, tech stack, build phasing
- [`SPEC.md`](./SPEC.md) — functional requirements
- [`ARCHITECTURE.md`](./ARCHITECTURE.md) — technical design, including the Web Audio scheduler pattern
- [`DESIGN-v2.md`](./DESIGN-v2.md) — visual design language, information architecture, and component patterns (`DESIGN-v1-archive.md` is the superseded original, kept for history)
- [`PLAN-account-sync.md`](./PLAN-account-sync.md) — how the optional Google sign-in and sync work

These documents are the source of truth for what the app does and how it's built.

## Content Distribution Policy

The patterns in `src/data/exercises/` are either original work or public-domain rudimental vocabulary. Method-book content (e.g., the curated exercise sequence of *Stick Control for the Snare Drummer*) is copyrighted and is not included in the distribution — users who own the book are encouraged to transcribe their own copy via the in-app import flow.

If you want to contribute additional bundled exercises, please make sure they are either your own original work or content you have explicit permission to distribute. See [`CONTRIBUTING.md`](./CONTRIBUTING.md) for details.

## Privacy

This app is designed to keep your practice data on your device unless you choose otherwise. Specifically:

- **Without an account, all practice data stays in your browser.** Session history, exercise progress, imported exercise sets, and app settings are stored in your browser's local storage (IndexedDB and localStorage) and are not sent to any server.
- **Signing in is optional.** If you sign in with Google, your session history (including the timing summary of MIDI-tracked sessions), exercise progress, per-set position and tempos, and imported exercise sets are synced to a Google Firebase (Firestore) database for this app, under your account. Firebase also keeps your Google account's basic profile (name, email address, photo) so it can sign you in. Settings like theme, sound, and your MIDI drum map, and per-hit MIDI logs, stay in the browser.
- **Only your account can read or write your synced data.** Firestore security rules (`firestore.rules`) limit each signed-in user to their own records. As the administrator of the Firebase project, I could technically access the database through the Firebase console; I don't look at it, and it is never shared or sold.
- **No tracking pixels.** There are no third-party trackers, no advertising scripts, no fingerprinting, no cookies set for tracking purposes. Google's sign-in only loads when you choose to sign in.
- **Anonymous usage analytics via Vercel Web Analytics.** The deployed version of the app uses Vercel's built-in analytics to count page views and see roughly where visitors come from (country, referring site, browser). This data is anonymous — no personal identifiers, no cookies, nothing that could identify an individual user. It exists so I can tell whether the app is being used and where the audience is, which is useful for deciding what to build next. You can verify this in Vercel's documentation. If you run the app locally via `npm run dev`, no analytics are collected at all.
- **Your imported exercise sets are yours alone.** Method-book transcriptions you import via the in-app file picker live in your browser, and in your account only if you sign in. They are never shared or visible to other users. If you want to share a transcription with a friend who also owns the book, use the in-app export feature — you control where the JSON goes.
- **Deleting synced data.** Deleting a session in the app removes its contents from your account too (a marker remains so other devices delete it as well). To remove everything, use **Settings → Account → Delete my synced data**: it permanently deletes every record stored under your account, then signs you out. You choose whether this browser keeps its copy. Other browsers you're signed in on keep theirs until you sign out there too. Firebase's sign-in record (your Google name, email and photo) isn't removed by this; use the feedback link in the app if you want that gone as well.
- **Signing out on a shared computer.** When you sign out you can also remove this browser's copy of your practice data (sessions, MIDI hit logs, progress, imported sets and set positions). Your account keeps its copy.

## License

MIT — see [`LICENSE`](./LICENSE) for the full text. The MIT license applies to the application code. User-imported exercise content is the property of whoever transcribed it and is not covered by this license.

## Acknowledgments

Built with Claude Code. Designed by a drummer for drummers.
