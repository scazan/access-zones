import { expectTypeOf } from 'vitest';
import { checkPermission } from '../core/permissions';
import { collapseRoles, getGlobalPermissions } from '../core/roles';
import { Grant, NormalizedRole, RoleOrGrant, UserWithRoles } from '../types/roles';

// These claims are checked by `pnpm typecheck`, which compiles this file.
describe('grant types', () => {
  it('takes the access shape of a grant from NormalizedRole', () => {
    expectTypeOf<Grant>().toEqualTypeOf<Pick<NormalizedRole, 'access'>>();
    expectTypeOf<Grant['access']>().toEqualTypeOf<NormalizedRole['access']>();
    expectTypeOf<keyof Grant>().toEqualTypeOf<'access'>();
  });

  it('lets a role stand in for a grant, but not a grant for a role', () => {
    expectTypeOf<NormalizedRole>().toMatchTypeOf<Grant>();
    expectTypeOf<Grant>().not.toMatchTypeOf<NormalizedRole>();
    expectTypeOf<RoleOrGrant>().toEqualTypeOf<NormalizedRole | Grant>();
  });

  it('keeps id and name on NormalizedRole and on the roles of UserWithRoles', () => {
    expectTypeOf<NormalizedRole['id']>().toEqualTypeOf<string>();
    expectTypeOf<NormalizedRole['name']>().toEqualTypeOf<string>();
    expectTypeOf<UserWithRoles['roles']>().toEqualTypeOf<Array<NormalizedRole>>();
  });

  it('accepts roles, grants and a mix of both in the widened functions', () => {
    expectTypeOf(collapseRoles).parameter(0).toEqualTypeOf<Array<RoleOrGrant>>();
    expectTypeOf(checkPermission).parameter(1).toEqualTypeOf<Array<RoleOrGrant>>();
    expectTypeOf<Array<NormalizedRole>>().toMatchTypeOf<Parameters<typeof collapseRoles>[0]>();
    expectTypeOf<Array<Grant>>().toMatchTypeOf<Parameters<typeof collapseRoles>[0]>();
    expectTypeOf<UserWithRoles>().toMatchTypeOf<Parameters<typeof getGlobalPermissions>[0]>();
  });
});
