import { describe, expect, it } from 'vitest';
import { PERMISSIONS, ROLE_PERMISSIONS } from '@bizgo/shared';
import { PERMISSION_GROUPS, groupPermissions } from '../src/lib/permission-groups';

describe('permission groups', () => {
  it('place every known permission in exactly one group', () => {
    const all = PERMISSION_GROUPS.flatMap((g) => [...g.perms]);
    expect(new Set(all).size).toBe(all.length);
    expect([...all].sort()).toEqual([...PERMISSIONS].sort());
  });

  it('count what a role holds per group', () => {
    const groups = groupPermissions(ROLE_PERMISSIONS.ACCOUNTANT);
    const finance = groups.find((g) => g.key === 'finance');
    expect(finance?.held).toEqual([
      'payment:verify-transfer',
      'refund:approve',
      'settlement:manage',
    ]);
    expect(groups.find((g) => g.key === 'system')?.held).toEqual(['audit:read', 'report:read']);
  });

  it('keep a code this build does not know instead of hiding it', () => {
    const groups = groupPermissions(['order:read:all', 'future:thing']);
    expect(groups.find((g) => g.key === 'other')?.held).toEqual(['future:thing']);
  });

  it('total of held across groups equals the role size', () => {
    for (const perms of Object.values(ROLE_PERMISSIONS)) {
      const n = groupPermissions(perms).reduce((a, g) => a + g.held.length, 0);
      expect(n).toBe(perms.length);
    }
  });
});
