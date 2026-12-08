# Database schema (Realtime Database)

All application data lives under one root, **`/deviceManagement`**. Path builders and enums are defined once in [`js/services/paths.js`](../js/services/paths.js), and the Android app must use the same values. The rules in [`database.rules.json`](../database.rules.json) enforce every constraint listed here.

## Conventions

- **Keys are IDs, never array positions.** Users are keyed by their Firebase Auth UID. Permissions are keyed by `permissionId`. Commands and logs use push keys, which sort chronologically.
- **Timestamps** are epoch milliseconds written with `ServerValue.TIMESTAMP`. Rules reject timestamps in the future (`<= now`).
- **Global time display:** store timestamps as UTC epoch milliseconds only; never store a preformatted local date/time string. The dashboard formats dates with the browser's locale and timezone via Intl.DateTimeFormat / Intl.RelativeTimeFormat. CSV timestamps are exported in ISO 8601 UTC. Android should display the same instants in the device's current locale/timezone.

- **Enums** are UPPER_SNAKE_CASE strings. Unknown values are rejected.
- **Unknown fields are rejected** (`$other: { .validate: false }`). To add a field, update the rules first.
- **Leaf writes for shared nodes.** When two parties write different fields of one node (for example a permission state, where the device writes `deviceStatus` and the admin writes `featureEnabled`), write individual child paths with `update()` / `updateChildren()`. Never `set()` the parent node.

## Tree overview

```
deviceManagement/
  admins/{adminUid}                         console-managed; read by self only
  users/{uid}/
    profile                                 device user writes
    device                                  device user writes
    presence                                device user writes (onDisconnect)
    consent                                 device user writes
    permissions/{permissionId}              device: deviceStatus/consent/updatedAt/reportedBy · admin: featureEnabled/featureUpdatedAt/featureUpdatedBy
    telemetry                               device user writes, ONLY while consent.telemetry.granted == true
    history/{historyId}                     device appends; admin may delete (retention)
  permissionRegistry/{permissionId}         admin writes; any signed-in user reads
  commands/{uid}/{commandId}                admin creates/cancels; device updates status
  activityLogs/{uid | _system}/{logId}      admin appends (atomic with each action)
  systemSettings                            admin; systemSettings/public readable by any signed-in user
```

## admins/{adminUid}

```json
{ "role": "admin", "status": "active", "email": "you@example.com", "name": "Your Name" }
```
`isAdmin()` in the rules means: signed in, `auth.token.email_verified == true`, and `admins/{auth.uid}/status == "active"`. Clients can never write this node. `role` is kept for future use; every active admin currently has the same rights.

## users/{uid}

```json
{
  "profile": {
    "name": "Asha Rao",
    "email": "asha@example.com",
    "phone": "+91 90000 00001",
    "createdAt": 1765100000000,
    "updatedAt": 1765100000000
  },
  "device": {
    "deviceId": "3f2a…",
    "manufacturer": "Google",
    "model": "Pixel 8",
    "androidVersion": "14",
    "sdkInt": 34,
    "appVersion": "1.0.0",
    "appVersionCode": 1,
    "registeredAt": 1765100000000,
    "updatedAt": 1765100000000,
    "fcmToken": "e1Xy…",
    "fcmTokenUpdatedAt": 1765100000000
  },
  "presence": { "online": true, "lastActive": 1765100000000 },
  "consent": {
    "telemetry": { "granted": true, "updatedAt": 1765100000000 },
    "termsAcceptedAt": 1765100000000,
    "privacyPolicyVersion": "2026-01"
  },
  "permissions": {
    "camera": {
      "deviceStatus": "GRANTED",
      "consent": "GIVEN",
      "updatedAt": 1765100000000,
      "reportedBy": "device",
      "featureEnabled": true,
      "featureUpdatedAt": 1765100000000,
      "featureUpdatedBy": "ADMIN_UID"
    }
  },
  "telemetry": {
    "battery": { "level": 82, "charging": false },
    "storage": { "totalBytes": 128000000000, "freeBytes": 41000000000 },
    "network": { "type": "WIFI", "connected": true },
    "updatedAt": 1765100000000
  },
  "history": {
    "-Nx…": { "type": "PERMISSION_CHANGE", "permissionId": "camera", "from": "NOT_REQUESTED", "to": "GRANTED", "at": 1765100000000 }
  }
}
```

