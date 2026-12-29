# LIFE OS · Personal workspace

## Firebase web configuration

Before either website build, copy `web/.env.example` to `web/.env.local` if that file is missing. Set `NEXT_PUBLIC_FIREBASE_API_KEY` to the web API key for the LIFE OS web app in Firebase Project settings. The browser receives this public identifier at build time. Configure the same environment variable on a hosted build service. Keep private credentials in the server environment. For a different Firebase project, update the other web app identifiers, server project ID, Hosting target and allowed domains together.

## Private Firebase deployment

For Firestore storage on this PC without web deployment, set LIFE_LOCAL_FIRESTORE=1 and LIFE_FIREBASE=0 after the import. The local website stays at http://localhost:8000 with Google login. Firestore becomes the primary database and requires internet and Application Default Credentials on startup. The original data/life.db remains a snapshot. Stop this instance before running the hosted API. Set both flags to 0 only to go back to the old local snapshot.

Local mode stays independent and uses the original SQLite database. No account or file is automatically copied. Hosting and the API are separate. Keep the Firebase project on Spark. Leave billing off. A reachable HTTPS server is required for API requests, and persistent availability is required for timely reminders and Google polling.

1. In lifeos-d0e7a, enable Google in Firebase Authentication and create the default Firestore database in locked mode. The supplied firestore.rules deny all direct client reads and writes across this database. Deploy those rules only on a dedicated project after checking existing rules. Server access uses Application Default Credentials with Firestore data permissions and, if needed, FCM send permission. Keep credentials out of web, source control and chat.
2. Set FIREBASE_OWNER_UID on the server to the Google account's Firebase Authentication UID. A first Google login can create the Auth user even before the API is available. The server accepts only the configured UID with a verified Google identity. Use the UID from the Authentication users list. Authentication sign-in does not grant calendar access.
3. With the server stopped, preview the source via `python -m backend.migrate_firebase`. After authorizing the transfer and checking the target UID, run `python -m backend.migrate_firebase --apply` once against an empty workspace. This imports records, attachments and history from data/life.db. It skips settings, tokens and device registrations. Resolve Google conflicts first. Link Google separately and check for duplicate events before selecting a calendar. Existing Google IDs are cleared. Do not run both copies as independent writers after cutover.
4. Run one API process with LIFE_FIREBASE=1 and ENABLE_LOCAL_AI=0. Set GOOGLE_REDIRECT_URI to the HTTPS API origin plus /api/google/callback. Set FIREBASE_VAPID_PUBLIC_KEY to the public web push key from Firebase Cloud Messaging. Reauthorize calendar and notifications on the hosted site. Keep Groq and OAuth secrets only on the API server.
5. Deploy Hosting from the root with NEXT_PUBLIC_LIFE_API set to the trusted HTTPS API origin without a trailing slash. Run `npx firebase-tools@14 login` and `npx firebase-tools@14 deploy --only hosting --project lifeos-d0e7a`. The predeploy hook builds web/firebase-out. The local web/out remains separate. Only the two default Firebase domains are allowed by the API. Analytics stays off.

Firestore holds the persistent records under lifeOwners/{uid}/rows. A single API instance loads them into a temporary SQLite database at startup for scheduling, conflict checks and reports. Each transaction writes changed records in a Firestore batch with a revision precondition. Attachments use chunks. Keep imports below 9.2 MB encoded and 479 chunks per batch. If a commit cannot be verified the server stops accepting requests until restarted. Open clients refresh on focus and every 15 seconds. Do not use multiple replicas or edit documents manually.

For isolated tests, run `python -m pytest backend -q`. With a local Firestore emulator and FIRESTORE_EMULATOR_HOST set to its loopback address, run `python -m backend.emulator_check`. To check the hosted UI locally set LIFE_TEST_BUILD=1 and NEXT_PUBLIC_LIFE_API=https://api.invalid for the test only. Run `npm --prefix web run build:firebase` and `node web/firebase-test.cjs`. Clear both test variables before deploying.

## Open on this PC

Enable Google in Firebase Authentication for lifeos-d0e7a, and include localhost under Authorized domains. Run **Configure Google Login.cmd** once to set the only permitted Google address in data/owner-email.txt. The server can instead use FIREBASE_OWNER_EMAIL or FIREBASE_OWNER_UID. Restart the server when changing the owner to clear all existing sessions.

