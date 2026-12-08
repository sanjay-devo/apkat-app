# Android integration contract (Kotlin)

This is the exact contract the future Android app must follow so that it works with this dashboard and the Security Rules, with no backend changes. Paths, enums and limits match [`DATABASE.md`](DATABASE.md) and [`js/services/paths.js`](../js/services/paths.js).

> **Golden rules**
> 1. The app writes only under `deviceManagement/users/{auth.uid}`, and only status fields under `deviceManagement/commands/{auth.uid}`.
> 2. Shared nodes (a permission state, a command) are written with **`updateChildren()` on leaf keys**, never `setValue()` on the parent. The admin owns other fields in the same node, and the rules reject a parent write.
> 3. Every timestamp is `ServerValue.TIMESTAMP`.
> 4. Report what Android actually says (`ContextCompat.checkSelfPermission`, `Settings.canDrawOverlays`, `Environment.isExternalStorageManager`, …). Never report a status the OS did not give.
> 5. Never upload SMS contents, call logs or recordings, contact lists, notification contents, or files. The schema has no place for them, and the rules reject unknown fields.

> **Slow/offline writes (Android 1.0.4):** the client enables Realtime Database disk persistence before
> creating references. Writes queued while offline are replayed after reconnect, even after process
> restart. A client-side acknowledgement timeout does not mean the server rejected the write.
> After a timeout, the app must reconcile by observing or reading the target state before offering
> a retry; never blindly repeat a non-idempotent history append.

### Non-blocking UI write contract (Android 1.0.5 source changes)

- Terms acceptance, first profile creation/profile edits and direct user consent actions are queued
  through Realtime Database immediately; their screens must not wait for the server acknowledgement.
- Show **Saved on this device · syncing** while the write is pending. Show **Synced** only after the
  Firebase Task succeeds.
- Keep the Realtime Database connection online while a queued write is awaiting completion. A
  lifecycle background transition must not call goOffline() while a tracked write is in flight.
- Surface asynchronous Security Rules/authentication failures. On rejection, restore the relevant
  gate/state and let the user correct or retry; do not silently label the write as server-saved.
- Keep server-acknowledged writes for background sync/reconciliation where the caller must know the
  operation committed before reporting a successful sync pass.
- Profile creation writes immutable profile/createdAt once. Profile edits update only mutable
  profile leaves and never overwrite createdAt.
- Multi-location permission state + history updates remain atomic and must pass the deployed rules.


## 0. Dependencies

```kotlin
// build.gradle.kts (app)
implementation(platform("com.google.firebase:firebase-bom:33.7.0"))
implementation("com.google.firebase:firebase-auth-ktx")
implementation("com.google.firebase:firebase-database-ktx")
implementation("com.google.firebase:firebase-messaging-ktx")
```
Use `google-services.json` from the same Firebase project (`apkat-app`).

```kotlin
object Db {
    const val ROOT = "deviceManagement"
    val db = Firebase.database("https://apkat-app-default-rtdb.firebaseio.com")
    fun user(uid: String) = db.getReference("$ROOT/users/$uid")
    fun commands(uid: String) = db.getReference("$ROOT/commands/$uid")
    val registry = db.getReference("$ROOT/permissionRegistry")
    val publicSettings = db.getReference("$ROOT/systemSettings/public")
}
```

## 1. Authentication

From app **1.0.2** (versionCode 3) the Android app has **no sign-in or sign-up screen**. On first launch it signs in silently with **Firebase Anonymous Authentication** (`FirebaseAuth.getInstance().signInAnonymously()`), and Firebase persists that session on the device. The anonymous **Auth UID is the user ID** everywhere in the database, so the Security Rules (`auth.uid === $uid`) apply unchanged. The app must never sign in as an admin, and admin records are invisible to it (admins need a verified email, which an anonymous user never has).

```kotlin
suspend fun ensureSignedIn(): String =
    FirebaseAuth.getInstance().currentUser?.uid
        ?: FirebaseAuth.getInstance().signInAnonymously().await().user!!.uid
```

- **Enable the Anonymous provider**: Firebase console → Authentication → Sign-in method → **Anonymous** → Enable. Without it, `signInAnonymously()` fails with `ERROR_OPERATION_NOT_ALLOWED` and the app shows a retry screen.
- **Profile**: the user enters it once after the terms (Full name required; Phone and Email optional) and edits it any time in Settings → Profile. **Email is optional and is usually absent**; the dashboard shows "—" and falls back to the name, phone or User ID.
- **Identity is per install**: uninstalling the app or clearing its data discards the anonymous session, and the next launch creates a **new UID** (a new user record in the dashboard). Delete the stale record from the dashboard if needed.
- There is no sign-out in the app. In-app account deletion removes the data, deletes the anonymous Auth user and starts a fresh anonymous session.
- Apps up to 1.0.1 used Email/Password; the dashboard labels a user's sign-in method from the `device/appVersionCode` they report (≥ 3 = Anonymous).

