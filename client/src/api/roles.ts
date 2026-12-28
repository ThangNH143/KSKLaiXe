import type { PermissionCode } from '@gksk/shared';
import { apiRequest } from './http';

export interface RoleItem {
  id: number;
  code: string;
  name: string;
  description: string;
  isSystem: boolean;
  permissions: PermissionCode[];
  userCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateRolePayload {
  code: string;
  name: string;
  description?: string;
  permissions: PermissionCode[];
}

export interface UpdateRolePayload {
  code?: string;
  name?: string;
  description?: string;
  permissions?: PermissionCode[];
}

export function listRoles(): Promise<{ items: RoleItem[] }> {
  return apiRequest<{ items: RoleItem[] }>('/api/roles', {
    method: 'GET',
  });
}

export function createRole(
  payload: CreateRolePayload,
): Promise<{ role: RoleItem }> {
  return apiRequest<{ role: RoleItem }>('/api/roles', {
    method: 'POST',
    body: payload,
  });
}

export function updateRole(
  id: number,
  payload: UpdateRolePayload,
): Promise<{ role: RoleItem }> {
  return apiRequest<{ role: RoleItem }>(`/api/roles/${id}`, {
    method: 'PUT',
    body: payload,
  });
}

export function deleteRole(id: number): Promise<{ ok: boolean; id: number }> {
  return apiRequest<{ ok: boolean; id: number }>(`/api/roles/${id}`, {
    method: 'DELETE',
  });
}
