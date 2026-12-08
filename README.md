# apkat-app · Personal Device Management – Admin Dashboard

A production-ready web admin dashboard for a private Android device-management system, built on **Firebase Authentication** and the **Firebase Realtime Database**. This repository is phase 1: the dashboard and the backend contract. The Android (Kotlin) app is a later phase and connects to the same database using the contract in [`docs/ANDROID_INTEGRATION.md`](docs/ANDROID_INTEGRATION.md).

- Plain HTML, CSS and ES modules. **No build step.**
- Firebase modular SDK v10 loaded from the official `gstatic.com` CDN.
- Deploys to **Firebase Hosting** or **GitHub Pages**, and runs from any static file server.

## Features

| Area | What it does |
|---|---|
| **Overview** | Live totals for users, devices, online/offline, device-reported granted/denied permissions and pending requests, recent registrations, recent admin activity, and a per-permission status breakdown. Everything is computed from the database; there are no demo numbers. |
| **Users & Devices** | Searchable, filterable, sortable and paginated table (name, user ID, email, phone, device ID, model, Android version, app version, online/offline, last active, registration date, actions). Email and phone are optional (device users sign in anonymously) and show "—" when absent. |
| **User profile** | Tabs for **Profile**, **Device**, **Permissions**, **Telemetry** (only with explicit consent) and **History** (device-reported permission/consent changes, requests and admin actions). |
| **Permission Management** | A fully dynamic **Permission Registry**: add, edit, enable/disable, archive/restore, delete (type-to-confirm), reorder, categories, risk levels, special-settings flag, Android SDK range, icon. Includes **Seed defaults** (writes only missing entries), JSON import and export. |
| **Device Monitoring** | Presence plus consented health data (battery, storage, network) with filters for online, offline, inactive and consent. |
| **Permission Requests** | Send *Request permission* or *Show explanation* commands, follow the lifecycle `PENDING → DELIVERED → USER_APPROVED / USER_DENIED / EXPIRED / CANCELLED`, cancel requests, and expire overdue ones. |
| **Activity Logs** | Append-only audit trail. Every admin write is committed **atomically with its log entry**. Filter, search and export to CSV. |
| **Admin Settings** | Theme (system, light or dark), data retention with a preview-then-confirm cleanup, default request expiry, account deletion, FCM readiness and schema information. |

**The key design rule:** components never name a specific permission. Add an entry to `/deviceManagement/permissionRegistry` from the dashboard, an import, or the Firebase console, and it appears right away on every user's Permissions tab, in request dialogs, on the Overview breakdown and in filters.

**Honest controls:** the dashboard never claims to grant or revoke an Android permission. Admins can only (a) switch a per-user **app feature flag** (`featureEnabled`) and (b) send a **request** to the device. Only the user can grant a permission, on their phone, and only the Android app reports the real status (`deviceStatus`). The Security Rules enforce this.

## Project structure

```
index.html                 Login page
app.html                   Dashboard shell (hash router)
css/                       tokens.css (design tokens, light/dark) · base · components · layout
js/
  config/firebase.js       Firebase init (public web config)
  vendor/                  Pinned Firebase SDK re-exports (one place to change the version)
  services/                Firebase operations, kept apart from the UI
    paths.js               DB paths, enums, schema version (the contract)
    listeners.js           Shared, reference-counted listener manager (no duplicate listeners)
    connection.js          .info/connected, offline banner, server clock offset
    auth.js · users.js · registry.js · commands.js · logs.js · settings.js · theme.js · db.js
  lib/                     Pure logic (model.js, format.js), unit-tested
  components/              dom, icons, table, permissionCard, modal/confirm, toast, feedback
                           (skeleton/empty/error), form (schema form), controls, sidebar, requestDialog
  views/                   overview, users, userProfile, permissions, monitoring, requests, logs, settings
  router.js · app.js · login.js · theme-init.js
data/permission-registry.seed.json   The 15 default registry entries
database.rules.json        Realtime Database Security Rules
firebase.json · .firebaserc          Hosting + rules deploy config (project: apkat-app)
docs/                      DATABASE.md · ANDROID_INTEGRATION.md · SECURITY.md
tests/model.test.js        Unit tests (node --test)
```

## Setup