## 2. Registration (first launch and every app start)

Do this after the anonymous sign-in and after the user has accepted the in-app terms and privacy notice.

```kotlin
suspend fun register(uid: String, name: String, email: String?, phone: String?) {
    val ref = Db.user(uid)
    val now = ServerValue.TIMESTAMP
    // profile.createdAt is immutable: set it only when absent.
    val existing = ref.child("profile/createdAt").get().await()
    val profile = mutableMapOf<String, Any?>(
        "profile/name" to name,                       // required, 1–100 chars
        "profile/email" to email,                     // optional, ≤ 254 (null when blank)
        "profile/phone" to phone,                     // ≤ 32
        "profile/updatedAt" to now,
    )
    if (!existing.exists()) profile["profile/createdAt"] = now
    ref.updateChildren(profile).await()

    ref.child("device").updateChildren(mapOf(
        "deviceId" to stableDeviceId(),               // required, ≤ 128. App-scoped UUID kept in DataStore.
        "manufacturer" to Build.MANUFACTURER,         // ≤ 64
        "model" to Build.MODEL,                       // ≤ 64
        "androidVersion" to Build.VERSION.RELEASE,    // ≤ 16
        "sdkInt" to Build.VERSION.SDK_INT,
        "appVersion" to BuildConfig.VERSION_NAME,     // ≤ 32
        "appVersionCode" to BuildConfig.VERSION_CODE,
        "updatedAt" to now,
    )).await()
    // On first registration also set device/registeredAt and append a DEVICE_REGISTERED history entry.
}
```
- Use an **app-generated UUID** for `deviceId`, not hardware identifiers such as IMEI or serial.
- Write consent fields when the user accepts:
  `consent/termsAcceptedAt = TIMESTAMP`, `consent/privacyPolicyVersion = "2026-01"`.

## 3. Presence (online/offline with onDisconnect)

```kotlin
fun startPresence(uid: String) {
    val presence = Db.user(uid).child("presence")
    Db.db.getReference(".info/connected").addValueEventListener(object : ValueEventListener {
        override fun onDataChange(s: DataSnapshot) {
            if (s.getValue(Boolean::class.java) != true) return
            presence.onDisconnect().setValue(mapOf("online" to false, "lastActive" to ServerValue.TIMESTAMP))
            presence.setValue(mapOf("online" to true, "lastActive" to ServerValue.TIMESTAMP))
        }
        override fun onCancelled(e: DatabaseError) {}
    })
}
```
Refresh `presence/lastActive` at most every few minutes while the app is in use. Set `online=false` on sign-out.

## 4. Reading the Permission Registry

Any signed-in user can read `permissionRegistry`. **Never hardcode the list in the app.** Listen to it, then act on entries where `enabled == true && archived != true` and `minSdk <= SDK_INT <= maxSdk` (when those are set).

```kotlin
data class RegistryEntry(
    val permissionId: String = "", val name: String = "", val description: String = "",
    val category: String = "", val androidPermission: String = "", val permissionType: String = "OTHER",
    val enabled: Boolean = false, val archived: Boolean = false, val requiresSpecialSettings: Boolean = false,
    val riskLevel: String = "MEDIUM", val displayOrder: Int = 0, val minSdk: Int? = null, val maxSdk: Int? = null,
)
```
Map each `permissionId` to a **checker** and a **requester** in the app:
- `RUNTIME` → `checkSelfPermission(androidPermission)` and `ActivityResultContracts.RequestPermission`.
- `SPECIAL_ACCESS`, `SYSTEM_SERVICE`, `DEVICE_ADMIN` → the matching Settings intent or system API (for example `Settings.ACTION_MANAGE_OVERLAY_PERMISSION`, `ACTION_USAGE_ACCESS_SETTINGS`, `ACTION_ACCESSIBILITY_SETTINGS`, `DevicePolicyManager.ACTION_ADD_DEVICE_ADMIN`, `ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION`). Check the result when the app resumes.
- An entry the app has no handler for, or one not applicable to this SDK, is reported as `UNAVAILABLE`.

The permission must also be declared in `AndroidManifest.xml` (and allowed by Play policy) before the app can request it. The registry describes permissions; it cannot add them to a shipped app.

## 5. Reporting permission status and consent

Report on start, on resume, after every request result, and whenever the registry changes. **Write only when the value changes**, and add a history entry when it does.