| Field | Rules |
|---|---|
| `profile` | Requires `name` (1–100 characters) and `createdAt`. `createdAt` cannot change once set. `email` ≤ 254, `phone` ≤ 32. |
| `device` | Requires `deviceId` (1–128). `sdkInt` 1–100. `fcmToken` ≤ 4096. |
| `presence` | `online` boolean, `lastActive` timestamp. |
| `permissions/{id}` | `id` matches `^[a-z][a-z0-9_]{1,63}$`. `deviceStatus` ∈ `GRANTED, DENIED, NOT_REQUESTED, UNAVAILABLE`. `consent` ∈ `GIVEN, DECLINED, WITHDRAWN, NOT_ASKED`. `reportedBy` must be `"device"`. |
| `telemetry` | Writable only while `consent/telemetry/granted == true`; deleting it is always allowed. `network.type` ∈ `WIFI, CELLULAR, ETHERNET, VPN, NONE, OTHER`. |
| `history/{id}` | Append-only for the device. `type` ∈ `PERMISSION_CHANGE, CONSENT_CHANGE, TELEMETRY_CONSENT_CHANGE, DEVICE_REGISTERED`. |

A permission with no entry, or no `deviceStatus`, is shown as **Not reported** and counted as `NOT_REQUESTED`.

## permissionRegistry/{permissionId}

```json
{
  "permissionId": "background_location",
  "name": "Background Location",
  "description": "Location while the app is not in use…",
  "category": "Location",
  "androidPermission": "android.permission.ACCESS_BACKGROUND_LOCATION",
  "permissionType": "RUNTIME",
  "icon": "navigation",
  "enabled": true,
  "archived": false,
  "requiresSpecialSettings": true,
  "riskLevel": "CRITICAL",
  "displayOrder": 40,
  "minSdk": 29,
  "createdAt": 1765100000000,
  "updatedAt": 1765100000000
}
```
- Required: `permissionId` (must equal the key), `name`, `enabled`, `displayOrder`, `createdAt`, `updatedAt`.
- `permissionType` ∈ `RUNTIME, SPECIAL_ACCESS, SYSTEM_SERVICE, DEVICE_ADMIN, OTHER`. `riskLevel` ∈ `LOW, MEDIUM, HIGH, CRITICAL`.
- `minSdk` / `maxSdk` (optional) scope the entry to Android API levels. The dashboard disables requests for devices outside the range.
- An **active** entry has `enabled == true && archived != true`. Only active entries are shown on user screens and offered for requests.
- The default seed is [`data/permission-registry.seed.json`](../data/permission-registry.seed.json).

## commands/{uid}/{commandId}

```json
{
  "type": "REQUEST_PERMISSION",
  "permissionId": "camera",
  "message": "We need the camera to scan documents.",
  "status": "PENDING",
  "requestedBy": "ADMIN_UID",
  "requestedByEmail": "admin@example.com",
  "createdAt": 1765100000000,
  "updatedAt": 1765100000000,
  "expiresAt": 1765359200000,
  "deliveredAt": 1765100005000,
  "respondedAt": 1765100060000,
  "cancelledAt": null,
  "cancelledBy": null
}
```
- `type` ∈ `REQUEST_PERMISSION, SHOW_EXPLANATION, REQUEST_DATA_SHARING`. `REQUEST_DATA_SHARING` asks the user to review and independently approve a data-sharing module; it never grants Android access or changes consent itself. `permissionId` must exist in the registry when the command is created.
- **Lifecycle** (enforced per transition in the rules):

| From | To | Who | Extra fields |
|---|---|---|---|
| (none) | `PENDING` | admin (create) | requires `expiresAt > now`, `requestedBy == auth.uid` |
| `PENDING` | `DELIVERED` | device | `deliveredAt`, `updatedAt` |
| `PENDING`/`DELIVERED` | `USER_APPROVED` / `USER_DENIED` | device, only before `expiresAt` | `respondedAt`, `updatedAt` |
| `PENDING`/`DELIVERED` | `EXPIRED` | device or admin, only after `expiresAt` | `updatedAt` |
| `PENDING`/`DELIVERED` | `CANCELLED` | admin | `cancelledAt`, `cancelledBy`, `updatedAt` |

The dashboard shows an active command past `expiresAt` as **Expired** even before anyone writes `EXPIRED`. **Expire overdue** writes it in bulk. `USER_APPROVED` only means the user accepted the prompt; the real outcome is the `deviceStatus` the device reports.

## activityLogs/{scope}/{logId}

