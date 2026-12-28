import {
  ALL_PERMISSIONS,
  PERMISSION_DEPENDENCIES,
  resolveEffectivePermissions,
  SUPER_ADMIN_ROLE_CODE,
  type PermissionCode,
  type PermissionOverrideEffect,
} from '@gksk/shared';
import {
  ApiError,
  type RoleItem,
  type SafeUserItem,
  type UserPermissionOverrideItem,
} from '../../api';

export type OverrideChoice = 'inherit' | PermissionOverrideEffect;

/** Lấy danh sách các quyền phụ thuộc ngược lại vào `depCode` (vd: `gksk.view` -> 4 quyền `gksk.*` khác). */
export function getDependentPermissions(
  depCode: PermissionCode,
): PermissionCode[] {
  return ALL_PERMISSIONS.filter((perm) =>
    PERMISSION_DEPENDENCIES[perm].includes(depCode),
  );
}

/**
 * Bật/tắt 1 mã quyền trong Ma trận nhóm quyền (`PermissionMatrix` mode `'role'`),
 * tự động áp dụng phụ thuộc `PERMISSION_DEPENDENCIES`:
 * - Tick quyền khác -> tự tick kèm `*.view` tương ứng.
 * - Bỏ `*.view` -> tự bỏ các quyền phụ thuộc vào `*.view`.
 */
export function applyRolePermissionToggle(
  current: readonly PermissionCode[],
  code: PermissionCode,
  checked: boolean,
): PermissionCode[] {
  const nextSet = new Set<PermissionCode>(current);

  if (checked) {
    nextSet.add(code);
    for (const dep of PERMISSION_DEPENDENCIES[code]) {
      nextSet.add(dep);
    }
  } else {
    nextSet.delete(code);
    for (const dependent of getDependentPermissions(code)) {
      nextSet.delete(dependent);
    }
  }

  return ALL_PERMISSIONS.filter((perm) => nextSet.has(perm));
}

/**
 * Bật/tắt nhanh toàn bộ 1 khối quyền (GKSK / CSLT / Hệ thống) trong `PermissionMatrix` mode `'role'`.
 */
export function applyGroupRolePermissionToggle(
  current: readonly PermissionCode[],
  groupCodes: readonly PermissionCode[],
  checked: boolean,
  allowedSet?: ReadonlySet<PermissionCode>,
): PermissionCode[] {
  let next = [...current];
  for (const code of groupCodes) {
    if (allowedSet && !allowedSet.has(code)) {
      continue;
    }
    next = applyRolePermissionToggle(next, code, checked);
  }
  return next;
}

/** Chuyển danh sách ghi đè sang `Map` để tra cứu nhanh trong UI. */
export function overridesToMap(
  overrides: readonly UserPermissionOverrideItem[],
): Map<PermissionCode, PermissionOverrideEffect> {
  const map = new Map<PermissionCode, PermissionOverrideEffect>();
  for (const entry of overrides) {
    map.set(entry.permissionCode, entry.effect);
  }
  return map;
}

/** Chuyển `Map` ghi đè thành mảng chuẩn hóa sắp xếp theo `ALL_PERMISSIONS`. */
export function mapToOverrides(
  map: ReadonlyMap<PermissionCode, PermissionOverrideEffect>,
): UserPermissionOverrideItem[] {
  const list: UserPermissionOverrideItem[] = [];
  for (const code of ALL_PERMISSIONS) {
    const effect = map.get(code);
    if (effect === 'allow' || effect === 'deny') {
      list.push({ permissionCode: code, effect });
    }
  }
  return list;
}

/**
 * Cập nhật 1 ghi đè quyền cá nhân (3 trạng thái: `inherit | allow | deny`)
 * đồng thời giữ hợp lệ luật phụ thuộc `*.view` ngay trên giao diện:
 * - Khi chọn `allow` 1 quyền cần `*.view` mà quyền `*.view` chưa có hiệu lực -> tự bật `*.view` (gỡ `deny` hoặc thêm `allow`).
 * - Khi `deny` hoặc bỏ `allow` khiến user mất `*.view` hiệu lực -> tự dọn các quyền phụ thuộc (`deny` nếu có từ nhóm, hoặc bỏ `allow` nếu từ ghi đè).
 */
export function applyUserOverrideChange(
  roleGrantedSet: ReadonlySet<PermissionCode>,
  currentOverrides: readonly UserPermissionOverrideItem[],
  code: PermissionCode,
  nextChoice: OverrideChoice,
): UserPermissionOverrideItem[] {
  const nextMap = overridesToMap(currentOverrides);

  if (nextChoice === 'inherit') {
    nextMap.delete(code);
  } else {
    nextMap.set(code, nextChoice);
  }

  const getEffectiveNow = () =>
    new Set<PermissionCode>(
      resolveEffectivePermissions({
        isSuperAdmin: false,
        rolePermissions: roleGrantedSet,
        overrides: mapToOverrides(nextMap),
      }),
    );

  // Nếu bật Allow cho quyền có phụ thuộc -> tự đảm bảo quyền nền *.view có hiệu lực
  if (nextChoice === 'allow') {
    const deps = PERMISSION_DEPENDENCIES[code];
    for (const dep of deps) {
      const effectiveNow = getEffectiveNow();
      if (!effectiveNow.has(dep)) {
        if (roleGrantedSet.has(dep)) {
          nextMap.delete(dep);
        } else {
          nextMap.set(dep, 'allow');
        }
      }
    }
  }

  // Nếu mất quyền nền *.view -> tự loại bỏ các quyền phụ thuộc đang có hiệu lực
  const dependents = getDependentPermissions(code);
  if (dependents.length > 0) {
    const effectiveAfter = getEffectiveNow();
    if (!effectiveAfter.has(code)) {
      for (const depPerm of dependents) {
        if (!effectiveAfter.has(depPerm)) {
          continue;
        }
        if (roleGrantedSet.has(depPerm)) {
          nextMap.set(depPerm, 'deny');
        } else {
          nextMap.delete(depPerm);
        }
      }
    }
  }

  return mapToOverrides(nextMap);
}

