import type { User } from './entities/User';

export function hasPermission(user: User | null, permission: string): boolean {
  return user?.permissions.includes(permission) ?? false;
}

export function hasRole(user: User | null, role: string): boolean {
  return user?.roles.includes(role) ?? false;
}

export function hasAnyPermission(user: User | null, permissions: string[]): boolean {
  if (!user) return false;
  return permissions.some(p => user.permissions.includes(p));
}