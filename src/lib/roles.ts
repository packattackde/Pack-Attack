import type { Role } from '@prisma/client';

/** Full admin panel access. */
export function isAdminRole(role: string | null | undefined): role is 'ADMIN' {
  return role === 'ADMIN';
}

/** May join battles like a normal user and fill open lobbies with test bots. */
export function canAddBattleBots(role: string | null | undefined): boolean {
  return role === 'ADMIN' || role === 'BETA_TESTER';
}

export const ASSIGNABLE_USER_ROLES = ['USER', 'BETA_TESTER', 'ADMIN', 'SHOP_OWNER'] as const satisfies readonly Role[];