`scope` is the target user's UID, or `_system` for actions that don't target one user (registry, settings, sign-in, deletions).
```json
{
  "action": "FEATURE_ENABLED",
  "actorUid": "ADMIN_UID",
  "actorEmail": "admin@example.com",
  "summary": "Enabled the app feature linked to \"Camera\"",
  "targetUid": "USER_UID",
  "timestamp": 1765100000000,
  "details": { "permissionId": "camera" }
}
```
Append-only: an entry can be created or deleted (retention) but never edited. `actorUid` must equal `auth.uid`. `targetUid` must equal the scope key. `details` holds only flat strings (≤ 300), numbers or booleans. Actions: `ADMIN_SIGN_IN, ADMIN_SIGN_OUT, FEATURE_ENABLED, FEATURE_DISABLED, COMMAND_CREATED, COMMAND_CANCELLED, COMMAND_EXPIRED, REGISTRY_CREATED, REGISTRY_UPDATED, REGISTRY_ENABLED, REGISTRY_DISABLED, REGISTRY_ARCHIVED, REGISTRY_RESTORED, REGISTRY_DELETED, REGISTRY_REORDERED, REGISTRY_SEEDED, REGISTRY_IMPORTED, SETTINGS_UPDATED, USER_DATA_DELETED, RETENTION_CLEANUP`.

## systemSettings

```json
{
  "dataRetentionDays": 365,
  "defaultCommandExpiryHours": 72,
  "schemaVersion": 1,
  "updatedAt": 1765100000000,
  "updatedBy": "ADMIN_UID",
  "public": { "minAppVersionCode": 1 }
}
```
`public` is readable by any signed-in user (the Android app). Everything else is admin-only.

## Retention

**Admin Settings → Run cleanup now** first previews, then deletes records older than `dataRetentionDays`:
- `activityLogs/*/*` with `timestamp` older than the cutoff
- `commands/*/*` that are **finished** (never active ones) with `createdAt` older than the cutoff
- `users/*/history/*` with `at` older than the cutoff

Cleanup runs when an admin starts it. To run it on a schedule, add a scheduled Cloud Function that applies the same plan (`planRetention` in `js/lib/model.js`).

## Versioning and backward compatibility

- `SCHEMA_VERSION` (currently **1**) is defined in `js/services/paths.js` and written to `systemSettings/schemaVersion` whenever settings are saved.
- **Additive changes** (a new optional field, a new enum value, a new registry entry) keep the same version. Deploy the rules change first, then the clients. Older Android builds must ignore unknown fields.
- **Breaking changes** (renaming or repurposing a path or field) need a new root such as `/deviceManagement_v2`, or a new sibling field, plus a migration. Raise `SCHEMA_VERSION`, and use `systemSettings/public/minAppVersionCode` to require updated Android builds. Never repurpose an existing path.
- Permission data is keyed by `permissionId`, so adding, reordering or archiving registry entries never moves existing data.

## Indexes
`users` (`profile/createdAt`, `presence/lastActive`), `users/{uid}/history` (`at`), `commands/{uid}` (`status`, `createdAt`) and `activityLogs/{scope}` (`timestamp`) are indexed for queries and retention.

## Scaling note
The dashboard listens to `users`, `commands` and `activityLogs` as whole nodes, through one shared listener per path. That is right for a private fleet of up to a few thousand devices. For larger fleets, move counters into Cloud Function–maintained aggregates and page logs with `orderByChild('timestamp').limitToLast(n)`.


## Permission-wise reporting and optional data sharing

Every active permission-registry entry is checked by the Android app and reported under
`users/{uid}/permissions/{permissionId}`. The device reports the OS-derived `deviceStatus`,
the separately recorded in-app `consent`, `updatedAt`, and `reportedBy=device`.
The dashboard's **Permissions** and **Shared Data** tabs both list every active permission;
the latter also shows any separately shared records already present in a configured module.

Permission access is not data-sharing consent. A permission being `GRANTED` never authorizes
uploading its protected content. The current Android implementation uploads only the documented
account/device fields and consent-gated battery, storage, and network telemetry. It does not
automatically upload location history, contacts, file metadata, app-usage history, camera images,
microphone recordings, SMS, call logs, or notification contents.

The `dataSharingSettings/{moduleId}` and `sharedData/{moduleId}` rules remain an extensible
schema for future modules, not proof that a module is implemented in the APK. Do not configure
a registry `dataModuleId` or expose a sharing request for a capability until the Android app
has a matching user-facing opt-in, a supported collector, explicit field-level schema,
withdrawal/deletion handling, and tests. The default permission seed therefore remains
status-only for all permissions. Battery/storage/network telemetry continues to use the existing
`consent/telemetry` and `telemetry` paths.

SMS, call-log and notification contents remain unsupported. Camera and microphone remain
permission-status-only. A future data module must be opt-in, narrowly scoped, and validated by
Realtime Database Security Rules before release.
