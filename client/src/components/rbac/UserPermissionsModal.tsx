import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ALL_PERMISSIONS,
  PERMISSION_GROUPS,
  resolveEffectivePermissions,
  SUPER_ADMIN_ROLE_CODE,
  validatePermissionDependencies,
  type PermissionCode,
} from '@gksk/shared';
import {
  getUserPermissions,
  updateUserPermissions,
  type RoleItem,
  type UserPermissionOverrideItem,
  type UserPermissionsDetailResponse,
} from '../../api';
import { PermissionMatrix } from './PermissionMatrix';
import {
  formatRbacErrorMessage,
  isPermissionSubset,
  overridesToMap,
} from './rbacUiHelpers';

export interface UserPermissionsModalProps {
  readonly userId: number | null;
  readonly allRoles: readonly RoleItem[];
  readonly actorIsSuperAdmin: boolean;
  readonly actorPermissions: readonly PermissionCode[];
  readonly currentUsername: string;
  readonly onClose: () => void;
  readonly onSaved: (detail: UserPermissionsDetailResponse) => void;
}

export function UserPermissionsModal({
  userId,
  allRoles,
  actorIsSuperAdmin,
  actorPermissions,
  currentUsername,
  onClose,
  onSaved,
}: UserPermissionsModalProps) {
  const actorPermSet = useMemo(
    () => new Set<PermissionCode>(actorPermissions),
    [actorPermissions],
  );

  const [detail, setDetail] = useState<UserPermissionsDetailResponse | null>(
    null,
  );
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [selectedRoleIds, setSelectedRoleIds] = useState<number[]>([]);
  const [overrides, setOverrides] = useState<UserPermissionOverrideItem[]>([]);

  const loadDetail = useCallback(async (id: number) => {
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const res = await getUserPermissions(id);
      setDetail(res);
      setSelectedRoleIds([...res.roleIds]);
      setOverrides([...res.overrides]);
    } catch (err) {
      setError(
        formatRbacErrorMessage(
          err,
          'Không thể tải thông tin phân quyền của tài khoản.',
        ),
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (userId === null) {
      setDetail(null);
      setSelectedRoleIds([]);
      setOverrides([]);
      setError(null);
      setNotice(null);
      return;
    }
    void loadDetail(userId);
  }, [userId, loadDetail]);

  useEffect(() => {
    if (userId === null) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !saving) {
        onClose();
      }
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [userId, saving, onClose]);

  const roleCatalog = useMemo(() => {
    const byId = new Map<number, RoleItem>();
    for (const r of allRoles) byId.set(r.id, r);
    for (const r of detail?.roles ?? []) {
      if (!byId.has(r.id)) byId.set(r.id, r);
    }
    return Array.from(byId.values());
  }, [allRoles, detail]);

  const selectedRoleObjects = useMemo(() => {
    const idSet = new Set<number>(selectedRoleIds);
    return roleCatalog.filter((r) => idSet.has(r.id));
  }, [roleCatalog, selectedRoleIds]);

  const isTargetEnvBreakGlass = Boolean(detail?.isEnvBreakGlass);
  const isTargetSuperAdminSelected =
    isTargetEnvBreakGlass ||
    selectedRoleObjects.some(
      (r) => r.code === SUPER_ADMIN_ROLE_CODE || r.isSystem,
    );

  // Kiểm tra chống leo thang đối với Admin phụ trên bản ghi gốc
  const isLockedByAntiEscalation = useMemo(() => {
    if (!detail || actorIsSuperAdmin) return false;
    if (detail.isSuperAdmin || detail.isEnvBreakGlass) return true;
    return !isPermissionSubset(detail.effectivePermissions, actorPermSet);
  }, [detail, actorIsSuperAdmin, actorPermSet]);

  const roleGrantedPermissions = useMemo(() => {
    const set = new Set<PermissionCode>();
    for (const r of selectedRoleObjects) {
      for (const perm of r.permissions) {
        set.add(perm);
      }
    }
    return ALL_PERMISSIONS.filter((p) => set.has(p));
  }, [selectedRoleObjects]);

  const roleGrantedSet = useMemo(
    () => new Set<PermissionCode>(roleGrantedPermissions),
    [roleGrantedPermissions],
  );

  const effectivePermissions = useMemo(
    () =>
      resolveEffectivePermissions({
        isSuperAdmin: isTargetSuperAdminSelected,
        rolePermissions: roleGrantedPermissions,
        overrides: isTargetSuperAdminSelected ? [] : overrides,
      }),
    [isTargetSuperAdminSelected, roleGrantedPermissions, overrides],
  );

  const dependencyViolations = useMemo(
    () =>
      isTargetSuperAdminSelected
        ? []
        : validatePermissionDependencies(effectivePermissions),
    [isTargetSuperAdminSelected, effectivePermissions],
  );

  const overrideMap = useMemo(() => overridesToMap(overrides), [overrides]);
  const effectiveSet = useMemo(
    () => new Set<PermissionCode>(effectivePermissions),
    [effectivePermissions],
  );

  if (userId === null) {
    return null;
  }

  function handleToggleRole(role: RoleItem, checked: boolean) {
    if (isTargetEnvBreakGlass || isLockedByAntiEscalation || saving) {
      return;
    }
    if (!actorIsSuperAdmin) {
      const isSystem = role.code === SUPER_ADMIN_ROLE_CODE || role.isSystem;
      if (isSystem || !isPermissionSubset(role.permissions, actorPermSet)) {
        return;
      }
    }

    setSelectedRoleIds((prev) => {
      const nextSet = new Set<number>(prev);
      if (checked) {
        nextSet.add(role.id);
      } else {
        nextSet.delete(role.id);
      }
      const nextIds = Array.from(nextSet);
      // Nếu vừa tick chọn super_admin thì dọn sạch ghi đè cá nhân (cấm gắn ghi đè trên super_admin)
      if (checked && (role.code === SUPER_ADMIN_ROLE_CODE || role.isSystem)) {
        setOverrides([]);
      }
      return nextIds;
    });
  }

  async function handleSave() {
    if (!detail || isTargetEnvBreakGlass || isLockedByAntiEscalation) {
      return;
    }
    if (dependencyViolations.length > 0) {
      setError(dependencyViolations[0]!.message);
      return;
    }

    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateUserPermissions(detail.user.id, {
        roleIds: selectedRoleIds,
        overrides: isTargetSuperAdminSelected ? [] : overrides,
      });
      setDetail(updated);
      setSelectedRoleIds([...updated.roleIds]);
      setOverrides([...updated.overrides]);
      setNotice(
        `Đã lưu phân quyền cho tài khoản "${updated.user.username}" (${updated.effectivePermissions.length}/17 quyền hiệu lực).`,
      );
      onSaved(updated);
    } catch (err) {
      setError(
        formatRbacErrorMessage(
          err,
          'Không thể cập nhật phân quyền cho tài khoản.',
        ),
      );
    } finally {
      setSaving(false);
    }
  }

  const isTargetSelf =
    detail?.user.username.toLowerCase() === currentUsername.toLowerCase();
  const canSubmitSave =
    Boolean(detail) &&
    !loading &&
    !saving &&
    !isTargetEnvBreakGlass &&
    !isLockedByAntiEscalation &&
    dependencyViolations.length === 0;

  return (
    <div
      className="modal-backdrop user-perms-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) {
          onClose();
        }
      }}
    >
      <div
        className="modal-dialog user-perms-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="user-perms-modal-title"
        data-testid="user-permissions-modal"
      >
        <div className="system-admin-header">
          <div>
            <h2 id="user-perms-modal-title" className="modal-title">
              🛡️ Phân quyền chi tiết tài khoản:{' '}
              <strong>{detail?.user.username ?? `#${userId}`}</strong>
              {isTargetSelf && <span className="self-badge"> (Bạn)</span>}
            </h2>
            <p className="system-admin-subtitle">
              {detail?.user.fullName ? `${detail.user.fullName} · ` : ''}
              Ưu tiên giải quyết quyền:{' '}
              <strong>Chặn cá nhân (Deny) &gt; Cho phép cá nhân (Allow) &gt; Nhóm quyền</strong>
            </p>
          </div>
          <button
            type="button"
            className="btn-ghost btn-sm"
            onClick={onClose}
            disabled={saving}
            data-testid="close-user-perms-btn"
          >
            ✕ Đóng
          </button>
        </div>

        <div className="user-perms-body">
          {loading && !detail && (
            <div className="info-callout" role="status">
              Đang tải thông tin nhóm quyền &amp; ghi đè...
            </div>
          )}

          {notice && (
            <div
              className="alert-banner alert-success"
              role="status"
              data-testid="user-perms-notice"
            >
              {notice}
            </div>
          )}

          {error && (
            <div
              className="alert-banner alert-error"
              role="alert"
              data-testid="user-perms-error"
            >
              {error}
            </div>
          )}

          {isTargetEnvBreakGlass && (
            <div
              className="alert-banner alert-info"
              data-testid="user-perms-env-breakglass-notice"
            >
              🔒{' '}
              <strong>super_admin (tài khoản dự phòng .env):</strong> Tài khoản
              này được cấu hình dự phòng trong biến môi trường{' '}
              <code>APP_LOGIN_USER</code> nên luôn có đầy đủ 17/17 quyền, khóa
              mọi thao tác gỡ quyền và không cho phép gắn ghi đè cá nhân.
            </div>
          )}

          {!isTargetEnvBreakGlass && isLockedByAntiEscalation && (
            <div
              className="alert-banner alert-warning"
              data-testid="user-perms-escalation-locked"
            >
              🔒 <strong>Chế độ chỉ đọc (chống leo thang đặc quyền):</strong>{' '}
              Tài khoản này đang thuộc nhóm <code>super_admin</code> hoặc sở hữu
              quyền vượt ngoài tập quyền hiện có của bạn nên bạn không thể sửa
              đổi.
            </div>
          )}

          {detail && (
            <>
              {/* Phần 1: Chọn nhiều nhóm quyền */}
              <section
                className="user-perms-section"
                aria-label="Chọn nhóm quyền"
                data-testid="user-perms-roles-section"
              >
                <h3 className="sys-section-heading">
                  1. Nhóm quyền trực thuộc (có thể chọn nhiều nhóm)
                </h3>
                <div className="user-roles-checkbox-grid">
                  {roleCatalog.map((role) => {
                    const checked = selectedRoleIds.includes(role.id);
                    const isSystemRole =
                      role.code === SUPER_ADMIN_ROLE_CODE || role.isSystem;
                    const blockedForSubAdmin =
                      !actorIsSuperAdmin &&
                      (isSystemRole ||
                        !isPermissionSubset(role.permissions, actorPermSet));
                    const isDisabled =
                      saving ||
                      isTargetEnvBreakGlass ||
                      isLockedByAntiEscalation ||
                      blockedForSubAdmin;

                    return (
                      <label
                        key={role.id}
                        className={`role-check-card ${
                          checked ? 'role-check-card-active' : ''
                        } ${isDisabled ? 'role-check-card-disabled' : ''}`}
                        title={
                          blockedForSubAdmin
                            ? 'Bạn không có đủ quyền để gán hoặc gỡ nhóm này.'
                            : undefined
                        }
                      >
                        <input
                          type="checkbox"
                          className="brand-checkbox"
                          checked={checked}
                          disabled={isDisabled}
                          onChange={(e) =>
                            handleToggleRole(role, e.target.checked)
                          }
                          data-testid={`user-perms-role-check-${role.code}`}
                        />
                        <div className="role-check-info">
                          <div className="role-check-title">
                            <strong>{role.name}</strong>
                            <code className="perm-item-code">{role.code}</code>
                            {isSystemRole && (
                              <span className="status-pill role-system-badge">
                                Hệ thống
                              </span>
                            )}
                          </div>
                          <span className="cert-sub-meta">
                            {role.permissions.length}/{ALL_PERMISSIONS.length}{' '}
                            quyền
                          </span>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </section>

              {/* Phần 2: Ghi đè 3 trạng thái cá nhân */}
              <section
                className="user-perms-section"
                aria-label="Ghi đè quyền cá nhân"
                data-testid="user-perms-overrides-section"
              >
                <h3 className="sys-section-heading">
                  2. Ghi đè quyền cá nhân (Allow / Deny)
                </h3>

                {isTargetSuperAdminSelected ? (
                  <div
                    className="alert-banner alert-info"
                    data-testid="user-perms-superadmin-overrides-locked"
                  >
                    ℹ️ Tài khoản đang thuộc nhóm{' '}
                    <strong>Quản trị hệ thống (super_admin)</strong> nên luôn
                    có đầy đủ <strong>17/17 quyền</strong> và{' '}
                    <strong>cấm gắn ghi đè cá nhân</strong> (
                    <code>SUPER_ADMIN_OVERRIDES_NOT_ALLOWED</code>).
                    {!isTargetEnvBreakGlass &&
                      ' Nếu muốn giới hạn quyền, hãy bỏ chọn nhóm super_admin ở mục 1 trước.'}
                  </div>
                ) : (
                  <>
                    {dependencyViolations.length > 0 && (
                      <div
                        className="alert-banner alert-warning"
                        role="alert"
                        data-testid="user-perms-dep-violation-banner"
                      >
                        {dependencyViolations[0]!.message}
                      </div>
                    )}
                    <PermissionMatrix
                      mode="override"
                      roleGrantedPermissions={roleGrantedPermissions}
                      overrides={overrides}
                      onChange={setOverrides}
                      disabled={saving || isLockedByAntiEscalation}
                      allowedPermissions={
                        actorIsSuperAdmin ? undefined : actorPermissions
                      }
                      testIdPrefix="user-override-matrix"
                    />
                  </>
                )}
              </section>

              {/* Phần 3: Xem trước Quyền hiệu lực theo thời gian thực */}
              <section
                className="user-perms-section effective-preview-card"
                aria-label="Xem trước quyền hiệu lực"
                data-testid="user-perms-effective-preview"
              >
                <div className="effective-preview-header">
                  <h3 className="sys-section-heading" style={{ marginBottom: 0 }}>
                    3. Xem trước Quyền hiệu lực cuối cùng
                  </h3>
                  <span
                    className="status-pill data-badge-valid"
                    data-testid="user-perms-effective-count"
                  >
                    {effectivePermissions.length}/{ALL_PERMISSIONS.length} quyền
                    có hiệu lực
                  </span>
                </div>

                <div className="effective-preview-groups">
                  {PERMISSION_GROUPS.map((group) => (
                    <div key={group.key} className="effective-preview-group">
                      <div className="effective-preview-group-title">
                        {group.label}
                      </div>
                      <div className="effective-chip-list">
                        {group.permissions.map((perm) => {
                          const isGranted = effectiveSet.has(perm.code);
                          const overrideEffect = isTargetSuperAdminSelected
                            ? undefined
                            : overrideMap.get(perm.code);

                          let chipClass = 'effective-chip-off';
                          let tagText = '';
                          if (isTargetSuperAdminSelected) {
                            chipClass = 'effective-chip-on';
                            tagText = 'super_admin';
                          } else if (overrideEffect === 'deny') {
                            chipClass = 'effective-chip-deny';
                            tagText = 'Chặn (Deny)';
                          } else if (
                            overrideEffect === 'allow' &&
                            !roleGrantedSet.has(perm.code)
                          ) {
                            chipClass = 'effective-chip-allow';
                            tagText = '+ Allow';
                          } else if (isGranted) {
                            chipClass = 'effective-chip-on';
                            tagText = 'Từ nhóm';
                          }

                          return (
                            <span
                              key={perm.code}
                              className={`effective-chip ${chipClass}`}
                              data-testid={`effective-chip-${perm.code}`}
                            >
                              <code>{perm.code}</code>
                              {tagText ? (
                                <span className="effective-chip-tag">
                                  {tagText}
                                </span>
                              ) : null}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            </>
          )}
        </div>

        <div className="user-perms-footer">
          <button
            type="button"
            className="btn-ghost"
            onClick={onClose}
            disabled={saving}
          >
            Hủy / Đóng
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={() => {
              void handleSave();
            }}
            disabled={!canSubmitSave}
            data-testid="save-user-perms-btn"
          >
            {saving ? '⏳ Đang lưu phân quyền...' : '💾 Lưu phân quyền'}
          </button>
        </div>
      </div>
    </div>
  );
}
