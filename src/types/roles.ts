/**
 * Basic role interface - database agnostic
 * Note: Only id and name are required for RBAC functionality.
 * Additional fields like description, createdAt, updatedAt can be included in your database models.
 */
export interface BaseRole {
  id: string;
  name: string;
  description?: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}

/**
 * Access zone interface - database agnostic
 * Note: Only id and name are required for RBAC functionality.
 * Additional fields can be included in your database models.
 */
export interface BaseAccessZone {
  id: string;
  name: string;
}

/**
 * Role-zone permission mapping
 */
export interface RoleZoneAccess {
  zone: BaseAccessZone;
  permission: number;
}

/**
 * Role with access permissions
 */
export interface RoleWithAccess extends BaseRole {
  access: Array<RoleZoneAccess>;
}

/**
 * Zone permissions as bitfields: zone name to permission bits.
 */
export type ZoneAccess = Record<string, number>;

/**
 * A bare set of zone permissions that does not belong to a role.
 * Use it for permissions that come from somewhere other than a role,
 * such as a direct grant to a user. It has no id or name.
 */
export interface AccessGrant {
  access: ZoneAccess;
}

/**
 * Normalized role for internal processing
 */
export interface NormalizedRole extends AccessGrant {
  id: string;
  name: string;
}

/**
 * Anything that contributes zone permissions: a role, or a grant without one.
 * Permission checks OR the bits of every entry together.
 */
export type RoleOrGrant = NormalizedRole | AccessGrant;

/**
 * User interface - database agnostic
 * Note: Only id is required for RBAC functionality.
 * Additional fields like email, createdAt, etc. can be included in your database models.
 */
export interface BaseUser {
  id: string;
  email?: string;
}

/**
 * User with roles attached
 */
export interface UserWithRoles extends BaseUser {
  roles: Array<NormalizedRole>;
}

import { Permission } from './permissions';

/**
 * User with computed zone permissions
 */
export interface UserWithZonePermissions extends UserWithRoles {
  access: Record<string, Permission>;
}

/**
 * Access role - minimal fields required for RBAC
 */
export interface AccessRole {
  id: string;
  name: string;
}

/**
 * Access role permission on access zone junction table
 */
export interface AccessRolePermissionOnAccessZone {
  accessRoleId: string;
  accessZoneId: string;
  permission: number;
}