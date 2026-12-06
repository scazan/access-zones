import fc from 'fast-check';
import {
  checkPermission,
  getUserPermissions,
  getUserZonePermissions,
  userHasZonePermission,
} from '../core/permissions';
import {
  collapseRoles,
  getGlobalPermissions,
  getUserZones,
  getUserZonesWithPermission,
} from '../core/roles';
import { fromBitField } from '../core/bitfield';
import { PERMISSION_MASKS } from '../constants/masks';
import { AccessControlException } from '../types/errors';
import { AccessGrant, NormalizedRole, RoleOrGrant } from '../types/roles';

// A small pool of zones so that entries overlap on the same zone often.
const ZONES = ['content', 'users', 'admin', 'billing'] as const;

// Mostly the five defined permission bits, sometimes any valid 32-bit value
// so that custom bits up to bit 31 are covered.
const bits = fc.oneof(
  { weight: 3, arbitrary: fc.integer({ min: 0, max: 31 }) },
  { weight: 1, arbitrary: fc.integer({ min: 0, max: 0xffffffff }) },
);

/** Bitwise operations on unsigned 32-bit values, done with BigInt as an independent check. */
const or = (a: number, b: number) => Number(BigInt(a) | BigInt(b));
const and = (a: number, b: number) => Number(BigInt(a) & BigInt(b));

const access = fc.dictionary(fc.constantFrom(...ZONES), bits);

const grant: fc.Arbitrary<AccessGrant> = access.map((a) => ({ access: a }));

const role: fc.Arbitrary<NormalizedRole> = fc.record({
  id: fc.uuid(),
  name: fc.string({ minLength: 1 }),
  access,
});

const entries: fc.Arbitrary<RoleOrGrant[]> = fc.array(fc.oneof(role, grant), { maxLength: 8 });

/** The bits the entries give in one zone, worked out without collapseRoles. */
function bitsInZone(list: RoleOrGrant[], zone: string): number {
  let result = 0;
  for (const entry of list) {
    result = or(result, entry.access[zone] ?? 0);
  }
  return result;
}

/** The zones any entry mentions, worked out without collapseRoles. */
function zonesIn(list: RoleOrGrant[]): Set<string> {
  return new Set(list.flatMap((entry) => Object.keys(entry.access)));
}

/** Whether the entries hold every needed bit in every needed zone. */
function holds(list: RoleOrGrant[], need: Record<string, number>): boolean {
  return Object.entries(need).every(
    ([zone, neededBits]) => and(bitsInZone(list, zone), neededBits) === neededBits,
  );
}

/**
 * A requirement for the given entries. Half are arbitrary, which mostly fail.
 * The other half ask only for bits the entries hold, so they must pass.
 */
function needFor(list: RoleOrGrant[]): fc.Arbitrary<Record<string, number>> {
  const arbitrary = fc.dictionary(fc.constantFrom(...ZONES), bits);
  const held = arbitrary.map((masks) =>
    Object.fromEntries(
      Object.entries(masks).map(([zone, mask]) => [zone, and(bitsInZone(list, zone), mask)]),
    ),
  );
  return fc.oneof(arbitrary, held);
}

const entriesWithNeed = entries.chain((list) => fc.tuple(fc.constant(list), needFor(list)));

