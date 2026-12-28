import {
  hasPermission,
  isSystemAdminPermissions,
  type PermissionCode,
} from '@gksk/shared';
import { apiRequest } from './http';

export type AppEnv = 'test' | 'production';

export interface PublicConfig {
  appEnv: AppEnv;
  facilityId: string;
  facilityName: string;
  baseUrlHost: string;
}

export interface AuthUser {
  username: string;
}

export interface AuthRoleSummary {
  id: number;
  code: string;
  name: string;
}

export interface AuthSessionResponse {
  authenticated: true;
  user: AuthUser;
  isSystemAdmin: boolean;
  isSuperAdmin: boolean;
  roles: AuthRoleSummary[];
  permissions: PermissionCode[];
  expiresAt: string;
}

export type RawAuthSessionResponse = Partial<AuthSessionResponse> & {
  authenticated: true;
  user: AuthUser;
  expiresAt: string;
};

/**
 * Chuẩn hóa phản hồi phiên đăng nhập (`/api/auth/login`, `/api/auth/me`)
 * để đảm bảo `roles`, `permissions`, `isSuperAdmin`, `isSystemAdmin` luôn nhất quán.
 */
export function normalizeAuthSession(
  raw: RawAuthSessionResponse,
): AuthSessionResponse {
  const permissions: PermissionCode[] = Array.isArray(raw.permissions)
    ? [...raw.permissions]
    : [];
  const roles: AuthRoleSummary[] = Array.isArray(raw.roles)
    ? raw.roles.map((r) => ({ id: r.id, code: r.code, name: r.name }))
    : [];
  const isSuperAdmin = Boolean(raw.isSuperAdmin);
  const isSystemAdmin =
    raw.isSystemAdmin !== undefined
      ? Boolean(raw.isSystemAdmin)
      : isSuperAdmin || isSystemAdminPermissions(permissions);

  return {
    authenticated: true,
    user: { username: raw.user.username },
    isSystemAdmin,
    isSuperAdmin,
    roles,
    permissions,
    expiresAt: raw.expiresAt,
  };
}

/**
 * Xác định trang mặc định đầu tiên người dùng được phép truy cập theo 17 mã quyền.
 * Trả về `null` nếu tài khoản chưa có quyền xem bất kỳ phân hệ nào.
 */
export function resolveDefaultRoute(
  permissions: readonly PermissionCode[],
): '/' | '/import' | '/cslt' | null {
  if (hasPermission(permissions, 'gksk.view')) {
    return '/';
  }
  if (hasPermission(permissions, 'gksk.import')) {
    return '/import';
  }
  if (hasPermission(permissions, 'cslt.view')) {
    return '/cslt';
  }
  return null;
}

export interface HealthResponse {
  ok: boolean;
}

export function fetchHealth(): Promise<HealthResponse> {
  return apiRequest<HealthResponse>('/api/health', {
    method: 'GET',
    skipUnauthorizedHandler: true,
  });
}

export function fetchPublicConfig(): Promise<PublicConfig> {
  return apiRequest<PublicConfig>('/api/config', {
    method: 'GET',
    skipUnauthorizedHandler: true,
  });
}

export function fetchCurrentUser(): Promise<AuthSessionResponse> {
  return apiRequest<RawAuthSessionResponse>('/api/auth/me', {
    method: 'GET',
    skipUnauthorizedHandler: true,
  }).then(normalizeAuthSession);
}

export function login(
  username: string,
  password: string,
): Promise<AuthSessionResponse> {
  return apiRequest<RawAuthSessionResponse>('/api/auth/login', {
    method: 'POST',
    body: { username, password },
    skipUnauthorizedHandler: true,
  }).then(normalizeAuthSession);
}

export function logout(): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>('/api/auth/logout', {
    method: 'POST',
    skipUnauthorizedHandler: true,
  });
}

export function changePassword(
  currentPassword: string,
  newPassword: string,
): Promise<{ ok: boolean; message: string }> {
  return apiRequest<{ ok: boolean; message: string }>(
    '/api/auth/change-password',
    {
      method: 'POST',
      body: { currentPassword, newPassword },
    },
  );
}
