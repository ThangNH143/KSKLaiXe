import {
  ALL_PERMISSIONS,
  isPermissionCode,
  SYSTEM_ADMIN_PERMISSIONS,
  type PermissionCode,
  type PermissionOverrideEffect,
} from './permissions.js';

export interface PermissionOverrideEntry {
  readonly permissionCode: PermissionCode | string;
  readonly effect: PermissionOverrideEffect;
}

export type RolePermissionsSource =
  | Iterable<PermissionCode | string | Iterable<PermissionCode | string>>
  | undefined;

export interface ResolveEffectivePermissionsInput {
  /** Nếu `true`, trả thẳng 100% `ALL_PERMISSIONS` (17/17) và không áp dụng `overrides`. */
  readonly isSuperAdmin?: boolean;
  /**
   * Danh sách quyền cấp từ các nhóm mà người dùng tham gia.
   * Chấp nhận cả danh sách phẳng (`['gksk.view', 'cslt.view']`) lẫn mảng các tập quyền theo từng nhóm
   * (`[roleA.permissions, roleB.permissions]`).
   */
  readonly rolePermissions?: RolePermissionsSource;
  /** Danh sách ghi đè cá nhân (`allow` / `deny`) của người dùng. */
  readonly overrides?: Iterable<PermissionOverrideEntry>;
}

const SYSTEM_ADMIN_PERMISSIONS_SET: ReadonlySet<PermissionCode> = new Set<PermissionCode>(
  SYSTEM_ADMIN_PERMISSIONS,
);

/**
 * Giải quyết tập quyền hiệu lực cuối cùng của người dùng (`ARCHITECTURE.md §4.1`):
 * 1. Nếu `isSuperAdmin === true` -> trả thẳng toàn bộ `[...ALL_PERMISSIONS]` (17/17), bỏ qua mọi `overrides`.
 * 2. Ngược lại, áp dụng đúng thứ tự ưu tiên **`User Deny > User Allow > Role Grants`**:
 *    - Khởi tạo tập quyền từ hợp (`UNION`) toàn bộ `rolePermissions`.
 *    - Cộng thêm mọi quyền có `effect === 'allow'`.
 *    - Loại bỏ mọi quyền có `effect === 'deny'` (thắng cả Role lẫn Allow bất kể thứ tự).
 * Kết quả trả về luôn không trùng lặp và sắp xếp cố định theo thứ tự chuẩn của `ALL_PERMISSIONS`.
 */
export function resolveEffectivePermissions(
  input: ResolveEffectivePermissionsInput,
): PermissionCode[] {
  if (input.isSuperAdmin === true) {
    return [...ALL_PERMISSIONS];
  }

  const effectiveSet = new Set<PermissionCode>();

  if (input.rolePermissions) {
    for (const item of input.rolePermissions) {
      if (typeof item === 'string') {
        if (isPermissionCode(item)) {
          effectiveSet.add(item);
        }
      } else if (item && typeof item === 'object' && Symbol.iterator in item) {
        for (const subCode of item) {
          if (isPermissionCode(subCode)) {
            effectiveSet.add(subCode);
          }
        }
      }
    }
  }

  const deniedSet = new Set<PermissionCode>();
  if (input.overrides) {
    for (const entry of input.overrides) {
      if (!entry || !isPermissionCode(entry.permissionCode)) {
        continue;
      }
      if (entry.effect === 'allow') {
        effectiveSet.add(entry.permissionCode);
      } else if (entry.effect === 'deny') {
        deniedSet.add(entry.permissionCode);
      }
    }
  }

  for (const deniedCode of deniedSet) {
    effectiveSet.delete(deniedCode);
  }

  return ALL_PERMISSIONS.filter((code) => effectiveSet.has(code));
}

/** Kiểm tra tập quyền hiệu lực có chứa mã quyền `required` hay không. */
export function hasPermission(
  permissions: Iterable<PermissionCode | string> | null | undefined,
  required: PermissionCode,
): boolean {
  if (!permissions) {
    return false;
  }
  if (permissions instanceof Set) {
    return permissions.has(required);
  }
  for (const code of permissions) {
    if (code === required) {
      return true;
    }
  }
  return false;
}

/** Kiểm tra tập quyền hiệu lực có chứa ít nhất 1 mã quyền trong `requiredAny` hay không. */
export function hasAnyPermission(
  permissions: Iterable<PermissionCode | string> | null | undefined,
  requiredAny: Iterable<PermissionCode>,
): boolean {
  if (!permissions) {
    return false;
  }
  const grantedSet =
    permissions instanceof Set
      ? (permissions as ReadonlySet<string>)
      : new Set<string>(permissions);
  for (const reqCode of requiredAny) {
    if (grantedSet.has(reqCode)) {
      return true;
    }
  }
  return false;
}

/**
 * Kiểm tra người dùng có thuộc diện thấy menu/modal Hệ thống & Quản trị hay không:
 * `true` khi có ít nhất 1 trong 5 quyền `SYSTEM_ADMIN_PERMISSIONS`
 * (`system.check_connection`, `system.config_gksk`, `system.config_cslt`, `users.manage`, `roles.manage`).
 */
export function isSystemAdminPermissions(
  permissions: Iterable<PermissionCode | string> | null | undefined,
): boolean {
  if (!permissions) {
    return false;
  }
  for (const code of permissions) {
    if (isPermissionCode(code) && SYSTEM_ADMIN_PERMISSIONS_SET.has(code)) {
      return true;
    }
  }
  return false;
}
