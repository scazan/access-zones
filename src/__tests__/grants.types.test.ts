import { expectTypeOf } from 'vitest';
import { checkPermission } from '../core/permissions';
import { collapseRoles, getGlobalPermissions } from '../core/roles';
import { AccessGrant, NormalizedRole, RoleOrGrant, UserWithRoles, ZoneAccess } from '../types/roles';

// These claims are checked by `pnpm typecheck`, which compiles this file.
describe('grant types', () => {
  it('shares one access type between a grant and a role', () => {
    expectTypeOf<ZoneAccess>().toEqualTypeOf<Record<string, number>>();
    expectTypeOf<AccessGrant['access']>().toEqualTypeOf<ZoneAccess>();
    expectTypeOf<NormalizedRole['access']>().toEqualTypeOf<ZoneAccess>();
    expectTypeOf<keyof AccessGrant>().toEqualTypeOf<'access'>();
    expectTypeOf<keyof NormalizedRole>().toEqualTypeOf<'access' | 'id' | 'name'>();
  });

  it('lets a role stand in for a grant, but not a grant for a role', () => {
    expectTypeOf<NormalizedRole>().toMatchTypeOf<AccessGrant>();
    expectTypeOf<AccessGrant>().not.toMatchTypeOf<NormalizedRole>();
    expectTypeOf<RoleOrGrant>().toEqualTypeOf<NormalizedRole | AccessGrant>();
  });

  it('keeps id and name on NormalizedRole and on the roles of UserWithRoles', () => {
    expectTypeOf<NormalizedRole['id']>().toEqualTypeOf<string>();
    expectTypeOf<NormalizedRole['name']>().toEqualTypeOf<string>();
    expectTypeOf<UserWithRoles['roles']>().toEqualTypeOf<Array<NormalizedRole>>();
  });

  it('accepts roles, grants and a mix of both in the widened functions', () => {
    expectTypeOf(collapseRoles).parameter(0).toEqualTypeOf<Array<RoleOrGrant>>();
    expectTypeOf(checkPermission).parameter(1).toEqualTypeOf<Array<RoleOrGrant>>();
    expectTypeOf(collapseRoles).returns.toEqualTypeOf<ZoneAccess>();
    expectTypeOf<Array<NormalizedRole>>().toMatchTypeOf<Parameters<typeof collapseRoles>[0]>();
    expectTypeOf<Array<AccessGrant>>().toMatchTypeOf<Parameters<typeof collapseRoles>[0]>();
    expectTypeOf<UserWithRoles>().toMatchTypeOf<Parameters<typeof getGlobalPermissions>[0]>();
  });
});
