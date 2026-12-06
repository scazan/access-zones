import fc from 'fast-check';
import {
  assertAccess,
  assertDataAccess,
  checkPermission,
  getUserPermissions,
  hasPermissions,
  transformItemAccessSchema,
} from '../core/permissions';
import { collapseRoles, addZonePermissionsToUser, normalizeRole, normalizeRoles } from '../core/roles';
import { AccessControlException } from '../types/errors';
import { AccessControlledItem, ItemAccessSettings, Permission } from '../types/permissions';
import { NormalizedRole, RoleWithAccess } from '../types/roles';

const MAX = 0xffffffff;
const ZONES = ['content', 'users', 'admin', 'billing'] as const;
const USER_IDS = ['user1', 'user2', 'user3'] as const;
const ALL: Permission = { create: true, read: true, update: true, delete: true, admin: true };

const bits = fc.oneof(
  { weight: 3, arbitrary: fc.integer({ min: 0, max: 31 }) },
  { weight: 1, arbitrary: fc.integer({ min: 0, max: MAX }) },
);

const zone = fc.constantFrom(...ZONES);
const userId = fc.constantFrom(...USER_IDS);

const permission: fc.Arbitrary<Permission> = fc.record({
  create: fc.boolean(),
  read: fc.boolean(),
  update: fc.boolean(),
  delete: fc.boolean(),
  admin: fc.boolean(),
});

const permissionInput = fc.oneof(bits, permission);

const role: fc.Arbitrary<NormalizedRole> = fc.record({
  id: fc.uuid(),
  name: fc.string({ minLength: 1 }),
  access: fc.dictionary(zone, bits),
});

const roles = fc.array(role, { maxLength: 5 });

const accessSettings: fc.Arbitrary<ItemAccessSettings> = fc.record(
  {
    global: permissionInput,
    users: fc.array(fc.record({ uid: userId, access: permissionInput }), { maxLength: 3 }),
  },
  { requiredKeys: [] },
);

// An owner given as an id, as an object with an id, or as an object that lacks one.
const owner = fc.oneof(
  userId,
  userId.map((id) => ({ id })),
  fc.constant({ email: 'someone@example.com' } as unknown as { id: string }),
);

const item: fc.Arbitrary<AccessControlledItem> = fc.record(
  {
    uid: owner,
    settings: fc.record(
      { access: accessSettings, permissions: fc.integer({ min: 0, max: 3 }) },
      { requiredKeys: [] },
    ),
  },
  { requiredKeys: [] },
);

const and = (a: number, b: number) => Number(BigInt(a) & BigInt(b));
const or = (a: number, b: number) => Number(BigInt(a) | BigInt(b));

/** Decodes the five defined bits, written out from the documented mask values. */
function decode(b: number): Permission {
  return {
    create: and(b, 8) !== 0,
    read: and(b, 4) !== 0,
    update: and(b, 2) !== 0,
    delete: and(b, 1) !== 0,
    admin: and(b, 16) !== 0,
  };
}

function encode(p: Permission): number {
  return (p.admin ? 16 : 0) + (p.create ? 8 : 0) + (p.read ? 4 : 0) + (p.update ? 2 : 0) + (p.delete ? 1 : 0);
}

const toBits = (input: Permission | number) => (typeof input === 'number' ? input : encode(input));
const toPermission = (input: Permission | number) => (typeof input === 'number' ? decode(input) : input);

function roleBits(list: NormalizedRole[], zoneName: string): number {
  return list.reduce((result, r) => or(result, r.access[zoneName] ?? 0), 0);
}

function ownerId(target: AccessControlledItem): string | null {
  if (typeof target.uid === 'string') return target.uid;
  if (target.uid && 'id' in target.uid) return target.uid.id;
  return null;
}