Run **Start LIFE OS.cmd** and visit [LIFE OS](http://localhost:8000). Select **Continue with Google**. Sign-in requires internet access. The local server checks a verified Google account using Firebase tokens and issues a private browser session. Your data stays in the existing local database. Sessions end after 30 days, a restart or Lock LIFE OS. The previous key is no longer accepted. Use the website for Google login. The legacy Expo wrapper is unsupported.

Use **New event** to add plans. Select a date and tap an agenda row to edit it. Day opens the selected day's agenda. Planner also includes a task inbox and automatic scheduling. The calendar and planner use the same records. Search covers 200 days before and 400 days after the selected date. Navigate to change that range. Week groups appointments in time order by date. On a phone, tap the date for the full list.

**Ask LIFE** supports the five examples shown in the dialog. Suggestions use your device's hours in Settings. Requests are parsed locally with chrono-node and deterministic scheduling rules. Review the title, dates, duration and zone before confirming. The default duration is an hour. Overlaps block assistant writes. Manual saves allow an explicit override. Recurring conflict checks cover the first year. Browser speech recognition or keyboard dictation can use the device provider. No paid AI service is configured.

## Voice check-ins

Home asks one written question at a time. Tap **Tap to answer**, speak and press the square to finish. Cancel drops the recording. **Type instead** also works with keyboard dictation. Browser recognition depends on the browser and language and may send audio to the browser vendor. Change English or Hindi in Menu → Settings. Built-in rules handle common phrases in English, Hindi and Hinglish. They can mishear names and times, so always check the preview.

- Say “Aaj DSA karna hai aur gym jaana hai”. Choose a priority and give your available time. Unscheduled extras go into Planner.
- Say “Plan tomorrow” for existing inbox tasks. Tasks that do not fit stay in the inbox.
- On review, say “Gym at 7 PM”, “Remove the second” or “No”. Say “Yes” or “Haan” to save. A conflict blocks the complete batch.
- Say “I am procrastinating” for a five-minute start. The focus timer lives in this browser tab. Use Menu → Evening check-in to report progress.
- Say “Remember that I like quiet mornings” to save a preference. Use Menu → Today for the dashboard, Memory for notes and Progress for weekly reports.

Cloud features are optional and off by default. For a strict zero-cost setup, leave them off. Only if you have a provider account with billing disabled, set LIFE_CLOUD_ENABLED=1 and GROQ_API_KEY in the private server .env file, restart and opt in on each device under Settings. The app cannot check the account’s billing plan. Groq receives submitted audio for transcription and text with relevant context for AI replies. The backend does not save recordings. The built-in commands need no AI key. Keep ENABLE_LOCAL_AI=0.

## The ten modules

Use the left sidebar on desktop. On a narrow phone screen, tap **More** to access the rest of the modules.

1. **Assistant** uses built-in scheduling commands, memory and search. General AI is currently disconnected. Try “Remember that I prefer quiet mornings”, “Set goal Read five books”, “Add task Revise arrays”, “Complete Revise arrays” or “What should I focus on?”. Review edits before saving. Conversations persist. The model can make mistakes and cannot take actions by itself.
2. **Planner** ranks inbox tasks by priority then due date. Choose a date, preview Auto-plan and confirm. The planner uses half-hour start slots, skips conflicts and keeps tasks that do not fit in the inbox. Scheduled tasks move into calendar entries. The private target reminder stays attached. Set your planning hours in Settings.
3. **Career** loads remote openings on demand from [Remotive](https://remotive.com/remote-jobs/api), caches them locally for six hours and supports direct searches. Save applications, change stages, choose follow-up times, create interview events, compare résumé text with a job description and save drafts. No automatic submissions.
4. **Learning** includes a starter lesson, practice activity and recall question in each of eleven subjects. Add personal resources, study plans and calendar blocks. Log one session per plan per day.
5. **Habits** supports seven-day check-ins, streaks, weekly targets and goals with target dates.
6. **Family & pets** uses shared event types for family dates, household duties and pet care. Repetition and reminders use the calendar editor.
7. **Notes** indexes titles, tags and note text. Pin notes and attach one document up to 5 MB per note. Stored files require an authenticated session. File contents are not indexed or sent to AI. Storage is in the life_entries table alongside task and module records.
8. **Notifications** shows pending work, upcoming events, overdue responsibilities and scheduled alerts. Dismissal lasts through today. Actual device notifications require permission. See delivery options below.
9. **Reports** calculates weekly totals, a seven-day activity chart and previous-week comparisons from the live records. Save reflections in Notes. Historical numbers reflect changes and deletions to underlying records.
10. **Calendar** shares events across all these views. See optional Google setup below.

## Personal deployment

Local model inference is disabled by default. The existing model files remain on disk. No cloud AI provider is connected and no notes or conversations are sent to an AI service. The app runs on this PC until a hosting location is chosen. A separate hosted backend and persistent database are needed to use LIFE OS with this PC turned off.

## Local setup on another Windows PC

Python 3.12, Node 22.14+ and npm were used here. From the project root in PowerShell:

```powershell
py -3.12 -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
Set-Location web
npm.cmd ci
npm.cmd run build
Set-Location ..
.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 --no-access-log
```

Next.js exports web/out. FastAPI serves both the site and API from one origin. Run a single server worker. Sessions and the synchronization lock are process-local. Rebuild after editing the web source and restart the server after backend or environment changes. Keep data, keys, .env and database backups private. Event contents are stored in the local database, so use disk encryption and protect the Windows account. This is a single-owner installation.

## Optional configuration

Copy .env.example to .env and set only what you need. Empty defaults use local SQLite and disable Google and push integrations. Optional remote job discovery only fetches public listings when selected. Generate optional Google encryption and web push keys once with `.venv\Scripts\python.exe -m backend.keys` in a private terminal. Save only the required values in .env. Do not post keys in chat or replace them while connected.

### PostgreSQL

Use an existing empty database or set POSTGRES_PASSWORD to a private URL-safe value and run `docker compose up -d db` with Docker running. Set DATABASE_URL to `postgresql+psycopg://life:YOUR_PASSWORD@127.0.0.1:5432/life`. Tables are created on startup. The local data file and PostgreSQL are separate. Changing databases does not move existing events. Back up data/life.db before switching. The calendar_events table stores events, recurrence and sync metadata. calendar_settings stores encrypted Google tokens, sync position, request receipts and device registrations. external_history stores external changes. Deleted events are retained as tombstones.

### Google Calendar

Create a Google OAuth web client with Calendar API enabled. For the local web app register exactly `http://localhost:8000/api/google/callback`. For phone use set the corresponding trusted HTTPS callback on both sides. Supply GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI and GOOGLE_TOKEN_KEY. No Google credentials belong in the clients.

In Settings connect Google, consent in your browser, then explicitly select one calendar you own. Access covers listing calendars and reading/writing owned events. The app only syncs the chosen calendar. Use an empty dedicated calendar for the first run if you want to avoid mixing existing entries. Existing LIFE OS events are uploaded, existing Google events are imported, and later edits and deletions flow both ways. Independent existing copies with different IDs are not automatically merged. External invitations, special event types and complex repeat rules are read-only. Unsupported recurrence forms may show only the first occurrence.

The server uses [Google incremental sync](https://developers.google.com/workspace/calendar/api/guides/sync) every three minutes, plus Sync now. It tracks IDs, versions and deletions, retries after failures and shows simultaneous changes for explicit resolution. Disconnect stops sync, attempts revocation and retains local copies. Reconnect the same calendar to resume. Verify changes on both sides with disposable events before using a personal calendar. Do not enable paid billing for this project.

### iPhone website

Use Safari with a trusted HTTPS address for the same private website. Localhost works only on the host PC. No public address or App Store account is included.

### Reminders

Enable notifications separately on each device. The browser can issue reminders with the page open. For background web push, set VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT (a mailto contact), then grant permission on localhost or HTTPS. The service worker receives reminders from the running server. Supported endpoints include Chrome FCM, Firefox and Apple Web Push. The server checks every 25 seconds with a five-minute grace window.

Without a native push project, the iPhone bridge schedules the next 60 local notifications on refresh. Open the app after changes elsewhere to reschedule them. For remote push use a signed Expo build with your own project ID and configured Apple push credentials. No signing, paid account, cloud build or deployment has been initiated. Do not purchase these for the ₹0 local path. Reminders can show titles on lock screens. Check for duplicate Google-side alerts if both apps notify.

## Verification

```powershell
.venv\Scripts\python.exe -m pytest -q backend
node web/smoke.cjs
Set-Location mobile
.\node_modules\.bin\expo.cmd export --platform ios
```

The browser test uses Chrome, port 18746 and an isolated temporary database. It writes Calendar-1440.png and Calendar-390.png with test events. Backend tests use SQLite, mocked Google and push transports, and PostgreSQL schema compilation. The iOS export is a JavaScript bundle, not a signed installable IPA. Live Google, PostgreSQL, remote push and physical-device testing require their respective environments. The workflow test also covers all ten screens at desktop and mobile widths and writes LIFE-1440.png and LIFE-390.png.
