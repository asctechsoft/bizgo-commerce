import { PERMISSIONS, type Permission } from '@bizgo/shared';

/**
 * How permission codes are grouped on the roles panel. Display only: access is decided by the API from the
 * role's stored permissions (docs/architecture/PERMISSION_MATRIX.md).
 */
export const PERMISSION_GROUPS = [
  {
    key: 'catalog',
    perms: [
      'catalog:read:public',
      'catalog:read:all',
      'catalog:write',
      'variant:publish',
      'content:write',
    ],
  },
  {
    key: 'pricing',
    perms: [
      'price:read:retail',
      'price:read:tier',
      'price:write',
      'cost:read',
      'cost:write',
      'margin:read',
      'discount:approve',
    ],
  },
  {
    key: 'orders',
    perms: [
      'cart:own',
      'checkout:create',
      'order:read:own',
      'order:cancel:own',
      'order:read:all',
      'order:manage',
      'order:assign-factory',
      'pii:read',
    ],
  },
  {
    key: 'warehouse',
    perms: [
      'inventory:read',
      'inventory:adjust',
      'inventory:count',
      'fulfillment:read:asg',
      'fulfillment:act',
      'shipment:manage',
    ],
  },
  {
    key: 'finance',
    perms: ['payment:verify-transfer', 'refund:approve', 'settlement:manage'],
  },
  {
    key: 'customers',
    perms: [
      'wholesale:apply',
      'wholesale:review',
      'quote:approve',
      'return:review',
      'support:handle',
    ],
  },
  {
    key: 'system',
    perms: ['user:manage', 'role:manage', 'audit:read', 'report:read', 'settings:write'],
  },
] as const satisfies readonly { key: string; perms: readonly Permission[] }[];

export type PermissionGroupKey = (typeof PERMISSION_GROUPS)[number]['key'];

export interface PermissionGroupView {
  key: PermissionGroupKey | 'other';
  /** Permissions of this group that the role holds, in the group's display order. */
  held: string[];
  /** Size of the group, so the UI can say "3/7". */
  total: number;
}

/**
 * Splits a role's permission codes by group. A code this build does not know (the DB may be newer than the UI)
 * goes to an "other" group rather than being dropped, so the panel never understates what a role can do.
 */
export function groupPermissions(held: readonly string[]): PermissionGroupView[] {
  const set = new Set(held);
  const known = new Set<string>(PERMISSIONS);
  const out: PermissionGroupView[] = PERMISSION_GROUPS.map((g) => ({
    key: g.key,
    held: (g.perms as readonly string[]).filter((p) => set.has(p)),
    total: g.perms.length,
  }));
  const other = [...set].filter((p) => !known.has(p)).sort();
  if (other.length) out.push({ key: 'other', held: other, total: other.length });
  return out;
}
