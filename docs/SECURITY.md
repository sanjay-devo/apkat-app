# Security

## Model

| Actor | How they are identified | What they can do |
|---|---|---|
| **Admin** | Firebase Auth user with a **verified email** and `deviceManagement/admins/{uid}/status == "active"` | Read all device-management data. Create and cancel commands. Set per-user feature flags. Manage the registry and settings. Delete user data. Every action is audit-logged. |
| **Device user** | Firebase **Anonymous** Auth user from app 1.0.2 (Email/Password before), UID = user key. It has no email, so it can never pass `isAdmin()` | Read and write only their own allowed subpaths. Read the registry and public settings. Update the status of their own commands. |
| **Anyone else** | (none) | Nothing. The root rule is deny. |

Admin status is decided **only by the Security Rules**. The UI repeats the same check so it can explain a refusal, but it is not trusted. A tampered client gains nothing.

## Rules walkthrough (`database.rules.json`)

- **Default deny** at the root. Unknown top-level children of `/deviceManagement` and unknown fields at every level are rejected (`$other: { .validate: false }`).
- **`isAdmin()`** = `auth != null && auth.token.email_verified === true && root.child('deviceManagement/admins/' + auth.uid + '/status').val() === 'active'`.
- **`admins`** can be read only by the admin themself and written by no client. Bootstrapping and changes happen in the Firebase console or with the Admin SDK. A compromised admin session therefore cannot create new admins or keep its access after being disabled. The dashboard also watches the admin record and signs out the moment `status` changes.
- **Users**: only the owner can read or write their own `profile`, `device`, `presence`, `consent`, `history` (append-only) and the device fields of `permissions/*`. Admins can read everything, and the only things they can write are `featureEnabled`, `featureUpdatedAt` and `featureUpdatedBy` (which must equal their own UID), plus deleting a whole user. **An admin cannot write `deviceStatus`**, so the dashboard cannot misrepresent a device permission.
- **Telemetry** is writable only while the user's own `consent/telemetry/granted == true`.
- **Commands**: admins can create (status must be `PENDING`, `requestedBy == auth.uid`, `expiresAt` in the future, `permissionId` must exist in the registry) or delete. All other changes are per-field transition rules. Admins may cancel an active command, or expire it after `expiresAt`. The device may deliver, approve or deny before `expiresAt`, and expire after it. No other change is possible.
- **Activity logs** are append-only (create or delete, never edit). `actorUid` must equal `auth.uid`, and `targetUid` must match the scope. Because each admin action and its log entry are written in **one atomic multi-path update**, an action cannot succeed without its audit record.
- **Validation** covers types, lengths, enums and timestamps (`<= now`). Registration date is immutable.
- **Indexes** are declared for the queries and retention scans that need them.

## Data minimisation

The system collects only what the dashboard shows:
- Profile (name; email and phone optional), basic device identity (app-generated device ID, manufacturer, model, Android/app versions), presence.
- Per-permission **status and consent** only.
- Optional telemetry (battery level and charging state, storage totals, network type), **only with explicit consent**, and erased when consent is withdrawn.

It **never** collects SMS contents, call logs or recordings, contact lists, notification contents, files, location history, or any credentials. The schema has no fields for them, and the rules reject unknown fields. SMS and Call Logs registry entries are seeded **disabled** because of Google Play's restricted-permission policy.

No passwords or secrets are stored in the database. Authentication is handled entirely by Firebase Auth.

**Anonymous device users (app 1.0.2+).** Anyone who installs the app gets an anonymous Firebase session, exactly as anyone could self-register with Email/Password before, so the rules are unchanged: a device user can only read and write its own `users/{uid}` and `commands/{uid}` subtrees plus the registry and public settings. Admin access still requires Email/Password with a verified email and an active `admins/{uid}` record. Clearing app data creates a new UID; stale anonymous records can be deleted from the dashboard, and unused anonymous Auth accounts can be cleaned up in the Firebase console.

## Client hardening

- All dynamic content is rendered with text nodes (no `innerHTML`), which prevents stored XSS from device-supplied strings.
- Firebase Hosting sends a strict **Content-Security-Policy** (scripts only from `self` and the Firebase/gstatic origins, `object-src 'none'`, `frame-ancestors 'none'`) plus `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy` and `Permissions-Policy`.
- Pages are marked `noindex`. Destructive actions need confirmation; deletes need type-to-confirm.
- Password reset shows the same message whether or not the account exists (no account enumeration).
- The Firebase web config in `js/config/firebase.js` is **public by design**. It identifies the project but grants no access. Service-account keys, FCM server credentials and Admin SDK code must never be added to this repository (`.gitignore` blocks `service-account*.json` and `.env`).

## Retention and deletion

- **Retention**: Admin Settings → *Data retention* sets `dataRetentionDays`. *Run cleanup now* previews and then deletes activity logs, finished commands and device history older than the cutoff. Active requests are never removed. Each cleanup is itself logged.
- **Account deletion (admin)**: removes `users/{uid}` and `commands/{uid}`, and optionally the user's audit-log scope, in one atomic write that records the deletion (UID only) in the system log. Delete the user's **Firebase Auth account** in the console or with the Admin SDK.
- **Account deletion (user)**: the rules let the signed-in device user delete their own `users/{uid}` and `commands/{uid}`, supporting in-app account deletion.

## Operational recommendations

1. Turn on **Firebase App Check** for the Realtime Database (reCAPTCHA Enterprise for web, Play Integrity for Android) once both clients are live.
2. Require strong passwords and consider enabling multi-factor authentication for admin accounts (Identity Platform).
3. Restrict the web API key in Google Cloud Console → Credentials to your Hosting and Pages domains.
4. Review **Activity Logs** regularly, and keep at least one export off-platform if you need long-term audit retention beyond `dataRetentionDays`.
5. Test rule changes with the Firebase Emulator Suite (`firebase emulators:start --only database`) before deploying.

## Reporting
Report security issues privately to the repository owner rather than opening a public issue.
