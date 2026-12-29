# LIFE OS setup on Windows and iPhone

Project **lifeos-d0e7a**. Keep Firebase on Spark and leave billing disabled everywhere. Stop if a service asks for a paid upgrade. Free quotas can pause service. Your PC and internet still need power and connectivity. Firebase Hosting serves the front end. The existing Python API handles data access, scheduling, AI, calendar sync and notifications. Cloud Run is unavailable on Spark. [Firebase plans](https://firebase.google.com/docs/projects/billing/firebase-pricing-plans)

## 1. Get into the website first

1. Open [Firebase Authentication](https://console.firebase.google.com/project/lifeos-d0e7a/authentication/providers) with the Google account that owns the project. If prompted, click **Get started**. In **Sign-in method**, add or select **Google**, enable it, choose the support email, and save. [Google provider setup](https://firebase.google.com/docs/auth/web/google-signin)
2. Under **Authentication → Settings → Authorized domains**, add `localhost` if missing. Enter just the hostname. Keep the default Firebase domains. [Authorized domains](https://firebase.google.com/docs/auth/web/email-link-auth)
3. Open File Explorer, go to `D:\Goodshit` and double-click **Configure Google Login.cmd**. Enter the Gmail address you want to allow and press Enter. This saves only the address in data/owner-email.txt. If the script reports an existing owner, check FIREBASE_OWNER_EMAIL and FIREBASE_OWNER_UID in the server environment.
4. Visit [LIFE OS](http://localhost:8000). If the page is unreachable, double-click **Start LIFE OS.cmd** once and leave its window open. Choose **Continue with Google** and select the same account. Allow the sign-in popup. Your existing data should appear.
5. Under Firebase **Authentication → Users**, find the approved email and copy its **User UID** for step 4. The UID is different from the project ID, app ID and email.

If you see CONFIGURATION_NOT_FOUND, confirm Google sign-in is enabled in this exact Firebase project. If the domain is unauthorized, use localhost instead of 127.0.0.1. If the account is denied, compare the approved address with the account selected in the popup. The former private access key no longer unlocks the app.

## 2. Enable optional voice AI

1. In [Groq API Keys](https://console.groq.com/keys), revoke the key previously shared in chat. Create a fresh key on a free account with no billing. Check [free plan limits](https://console.groq.com/docs/rate-limits).
2. Double-click **Configure Voice.cmd**. Paste the fresh key into the hidden prompt and press Enter. No characters appear as you paste. This saves it to the private .env file. Never send the key in chat.
3. Refresh LIFE OS → **Menu → Settings → Voice and AI**. Enable Groq and optionally transcript review. Groq receives submitted audio, prompts and relevant context. Keep this off if you prefer browser dictation. Keep ENABLE_LOCAL_AI=0.
4. Tap **Tap to answer**, say “Kal subah 8 baje gym aur 10 baje DSA practice”, stop and inspect the transcript, date and both times. Try correcting a time. Discard this test plan. Repeat on each device where you want cloud voice.

## 3. Pick one deployment route

**A. Recommended for reminders at ₹0**. Run a single API on your own Windows PC with Firebase Hosting and Firestore. Install [Tailscale](https://tailscale.com/download) on the PC and iPhone and sign into the same personal network. Personal has a free tier. [Pricing](https://tailscale.com/pricing)

In PowerShell run the following command after installing Tailscale. Complete the HTTPS setup if prompted. Use Serve, which keeps access within your private network. Avoid public port forwarding.

```powershell
tailscale serve --bg 8000
tailscale serve status
```

Copy the displayed HTTPS origin, for example `https://your-pc.your-network.ts.net`, without the trailing slash. This is your **API origin**. Your devices must be connected to Tailscale. A browser may ask permission to access the local network. Verify connectivity on both devices before relying on it. [Tailscale Serve](https://tailscale.com/docs/reference/tailscale-cli/serve)

**B. If your PC must be off**. A free [Render web service](https://render.com/docs/deploy-fastapi) can host the API. Connect a private Git repository containing only the backend source and requirements.txt at its root. Keep the backend folder intact. Exclude data, .env, credentials and all private files. Choose Python and the Free instance. Use the build command `pip install -r requirements.txt` and start command `python -m uvicorn backend.main:app --host 0.0.0.0 --port $PORT --workers 1`. Configure the server variables from steps 4–5 before starting the service. Use the assigned HTTPS web service URL as your API origin. This service can sleep after 15 idle minutes, so reminders and Google sync can be late or missed. [Render free limits](https://render.com/docs/free)

Use exactly one running API for your Firestore workspace. Never start both routes on the same data.

## 4. Prepare the database and notifications

1. Open [Firestore Database](https://console.firebase.google.com/project/lifeos-d0e7a/firestore). Create the **(default)** database in Standard edition, choose a suitable nearby location and select **Production mode**. If one already exists, check its contents and rules before continuing. This app expects a dedicated database with direct browser reads and writes denied. Do not replace rules for another app. [Firestore setup](https://firebase.google.com/docs/firestore/quickstart)
2. In [Firebase project settings](https://console.firebase.google.com/project/lifeos-d0e7a/settings/cloudmessaging), open **Cloud Messaging → Web configuration → Web Push certificates**. Generate a key pair if missing. Copy the public key. Check the Firebase Cloud Messaging API and FCM Registration API are enabled for this project. [Web push setup](https://firebase.google.com/docs/cloud-messaging/js/client)
3. Install [Google Cloud CLI](https://cloud.google.com/sdk/docs/install) and reopen PowerShell. Run these commands on your private PC with the Google account that administers the project. Complete the browser prompts. These local Application Default Credentials let the Python server and migration tool access Google services. Keep them private. [ADC login](https://docs.cloud.google.com/sdk/gcloud/reference/auth/application-default/login)

```powershell
Set-Location D:\Goodshit
gcloud config set project lifeos-d0e7a
gcloud auth application-default login
gcloud auth application-default set-quota-project lifeos-d0e7a
```

4. Stop the current LIFE OS server before importing. Use Ctrl+C in the window that launched it. If it was started hidden, identify only this project's process before stopping it. Do not stop unrelated Python processes.

```powershell
Get-NetTCPConnection -LocalPort 8000 -State Listen |
  ForEach-Object { Get-CimInstance Win32_Process -Filter "ProcessId = $($_.OwningProcess)" } |
  Select-Object ProcessId, CommandLine
```

If the command is the LIFE OS uvicorn process for backend.main:app, use `Stop-Process -Id <verified-number>` with the actual number. Back up the whole data folder to a private location. Keep the backup off GitHub.

5. In the same PowerShell window set your owner UID. Preview the migration before writing anything.

```powershell
$env:FIREBASE_OWNER_UID = 'YOUR_USER_UID'
.\.venv\Scripts\python.exe -m backend.migrate_firebase
```

Check the counts, project and owner UID. Only when you are ready to upload personal records into an empty workspace, run the next command once. Leave the local database in place as a backup. The importer skips device registrations and OAuth credentials and clears Google record links. Reconnecting to a populated calendar can duplicate existing events.

```powershell
.\.venv\Scripts\python.exe -m backend.migrate_firebase --apply
```

6. For route A, open or create `D:\Goodshit\.env` in a text editor. Preserve existing values, including any Groq settings. Update each setting once. Replace all sample values. For route B, enter the same settings in Render Environment instead of changing the local server. Also copy LIFE_CLOUD_ENABLED=1 and the fresh GROQ_API_KEY privately if using Groq there.

```dotenv
LIFE_FIREBASE=1
FIREBASE_OWNER_UID=YOUR_USER_UID
FIREBASE_VAPID_PUBLIC_KEY=YOUR_PUBLIC_WEB_PUSH_KEY
ENABLE_LOCAL_AI=0
```

For route B, local gcloud credentials do not transfer to Render. Prefer workload identity where available. If using a service account, create one dedicated to this project with Cloud Datastore User and Firebase Cloud Messaging API Admin access. Keep any JSON key outside the repository. Upload it as a Render secret file named firebase.json and set GOOGLE_APPLICATION_CREDENTIALS=/etc/secrets/firebase.json. This secret file is separate from the public Hosting configuration file with the same name. Never use the Hosting file as credentials. [Firebase Admin credentials](https://firebase.google.com/docs/admin/setup) · [Render secrets](https://render.com/docs/configure-environment-variables)

## 5. Connect Google Calendar

Google login and Google Calendar require separate consent. You can skip this section and still use the built-in calendar.

1. Enable [Google Calendar API](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com?project=lifeos-d0e7a). Open [Google Auth Platform](https://console.cloud.google.com/auth/overview?project=lifeos-d0e7a). Complete Branding if needed, set support and contact emails, choose External for personal Gmail and add your email as a test user under Audience. Under Data Access add the scopes below. [Consent setup](https://developers.google.com/workspace/guides/configure-oauth-consent)

```text
https://www.googleapis.com/auth/calendar.events.owned
https://www.googleapis.com/auth/calendar.calendarlist.readonly
```

2. Under **Clients → Create client → Web application**, create a dedicated LIFE OS Calendar client. Add your exact API origin followed by `/api/google/callback` under Authorized redirect URIs. For local-only testing use `http://localhost:8000/api/google/callback`. Save the client ID and secret privately. [OAuth credentials](https://developers.google.com/workspace/guides/create-credentials)
3. In PowerShell from D:\Goodshit run `.\.venv\Scripts\python.exe -m backend.keys`. Copy only GOOGLE_TOKEN_KEY for the Firebase setup. Keep this encryption key stable. Set the following values in the API server environment. The redirect URI must match the Google entry exactly.

```dotenv
GOOGLE_CLIENT_ID=YOUR_CLIENT_ID
GOOGLE_CLIENT_SECRET=YOUR_CLIENT_SECRET
GOOGLE_TOKEN_KEY=YOUR_GENERATED_ENCRYPTION_KEY
GOOGLE_REDIRECT_URI=https://YOUR-API-HOST/api/google/callback
```

4. After deployment, open **Menu → Settings → Connect Google Calendar**, approve and select a calendar. Start with an empty dedicated calendar. Test creation, editing and deletion with a disposable event. An external app in Testing can require reconnection after seven days for Calendar access. [Google token expiry](https://developers.google.com/identity/protocols/oauth2)

## 6. Start the API and deploy Hosting

For route A, start **Start LIFE OS.cmd** under the same Windows account used for Google Cloud CLI. Leave it running. For route B, start the configured Render service. With LIFE_FIREBASE=1 the API no longer serves the local website at its root. Visit your API origin with `/api/calendar?anchor=2026-01-01&tz=UTC` appended. An unauthenticated request should return HTTP 401 with a sign-in message. A network error means the API is unreachable.

Run these commands in a new PowerShell window. Replace the placeholder with your own trusted API origin. Use exactly the HTTPS origin, with no trailing slash or path. The deployment builds the website and publishes the front end only. Never put API secrets in a NEXT_PUBLIC variable.

```powershell
Set-Location D:\Goodshit
$env:NEXT_PUBLIC_LIFE_API = 'https://YOUR-API-HOST'
npx.cmd firebase-tools@14 login
npx.cmd firebase-tools@14 deploy --only hosting --project lifeos-d0e7a
```

Open [your hosted LIFE OS](https://lifeos-d0e7a.web.app) after deployment, sign in and verify your records. If the API address changes, update the OAuth redirect in both places and rebuild Hosting. [Firebase Hosting deployment](https://firebase.google.com/docs/hosting/quickstart)

## 7. iPhone and background jobs

1. On route A, connect Tailscale. Open the hosted site in Safari, tap **Share → Add to Home Screen**, and enable **Open as Web App** if offered. Launch from the new icon and sign in. Home Screen web push requires iOS 16.4 or later. [WebKit guidance](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)
2. Open **Menu → Settings → Enable reminders here**, grant permission and test with a reminder a few minutes ahead. Put the phone to sleep and check delivery. Test microphone permission and Groq opt-in separately. If the browser does not support direct dictation, try keyboard dictation.
3. Add a test note from your PC and check it on the phone. Open clients refresh approximately every 15 seconds. Try a voice plan, edit it and check Google Calendar if connected.
4. The API itself runs the reminder and calendar jobs. On route A, leave the PC powered, online and awake. Set Windows sleep to Never while plugged in if appropriate. To start LIFE OS after login, press Win+R, enter `shell:startup`, and place a shortcut to **Start LIFE OS.cmd** in that folder. Start only one copy. This does not run before Windows login or during sleep or power loss. Check that Tailscale reconnects after a restart.

If you later return to local mode, stop the cloud API, restore LIFE_FIREBASE=0 and start LIFE OS again. New cloud records are not copied back automatically. Keep the original database and do not edit both copies independently.
