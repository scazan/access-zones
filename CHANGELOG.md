# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- **Grants without a role** - New `AccessGrant` type (`{ access: ZoneAccess }`) for permissions that do not come from a role, and `RoleOrGrant` (`NormalizedRole | AccessGrant`)
  - `checkPermission`, `assertAccess`, `collapseRoles`, `getGlobalPermissions`, `getUserPermissions`, `hasPermissions`, `userHasZonePermission`, `getUserZonePermissions`, `getUserZones` and `getUserZonesWithPermission` accept `Array<RoleOrGrant>` and OR a grant's bits with the role bits
  - New `ZoneAccess` type (`Record<string, number>`), the shared type of `access` on `AccessGrant` and `NormalizedRole`
  - `NormalizedRole` and `UserWithRoles` keep the same shape, so code that reads `id` or `name` from a role still compiles
  - A validation error for a grant says "in grant" where a role's says "in role '<name>'"
- Property based tests (fast-check) for collapsing and checking a mix of roles and grants
- Property based tests for bitfield conversion, validation, item-level permissions and role normalization
- `pnpm typecheck` now also compiles the test files

### Fixed
- **Permission bit 31** - A permission value with bit 31 set (`0x80000000` and above) passes validation but was mishandled, because JavaScript bitwise operators return signed results
  - `collapseRoles` and `combinePermissions` returned a negative number
  - `hasPermission` and `checkPermission` reported the bit as missing
  - `getGlobalPermissions` and `getUserPermissions` threw "Must be non-negative"
  - `describeBitField` reported a negative custom value
- **Validation errors for values of the wrong type** - `validateZoneName`, `validateBitField` and `validatePermissionMask` threw a `TypeError` instead of `AccessControlException` for a value that cannot be turned into a string, such as a symbol. The message now shows the type of such a value, for example `Invalid zone name: (object). Must be a string.`

### Security Improvements
- **Zone name validation** - Zone names are now validated to prevent prototype pollution and method override attacks
  - Reserved property names (`__proto__`, `constructor`, `toString`, etc.) are rejected
  - Zone names starting or ending with underscore are rejected
  - Maximum zone name length enforced (128 characters)
- **Null-prototype objects** - Permission accumulation now uses `Object.create(null)` to prevent prototype chain attacks
- **16 new security tests** added for zone name attack prevention

### Breaking Changes
- **Zone name restrictions** - Zone names can no longer use reserved JavaScript property names or start/end with underscores
- **Removed Zod dependency** - Replaced with pure TypeScript types
- **Zod schemas are no longer exported** - Use the TypeScript types directly:
  - `PermissionSchema` → `Permission`
  - `AccessZonePermissionSchema` → `AccessZonePermission`
  - `ZonePermissionsSchema` → `ZonePermissions`
  - `ItemAccessSettingsSchema` → `ItemAccessSettings`
  - `AccessControlledItemSchema` → `AccessControlledItem`
  - `AccessRoleSchema` → `AccessRole`
  - `AccessRolesOnUsersSchema` → removed (implementation-specific)
  - `AccessRolesOnPagesSchema` → removed (implementation-specific)
  - `AccessRolesOnTicketsSchema` → removed (implementation-specific)
  - `AccessZoneSchema` → `AccessZone`
  - `AccessRolePermissionOnAccessZoneSchema` → `AccessRolePermissionOnAccessZone`

### Migration
```typescript
// Before
import { PermissionSchema } from 'access-zones';
import { z } from 'zod';
type MyPermission = z.infer<typeof PermissionSchema>;

// After
import type { Permission } from 'access-zones';
```

### Changed
- `Permission` type now includes `admin: boolean` field
- `PERMISSION_MASKS.ADMIN` is now a separate bit (16) instead of all permissions combined
- Removed `PERMISSION_MASKS.ALL` - combine individual masks explicitly instead
- `UserWithZonePermissions.access` now uses `Permission` type instead of inline definition

### Removed
- `zod` dependency
- `AccessRolesOnUsers`, `AccessRolesOnPages`, `AccessRolesOnTickets` types (implementation-specific)
- `siteId` field from `AccessControlledItem` type (implementation-specific)

## [1.0.0] - 2025-08-10

### Added
- Initial release of access-zones
- Core RBAC functionality with zone-based permissions
- Bitfield operations for high-performance permission checking
- Role aggregation with OR logic
- Item-level access control with global and user-specific permissions
- Full TypeScript support with comprehensive type definitions
- Comprehensive test suite with 100% coverage
- Database-agnostic core design
- Support for custom zones and permission structures
- Error handling with custom exception types
- Complete API documentation and examples

### Features
- `checkPermission()` - Check if roles satisfy required permissions
- `assertAccess()` - Assert permissions with exception throwing
- `assertDataAccess()` - Check access to specific data items
- `collapseRoles()` - Combine multiple roles with OR logic
- `getGlobalPermissions()` - Get user permissions across all zones
- `toBitField()` / `fromBitField()` - Convert between permission formats
- `getUserPermissions()` - Get permissions for specific items
- Role checking utilities (`userHasRole`, `userHasAnyRole`, etc.)
- Zone management utilities (`getUserZones`, `getUserZonesWithPermission`)

### Performance
- O(1) permission checking using bitwise operations
- Minimal memory footprint with bitfield storage
- Zero runtime dependencies
- Tree-shakeable exports

### Documentation
- Comprehensive README with examples
- Full API reference
- TypeScript type definitions
- Usage examples for common scenarios
- Integration guides for popular databases
