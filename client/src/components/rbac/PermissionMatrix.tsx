import {
  PERMISSION_DEPENDENCIES,
  PERMISSION_GROUPS,
  type PermissionCode,
  type PermissionGroupDefinition,
} from '@gksk/shared';
import type { UserPermissionOverrideItem } from '../../api';
import {
  applyGroupRolePermissionToggle,
  applyRolePermissionToggle,
  applyUserOverrideChange,
  overridesToMap,
  type OverrideChoice,
} from './rbacUiHelpers';

export interface PermissionMatrixRoleProps {
  readonly mode: 'role';
  readonly selectedPermissions: readonly PermissionCode[];
  readonly onChange: (nextPermissions: PermissionCode[]) => void;
  readonly disabled?: boolean;
  readonly allowedPermissions?: readonly PermissionCode[];
  readonly testIdPrefix?: string;
}

export interface PermissionMatrixOverrideProps {
  readonly mode: 'override';
  readonly roleGrantedPermissions: readonly PermissionCode[];
  readonly overrides: readonly UserPermissionOverrideItem[];
  readonly onChange: (nextOverrides: UserPermissionOverrideItem[]) => void;
  readonly disabled?: boolean;
  readonly allowedPermissions?: readonly PermissionCode[];
  readonly testIdPrefix?: string;
}

export type PermissionMatrixProps =
  | PermissionMatrixRoleProps
  | PermissionMatrixOverrideProps;

/**
 * Ma trận 17 mã quyền chuẩn chia 3 khối (GKSK / CSLT / Hệ thống & Quản trị):
 * - Mode `'role'`: dùng checkbox chọn quyền cho nhóm, tự động giữ đúng `PERMISSION_DEPENDENCIES`
 *   (tick quyền khác -> tự tick `*.view`; bỏ `*.view` -> tự bỏ các quyền phụ thuộc).
 * - Mode `'override'`: dùng bộ nút 3 trạng thái (`Theo nhóm` / `Cho phép (Allow)` / `Chặn (Deny)`)
 *   cho ghi đè cá nhân từng User.
 */
