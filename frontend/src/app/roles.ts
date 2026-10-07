import type { UserRole } from '../api/wsTypes';

/** Which roles see a section (PLAN.md §3.8). Sections not listed are open to every role. */
export const ROUTE_ROLES = {
  '/analytics': ['admin', 'dispatcher'],
  '/admin': ['admin'],
} satisfies Record<string, UserRole[]>;

export function canOpen(path: string, role: UserRole | undefined): boolean {
  const roles = (ROUTE_ROLES as Record<string, UserRole[] | undefined>)[path];
  return roles === undefined || (role !== undefined && roles.includes(role));
}
