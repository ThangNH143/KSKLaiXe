import type { PermissionCode, PermissionOverrideEffect } from '@gksk/shared';
import { apiRequest } from './http';
import type { RoleItem } from './roles';

export interface UserRoleSummaryItem {
  id: number;
  code: string;
  name: string;
}

export interface SafeUserItem {
  id: number;
  username: string;
  fullName: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  roles?: UserRoleSummaryItem[];
  overrideCount?: number;
  isSuperAdmin?: boolean;
  isEnvBreakGlass?: boolean;
}

export interface UpsertUserPayload {
  username: string;
  password: string;
  fullName?: string;
  isActive?: boolean;
  roleIds?: number[];
}

export interface UserPermissionOverrideItem {
  permissionCode: PermissionCode;
  effect: PermissionOverrideEffect;
}

export interface UserPermissionsDetailResponse {
  user: SafeUserItem;
  roleIds: number[];
  roles: RoleItem[];
  overrides: UserPermissionOverrideItem[];
  effectivePermissions: PermissionCode[];
  isSuperAdmin: boolean;
  isEnvBreakGlass: boolean;
}

export interface UpdateUserPermissionsPayload {
  roleIds: number[];
  overrides: UserPermissionOverrideItem[];
}

export function listUsers(): Promise<{ items: SafeUserItem[] }> {
  return apiRequest<{ items: SafeUserItem[] }>('/api/users', {
    method: 'GET',
  });
}

export function upsertUser(
  payload: UpsertUserPayload,
): Promise<{ user: SafeUserItem; created: boolean }> {
  return apiRequest<{ user: SafeUserItem; created: boolean }>('/api/users', {
    method: 'POST',
    body: payload,
  });
}

export function resetUserPassword(
  id: number,
  newPassword: string,
): Promise<{ ok: boolean; user: SafeUserItem }> {
  return apiRequest<{ ok: boolean; user: SafeUserItem }>(
    `/api/users/${id}/password`,
    {
      method: 'PATCH',
      body: { newPassword },
    },
  );
}

export function updateUserStatus(
  id: number,
  isActive: boolean,
): Promise<{ ok: boolean; user: SafeUserItem }> {
  return apiRequest<{ ok: boolean; user: SafeUserItem }>(
    `/api/users/${id}/status`,
    {
      method: 'PATCH',
      body: { isActive },
    },
  );
}

export function getUserPermissions(
  id: number,
): Promise<UserPermissionsDetailResponse> {
  return apiRequest<UserPermissionsDetailResponse>(
    `/api/users/${id}/permissions`,
    {
      method: 'GET',
    },
  );
}

export function updateUserPermissions(
  id: number,
  payload: UpdateUserPermissionsPayload,
): Promise<UserPermissionsDetailResponse> {
  return apiRequest<UserPermissionsDetailResponse>(
    `/api/users/${id}/permissions`,
    {
      method: 'PUT',
      body: payload,
    },
  );
}