export function PermissionMatrix(props: PermissionMatrixProps) {
  const { disabled = false, allowedPermissions, testIdPrefix = 'perm-matrix' } =
    props;
  const allowedSet = allowedPermissions
    ? new Set<PermissionCode>(allowedPermissions)
    : undefined;

  if (props.mode === 'role') {
    const selectedSet = new Set<PermissionCode>(props.selectedPermissions);

    const handleToggle = (code: PermissionCode, checked: boolean) => {
      if (disabled) return;
      if (allowedSet && !allowedSet.has(code)) return;
      props.onChange(
        applyRolePermissionToggle(props.selectedPermissions, code, checked),
      );
    };

    const handleToggleGroup = (
      group: PermissionGroupDefinition,
      checked: boolean,
    ) => {
      if (disabled) return;
      const codes = group.permissions.map((p) => p.code);
      props.onChange(
        applyGroupRolePermissionToggle(
          props.selectedPermissions,
          codes,
          checked,
          allowedSet,
        ),
      );
    };

    return (
      <div className="perm-matrix" data-testid={testIdPrefix}>
        {PERMISSION_GROUPS.map((group) => {
          const groupCodes = group.permissions.map((p) => p.code);
          const selectedCount = groupCodes.filter((c) =>
            selectedSet.has(c),
          ).length;
          const assignableCodes = allowedSet
            ? groupCodes.filter((c) => allowedSet.has(c))
            : groupCodes;
          const allAssignableSelected =
            assignableCodes.length > 0 &&
            assignableCodes.every((c) => selectedSet.has(c));

          return (
            <fieldset
              key={group.key}
              className="perm-group-card"
              data-testid={`${testIdPrefix}-group-${group.key}`}
            >
              <legend className="perm-group-legend">
                <span>{group.label}</span>
                <span className="perm-group-count">
                  {selectedCount}/{groupCodes.length}
                </span>
              </legend>

              <div className="perm-group-topbar">
                <p className="perm-group-desc">{group.description}</p>
                {!disabled && assignableCodes.length > 0 && (
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    onClick={() =>
                      handleToggleGroup(group, !allAssignableSelected)
                    }
                    data-testid={`${testIdPrefix}-toggle-group-${group.key}`}
                  >
                    {allAssignableSelected ? 'Bỏ chọn khối' : 'Chọn cả khối'}
                  </button>
                )}
              </div>

              <div className="perm-items-list">
                {group.permissions.map((perm) => {
                  const isChecked = selectedSet.has(perm.code);
                  const isBlockedByEscalation = Boolean(
                    allowedSet && !allowedSet.has(perm.code),
                  );
                  const isItemDisabled = disabled || isBlockedByEscalation;
                  const deps = PERMISSION_DEPENDENCIES[perm.code];

                  return (
                    <label
                      key={perm.code}
                      className={`perm-item-row ${
                        isChecked ? 'perm-item-row-checked' : ''
                      } ${isItemDisabled ? 'perm-item-row-disabled' : ''}`}
                      title={
                        isBlockedByEscalation
                          ? 'Bạn không có mã quyền này nên không thể gán (chống leo thang đặc quyền).'
                          : undefined
                      }
                    >
                      <input
                        type="checkbox"
                        className="brand-checkbox"
                        checked={isChecked}
                        disabled={isItemDisabled}
                        onChange={(e) =>
                          handleToggle(perm.code, e.target.checked)
                        }
                        data-testid={`${testIdPrefix}-check-${perm.code}`}
                      />
                      <div className="perm-item-info">
                        <div className="perm-item-title-row">
                          <span className="perm-item-label">{perm.label}</span>
                          <code className="perm-item-code">{perm.code}</code>
                          {deps.length > 0 && (
                            <span className="perm-dep-badge">
                              cần {deps.join(', ')}
                            </span>
                          )}
                          {isBlockedByEscalation && (
                            <span className="perm-locked-tag">🔒 Khóa</span>
                          )}
                        </div>
                        <span className="perm-item-desc">
                          {perm.description}
                        </span>
                      </div>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          );
        })}
      </div>
    );
  }

  // Mode 'override': 3 trạng thái Theo nhóm / Cho phép (Allow) / Chặn (Deny)
  const roleGrantedSet = new Set<PermissionCode>(props.roleGrantedPermissions);
  const overrideMap = overridesToMap(props.overrides);

  const handleOverride = (code: PermissionCode, nextChoice: OverrideChoice) => {
    if (disabled) return;
    if (allowedSet && !allowedSet.has(code)) return;
    props.onChange(
      applyUserOverrideChange(roleGrantedSet, props.overrides, code, nextChoice),
    );
  };

  return (
    <div className="perm-matrix" data-testid={testIdPrefix}>
      {PERMISSION_GROUPS.map((group) => {
        const groupCodes = group.permissions.map((p) => p.code);
        const overrideCount = groupCodes.filter((c) =>
          overrideMap.has(c),
        ).length;

        return (
          <fieldset
            key={group.key}
            className="perm-group-card"
            data-testid={`${testIdPrefix}-group-${group.key}`}
          >
            <legend className="perm-group-legend">
              <span>{group.label}</span>
              {overrideCount > 0 ? (
                <span className="perm-group-count perm-group-count-override">
                  {overrideCount} ghi đè
                </span>
              ) : (
                <span className="perm-group-count">
                  {groupCodes.length} quyền
                </span>
              )}
            </legend>

            <div className="perm-items-list">
              {group.permissions.map((perm) => {
                const fromRole = roleGrantedSet.has(perm.code);
                const currentOverride = overrideMap.get(perm.code);
                const currentChoice: OverrideChoice =
                  currentOverride ?? 'inherit';
                const isBlockedByEscalation = Boolean(
                  allowedSet && !allowedSet.has(perm.code),
                );
                const isItemDisabled = disabled || isBlockedByEscalation;
                const deps = PERMISSION_DEPENDENCIES[perm.code];

                return (
                  <div
                    key={perm.code}
                    className={`perm-override-row ${
                      currentChoice === 'allow'
                        ? 'perm-override-row-allow'
                        : currentChoice === 'deny'
                          ? 'perm-override-row-deny'
                          : ''
                    }`}
                    data-testid={`${testIdPrefix}-override-row-${perm.code}`}
                  >
                    <div className="perm-item-info">
                      <div className="perm-item-title-row">
                        <span className="perm-item-label">{perm.label}</span>
                        <code className="perm-item-code">{perm.code}</code>
                        <span
                          className={`perm-source-badge ${
                            fromRole
                              ? 'perm-source-granted'
                              : 'perm-source-none'
                          }`}
                        >
                          {fromRole ? 'Nhóm: Có' : 'Nhóm: Không'}
                        </span>
                        {deps.length > 0 && (
                          <span className="perm-dep-badge">
                            cần {deps.join(', ')}
                          </span>
                        )}
                      </div>
                      <span className="perm-item-desc">{perm.description}</span>
                    </div>

                    <div
                      className="override-tri-toggle"
                      role="group"
                      aria-label={`Ghi đè quyền ${perm.code}`}
                    >
                      <button
                        type="button"
                        className={`override-btn ${
                          currentChoice === 'inherit'
                            ? 'override-btn-active-inherit'
                            : ''
                        }`}
                        disabled={isItemDisabled}
                        onClick={() => handleOverride(perm.code, 'inherit')}
                        aria-pressed={currentChoice === 'inherit'}
                        data-testid={`${testIdPrefix}-inherit-${perm.code}`}
                      >
                        Theo nhóm
                      </button>
                      <button
                        type="button"
                        className={`override-btn ${
                          currentChoice === 'allow'
                            ? 'override-btn-active-allow'
                            : ''
                        }`}
                        disabled={isItemDisabled}
                        onClick={() => handleOverride(perm.code, 'allow')}
                        aria-pressed={currentChoice === 'allow'}
                        data-testid={`${testIdPrefix}-allow-${perm.code}`}
                      >
                        + Allow
                      </button>
                      <button
                        type="button"
                        className={`override-btn ${
                          currentChoice === 'deny'
                            ? 'override-btn-active-deny'
                            : ''
                        }`}
                        disabled={isItemDisabled}
                        onClick={() => handleOverride(perm.code, 'deny')}
                        aria-pressed={currentChoice === 'deny'}
                        data-testid={`${testIdPrefix}-deny-${perm.code}`}
                      >
                        ⛔ Deny
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </fieldset>
        );
      })}
    </div>
  );
}