You need a Firebase project (this repo is configured for **`apkat-app`**) and, for deployment, the [Firebase CLI](https://firebase.google.com/docs/cli) (`npm i -g firebase-tools`, then `firebase login`).

### 1. Turn on the sign-in providers
Firebase console → **Authentication** → **Sign-in method**:
- **Email/Password** → Enable. Used only by **admins** to sign in to this dashboard.
- **Anonymous** → Enable. Used by the **Android app** (from 1.0.2), which has no login or sign-up screen and signs each device in silently. Device users therefore usually have **no email**: the dashboard shows "—" for it, falls back to name, phone or User ID, and shows the sign-in method on the user's Profile tab. Reinstalling the app or clearing its data creates a new anonymous user record.

### 2. Create the Realtime Database
Firebase console → **Realtime Database** → **Create database**. The config expects `https://apkat-app-default-rtdb.firebaseio.com`. Start in **locked mode**.

### 3. Deploy the Security Rules
```bash
firebase deploy --only database
```
Or paste `database.rules.json` into console → Realtime Database → **Rules** → Publish.

### 4. Add the first admin (manual, by design)
Admins cannot be created from the client. The rules make `/deviceManagement/admins` read-only for every client, so the first admin has to be created by someone with console access:

1. Console → **Authentication** → **Users** → **Add user** (email and password). Copy the **User UID**.
2. Verify the email address. Either sign in once on the dashboard and use **Resend verification email**, or use the Admin SDK (`admin.auth().updateUser(uid, { emailVerified: true })`). Unverified accounts are refused by both the UI and the rules (`auth.token.email_verified`).
3. Console → **Realtime Database** → **Data**. Add this under the root:
   ```json
   {
     "deviceManagement": {
       "admins": {
         "PASTE_USER_UID": { "role": "admin", "status": "active", "email": "you@example.com", "name": "Your Name" }
       }
     }
   }
   ```
   To disable an admin later, set `status` to `"disabled"`. Their open dashboard session signs out immediately.

### 5. Sign in and seed the registry
Open the dashboard, sign in, go to **Permission Management** and click **Seed defaults**. This writes only the default entries that are missing, so running it again is safe. SMS and Call Logs are seeded **disabled** because Google Play restricts them. Enable them only if your app has an approved use case.

### 6. (Optional) Authorised domains
If you host somewhere other than Firebase Hosting (for example GitHub Pages), add that domain under Authentication → **Settings** → **Authorized domains** (for example `sanjay-devo.github.io`).

## Run locally

Any static server works, but ES modules need `http://`, not `file://`:
```bash
npx http-server . -p 5173 -c-1     # or: python3 -m http.server 5173
# open http://localhost:5173
```
`localhost` is an authorised domain by default.

Checks and tests:
```bash
npm run check                         # node --check on every JS file
npm test                              # unit tests for the data model (Node 18+)
npm i --no-save jsdom && npm run test:smoke   # end-to-end UI smoke test against an in-memory Firebase fake
npm install && npm run test:rules     # Security Rules contract tests on the Database Emulator (Java 11+)
```
`test:rules` replays the Android app's writes (anonymous user, atomic permission/consent/history
updates, telemetry consent, Stop all sharing, commands, account deletion) against
`database.rules.json` on the Firebase Database Emulator. Behind an HTTP proxy, unset
`HTTP_PROXY`/`HTTPS_PROXY` for this command so the SDK can reach the local emulator.

## Deploy

**Firebase Hosting** (hosting and rules together):
```bash
firebase deploy                     # or: firebase deploy --only hosting,database
```
`firebase.json` serves the repo root, excludes docs and tests, and sets security headers, including a Content-Security-Policy that allows only `self` plus the Firebase and gstatic origins.

**GitHub Pages:** serve from the `main` branch, root folder. All paths are relative, so the `/apkat-app/` sub-path works. Remember step 6.

## Documentation
- [`docs/DATABASE.md`](docs/DATABASE.md): full schema with example JSON, write ownership and versioning
- [`docs/ANDROID_INTEGRATION.md`](docs/ANDROID_INTEGRATION.md): the exact contract the Kotlin app must follow
- [`docs/SECURITY.md`](docs/SECURITY.md): threat model, rules walkthrough, data minimisation and retention

## Notes
- The Firebase web config in `js/config/firebase.js` is public client configuration, not a secret. Access is enforced by Authentication and the Security Rules. Never commit service-account keys or the FCM server credentials.
- Deleting a user's data from the dashboard does not delete their Firebase Authentication account. Remove that in the console, or with the Admin SDK in a Cloud Function.
