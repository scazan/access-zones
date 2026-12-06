import fc from 'fast-check';
import {
  combinePermissions,
  fromBitField,
  hasPermission,
  normalizePermission,
  normalizePermissionToBitField,
  roleToBitField,
  toBitField,
} from '../core/bitfield';
import { PERMISSION_MASKS } from '../constants/masks';
import { AccessControlException } from '../types/errors';
import { Permission } from '../types/permissions';

const MAX = 0xffffffff;

// Any valid bitfield, with the small values and the top bit both well represented.
const bitField = fc.oneof(
  fc.integer({ min: 0, max: 31 }),
  fc.integer({ min: 0, max: MAX }),
  fc.constantFrom(0, 0x7fffffff, 0x80000000, MAX),
);

const invalidBitField = fc.oneof(
  fc.integer({ max: -1 }),
  fc.integer({ min: MAX + 1, max: Number.MAX_SAFE_INTEGER }),
  fc.constantFrom(NaN, Infinity, -Infinity, 0.5, -0.5, MAX + 0.5),
);

const permission: fc.Arbitrary<Permission> = fc.record({
  create: fc.boolean(),
  read: fc.boolean(),
  update: fc.boolean(),
  delete: fc.boolean(),
  admin: fc.boolean(),
});

const zoneName = fc.constantFrom('content', 'users', 'admin', 'billing', 'reports');

/** Bitwise operations on unsigned 32-bit values, done with BigInt as an independent check. */
const or = (a: number, b: number) => Number(BigInt(a) | BigInt(b));
const and = (a: number, b: number) => Number(BigInt(a) & BigInt(b));

/** The bitfield of a permission object, added up from the documented mask values. */
function bitsOf(p: Permission): number {
  return (p.admin ? 16 : 0) + (p.create ? 8 : 0) + (p.read ? 4 : 0) + (p.update ? 2 : 0) + (p.delete ? 1 : 0);
}

describe('bitfield (property based)', () => {
  it('encodes a permission object as the sum of its mask values', () => {
    fc.assert(
      fc.property(permission, (p) => {
        expect(toBitField(p)).toBe(bitsOf(p));
      }),
    );
  });

  it('decodes each flag from its own bit and ignores every other bit', () => {
    fc.assert(
      fc.property(bitField, (b) => {
        expect(fromBitField(b)).toEqual({
          create: and(b, PERMISSION_MASKS.CREATE) !== 0,
          read: and(b, PERMISSION_MASKS.READ) !== 0,
          update: and(b, PERMISSION_MASKS.UPDATE) !== 0,
          delete: and(b, PERMISSION_MASKS.DELETE) !== 0,
          admin: and(b, PERMISSION_MASKS.ADMIN) !== 0,
        });
      }),
    );
  });

  it('round trips a permission object through a bitfield', () => {
    fc.assert(
      fc.property(permission, (p) => {
        expect(fromBitField(toBitField(p))).toEqual(p);
      }),
    );
  });

  it('round trips the five defined bits of a bitfield and drops the rest', () => {
    fc.assert(
      fc.property(bitField, (b) => {
        expect(toBitField(fromBitField(b))).toBe(and(b, 31));
      }),
    );
  });

  it('has a permission exactly when every bit of the mask is set', () => {
    fc.assert(
      fc.property(bitField, bitField, (b, mask) => {
        expect(hasPermission(b, mask)).toBe(and(b, mask) === mask);
      }),
    );
  });

  it('always has its own bits, the empty mask, and any subset of its bits', () => {
    fc.assert(
      fc.property(bitField, bitField, (b, other) => {
        expect(hasPermission(b, b)).toBe(true);
        expect(hasPermission(b, 0)).toBe(true);
        expect(hasPermission(b, and(b, other))).toBe(true);
        expect(hasPermission(or(b, other), other)).toBe(true);
      }),
    );
  });

  it('combines bitfields to their OR and stays a valid unsigned value', () => {
    fc.assert(
      fc.property(fc.array(bitField, { maxLength: 6 }), (list) => {
        const combined = combinePermissions(...list);

        expect(combined).toBe(list.reduce(or, 0));
        expect(combined).toBeGreaterThanOrEqual(0);
        expect(combined).toBeLessThanOrEqual(MAX);
        for (const b of list) {
          expect(hasPermission(combined, b)).toBe(true);
        }
      }),
    );
  });

  it('combines in any order and is unchanged by repeats', () => {
    fc.assert(
      fc.property(fc.array(bitField, { minLength: 1, maxLength: 6 }), (list) => {
        const combined = combinePermissions(...list);

        expect(combinePermissions(...[...list].reverse())).toBe(combined);
        expect(combinePermissions(...list, ...list)).toBe(combined);
        expect(combinePermissions(combined, combined)).toBe(combined);
      }),
    );
  });

  it('rejects an invalid bitfield in every function that takes one', () => {
    fc.assert(
      fc.property(invalidBitField, bitField, fc.array(bitField, { maxLength: 3 }), (bad, good, list) => {
        expect(() => fromBitField(bad)).toThrow(AccessControlException);
        expect(() => hasPermission(bad, good)).toThrow(AccessControlException);
        expect(() => hasPermission(good, bad)).toThrow(AccessControlException);
        expect(() => combinePermissions(...list, bad)).toThrow(AccessControlException);
        expect(() => combinePermissions(bad, ...list)).toThrow(AccessControlException);
        expect(() => normalizePermission(bad)).toThrow(AccessControlException);
        expect(() => normalizePermissionToBitField(bad)).toThrow(AccessControlException);
      }),
    );
  });

  it('normalizes a number or an object to the same permission', () => {
    fc.assert(
      fc.property(bitField, permission, (b, p) => {
        expect(normalizePermission(b)).toEqual(fromBitField(b));
        expect(normalizePermission(p)).toEqual(p);
        expect(normalizePermissionToBitField(b)).toBe(b);
        expect(normalizePermissionToBitField(p)).toBe(bitsOf(p));
      }),
    );
  });

  it('converts every zone of a role to its bitfield and adds no other key', () => {
    fc.assert(
      fc.property(fc.dictionary(zoneName, permission), (zones) => {
        const result = roleToBitField(zones);

        expect(Object.keys(result).sort()).toEqual(Object.keys(zones).sort());
        for (const [zone, p] of Object.entries(zones)) {
          expect(result[zone]).toBe(bitsOf(p));
        }
        expect(Object.getPrototypeOf(result)).toBeNull();
      }),
    );
  });
});
