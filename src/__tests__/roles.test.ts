import {
  normalizeRole,
  normalizeRoles,
  collapseRoles,
  getGlobalPermissions,
  addZonePermissionsToUser,
  userHasRole,
  userHasAnyRole,
  userHasAllRoles,
  getUserZones,
  getUserZonesWithPermission
} from '../core/roles';
import { RoleWithAccess, UserWithRoles } from '../types/roles';
import { PERMISSION_MASKS } from '../constants/masks';

describe('Role management', () => {
  const mockRoleWithAccess: RoleWithAccess = {
    id: 'role1',
    name: 'Editor',
    description: 'Can edit content',
    createdAt: new Date(),
    updatedAt: new Date(),
    access: [
      {
        zone: { id: 'zone1', name: 'content' },
        permission: PERMISSION_MASKS.CREATE | PERMISSION_MASKS.READ | PERMISSION_MASKS.UPDATE,
      },
      {
        zone: { id: 'zone2', name: 'admin' },
        permission: PERMISSION_MASKS.READ,
      },
    ],
  };

  const mockUser: UserWithRoles = {
    id: 'user1',
    roles: [
      {
        id: 'role1',
        name: 'Editor',
        access: {
          content: PERMISSION_MASKS.CREATE | PERMISSION_MASKS.READ | PERMISSION_MASKS.UPDATE,
          admin: PERMISSION_MASKS.READ,
        },
      },
      {
        id: 'role2',
        name: 'Viewer',
        access: {
          content: PERMISSION_MASKS.READ,
          users: PERMISSION_MASKS.READ | PERMISSION_MASKS.UPDATE,
        },
      },
    ],
  };

  describe('normalizeRole', () => {
    it('should convert role with access to normalized format', () => {
      const result = normalizeRole(mockRoleWithAccess);
      
      expect(result).toEqual({
        id: 'role1',
        name: 'Editor',
        access: {
          content: PERMISSION_MASKS.CREATE | PERMISSION_MASKS.READ | PERMISSION_MASKS.UPDATE,
          admin: PERMISSION_MASKS.READ,
        },
      });
    });
  });

  describe('normalizeRoles', () => {
    it('should convert multiple roles to normalized format', () => {
      const roles = [mockRoleWithAccess];
      const result = normalizeRoles(roles);

      expect(result).toHaveLength(1);
      expect(result[0]).toEqual({
        id: 'role1',
        name: 'Editor',
        access: {
          content: PERMISSION_MASKS.CREATE | PERMISSION_MASKS.READ | PERMISSION_MASKS.UPDATE,
          admin: PERMISSION_MASKS.READ,
        },
      });
    });

    it('should return empty array for empty input', () => {
      expect(normalizeRoles([])).toEqual([]);
    });
  });

  describe('collapseRoles', () => {
    it('should combine permissions from multiple roles using OR operation', () => {
      const result = collapseRoles(mockUser.roles);
      
      expect(result).toEqual({
        content: PERMISSION_MASKS.CREATE | PERMISSION_MASKS.READ | PERMISSION_MASKS.UPDATE,
        admin: PERMISSION_MASKS.READ,
        users: PERMISSION_MASKS.READ | PERMISSION_MASKS.UPDATE,
      });
    });

    it('should handle empty roles array', () => {
      const result = collapseRoles([]);
      expect(result).toEqual({});
    });

    it('should OR the bits of a grant without an id or name with the role bits', () => {
      const result = collapseRoles([
        ...mockUser.roles,
        { access: { content: PERMISSION_MASKS.DELETE, billing: PERMISSION_MASKS.READ } },
      ]);

      expect(result).toEqual({
        content:
          PERMISSION_MASKS.CREATE | PERMISSION_MASKS.READ | PERMISSION_MASKS.UPDATE | PERMISSION_MASKS.DELETE,
        admin: PERMISSION_MASKS.READ,
        users: PERMISSION_MASKS.READ | PERMISSION_MASKS.UPDATE,
        billing: PERMISSION_MASKS.READ,
      });
    });

    it('should name the grant, not a role, when a grant holds an invalid value', () => {
      expect(() => collapseRoles([{ access: { content: -1 } }])).toThrow(
        "Invalid permission value for zone 'content' in grant: -1.",
      );
      expect(() => collapseRoles([{ access: { __proto_: 1 } }])).toThrow(
        "Invalid zone name in grant: '__proto_'.",
      );
    });
  });

  describe('getGlobalPermissions', () => {
    it('should convert collapsed roles to boolean permissions', () => {
      const result = getGlobalPermissions(mockUser);

      expect(result).toEqual({
        content: {
          create: true,
          read: true,
          update: true,
          delete: false,
          admin: false,
        },
        admin: {
          create: false,
          read: true,
          update: false,
          delete: false,
          admin: false,
        },
        users: {
          create: false,
          read: true,
          update: true,
          delete: false,
          admin: false,
        },
      });
    });

    it('should return empty object for user with no roles', () => {
      const emptyUser: UserWithRoles = { id: 'user2', roles: [] };
      expect(getGlobalPermissions(emptyUser)).toEqual({});
    });
  });

  describe('getGlobalPermissions with grants', () => {
    it('should include zones that only a grant gives', () => {
      const result = getGlobalPermissions({
        roles: [...mockUser.roles, { access: { billing: PERMISSION_MASKS.READ } }],
      });

      expect(result.billing).toEqual({
        create: false,
        read: true,
        update: false,
        delete: false,
        admin: false,
      });
    });
  });

  describe('addZonePermissionsToUser', () => {
    it('should add computed access field to user', () => {
      const result = addZonePermissionsToUser(mockUser);

      expect(result.id).toBe('user1');
      expect(result.roles).toBe(mockUser.roles);
      expect(result.access).toEqual(getGlobalPermissions(mockUser));
    });

    it('should preserve extra user properties', () => {
      const userWithEmail: UserWithRoles = { ...mockUser, email: 'test@example.com' };
      const result = addZonePermissionsToUser(userWithEmail);

      expect(result.email).toBe('test@example.com');
      expect(result.access).toBeDefined();
    });

    it('should return empty access for user with no roles', () => {
      const emptyUser: UserWithRoles = { id: 'user2', roles: [] };
      const result = addZonePermissionsToUser(emptyUser);

      expect(result.id).toBe('user2');
      expect(result.access).toEqual({});
    });
  });

  describe('userHasRole', () => {
    it('should return true when user has the role', () => {
      const result = userHasRole(mockUser, 'Editor');
      expect(result).toBe(true);
    });

    it('should return false when user does not have the role', () => {
      const result = userHasRole(mockUser, 'Admin');
      expect(result).toBe(false);
    });
  });

  describe('userHasAnyRole', () => {
    it('should return true when user has any of the roles', () => {
      const result = userHasAnyRole(mockUser, ['Admin', 'Editor']);
      expect(result).toBe(true);
    });

    it('should return false when user has none of the roles', () => {
      const result = userHasAnyRole(mockUser, ['Admin', 'SuperUser']);
      expect(result).toBe(false);
    });

    it('should return false for empty roleNames array', () => {
      expect(userHasAnyRole(mockUser, [])).toBe(false);
    });
  });

  describe('userHasAllRoles', () => {
    it('should return true when user has all of the roles', () => {
      const result = userHasAllRoles(mockUser, ['Editor', 'Viewer']);
      expect(result).toBe(true);
    });

    it('should return false when user is missing some roles', () => {
      const result = userHasAllRoles(mockUser, ['Editor', 'Admin']);
      expect(result).toBe(false);
    });

    it('should return true for empty roleNames array', () => {
      expect(userHasAllRoles(mockUser, [])).toBe(true);
    });
  });

  describe('getUserZones', () => {
    it('should return all zones user has permissions for', () => {
      const result = getUserZones(mockUser);
      expect(result.sort()).toEqual(['admin', 'content', 'users']);
    });
  });

  describe('getUserZonesWithPermission', () => {
    it('should return zones where user has specific permission', () => {
      const result = getUserZonesWithPermission(mockUser, 'create');
      expect(result).toEqual(['content']);
    });

    it('should return zones where user has read permission', () => {
      const result = getUserZonesWithPermission(mockUser, 'read');
      expect(result.sort()).toEqual(['admin', 'content', 'users']);
    });

    it('should return empty array when user has no zones with permission', () => {
      const result = getUserZonesWithPermission(mockUser, 'delete');
      expect(result).toEqual([]);
    });
  });
});