describe('roles and grants (property based)', () => {
  it('collapses a mix of roles and grants to the OR of their bits in each zone', () => {
    fc.assert(
      fc.property(entries, (list) => {
        const collapsed = collapseRoles(list);

        for (const zone of ZONES) {
          expect(collapsed[zone] ?? 0).toBe(bitsInZone(list, zone));
        }
        expect(new Set(Object.keys(collapsed))).toEqual(zonesIn(list));
      }),
    );
  });

  it('gives a role the same permissions with or without its id and name', () => {
    fc.assert(
      fc.property(
        fc.array(role, { maxLength: 8 }).chain((roles) => fc.tuple(fc.constant(roles), needFor(roles))),
        ([roles, need]) => {
          const asGrants: AccessGrant[] = roles.map((r) => ({ access: r.access }));

          expect(collapseRoles(asGrants)).toEqual(collapseRoles(roles));
          expect(checkPermission(need, asGrants)).toBe(checkPermission(need, roles));
        },
      ),
    );
  });

  it('passes a check exactly when every needed bit is held in every needed zone', () => {
    fc.assert(
      fc.property(entriesWithNeed, ([list, need]) => {
        expect(checkPermission(need, list)).toBe(holds(list, need));
      }),
    );
  });

  it('passes a list of requirements exactly when one of them is held', () => {
    fc.assert(
      fc.property(
        entries.chain((list) =>
          fc.tuple(fc.constant(list), fc.array(needFor(list), { maxLength: 4 })),
        ),
        ([list, needs]) => {
          const expected = needs.length === 0 || needs.some((need) => holds(list, need));

          expect(checkPermission(needs, list)).toBe(expected);
        },
      ),
    );
  });

  it('never loses access when a grant is added', () => {
    fc.assert(
      fc.property(entriesWithNeed, grant, ([list, need], extra) => {
        fc.pre(holds(list, need));

        expect(checkPermission(need, [...list, extra])).toBe(true);
        expect(checkPermission(need, [extra, ...list])).toBe(true);
      }),
    );
  });

  it('gains exactly the bits of an added grant', () => {
    fc.assert(
      fc.property(entries, grant, (list, extra) => {
        const before = collapseRoles(list);
        const after = collapseRoles([...list, extra]);

        for (const zone of ZONES) {
          expect(after[zone] ?? 0).toBe(or(before[zone] ?? 0, extra.access[zone] ?? 0));
        }
      }),
    );
  });

  it('does not depend on the order of roles and grants', () => {
    fc.assert(
      fc.property(
        entries.chain((list) =>
          fc.tuple(fc.constant(list), fc.shuffledSubarray(list, { minLength: list.length })),
        ),
        ([list, shuffled]) => {
          expect(collapseRoles(shuffled)).toEqual(collapseRoles(list));
        },
      ),
    );
  });

  it('reports global permissions for every zone, matching the held bits', () => {
    fc.assert(
      fc.property(entries, (list) => {
        const permissions = getGlobalPermissions({ roles: list });

        expect(new Set(Object.keys(permissions))).toEqual(zonesIn(list));
        for (const zone of zonesIn(list)) {
          expect(permissions[zone]).toEqual(fromBitField(bitsInZone(list, zone)));
        }
      }),
    );
  });

  it('counts grants in every user helper', () => {
    fc.assert(
      fc.property(entries, fc.constantFrom(...ZONES), bits, (list, zone, mask) => {
        const user = { id: 'user1', roles: list };
        const held = bitsInZone(list, zone);

        expect(userHasZonePermission(user, zone, mask)).toBe(and(held, mask) === mask);
        expect(getUserZonePermissions(user, zone)).toEqual(fromBitField(held));
        expect(getUserPermissions(user, {}, zone)).toEqual(fromBitField(held));
        expect(getUserPermissions(user, { settings: { access: {} } }, zone)).toEqual(
          fromBitField(held),
        );
        expect(getUserPermissions(user, { settings: { access: { global: mask } } }, zone)).toEqual(
          fromBitField(and(held, mask)),
        );

        expect(new Set(getUserZones(user))).toEqual(zonesIn(list));
        expect(new Set(getUserZonesWithPermission(user, 'read'))).toEqual(
          new Set(
            [...zonesIn(list)].filter((z) => and(bitsInZone(list, z), PERMISSION_MASKS.READ) !== 0),
          ),
        );
      }),
    );
  });

  it('rejects an invalid bit value in a grant wherever it sits in the list', () => {
    const invalidBits = fc.oneof(
      fc.integer({ max: -1 }),
      fc.integer({ min: 0x100000000, max: Number.MAX_SAFE_INTEGER }),
      fc.constantFrom(NaN, Infinity, -Infinity, 0.5),
    );

    fc.assert(
      fc.property(
        entries,
        fc.constantFrom(...ZONES),
        invalidBits,
        fc.nat(),
        (list, zone, bad, position) => {
          const withBad = [...list];
          withBad.splice(position % (list.length + 1), 0, { access: { [zone]: bad } });

          expect(() => collapseRoles(withBad)).toThrow(AccessControlException);
          expect(() => collapseRoles(withBad)).toThrow(/in grant/);
          expect(() => checkPermission({ [zone]: PERMISSION_MASKS.READ }, withBad)).toThrow(
            AccessControlException,
          );
        },
      ),
    );
  });
});
