/**
 * Database contract: every Realtime Database path and enum the dashboard uses.
 * This module is pure (no Firebase imports) so it can be shared with tests and
 * mirrored by the Android app. See docs/DATABASE.md.
 *
 * Backward compatibility: paths below are part of a public contract with the
 * Android app. Only ADD new paths/fields; never rename or repurpose existing ones.
 * Breaking changes require a new SCHEMA_VERSION and a migration (docs/DATABASE.md).
 */

export const SCHEMA_VERSION = 1;
export const ROOT = 'deviceManagement';

const join = (...parts) => [ROOT, ...parts].join('/');

export const PATHS = Object.freeze({
  root: ROOT,
  admins: () => join('admins'),
  admin: (uid) => join('admins', uid),
  users: () => join('users'),
  user: (uid) => join('users', uid),
  userPermissions: (uid) => join('users', uid, 'permissions'),
  userPermission: (uid, permissionId) => join('users', uid, 'permissions', permissionId),
  userHistory: (uid) => join('users', uid, 'history'),
  registry: () => join('permissionRegistry'),
  registryEntry: (permissionId) => join('permissionRegistry', permissionId),
  commands: () => join('commands'),
  userCommands: (uid) => join('commands', uid),
  command: (uid, commandId) => join('commands', uid, commandId),
  activityLogs: () => join('activityLogs'),
  userLogs: (scope) => join('activityLogs', scope),
  systemSettings: () => join('systemSettings'),
  connected: '.info/connected',
  serverTimeOffset: '.info/serverTimeOffset',
});

/** activityLogs scope used for admin actions that do not target one user. */
export const SYSTEM_LOG_SCOPE = '_system';

export const DEVICE_STATUS = Object.freeze({
  GRANTED: 'GRANTED',
  DENIED: 'DENIED',
  NOT_REQUESTED: 'NOT_REQUESTED',
  UNAVAILABLE: 'UNAVAILABLE',
});

export const CONSENT_STATUS = Object.freeze({
  GIVEN: 'GIVEN',
  DECLINED: 'DECLINED',
  WITHDRAWN: 'WITHDRAWN',
  NOT_ASKED: 'NOT_ASKED',
});

export const COMMAND_STATUS = Object.freeze({
  PENDING: 'PENDING',
  DELIVERED: 'DELIVERED',
  USER_APPROVED: 'USER_APPROVED',
  USER_DENIED: 'USER_DENIED',
  EXPIRED: 'EXPIRED',
  CANCELLED: 'CANCELLED',
});

export const ACTIVE_COMMAND_STATUSES = Object.freeze([COMMAND_STATUS.PENDING, COMMAND_STATUS.DELIVERED]);

export const COMMAND_TYPE = Object.freeze({
  REQUEST_PERMISSION: 'REQUEST_PERMISSION',
  SHOW_EXPLANATION: 'SHOW_EXPLANATION',
  REQUEST_DATA_SHARING: 'REQUEST_DATA_SHARING',
});

export const COMMAND_TYPE_LABELS = Object.freeze({
  REQUEST_PERMISSION: 'Request permission',
  SHOW_EXPLANATION: 'Show explanation',
  REQUEST_DATA_SHARING: 'Request data sharing',
});

export const PERMISSION_TYPES = Object.freeze(['RUNTIME', 'SPECIAL_ACCESS', 'SYSTEM_SERVICE', 'DEVICE_ADMIN', 'OTHER']);
export const RISK_LEVELS = Object.freeze(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);
export const NETWORK_TYPES = Object.freeze(['WIFI', 'CELLULAR', 'ETHERNET', 'VPN', 'NONE', 'OTHER']);
export const HISTORY_TYPES = Object.freeze(['PERMISSION_CHANGE', 'CONSENT_CHANGE', 'TELEMETRY_CONSENT_CHANGE', 'DEVICE_REGISTERED']);

export const LOG_ACTIONS = Object.freeze({
  ADMIN_SIGN_IN: 'ADMIN_SIGN_IN',
  ADMIN_SIGN_OUT: 'ADMIN_SIGN_OUT',
  FEATURE_ENABLED: 'FEATURE_ENABLED',
  FEATURE_DISABLED: 'FEATURE_DISABLED',
  COMMAND_CREATED: 'COMMAND_CREATED',
  COMMAND_CANCELLED: 'COMMAND_CANCELLED',
  COMMAND_EXPIRED: 'COMMAND_EXPIRED',
  REGISTRY_CREATED: 'REGISTRY_CREATED',
  REGISTRY_UPDATED: 'REGISTRY_UPDATED',
  REGISTRY_ENABLED: 'REGISTRY_ENABLED',
  REGISTRY_DISABLED: 'REGISTRY_DISABLED',
  REGISTRY_ARCHIVED: 'REGISTRY_ARCHIVED',
  REGISTRY_RESTORED: 'REGISTRY_RESTORED',
  REGISTRY_DELETED: 'REGISTRY_DELETED',
  REGISTRY_REORDERED: 'REGISTRY_REORDERED',
  REGISTRY_SEEDED: 'REGISTRY_SEEDED',
  REGISTRY_IMPORTED: 'REGISTRY_IMPORTED',
  SETTINGS_UPDATED: 'SETTINGS_UPDATED',
  USER_DATA_DELETED: 'USER_DATA_DELETED',
  RETENTION_CLEANUP: 'RETENTION_CLEANUP',
});

export const PERMISSION_ID_PATTERN = /^[a-z][a-z0-9_]{1,63}$/;
