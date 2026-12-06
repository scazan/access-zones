import fc from 'fast-check';
import { checkPermission } from '../core/permissions';
import { collapseRoles, getGlobalPermissions } from '../core/roles';
import { fromBitField } from '../core/bitfield';
import { AccessGrant, NormalizedRole, RoleOrGrant } from '../types/roles';

// A small pool of zones so that entries overlap on the same zone often.
const ZONES = ['content', 'users', 'admin', 'billing'] as const;

// Every combination of the five defined permission bits.
const bits = fc.integer({ min: 0, max: 31 });

const access = fc.dictionary(fc.constantFrom(...ZONES), bits);

const grant: fc.Arbitrary<AccessGrant> = access.map((a) => ({ access: a }));

const role: fc.Arbitrary<NormalizedRole> = fc.record({
  id: fc.uuid(),
  name: fc.string({ minLength: 1 }),
  access,
});

const entries: fc.Arbitrary<RoleOrGrant[]> = fc.array(fc.oneof(role, grant), { maxLength: 8 });

const needed = fc.dictionary(fc.constantFrom(...ZONES), bits);

/** The bits the entries give in one zone, worked out without collapseRoles. */
function bitsInZone(list: RoleOrGrant[], zone: string): number {
  let result = 0;
  for (const entry of list) {
    result |= entry.access[zone] ?? 0;
  }
  return result;
}

describe('roles and grants (property based)', () => {
  it('collapses a mix of roles and grants to the OR of their bits in each zone', () => {
    fc.assert(
      fc.property(entries, (list) => {
        const collapsed = collapseRoles(list);

        for (const zone of ZONES) {
          expect(collapsed[zone] ?? 0).toBe(bitsInZone(list, zone));
        }

        const zonesPresent = new Set(list.flatMap((entry) => Object.keys(entry.access)));
        expect(new Set(Object.keys(collapsed))).toEqual(zonesPresent);
      }),
    );
  });

  it('gives a role the same permissions with or without its id and name', () => {
    fc.assert(
      fc.property(fc.array(role, { maxLength: 8 }), needed, (roles, need) => {
        const asGrants: AccessGrant[] = roles.map((r) => ({ access: r.access }));

        expect(collapseRoles(asGrants)).toEqual(collapseRoles(roles));
        expect(checkPermission(need, asGrants)).toBe(checkPermission(need, roles));
      }),
    );
  });

  it('passes a check exactly when every needed bit is held in every needed zone', () => {
    fc.assert(
      fc.property(entries, needed, (list, need) => {
        const expected = Object.entries(need).every(
          ([zone, neededBits]) => (bitsInZone(list, zone) & neededBits) === neededBits,
        );

        expect(checkPermission(need, list)).toBe(expected);
      }),
    );
  });

  it('never loses access when a grant is added', () => {
    fc.assert(
      fc.property(entries, grant, needed, (list, extra, need) => {
        fc.pre(checkPermission(need, list));

        expect(checkPermission(need, [...list, extra])).toBe(true);
        expect(checkPermission(need, [extra, ...list])).toBe(true);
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

  it('reports global permissions that match the collapsed bits', () => {
    fc.assert(
      fc.property(entries, (list) => {
        const permissions = getGlobalPermissions({ roles: list });

        for (const zone of Object.keys(permissions)) {
          expect(permissions[zone]).toEqual(fromBitField(bitsInZone(list, zone)));
        }
      }),
    );
  });
});
