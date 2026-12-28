import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import {
  ALL_PERMISSIONS,
  isValidRoleCode,
  SUPER_ADMIN_ROLE_CODE,
  validatePermissionDependencies,
  type PermissionCode,
} from '@gksk/shared';
import {
  createRole,
  deleteRole,
  listRoles,
  updateRole,
  type RoleItem,
} from '../../api';
import { PermissionMatrix } from './PermissionMatrix';
import { canActorManageRole, formatRbacErrorMessage } from './rbacUiHelpers';

export interface RolesAdminTabProps {
  readonly actorIsSuperAdmin: boolean;
  readonly actorPermissions: readonly PermissionCode[];
  readonly onRolesChanged?: (roles: RoleItem[]) => void;
}

type EditorMode = 'none' | 'create' | 'edit' | 'view';

export function RolesAdminTab({
  actorIsSuperAdmin,
  actorPermissions,
  onRolesChanged,
}: RolesAdminTabProps) {
  const actorPermSet = useMemo(
    () => new Set<PermissionCode>(actorPermissions),
    [actorPermissions],
  );

  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [editorMode, setEditorMode] = useState<EditorMode>('none');
  const [editingRoleId, setEditingRoleId] = useState<number | null>(null);
  const [roleCode, setRoleCode] = useState('');
  const [roleName, setRoleName] = useState('');
  const [roleDescription, setRoleDescription] = useState('');
  const [rolePermissions, setRolePermissions] = useState<PermissionCode[]>([]);
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<RoleItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const onRolesChangedRef = useRef(onRolesChanged);
  useEffect(() => {
    onRolesChangedRef.current = onRolesChanged;
  }, [onRolesChanged]);

  const loadRoles = useCallback(async (notifyParent = false) => {
    setLoading(true);
    setError(null);
    try {
      const res = await listRoles();
      const items = Array.isArray(res.items) ? res.items : [];
      setRoles(items);
      if (notifyParent) {
        onRolesChangedRef.current?.(items);
      }
    } catch (err) {
      setError(
        formatRbacErrorMessage(err, 'Không thể tải danh sách nhóm quyền.'),
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRoles(false);
  }, [loadRoles]);

  function openCreateEditor() {
    setNotice(null);
    setError(null);
    setEditorMode('create');
    setEditingRoleId(null);
    setRoleCode('');
    setRoleName('');
    setRoleDescription('');
    setRolePermissions([]);
  }

  function openRoleEditor(role: RoleItem, mode: 'edit' | 'view') {
    setNotice(null);
    setError(null);
    setEditorMode(mode);
    setEditingRoleId(role.id);
    setRoleCode(role.code);
    setRoleName(role.name);
    setRoleDescription(role.description);
    setRolePermissions([...role.permissions]);
  }

  function closeEditor() {
    setEditorMode('none');
    setEditingRoleId(null);
  }

  const dependencyViolations = useMemo(
    () => validatePermissionDependencies(rolePermissions),
    [rolePermissions],
  );

  async function handleSaveRole(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (editorMode === 'view' || editorMode === 'none') {
      return;
    }

    setNotice(null);
    setError(null);

    const trimmedCode = roleCode.trim().toLowerCase();
    const trimmedName = roleName.trim();

    if (!isValidRoleCode(trimmedCode) || trimmedCode === SUPER_ADMIN_ROLE_CODE) {
      setError(
        'Mã nhóm quyền chỉ gồm chữ thường, chữ số, dấu gạch dưới (a-z, 0-9, _), dài 2–64 ký tự và không được trùng super_admin.',
      );
      return;
    }
    if (trimmedName.length < 2) {
      setError('Tên nhóm quyền phải có ít nhất 2 ký tự.');
      return;
    }
    if (dependencyViolations.length > 0) {
      setError(dependencyViolations[0]!.message);
      return;
    }

    setSaving(true);
    try {
      if (editorMode === 'create') {
        const res = await createRole({
          code: trimmedCode,
          name: trimmedName,
          description: roleDescription.trim(),
          permissions: rolePermissions,
        });
        setNotice(
          `Đã tạo nhóm quyền mới "${res.role.name}" (${res.role.code}) với ${res.role.permissions.length}/17 quyền.`,
        );
      } else if (editingRoleId !== null) {
        const res = await updateRole(editingRoleId, {
          code: trimmedCode,
          name: trimmedName,
          description: roleDescription.trim(),
          permissions: rolePermissions,
        });
        setNotice(
          `Đã cập nhật nhóm quyền "${res.role.name}" (${res.role.code}) — ${res.role.permissions.length}/17 quyền.`,
        );
      }
      closeEditor();
      await loadRoles(true);
    } catch (err) {
      setError(
        formatRbacErrorMessage(err, 'Không thể lưu thay đổi nhóm quyền.'),
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDeleteRole() {
    if (!deleteTarget) return;
    setDeleting(true);
    setNotice(null);
    setError(null);
    try {
      await deleteRole(deleteTarget.id);
      setNotice(
        `Đã xóa nhóm quyền "${deleteTarget.name}" (${deleteTarget.code}).`,
      );
      if (editingRoleId === deleteTarget.id) {
        closeEditor();
      }
      setDeleteTarget(null);
      await loadRoles(true);
    } catch (err) {
      setError(
        formatRbacErrorMessage(err, 'Không thể xóa nhóm quyền đã chọn.'),
      );
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  const editingRole =
    editingRoleId !== null
      ? roles.find((r) => r.id === editingRoleId) ?? null
      : null;

  return (
    <section
      aria-label="Quản trị nhóm quyền"
      data-testid="sys-panel-roles"
      className="roles-admin-panel"
    >
      <div className="roles-admin-topbar">
        <p className="sys-panel-desc" style={{ marginBottom: 0 }}>
          Quản lý nhóm quyền trên <strong>17 mã quyền chuẩn</strong> (5 GKSK +
          7 CSLT + 5 Hệ thống/Quản trị). Nhóm hệ thống{' '}
          <code>super_admin</code> được khóa cứng và luôn có đủ 17/17 quyền.
        </p>
        <div className="roles-admin-actions">
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={() => {
              void loadRoles(false);
            }}
            disabled={loading}
          >
            🔄 Làm mới
          </button>
          <button
            type="button"
            className="btn-primary btn-sm"
            onClick={openCreateEditor}
            data-testid="create-role-btn"
          >
            ➕ Tạo nhóm quyền mới
          </button>
        </div>
      </div>

      {notice && (
        <div
          className="alert-banner alert-success"
          role="status"
          data-testid="roles-admin-notice"
        >
          {notice}
        </div>
      )}

      {error && (
        <div
          className="alert-banner alert-error"
          role="alert"
          data-testid="roles-admin-error"
        >
          {error}
        </div>
      )}

      {/* Bảng danh sách các nhóm quyền */}
      {loading ? (
        <p className="sys-panel-desc">Đang tải danh sách nhóm quyền...</p>
      ) : (
        <div className="table-wrapper">
          <table className="data-table roles-table" data-testid="roles-table">
            <thead>
              <tr>
                <th>Mã nhóm</th>
                <th>Tên nhóm &amp; Mô tả</th>
                <th>Số quyền</th>
                <th>Thành viên</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {roles.map((role) => {
                const canManage = canActorManageRole(
                  role,
                  actorIsSuperAdmin,
                  actorPermSet,
                );
                return (
                  <tr
                    key={role.id}
                    data-testid={`role-row-${role.code}`}
                    className={
                      editingRoleId === role.id ? 'role-row-editing' : undefined
                    }
                  >
                    <td>
                      <code className="so-code">{role.code}</code>
                      {role.isSystem && (
                        <div className="role-system-badge-wrap">
                          <span
                            className="status-pill role-system-badge"
                            data-testid={`role-system-badge-${role.code}`}
                          >
                            🔒 Hệ thống
                          </span>
                        </div>
                      )}
                    </td>
                    <td>
                      <strong>{role.name}</strong>
                      {role.description && (
                        <div className="cert-sub-meta">{role.description}</div>
                      )}
                    </td>
                    <td>
                      <span
                        className="status-pill data-badge-valid"
                        data-testid={`role-perm-count-${role.code}`}
                      >
                        {role.permissions.length}/{ALL_PERMISSIONS.length} quyền
                      </span>
                    </td>
                    <td>
                      <span data-testid={`role-user-count-${role.code}`}>
                        <strong>{role.userCount}</strong> tài khoản
                      </span>
                    </td>
                    <td>
                      <div className="row-actions">
                        {canManage ? (
                          <>
                            <button
                              type="button"
                              className="btn-secondary btn-sm"
                              onClick={() => openRoleEditor(role, 'edit')}
                              data-testid={`edit-role-btn-${role.code}`}
                            >
                              ✏️ Sửa
                            </button>
                            <button
                              type="button"
                              className="btn-ghost btn-sm cslt-delete-btn"
                              onClick={() => {
                                setError(null);
                                setNotice(null);
                                setDeleteTarget(role);
                              }}
                              data-testid={`delete-role-btn-${role.code}`}
                            >
                              🗑️ Xóa
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="btn-ghost btn-sm"
                            onClick={() => openRoleEditor(role, 'view')}
                            data-testid={`view-role-btn-${role.code}`}
                          >
                            👁️ Xem quyền
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Hộp xác nhận xóa nhóm quyền inline (không dùng window.confirm) */}
      {deleteTarget && (
        <div
          className="role-delete-inline-box"
          role="alertdialog"
          aria-labelledby="role-delete-inline-title"
          data-testid="role-delete-confirm-box"
        >
          <div>
            <strong id="role-delete-inline-title">
              🗑️ Xác nhận xóa nhóm quyền &ldquo;{deleteTarget.name}&rdquo; (
              <code>{deleteTarget.code}</code>)?
            </strong>
            <div className="cert-sub-meta">
              {deleteTarget.userCount > 0
                ? `Lưu ý: Nhóm đang có ${deleteTarget.userCount} tài khoản — hệ thống sẽ chặn xóa (409 ROLE_IN_USE) cho đến khi bạn gỡ hết thành viên.`
                : 'Nhóm hiện không có thành viên và có thể xóa an toàn.'}
            </div>
          </div>
          <div className="row-actions">
            <button
              type="button"
              className="btn-ghost btn-sm"
              onClick={() => setDeleteTarget(null)}
              disabled={deleting}
            >
              Hủy
            </button>
            <button
              type="button"
              className="btn-danger btn-sm"
              onClick={() => {
                void handleConfirmDeleteRole();
              }}
              disabled={deleting}
              data-testid="confirm-delete-role-btn"
            >
              {deleting ? 'Đang xóa...' : 'Xác nhận xóa nhóm'}
            </button>
          </div>
        </div>
      )}

      {/* Khung tạo / sửa / xem ma trận 17 quyền của nhóm */}
      {editorMode !== 'none' && (
        <form
          className="role-editor-card"
          onSubmit={(e) => {
            void handleSaveRole(e);
          }}
          data-testid="role-editor-form"
        >
          <div className="role-editor-header">
            <h3 className="sys-section-heading" style={{ marginBottom: 0 }}>
              {editorMode === 'create'
                ? '➕ Tạo nhóm quyền tùy chỉnh mới'
                : editorMode === 'edit'
                  ? `✏️ Chỉnh sửa nhóm quyền: ${editingRole?.name ?? roleName}`
                  : `👁️ Chi tiết quyền của nhóm: ${editingRole?.name ?? roleName}`}
            </h3>
            <button
              type="button"
              className="btn-ghost btn-sm"
              onClick={closeEditor}
              disabled={saving}
            >
              ✕ Đóng biểu mẫu
            </button>
          </div>

          {editorMode === 'view' && (
            <div className="alert-banner alert-info">
              {editingRole?.isSystem
                ? '🔒 Nhóm Quản trị hệ thống (super_admin) được khóa cứng, luôn có đầy đủ 17/17 quyền và không thể chỉnh sửa hoặc xóa.'
                : '🔒 Bạn không thể chỉnh sửa nhóm quyền này vì nhóm đang chứa quyền vượt ngoài tập quyền hiện có của bạn.'}
            </div>
          )}

          <div className="user-form-grid role-meta-grid">
            <div className="form-field">
              <label htmlFor="role-code-input">
                Mã nhóm (<code>a-z</code>, <code>0-9</code>, <code>_</code>) *
              </label>
              <input
                id="role-code-input"
                type="text"
                value={roleCode}
                onChange={(e) =>
                  setRoleCode(e.target.value.toLowerCase().trim())
                }
                placeholder="vd: gksk_audit"
                disabled={editorMode === 'view' || saving}
                data-testid="role-code-input"
              />
            </div>
            <div className="form-field">
              <label htmlFor="role-name-input">Tên nhóm hiển thị *</label>
              <input
                id="role-name-input"
                type="text"
                value={roleName}
                onChange={(e) => setRoleName(e.target.value)}
                placeholder="vd: Đối soát GKSK"
                disabled={editorMode === 'view' || saving}
                data-testid="role-name-input"
              />
            </div>
            <div className="form-field cslt-field-span-2">
              <label htmlFor="role-desc-input">Mô tả ngắn</label>
              <input
                id="role-desc-input"
                type="text"
                value={roleDescription}
                onChange={(e) => setRoleDescription(e.target.value)}
                placeholder="Mô tả phạm vi công việc của nhóm quyền..."
                disabled={editorMode === 'view' || saving}
                data-testid="role-desc-input"
              />
            </div>
          </div>

          <div className="role-matrix-header">
            <strong>
              Ma trận phân quyền ({rolePermissions.length}/
              {ALL_PERMISSIONS.length} quyền đã chọn)
            </strong>
            <span className="cert-sub-meta">
              Tick quyền nghiệp vụ sẽ tự động tick kèm quyền xem nền (
              <code>gksk.view</code> / <code>cslt.view</code>); bỏ quyền xem sẽ
              tự động bỏ các quyền phụ thuộc.
            </span>
          </div>

          {dependencyViolations.length > 0 && (
            <div
              className="alert-banner alert-warning"
              role="alert"
              data-testid="role-dep-violation-banner"
            >
              {dependencyViolations[0]!.message}
            </div>
          )}

          <PermissionMatrix
            mode="role"
            selectedPermissions={rolePermissions}
            onChange={setRolePermissions}
            disabled={editorMode === 'view' || saving}
            allowedPermissions={
              actorIsSuperAdmin ? undefined : actorPermissions
            }
            testIdPrefix="role-perm-matrix"
          />

          {editorMode !== 'view' && (
            <div className="confirm-dialog-actions">
              <button
                type="button"
                className="btn-ghost"
                onClick={closeEditor}
                disabled={saving}
              >
                Hủy
              </button>
              <button
                type="submit"
                className="btn-primary"
                disabled={saving || dependencyViolations.length > 0}
                data-testid="save-role-btn"
              >
                {saving
                  ? '⏳ Đang lưu...'
                  : editorMode === 'create'
                    ? '💾 Tạo nhóm quyền'
                    : '💾 Lưu thay đổi nhóm'}
              </button>
            </div>
          )}
        </form>
      )}
    </section>
  );
}