describe('item permissions (property based)', () => {
  describe('getUserPermissions', () => {
    it('follows owner, then user entry, then roles limited by the global setting', () => {
      fc.assert(
        fc.property(userId, roles, item, zone, (id, list, target, zoneName) => {
          const fromRoles = roleBits(list, zoneName);
          const access = target.settings?.access;
          const userEntry = access?.users?.find((entry) => entry.uid === id);

          let expected: Permission;
          if (!access) {
            expected = decode(fromRoles);
          } else if (ownerId(target) === id) {
            expected = ALL;
          } else if (userEntry) {
            expected = toPermission(userEntry.access);
          } else if (access.global !== undefined) {
            expected = decode(and(fromRoles, toBits(access.global)));
          } else {
            expected = decode(fromRoles);
          }

          expect(getUserPermissions({ id, roles: list }, target, zoneName)).toEqual(expected);
        }),
      );
    });

    it('gives the owner of an item with access settings every permission, whatever their roles', () => {
      fc.assert(
        fc.property(userId, roles, accessSettings, zone, fc.boolean(), (id, list, access, zoneName, asObject) => {
          const target: AccessControlledItem = { uid: asObject ? { id } : id, settings: { access } };

          expect(getUserPermissions({ id, roles: list }, target, zoneName)).toEqual(ALL);
        }),
      );
    });

    it('never gives a non-owner without a user entry more than their roles give', () => {
      fc.assert(
        fc.property(roles, fc.option(permissionInput, { nil: undefined }), zone, (list, global, zoneName) => {
          const target: AccessControlledItem = { uid: 'owner', settings: { access: { global } } };
          const result = getUserPermissions({ id: 'someone-else', roles: list }, target, zoneName);
          const fromRoles = decode(roleBits(list, zoneName));

          for (const key of Object.keys(result) as Array<keyof Permission>) {
            expect(result[key] && !fromRoles[key]).toBe(false);
          }
        }),
      );
    });
  });

  describe('transformItemAccessSchema', () => {
    it('turns every permission into its boolean form and keeps the rest', () => {
      fc.assert(
        fc.property(accessSettings, (access) => {
          const before = JSON.parse(JSON.stringify(access));
          const result = transformItemAccessSchema(access);

          expect(result.global).toEqual(access.global === undefined ? undefined : decode(toBits(access.global)));
          expect(result.users).toEqual(
            access.users?.map((entry) => ({ uid: entry.uid, access: decode(toBits(entry.access)) })),
          );
          expect(access).toEqual(before);
        }),
      );
    });

    it('changes nothing when applied a second time', () => {
      fc.assert(
        fc.property(accessSettings, (access) => {
          const once = transformItemAccessSchema(access);

          expect(transformItemAccessSchema(once)).toEqual(once);
        }),
      );
    });
  });

  describe('hasPermissions', () => {
    it('allows on global read, otherwise follows the legacy permissions number', () => {
      fc.assert(
        fc.property(roles, item, fc.boolean(), (list, target, write) => {
          const global = target.settings?.access?.global;
          const legacy = target.settings?.permissions;

          let expected = false;
          if (global !== undefined && and(toBits(global), 4) !== 0) {
            expected = true;
          } else if (legacy !== undefined) {
            expected = legacy === 0 || (legacy === 1 && !write);
          }

          expect(hasPermissions({ roles: list }, target, write)).toBe(expected);
        }),
      );
    });
  });

  describe('assertAccess and assertDataAccess', () => {
    const needed = fc.dictionary(zone, fc.integer({ min: 0, max: 31 }));

    it('throws unauthorized from assertAccess exactly when the check fails', () => {
      fc.assert(
        fc.property(fc.oneof(needed, fc.array(needed, { maxLength: 3 })), roles, (need, list) => {
          const allowed = checkPermission(need, list);

          if (allowed) {
            expect(() => assertAccess(need, list)).not.toThrow();
          } else {
            let error: unknown = null;
            try {
              assertAccess(need, list);
            } catch (thrown) {
              error = thrown;
            }
            expect(error).toBeInstanceOf(AccessControlException);
            expect((error as AccessControlException).status).toBe('unauthorized');
          }
        }),
      );
    });

    it('lets the owner of the data through and holds everyone else to the check', () => {
      fc.assert(
        fc.property(
          userId,
          fc.option(fc.record({ userId }, { requiredKeys: [] }), { nil: undefined }),
          needed,
          roles,
          (id, data, need, list) => {
            const user = addZonePermissionsToUser({ id, roles: list });
            const allowed = data?.userId === id || checkPermission(need, list);

            if (allowed) {
              expect(assertDataAccess(data, need, user)).toBe(true);
            } else {
              expect(() => assertDataAccess(data, need, user)).toThrow('Unauthorized');
            }
          },
        ),
      );
    });
  });

  describe('normalizeRole', () => {
    const roleWithAccess: fc.Arbitrary<RoleWithAccess> = fc.record({
      id: fc.uuid(),
      name: fc.string({ minLength: 1 }),
      access: fc
        .uniqueArray(zone, { maxLength: ZONES.length })
        .chain((names) =>
          fc.tuple(...names.map((name) => fc.record({ zone: fc.record({ id: fc.uuid(), name: fc.constant(name) }), permission: bits }))),
        ),
    });

    it('keeps the id and name and maps each zone name to its permission', () => {
      fc.assert(
        fc.property(roleWithAccess, (input) => {
          const result = normalizeRole(input);

          expect(result.id).toBe(input.id);
          expect(result.name).toBe(input.name);
          expect(Object.keys(result.access).sort()).toEqual(input.access.map((a) => a.zone.name).sort());
          for (const entry of input.access) {
            expect(result.access[entry.zone.name]).toBe(entry.permission);
          }
          expect(Object.getPrototypeOf(result.access)).toBeNull();
        }),
      );
    });

    it('gives the same collapsed permissions as OR-ing the database rows directly', () => {
      fc.assert(
        fc.property(fc.array(roleWithAccess, { maxLength: 5 }), (inputs) => {
          const collapsed = collapseRoles(normalizeRoles(inputs));

          for (const zoneName of ZONES) {
            const expected = inputs
              .flatMap((input) => input.access)
              .filter((entry) => entry.zone.name === zoneName)
              .reduce((result, entry) => or(result, entry.permission), 0);

            expect(collapsed[zoneName] ?? 0).toBe(expected);
          }
        }),
      );
    });

    it('refuses a role that holds an invalid permission or a reserved zone name', () => {
      const invalid = fc.oneof(
        fc.integer({ max: -1 }),
        fc.integer({ min: MAX + 1, max: Number.MAX_SAFE_INTEGER }),
        fc.constantFrom(NaN, Infinity, 0.5),
      );

      fc.assert(
        fc.property(roleWithAccess, invalid, fc.constantFrom('__proto__', 'constructor', 'toString', '_hidden'), (input, bad, badZone) => {
          const withBadValue = { ...input, access: [...input.access, { zone: { id: 'z', name: 'reports' }, permission: bad }] };
          const withBadZone = { ...input, access: [...input.access, { zone: { id: 'z', name: badZone }, permission: 4 }] };

          expect(() => normalizeRole(withBadValue)).toThrow(AccessControlException);
          expect(() => normalizeRole(withBadZone)).toThrow(AccessControlException);
        }),
      );
    });
  });
});