```kotlin
enum class DeviceStatus { GRANTED, DENIED, NOT_REQUESTED, UNAVAILABLE }
enum class Consent { GIVEN, DECLINED, WITHDRAWN, NOT_ASKED }

suspend fun reportPermission(uid: String, permissionId: String, status: DeviceStatus, consent: Consent, previous: DeviceStatus?) {
    val ref = Db.user(uid).child("permissions").child(permissionId)
    ref.updateChildren(mapOf(                      // leaf keys only; featureEnabled belongs to the admin
        "deviceStatus" to status.name,
        "consent" to consent.name,
        "updatedAt" to ServerValue.TIMESTAMP,
        "reportedBy" to "device",
    )).await()
    if (previous != status) {
        Db.user(uid).child("history").push().setValue(mapOf(
            "type" to "PERMISSION_CHANGE", "permissionId" to permissionId,
            "from" to (previous?.name ?: "NOT_REQUESTED"), "to" to status.name,
            "at" to ServerValue.TIMESTAMP,
        )).await()
    }
}
```
- `DENIED` means the user refused, or the OS reports it as not granted after a request. `NOT_REQUESTED` means it was never asked.
- `consent` records the user's in-app agreement to the feature that uses the permission. `CONSENT_CHANGE` history entries follow the same pattern.

### Feature flags (read-only for the app)
`permissions/{permissionId}/featureEnabled` is set by the admin. The app **listens** to it and turns its own feature on or off. A flag is not a permission: if `featureEnabled == true` but the permission is denied, the feature stays off and the app may prompt the user.

## 6. Telemetry (consent-gated)

Telemetry is optional and must be opt-in, through a clear in-app screen.

```kotlin
// One atomic multi-location update (app 1.0.3): consent, its history entry and, on withdrawal,
// the telemetry erasure succeed or fail together.
suspend fun setTelemetryConsent(uid: String, granted: Boolean, previous: String /* NOT_ASKED|GIVEN|WITHDRAWN */) {
    val user = Db.user(uid)
    val key = user.child("history").push().key!!
    val update = mutableMapOf<String, Any?>(
        "consent/telemetry" to mapOf("granted" to granted, "updatedAt" to ServerValue.TIMESTAMP),
        "history/$key" to mapOf("type" to "TELEMETRY_CONSENT_CHANGE", "from" to previous,
            "to" to if (granted) "GIVEN" else "WITHDRAWN", "at" to ServerValue.TIMESTAMP),
    )
    if (!granted) update["telemetry"] = null                          // erase on withdrawal
    user.updateChildren(update).await()
}

suspend fun reportTelemetry(uid: String) {                            // e.g. WorkManager, every 15–60 min
    Db.user(uid).child("telemetry").setValue(mapOf(
        "battery" to mapOf("level" to batteryPct(), "charging" to isCharging()),           // 0–100
        "storage" to mapOf("totalBytes" to totalBytes(), "freeBytes" to freeBytes()),
        "network" to mapOf("type" to networkType(), "connected" to isConnected()),         // WIFI|CELLULAR|ETHERNET|VPN|NONE|OTHER
        "updatedAt" to ServerValue.TIMESTAMP,
    )).await()
}
```
The rules reject telemetry writes unless `consent/telemetry/granted` is already `true` before the write, so upload telemetry in a separate call after the consent update (a withdrawal can delete it in the same update, as above). Decide on the consent value read from the server, not a cached one, so "Stop all sharing" never leaves consent granted.

## 7. Listening to commands

```kotlin
fun listenToCommands(uid: String) = Db.commands(uid)
    .orderByChild("status").equalTo("PENDING")
    .addChildEventListener(object : ChildEventListener {
        override fun onChildAdded(s: DataSnapshot, prev: String?) = handle(s)
        override fun onChildChanged(s: DataSnapshot, prev: String?) = handle(s)
        override fun onChildRemoved(s: DataSnapshot) {}
        override fun onChildMoved(s: DataSnapshot, prev: String?) {}
        override fun onCancelled(e: DatabaseError) {}
    })
```
Also listen with `equalTo("DELIVERED")`, or listen to all of `commands/{uid}`, so the app can dismiss its UI when the admin sets `CANCELLED`.

Command fields: `type` (`REQUEST_PERMISSION` | `SHOW_EXPLANATION` | `REQUEST_DATA_SHARING`), `permissionId`, optional `message` (plain text, ≤ 500; render it as text, never as HTML), `expiresAt`.

## 8. Updating command status

Use leaf writes. The rules allow exactly these transitions for the device:

```kotlin
suspend fun markDelivered(uid: String, id: String) = Db.commands(uid).child(id).updateChildren(mapOf(
    "status" to "DELIVERED", "deliveredAt" to ServerValue.TIMESTAMP, "updatedAt" to ServerValue.TIMESTAMP)).await()

suspend fun respond(uid: String, id: String, approved: Boolean) = Db.commands(uid).child(id).updateChildren(mapOf(
    "status" to if (approved) "USER_APPROVED" else "USER_DENIED",
    "respondedAt" to ServerValue.TIMESTAMP, "updatedAt" to ServerValue.TIMESTAMP)).await()

suspend fun expire(uid: String, id: String) = Db.commands(uid).child(id).updateChildren(mapOf(
    "status" to "EXPIRED", "updatedAt" to ServerValue.TIMESTAMP)).await()
```
Flow:
1. On receipt: if `expiresAt <= serverNow`, call `expire`. Otherwise call `markDelivered`.
2. `REQUEST_PERMISSION`: show a rationale screen with `message`, then launch the system request.
   `SHOW_EXPLANATION`: show the explanation only.
   `REQUEST_DATA_SHARING`: show the exact data module, fields, purpose and retention policy; ask for separate in-app consent; do not launch an OS permission dialog unless separately required and requested.
3. When the user accepts or declines your screen, call `respond(approved)`. The rules reject this after `expiresAt`.
4. After any system dialog, **re-check and report the real status** (section 5). The admin reads the outcome from `deviceStatus`, not from `USER_APPROVED`.

Server time: `serverNow = System.currentTimeMillis() + offset`, where `offset` is read from `.info/serverTimeOffset`.

## 9. FCM token

```kotlin
class PushService : FirebaseMessagingService() {
    override fun onNewToken(token: String) { saveToken(token) }
    override fun onMessageReceived(msg: RemoteMessage) {
        // Data message: { "commandId": "…" }. Read the command from the DB (rules apply), then handle as in section 7.
    }
}
suspend fun saveToken(token: String) {
    val uid = Firebase.auth.currentUser?.uid ?: return
    Db.user(uid).child("device").updateChildren(mapOf(
        "fcmToken" to token, "fcmTokenUpdatedAt" to ServerValue.TIMESTAMP)).await()
}
```
Call `saveToken(FirebaseMessaging.getInstance().token.await())` after registration. Sending pushes requires a server component (a Cloud Function triggered on `commands/{uid}/{commandId}` create). That is outside this phase, and its credentials must never ship in the app or the dashboard.

## 10. Minimum version and account deletion

- Read `systemSettings/public/minAppVersionCode`. If `BuildConfig.VERSION_CODE` is lower, block usage and ask the user to update.
- **In-app account deletion** (a Play requirement): the rules let the signed-in user delete `users/{uid}` and `commands/{uid}`. Delete both in one atomic multi-location update on the root (app 1.0.3): `db.getReference(ROOT).updateChildren(mapOf("users/$uid" to null, "commands/$uid" to null))`, after cancelling the presence `onDisconnect`. After that, call `FirebaseAuth.getInstance().currentUser?.delete()` and sign in anonymously again for a fresh start.

## 11. Checklist

- [ ] Uses Auth UID as the user key and writes nothing outside the user's own subtree.
- [ ] Shared nodes are written with `updateChildren` on leaf keys only.
- [ ] Every status reflects a real OS check; unknown or unsupported entries are reported `UNAVAILABLE`.
- [ ] The registry is read dynamically; no hardcoded permission list.
- [ ] Telemetry only after explicit consent, and deleted on withdrawal.
- [ ] Presence uses `onDisconnect`.
- [ ] Command transitions follow section 8; expired commands are never approved.
- [ ] FCM token is stored in `device/fcmToken`.
- [ ] No message, call, contact, notification or file contents are collected.


## 12. Permission-wise shared data modules

The dashboard renders shared-data modules from the dynamic Permission Registry. The Android app must obtain independent, category-specific consent before writing any shared module. Android permission grant is not data-sharing consent.

Path contract:
- Consent: `users/{uid}/dataSharingSettings/{moduleId}`
- Shared data: `users/{uid}/sharedData/{moduleId}/records/{recordId}`
- Module timestamp: `users/{uid}/sharedData/{moduleId}/updatedAt`

Consent record fields: `enabled` (boolean), `consentStatus` (GIVEN, DECLINED, WITHDRAWN, NOT_ASKED), `updatedAt` (server timestamp), optional `purpose` and `policyVersion`.

Initial modules:
- `location`: user-approved current location/history.
- `selected_contacts`: only individual contacts selected through a user-facing Android picker.
- `usage_summary`: aggregate usage summaries explicitly enabled by the user.
- `shared_files`: metadata for user-selected files, not unrestricted filesystem contents.

On consent withdrawal, immediately stop module sync and delete previously shared records. From the 1.0.3 rules the owner may delete `sharedData/{moduleId}` at any time, even after consent was withdrawn (uploads still require `enabled=true` and `GIVEN`). SMS bodies, call logs, notification contents, recordings and arbitrary file contents must never be uploaded. Use keyed records, not unbounded arrays.