/**
 * Chuẩn hóa thông báo lỗi tiếng Việt rõ ràng cho toàn bộ mã lỗi RBAC (`ARCHITECTURE.md §4.2`).
 */
export function formatRbacErrorMessage(err: unknown, fallback: string): string {
  if (!(err instanceof ApiError)) {
    return err instanceof Error && err.message.trim() ? err.message : fallback;
  }

  const serverMessage = err.message?.trim() ?? '';
  switch (err.code) {
    case 'PERMISSION_DEPENDENCY_VIOLATION':
      return (
        serverMessage ||
        'Vi phạm phụ thuộc quyền: các quyền nghiệp vụ GKSK/CSLT bắt buộc phải đi kèm quyền xem tương ứng (gksk.view / cslt.view).'
      );
    case 'CANNOT_REVOKE_OWN_ADMIN':
      return (
        serverMessage ||
        'Không thể thực hiện thao tác này vì sẽ khiến tài khoản của chính bạn mất quyền quản trị (users.manage / roles.manage).'
      );
    case 'ROLE_IN_USE':
      return (
        serverMessage ||
        'Nhóm quyền đang có thành viên trực thuộc. Vui lòng gỡ toàn bộ thành viên khỏi nhóm trước khi xóa.'
      );
    case 'PRIVILEGE_ESCALATION_DENIED':
      return (
        serverMessage ||
        'Từ chối thao tác (chống leo thang đặc quyền): bạn không thể thao tác trên nhóm hoặc tài khoản có quyền vượt ngoài tập quyền hiện có của mình.'
      );
    case 'CANNOT_DISABLE_SELF':
      return (
        serverMessage ||
        'Không thể tự khóa tài khoản đang đăng nhập của chính bạn.'
      );
    case 'LAST_SUPER_ADMIN_PROTECTED':
      return (
        serverMessage ||
        'Không thể khóa hoặc gỡ quyền Quản trị hệ thống (super_admin) trên tài khoản super_admin hoạt động cuối cùng.'
      );
    case 'SYSTEM_ROLE_IMMUTABLE':
      return (
        serverMessage ||
        'Nhóm Quản trị hệ thống (super_admin) hoặc tài khoản dự phòng .env được khóa cứng, không thể chỉnh sửa hoặc xóa.'
      );
    case 'SUPER_ADMIN_OVERRIDES_NOT_ALLOWED':
      return (
        serverMessage ||
        'Tài khoản Quản trị hệ thống (super_admin) luôn có đủ 17/17 quyền và không cho phép gắn ghi đè cá nhân.'
      );
    case 'INVALID_ROLE_CODE':
      return (
        serverMessage ||
        'Mã nhóm quyền chỉ gồm chữ thường, chữ số, dấu gạch dưới (a-z, 0-9, _), dài 2–64 ký tự và không được trùng super_admin.'
      );
    case 'ROLE_CODE_EXISTS':
      return (
        serverMessage ||
        'Mã nhóm quyền đã tồn tại trong hệ thống. Vui lòng chọn mã khác.'
      );
    case 'UNKNOWN_PERMISSION_CODE':
      return (
        serverMessage ||
        'Phát hiện mã quyền không nằm trong danh mục 17 mã quyền chuẩn của hệ thống.'
      );
    case 'FORBIDDEN_PERMISSION':
      return (
        serverMessage ||
        'Tài khoản của bạn chưa được cấp quyền thực hiện thao tác này.'
      );
    default:
      return serverMessage || fallback;
  }
}

export function isPermissionSubset(
  subset: Iterable<PermissionCode>,
  superset: ReadonlySet<PermissionCode>,
): boolean {
  for (const code of subset) {
    if (!superset.has(code)) {
      return false;
    }
  }
  return true;
}

/**
 * Kiểm tra người dùng hiện tại có được phép sửa/xóa nhóm `role` hay không.
 */
export function canActorManageRole(
  role: RoleItem,
  actorIsSuperAdmin: boolean,
  actorPermSet: ReadonlySet<PermissionCode>,
): boolean {
  if (role.isSystem || role.code === SUPER_ADMIN_ROLE_CODE) {
    return false;
  }
  if (actorIsSuperAdmin) {
    return true;
  }
  return isPermissionSubset(role.permissions, actorPermSet);
}

/**
 * Kiểm tra Admin phụ có bị khóa thao tác trên 1 dòng user hay không:
 * khóa khi target là `super_admin` / tài khoản `.env` / hoặc có quyền vượt tập quyền của Admin phụ.
 */
export function isUserLockedForSubAdmin(
  userItem: SafeUserItem,
  allRoles: readonly RoleItem[],
  actorIsSuperAdmin: boolean,
  actorPermSet: ReadonlySet<PermissionCode>,
): boolean {
  if (actorIsSuperAdmin) {
    return false;
  }
  if (userItem.isSuperAdmin || userItem.isEnvBreakGlass) {
    return true;
  }
  if ((userItem.roles ?? []).length === 0) {
    return false;
  }
  const roleById = new Map<number, RoleItem>();
  for (const role of allRoles) {
    roleById.set(role.id, role);
  }
  for (const summary of userItem.roles ?? []) {
    if (summary.code === SUPER_ADMIN_ROLE_CODE) {
      return true;
    }
    const fullRole = roleById.get(summary.id);
    if (fullRole && !isPermissionSubset(fullRole.permissions, actorPermSet)) {
      return true;
    }
  }
  return false;
}
