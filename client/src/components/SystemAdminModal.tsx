import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from 'react';
import {
  hasPermission,
  isSystemAdminPermissions,
  SUPER_ADMIN_ROLE_CODE,
  type CsltEnv,
  type PermissionCode,
} from '@gksk/shared';
import {
  ApiError,
  changePassword,
  checkSystemConnection,
  fetchCsltConfig,
  fetchGkskConfig,
  listRoles,
  listUsers,
  resetUserPassword,
  updateCsltConfig,
  updateGkskConfig,
  updateUserStatus,
  upsertUser,
  type AuthUser,
  type CsltServerConfigSummary,
  type GkskConfigSummary,
  type PublicConfig,
  type RoleItem,
  type SafeUserItem,
  type SystemConnectionCheckResult,
} from '../api';
import { RolesAdminTab } from './rbac/RolesAdminTab';
import { UserPermissionsModal } from './rbac/UserPermissionsModal';
import {
  formatRbacErrorMessage,
  isPermissionSubset,
  isUserLockedForSubAdmin,
} from './rbac/rbacUiHelpers';

const CSLT_DEFAULT_URLS: Readonly<Record<CsltEnv, string>> = {
  demo: 'https://api-kbtt.ai-vlab.com',
  production: 'https://api-tbltkbtt.bocongan.gov.vn',
};

export type SystemAdminTab = 'connection' | 'users' | 'roles' | 'password';

export interface SystemAdminModalProps {
  open: boolean;
  onClose: () => void;
  config: PublicConfig | null;
  currentUser: AuthUser;
  permissions?: readonly PermissionCode[];
  isSuperAdmin?: boolean;
  initialTab?: SystemAdminTab;
  onSessionRefresh?: () => Promise<void> | void;
  onGkskConfigChanged?: () => Promise<void> | void;
  onCsltConfigChanged?: () => Promise<void> | void;
}

export function SystemAdminModal({
  open,
  onClose,
  config,
  currentUser,
  permissions = [],
  isSuperAdmin = false,
  initialTab = 'connection',
  onSessionRefresh,
  onGkskConfigChanged,
  onCsltConfigChanged,
}: SystemAdminModalProps) {
  const actorPermSet = useMemo(
    () => new Set<PermissionCode>(permissions),
    [permissions],
  );

  const canCheckConnection = hasPermission(
    permissions,
    'system.check_connection',
  );
  const canConfigGksk = hasPermission(permissions, 'system.config_gksk');
  const canConfigCslt = hasPermission(permissions, 'system.config_cslt');
  const canViewConnectionTab =
    canCheckConnection || canConfigGksk || canConfigCslt;
  const canManageUsers = hasPermission(permissions, 'users.manage');
  const canManageRoles = hasPermission(permissions, 'roles.manage');
  const canAccessSystemAdmin = isSystemAdminPermissions(permissions);

  const resolveInitialTab = useCallback(
    (requested: SystemAdminTab): SystemAdminTab => {
      if (requested === 'connection' && canViewConnectionTab) return 'connection';
      if (requested === 'users' && canManageUsers) return 'users';
      if (requested === 'roles' && canManageRoles) return 'roles';
      if (requested === 'password') return 'password';
      if (canViewConnectionTab) return 'connection';
      if (canManageUsers) return 'users';
      if (canManageRoles) return 'roles';
      return 'password';
    },
    [canViewConnectionTab, canManageUsers, canManageRoles],
  );

  const [activeTab, setActiveTab] = useState<SystemAdminTab>(() =>
    resolveInitialTab(initialTab),
  );

  // Tab 1: Kiểm tra kết nối Cổng Sở Y tế & Database + Cấu hình nóng CSYT + Cấu hình nóng HIS/CSLT
  const [checkingConn, setCheckingConn] = useState(false);
  const [connResult, setConnResult] =
    useState<SystemConnectionCheckResult | null>(null);
  const [connError, setConnError] = useState<string | null>(null);
  const [connNotice, setConnNotice] = useState<string | null>(null);

  const [gkskConfig, setGkskConfig] = useState<GkskConfigSummary | null>(null);
  const [csytBaseUrl, setCsytBaseUrl] = useState('');
  const [csytUsername, setCsytUsername] = useState(config?.facilityId ?? '');
  const [csytPassword, setCsytPassword] = useState('');
  const [showCsytPassword, setShowCsytPassword] = useState(false);
  const [csytSenderId, setCsytSenderId] = useState(config?.facilityId ?? '');
  const [savingCsytConfig, setSavingCsytConfig] = useState(false);

  const [csltConfig, setCsltConfig] = useState<CsltServerConfigSummary | null>(
    null,
  );
  const [hisApiServerUrl, setHisApiServerUrl] = useState('');
  const [hisApiKey, setHisApiKey] = useState('');
  const [clearHisApiKey, setClearHisApiKey] = useState(false);
  const [csltEnvInput, setCsltEnvInput] = useState<CsltEnv>('demo');
  const [csltBaseUrlInput, setCsltBaseUrlInput] = useState('');
  const [csltBasicAuthToken, setCsltBasicAuthToken] = useState('');
  const [csltBasicAuthRefresh, setCsltBasicAuthRefresh] = useState('');
  const [csltBatchSizeInput, setCsltBatchSizeInput] = useState(50);
  const [savingCsltConfig, setSavingCsltConfig] = useState(false);
  const [csltConfigNotice, setCsltConfigNotice] = useState<string | null>(null);
  const [csltConfigError, setCsltConfigError] = useState<string | null>(null);

  // Tab 2: Quản trị người dùng & chọn nhóm ban đầu
  const [users, setUsers] = useState<SafeUserItem[]>([]);
  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [userNotice, setUserNotice] = useState<string | null>(null);
  const [userError, setUserError] = useState<string | null>(null);

  const [newUsername, setNewUsername] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [newUserRoleIds, setNewUserRoleIds] = useState<number[]>([]);
  const [savingUser, setSavingUser] = useState(false);

  const [resetTargetId, setResetTargetId] = useState<number | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState('');
  const [resettingId, setResettingId] = useState<number | null>(null);
  const [togglingId, setTogglingId] = useState<number | null>(null);

  // Modal Phân quyền chi tiết từng User
  const [permModalUserId, setPermModalUserId] = useState<number | null>(null);

  // Tab 4: Đổi mật khẩu cá nhân
  const [currentPassword, setCurrentPassword] = useState('');
  const [nextPassword, setNextPassword] = useState('');
  const [confirmNextPassword, setConfirmNextPassword] = useState('');
  const [changingPass, setChangingPass] = useState(false);
  const [passNotice, setPassNotice] = useState<string | null>(null);
  const [passError, setPassError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setActiveTab(resolveInitialTab(initialTab));
    } else {
      setPermModalUserId(null);
    }
  }, [open, initialTab, resolveInitialTab]);

  const loadGkskConfigSummary = useCallback(async () => {
    try {
      const res = await fetchGkskConfig();
      if (res?.config) {
        setGkskConfig(res.config);
        setCsytBaseUrl(res.config.baseUrl);
        setCsytUsername(res.config.username);
        setCsytSenderId(res.config.senderId);
      }
    } catch {
      // Bỏ qua nếu endpoint chưa được mock trong unit test cũ
    }
  }, []);

  const loadCsltConfigSummary = useCallback(async () => {
    try {
      const res = await fetchCsltConfig();
      if (res?.config) {
        setCsltConfig(res.config);
        setHisApiServerUrl(res.config.hisApiServerUrl);
        setCsltEnvInput(res.config.csltEnv);
        setCsltBaseUrlInput(res.config.csltBaseUrl);
        setCsltBatchSizeInput(res.config.csltBatchSize);
      }
    } catch {
      // Bỏ qua nếu endpoint chưa được mock trong unit test cũ
    }
  }, []);

  const loadUserListAndRoles = useCallback(async () => {
    setLoadingUsers(true);
    setUserError(null);
    try {
      const [usersRes, rolesRes] = await Promise.allSettled([
        listUsers(),
        listRoles(),
      ]);
      if (usersRes.status === 'fulfilled') {
        setUsers(Array.isArray(usersRes.value.items) ? usersRes.value.items : []);
      } else {
        setUserError(
          formatRbacErrorMessage(
            usersRes.reason,
            'Không thể tải danh sách người dùng.',
          ),
        );
      }
      if (rolesRes.status === 'fulfilled' && Array.isArray(rolesRes.value.items)) {
        setRoles(rolesRes.value.items);
      }
    } finally {
      setLoadingUsers(false);
    }
  }, []);

  useEffect(() => {
    if (!open || !canAccessSystemAdmin) {
      return;
    }
    if (activeTab === 'connection') {
      if (canConfigGksk) {
        void loadGkskConfigSummary();
      }
      if (canConfigCslt) {
        void loadCsltConfigSummary();
      }
    } else if (activeTab === 'users' && canManageUsers) {
      void loadUserListAndRoles();
    }
  }, [
    open,
    activeTab,
    canAccessSystemAdmin,
    canConfigGksk,
    canConfigCslt,
    canManageUsers,
    loadGkskConfigSummary,
    loadCsltConfigSummary,
    loadUserListAndRoles,
  ]);

  if (!open) {
    return null;
  }

  async function handleCheckConnection() {
    setCheckingConn(true);
    setConnError(null);
    try {
      const result = await checkSystemConnection();
      setConnResult(result);
    } catch (err) {
      setConnError(
        formatRbacErrorMessage(err, 'Lỗi khi kiểm tra kết nối hệ thống.'),
      );
    } finally {
      setCheckingConn(false);
    }
  }

  async function handleSaveCsytConfigAndCheck(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setConnError(null);
    setConnNotice(null);

    const trimmedUser = csytUsername.trim() || (config?.facilityId ?? '').trim();
    if (!trimmedUser) {
      setConnError('Mã tài khoản CSYT (GKSK_USERNAME) không được để trống.');
      return;
    }

    setSavingCsytConfig(true);
    try {
      const res = await updateGkskConfig({
        action: 'update',
        baseUrl: csytBaseUrl.trim(),
        username: trimmedUser,
        ...(csytPassword.length > 0 ? { password: csytPassword } : {}),
        senderId: csytSenderId.trim(),
        persistToEnv: true,
      });
      setGkskConfig(res.config);
      setCsytPassword('');
      setConnNotice(res.message);
      void onGkskConfigChanged?.();
      if (canCheckConnection) {
        await handleCheckConnection();
      }
    } catch (err) {
      setConnError(
        formatRbacErrorMessage(
          err,
          'Không thể cập nhật cấu hình kết nối CSYT.',
        ),
      );
    } finally {
      setSavingCsytConfig(false);
    }
  }

  async function handleReloadEnvAndCheck() {
    setConnError(null);
    setConnNotice(null);
    setSavingCsytConfig(true);
    try {
      const res = await updateGkskConfig({ action: 'reload_env' });
      setGkskConfig(res.config);
      setCsytBaseUrl(res.config.baseUrl);
      setCsytUsername(res.config.username);
      setCsytSenderId(res.config.senderId);
      setCsytPassword('');
      setConnNotice(res.message);
      void onGkskConfigChanged?.();
      if (canCheckConnection) {
        await handleCheckConnection();
      }
    } catch (err) {
      setConnError(
        formatRbacErrorMessage(
          err,
          'Không thể đọc lại file .env trên máy chủ.',
        ),
      );
    } finally {
      setSavingCsytConfig(false);
    }
  }

  async function handleSaveCsltConfig(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setCsltConfigError(null);
    setCsltConfigNotice(null);

    const rawHisKey = hisApiKey.trim();
    const rawTokenAuth = csltBasicAuthToken.trim();
    const rawRefreshAuth = csltBasicAuthRefresh.trim();

    // Xóa trắng ngay các ô bí mật sau submit
    setHisApiKey('');
    setCsltBasicAuthToken('');
    setCsltBasicAuthRefresh('');

    setSavingCsltConfig(true);
    try {
      const res = await updateCsltConfig({
        action: 'update',
        hisApiServerUrl: hisApiServerUrl.trim(),
        ...(rawHisKey ? { hisApiKey: rawHisKey } : {}),
        ...(clearHisApiKey ? { clearHisApiKey: true } : {}),
        csltEnv: csltEnvInput,
        csltBaseUrl: csltBaseUrlInput.trim(),
        ...(rawTokenAuth ? { basicAuthToken: rawTokenAuth } : {}),
        ...(rawRefreshAuth ? { basicAuthRefresh: rawRefreshAuth } : {}),
        csltBatchSize: csltBatchSizeInput,
        persistToEnv: true,
      });
      setCsltConfig(res.config);
      setHisApiServerUrl(res.config.hisApiServerUrl);
      setCsltEnvInput(res.config.csltEnv);
      setCsltBaseUrlInput(res.config.csltBaseUrl);
      setCsltBatchSizeInput(res.config.csltBatchSize);
      setClearHisApiKey(false);
      setCsltConfigNotice(res.message);
      void onCsltConfigChanged?.();
    } catch (err) {
      setCsltConfigError(
        formatRbacErrorMessage(
          err,
          'Không thể cập nhật cấu hình nóng HIS & CSLT.',
        ),
      );
    } finally {
      setSavingCsltConfig(false);
    }
  }

  async function handleReloadCsltEnv() {
    setCsltConfigError(null);
    setCsltConfigNotice(null);
    setSavingCsltConfig(true);
    try {
      const res = await updateCsltConfig({ action: 'reload_env' });
      setCsltConfig(res.config);
      setHisApiServerUrl(res.config.hisApiServerUrl);
      setCsltEnvInput(res.config.csltEnv);
      setCsltBaseUrlInput(res.config.csltBaseUrl);
      setCsltBatchSizeInput(res.config.csltBatchSize);
      setHisApiKey('');
      setCsltBasicAuthToken('');
      setCsltBasicAuthRefresh('');
      setClearHisApiKey(false);
      setCsltConfigNotice(res.message);
      void onCsltConfigChanged?.();
    } catch (err) {
      setCsltConfigError(
        formatRbacErrorMessage(
          err,
          'Không thể đọc lại cấu hình HIS/CSLT từ file .env.',
        ),
      );
    } finally {
      setSavingCsltConfig(false);
    }
  }

  function handleToggleNewUserRole(roleId: number, checked: boolean) {
    setNewUserRoleIds((prev) => {
      const next = new Set<number>(prev);
      if (checked) {
        next.add(roleId);
      } else {
        next.delete(roleId);
      }
      return Array.from(next);
    });
  }

  async function handleCreateOrUpdateUser(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setUserNotice(null);
    setUserError(null);

    const trimmedUsername = newUsername.trim();
    if (trimmedUsername.length < 2) {
      setUserError('Tên đăng nhập phải có ít nhất 2 ký tự.');
      return;
    }
    if (newUserPassword.length < 6) {
      setUserError('Mật khẩu phải có ít nhất 6 ký tự.');
      return;
    }

    const existingUser = users.find(
      (u) => u.username.toLowerCase() === trimmedUsername.toLowerCase(),
    );

    setSavingUser(true);
    try {
      // Nếu upsert user đã có mà người dùng không chọn thêm/đổi nhóm ở biểu mẫu này -> không gửi roleIds để giữ nguyên nhóm cũ
      const shouldSendRoleIds = !existingUser || newUserRoleIds.length > 0;
      const res = await upsertUser({
        username: trimmedUsername,
        password: newUserPassword,
        fullName: newFullName.trim(),
        isActive: true,
        ...(shouldSendRoleIds ? { roleIds: newUserRoleIds } : {}),
      });
      setUserNotice(
        res.created
          ? `Đã tạo mới tài khoản "${res.user.username}" thành công${
              newUserRoleIds.length > 0
                ? ` (${newUserRoleIds.length} nhóm quyền).`
                : ' (chưa gán nhóm — 0 quyền mặc định).'
            }`
          : `Đã cập nhật mật khẩu/thông tin tài khoản "${res.user.username}".`,
      );
      setNewUsername('');
      setNewFullName('');
      setNewUserPassword('');
      setNewUserRoleIds([]);
      await loadUserListAndRoles();
      if (
        trimmedUsername.toLowerCase() === currentUser.username.toLowerCase()
      ) {
        void onSessionRefresh?.();
      }
    } catch (err) {
      setUserError(
        formatRbacErrorMessage(err, 'Lỗi khi tạo/cập nhật tài khoản.'),
      );
    } finally {
      setSavingUser(false);
    }
  }

  async function handleConfirmResetPassword(userItem: SafeUserItem) {
    setUserNotice(null);
    setUserError(null);
    if (resetPasswordVal.length < 6) {
      setUserError('Mật khẩu đặt lại phải có ít nhất 6 ký tự.');
      return;
    }

    setResettingId(userItem.id);
    try {
      await resetUserPassword(userItem.id, resetPasswordVal);
      setUserNotice(
        `Đã đặt lại mật khẩu cho tài khoản "${userItem.username}".`,
      );
      setResetTargetId(null);
      setResetPasswordVal('');
      await loadUserListAndRoles();
    } catch (err) {
      setUserError(
        formatRbacErrorMessage(err, 'Không thể đặt lại mật khẩu người dùng.'),
      );
    } finally {
      setResettingId(null);
    }
  }

  async function handleToggleUserStatus(userItem: SafeUserItem) {
    setUserNotice(null);
    setUserError(null);
    setTogglingId(userItem.id);
    try {
      const nextActive = !userItem.isActive;
      await updateUserStatus(userItem.id, nextActive);
      setUserNotice(
        nextActive
          ? `Đã mở khóa tài khoản "${userItem.username}".`
          : `Đã khóa tài khoản "${userItem.username}".`,
      );
      await loadUserListAndRoles();
    } catch (err) {
      setUserError(
        formatRbacErrorMessage(
          err,
          'Không thể thay đổi trạng thái tài khoản.',
        ),
      );
    } finally {
      setTogglingId(null);
    }
  }

  async function handleChangeOwnPassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPassNotice(null);
    setPassError(null);

    if (!currentPassword) {
      setPassError('Vui lòng nhập mật khẩu hiện tại.');
      return;
    }
    if (nextPassword.length < 6) {
      setPassError('Mật khẩu mới phải có ít nhất 6 ký tự.');
      return;
    }
    if (nextPassword !== confirmNextPassword) {
      setPassError('Xác nhận mật khẩu mới không khớp.');
      return;
    }

    setChangingPass(true);
    try {
      const res = await changePassword(currentPassword, nextPassword);
      setPassNotice(res.message);
      setCurrentPassword('');
      setNextPassword('');
      setConfirmNextPassword('');
    } catch (err) {
      setPassError(
        err instanceof ApiError ? err.message : 'Đổi mật khẩu thất bại.',
      );
    } finally {
      setChangingPass(false);
    }
  }

  return (
    <>
      <div
        className="modal-backdrop"
        role="presentation"
        onClick={(e) => {
          if (e.target === e.currentTarget && permModalUserId === null) {
            onClose();
          }
        }}
      >
        <div
          className="modal-dialog system-admin-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="system-admin-modal-title"
          data-testid="system-admin-modal"
        >
          <div className="system-admin-header">
            <div>
              <h2 id="system-admin-modal-title" className="modal-title">
                {canAccessSystemAdmin
                  ? '⚙️ Hệ thống, Kết nối, Người dùng & Phân quyền'
                  : '🔑 Đổi mật khẩu tài khoản'}
              </h2>
              <p className="system-admin-subtitle">
                Tài khoản đang đăng nhập:{' '}
                <strong>{currentUser.username}</strong>
                {isSuperAdmin && (
                  <span className="self-badge"> · super_admin</span>
                )}
                {config
                  ? ` · CSYT ${config.facilityId} (${config.facilityName})`
                  : ''}
              </p>
            </div>
            <button
              type="button"
              className="btn-ghost"
              onClick={onClose}
              data-testid="system-admin-close-btn"
            >
              ✕ Đóng
            </button>
          </div>

          <div className="drawer-tabs" role="tablist">
            {canViewConnectionTab && (
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'connection'}
                className={`drawer-tab-btn ${
                  activeTab === 'connection' ? 'active' : ''
                }`}
                onClick={() => setActiveTab('connection')}
                data-testid="sys-tab-connection"
              >
                🔌 Kiểm tra kết nối SYT &amp; DB
              </button>
            )}
            {canManageUsers && (
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'users'}
                className={`drawer-tab-btn ${
                  activeTab === 'users' ? 'active' : ''
                }`}
                onClick={() => setActiveTab('users')}
                data-testid="sys-tab-users"
              >
                👥 Quản trị người dùng
              </button>
            )}
            {canManageRoles && (
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'roles'}
                className={`drawer-tab-btn ${
                  activeTab === 'roles' ? 'active' : ''
                }`}
                onClick={() => setActiveTab('roles')}
                data-testid="sys-tab-roles"
              >
                🛡️ Nhóm quyền
              </button>
            )}
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'password'}
              className={`drawer-tab-btn ${
                activeTab === 'password' ? 'active' : ''
              }`}
              onClick={() => setActiveTab('password')}
              data-testid="sys-tab-password"
            >
              🔑 Đổi mật khẩu của tôi
            </button>
          </div>

          <div className="system-admin-body">
            {canViewConnectionTab && activeTab === 'connection' && (
              <section
                aria-label="Kiểm tra kết nối Cổng Sở Y tế và Database"
                data-testid="sys-panel-connection"
              >
                {connNotice && (
                  <div
                    className="alert-banner alert-success"
                    role="status"
                    data-testid="conn-config-notice"
                  >
                    {connNotice}
                  </div>
                )}

                {connError && (
                  <div
                    className="alert-banner alert-error"
                    role="alert"
                    data-testid="conn-check-error"
                  >
                    {connError}
                  </div>
                )}

                {/* Khối 1: Chẩn đoán kết nối SYT & DB (system.check_connection) */}
                {canCheckConnection && (
                  <div
                    className="user-create-form"
                    data-testid="sys-block-check-connection"
                  >
                    <h3 className="sys-section-heading">
                      🔌 Chẩn đoán kết nối Cổng Sở Y tế &amp; CSDL MSSQL
                    </h3>
                    <p
                      className="sys-panel-desc"
                      style={{ marginBottom: '0.75rem' }}
                    >
                      Chẩn đoán 2 bước kết nối tới Cổng Sở Y tế Đồng Nai (
                      <code>{config?.baseUrlHost ?? 'ksktd.dongnai.gov.vn'}</code>
                      : Bước 1 <code>POST /api/auth/login</code> lấy Token →
                      Bước 2 <code>GET /api/platform/gksk-lai-xe/status</code>{' '}
                      kiểm tra quyền GKSK &amp; <code>sender_id</code>) và kiểm
                      tra 12 bảng <code>dbo.gksk_*</code> trên MSSQL.
                    </p>
                    <div
                      className="sys-action-row"
                      style={{ marginBottom: connResult ? '0.85rem' : 0 }}
                    >
                      <button
                        type="button"
                        className="btn-primary"
                        onClick={() => {
                          void handleCheckConnection();
                        }}
                        disabled={checkingConn || savingCsytConfig}
                        data-testid="run-connection-check-btn"
                      >
                        {checkingConn
                          ? '⏳ Đang chẩn đoán kết nối...'
                          : '🔍 Kiểm tra kết nối Cổng Sở Y tế & Database ngay'}
                      </button>
                    </div>

                    {connResult && (
                      <div
                        className="conn-result-grid"
                        data-testid="conn-check-result"
                      >
                        <div
                          className={`conn-card ${
                            connResult.database.ok
                              ? 'conn-card-ok'
                              : 'conn-card-fail'
                          }`}
                          data-testid="conn-db-card"
                        >
                          <div className="conn-card-title">
                            <span>
                              🗄️ Cơ sở dữ liệu (
                              {connResult.database.kind.toUpperCase()})
                            </span>
                            <span
                              className={`conn-status-pill ${
                                connResult.database.ok ? 'pill-ok' : 'pill-fail'
                              }`}
                              data-testid="conn-db-status"
                            >
                              {connResult.database.ok
                                ? '✅ Sẵn sàng'
                                : '⛔ Lỗi kết nối'}
                            </span>
                          </div>
                          <p className="conn-card-msg">
                            {connResult.database.message}
                          </p>
                          <ul className="conn-meta-list">
                            <li>
                              Bảng tiền tố <code>gksk_*</code>:{' '}
                              <strong>
                                {connResult.database.tables.join(', ')}
                              </strong>
                            </li>
                            <li>
                              Tài khoản nội bộ:{' '}
                              <strong>{connResult.database.userCount}</strong> ·
                              Đợt import:{' '}
                              <strong>{connResult.database.batchCount}</strong>{' '}
                              · Tổng số giấy:{' '}
                              <strong>
                                {connResult.database.certificateCount}
                              </strong>
                            </li>
                          </ul>
                        </div>

                        <div
                          className={`conn-card ${
                            connResult.sytGateway.ok
                              ? 'conn-card-ok'
                              : 'conn-card-fail'
                          }`}
                          data-testid="conn-syt-card"
                        >
                          <div className="conn-card-title">
                            <span>
                              🏥 Cổng Sở Y tế Đồng Nai (
                              {connResult.sytGateway.baseUrlHost})
                            </span>
                            <span
                              className={`conn-status-pill ${
                                connResult.sytGateway.ok
                                  ? 'pill-ok'
                                  : 'pill-fail'
                              }`}
                              data-testid="conn-syt-status"
                            >
                              {connResult.sytGateway.ok
                                ? '✅ Xác thực CSYT thành công'
                                : '⛔ Lỗi xác thực / Mạng'}
                            </span>
                          </div>
                          <p className="conn-card-msg">
                            {connResult.sytGateway.message}
                          </p>
                          <ul className="conn-meta-list">
                            <li>
                              CSYT:{' '}
                              <strong>
                                {connResult.sytGateway.facilityId} —{' '}
                                {connResult.sytGateway.facilityName}
                              </strong>
                              {connResult.sytGateway.username
                                ? ` (TK đăng nhập: ${connResult.sytGateway.username}, sender_id: ${connResult.sytGateway.senderId ?? connResult.sytGateway.facilityId})`
                                : ''}
                            </li>
                            <li>
                              Mã phản hồi:{' '}
                              <strong>
                                HTTP {connResult.sytGateway.httpStatus ?? 'N/A'}{' '}
                                ({connResult.sytGateway.resCode ?? 'N/A'})
                              </strong>
                              {connResult.sytGateway.resMsg
                                ? ` — "${connResult.sytGateway.resMsg}"`
                                : ''}
                              {connResult.sytGateway.durationMinutes !== null
                                ? ` · Hiệu lực Token: ${connResult.sytGateway.durationMinutes} phút`
                                : ''}
                            </li>
                            {connResult.sytGateway.loginStep && (
                              <li data-testid="conn-syt-step1">
                                <strong>
                                  {connResult.sytGateway.loginStep.ok
                                    ? '✅'
                                    : '⛔'}{' '}
                                  Bước 1 (
                                  <code>
                                    {connResult.sytGateway.loginStep.endpoint}
                                  </code>
                                  ):
                                </strong>{' '}
                                {connResult.sytGateway.loginStep.message}
                              </li>
                            )}
                            {connResult.sytGateway.apiPermissionStep && (
                              <li data-testid="conn-syt-step2">
                                <strong>
                                  {connResult.sytGateway.apiPermissionStep.ok
                                    ? '✅'
                                    : '⛔'}{' '}
                                  Bước 2 (
                                  <code>
                                    {
                                      connResult.sytGateway.apiPermissionStep
                                        .endpoint
                                    }
                                  </code>
                                  ):
                                </strong>{' '}
                                {
                                  connResult.sytGateway.apiPermissionStep
                                    .message
                                }
                              </li>
                            )}
                          </ul>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Khối 2: Cấu hình nóng Tài khoản CSYT GKSK (system.config_gksk) */}
                {canConfigGksk && (
                  <form
                    className="user-create-form"
                    onSubmit={(e) => {
                      void handleSaveCsytConfigAndCheck(e);
                    }}
                    data-testid="csyt-config-form"
                  >
                    <h3 className="sys-section-heading">
                      🏥 Cấu hình nóng Tài khoản CSYT trên Cổng MasterFlow Sở Y
                      tế
                    </h3>
                    <p
                      className="sys-panel-desc"
                      style={{ marginBottom: '0.65rem' }}
                    >
                      Cập nhật nóng tài khoản/mật khẩu CSYT (quyền{' '}
                      <code>system.config_gksk</code>) để áp dụng ngay lập tức
                      mà <strong>không cần khởi động lại dịch vụ</strong>.
                    </p>
                    <div className="user-form-grid">
                      <div className="form-field">
                        <label htmlFor="csyt-username-input">
                          Tài khoản CSYT (<code>GKSK_USERNAME</code>)
                        </label>
                        <input
                          id="csyt-username-input"
                          type="text"
                          value={csytUsername}
                          onChange={(e) => setCsytUsername(e.target.value)}
                          placeholder={config?.facilityId ?? '75009'}
                          disabled={savingCsytConfig || checkingConn}
                          data-testid="csyt-username-input"
                        />
                      </div>
                      <div className="form-field">
                        <label htmlFor="csyt-password-input">
                          Mật khẩu CSYT mới (<code>GKSK_PASSWORD</code>)
                        </label>
                        <div className="password-input-group">
                          <input
                            id="csyt-password-input"
                            type={showCsytPassword ? 'text' : 'password'}
                            value={csytPassword}
                            onChange={(e) => setCsytPassword(e.target.value)}
                            placeholder={
                              gkskConfig?.hasPassword
                                ? `Đang lưu (${gkskConfig.passwordLength} ký tự) — nhập để đổi`
                                : 'Nhập mật khẩu CSYT MasterFlow'
                            }
                            disabled={savingCsytConfig || checkingConn}
                            data-testid="csyt-password-input"
                          />
                          <button
                            type="button"
                            className="password-toggle-btn"
                            onClick={() => setShowCsytPassword((p) => !p)}
                            disabled={savingCsytConfig || checkingConn}
                          >
                            {showCsytPassword ? 'Ẩn' : 'Hiện'}
                          </button>
                        </div>
                      </div>
                      <div className="form-field">
                        <label htmlFor="csyt-senderid-input">
                          Mã người gửi (<code>GKSK_SENDER_ID</code>)
                        </label>
                        <input
                          id="csyt-senderid-input"
                          type="text"
                          value={csytSenderId}
                          onChange={(e) => setCsytSenderId(e.target.value)}
                          placeholder={config?.facilityId ?? '75009'}
                          disabled={savingCsytConfig || checkingConn}
                          data-testid="csyt-senderid-input"
                        />
                      </div>
                      <div className="form-field">
                        <label htmlFor="csyt-baseurl-input">
                          Địa chỉ Cổng (<code>GKSK_BASE_URL</code>)
                        </label>
                        <input
                          id="csyt-baseurl-input"
                          type="text"
                          value={csytBaseUrl}
                          onChange={(e) => setCsytBaseUrl(e.target.value)}
                          placeholder="https://ksktd.dongnai.gov.vn"
                          disabled={savingCsytConfig || checkingConn}
                          data-testid="csyt-baseurl-input"
                        />
                      </div>
                    </div>

                    <div
                      className="sys-action-row"
                      style={{ marginTop: '0.85rem', marginBottom: 0 }}
                    >
                      <button
                        type="submit"
                        className="btn-secondary"
                        disabled={savingCsytConfig || checkingConn}
                        data-testid="save-gksk-config-btn"
                      >
                        {savingCsytConfig
                          ? '⏳ Đang lưu...'
                          : canCheckConnection
                            ? '💾 Lưu cấu hình CSYT & Kiểm tra ngay'
                            : '💾 Lưu cấu hình CSYT'}
                      </button>
                      <button
                        type="button"
                        className="btn-ghost"
                        onClick={() => {
                          void handleReloadEnvAndCheck();
                        }}
                        disabled={savingCsytConfig || checkingConn}
                        data-testid="reload-gksk-env-btn"
                      >
                        🔄 Đọc lại file .env trên máy chủ
                      </button>
                    </div>
                  </form>
                )}

                {/* Khối 3: Cấu hình nóng Nguồn HIS & Cổng CSLT (system.config_cslt) */}
                {canConfigCslt && (
                  <form
                    className="user-create-form"
                    onSubmit={(e) => {
                      void handleSaveCsltConfig(e);
                    }}
                    data-testid="cslt-config-form"
                  >
                    <div className="cslt-admin-config-header">
                      <h3
                        className="sys-section-heading"
                        style={{ marginBottom: 0 }}
                      >
                        🏛️ Cấu hình nóng Nguồn HIS &amp; Cổng CSLT Bộ Công An
                      </h3>
                      {csltConfig && (
                        <span
                          className={`env-badge ${
                            csltConfig.csltEnv === 'production'
                              ? 'cslt-env-badge-prod'
                              : 'cslt-env-badge-demo'
                          }`}
                          data-testid="cslt-admin-env-badge"
                        >
                          {csltConfig.csltEnv === 'production'
                            ? 'CSLT: PRODUCTION'
                            : 'CSLT: DEMO'}
                        </span>
                      )}
                    </div>
                    <p
                      className="sys-panel-desc"
                      style={{ marginTop: '0.45rem', marginBottom: '0.65rem' }}
                    >
                      Chỉ tài khoản có quyền <code>system.config_cslt</code> mới
                      được thay đổi địa chỉ HIS/C#, môi trường{' '}
                      <code>CSLT_ENV</code> và 2 khóa Basic Auth tách biệt (API
                      1 ≠ API 2/3). Khi đổi <code>CSLT_ENV</code>, URL hoặc khóa
                      Basic Auth, máy chủ tự thu hồi toàn bộ phiên CSLT trên RAM
                      (hiện có:{' '}
                      <strong>{csltConfig?.activeCsltSessionCount ?? 0}</strong>{' '}
                      phiên) và xóa cache danh mục API 6–11.
                    </p>

                    {csltConfigNotice && (
                      <div
                        className="alert-banner alert-success"
                        role="status"
                        data-testid="cslt-config-notice"
                      >
                        {csltConfigNotice}
                      </div>
                    )}

                    {csltConfigError && (
                      <div
                        className="alert-banner alert-error"
                        role="alert"
                        data-testid="cslt-config-error"
                      >
                        {csltConfigError}
                      </div>
                    )}

                    <div className="user-form-grid">
                      <div className="form-field">
                        <label htmlFor="cslt-cfg-his-url">
                          Địa chỉ HIS/C# (<code>HIS_API_SERVER_URL</code>)
                        </label>
                        <input
                          id="cslt-cfg-his-url"
                          type="text"
                          value={hisApiServerUrl}
                          onChange={(e) => setHisApiServerUrl(e.target.value)}
                          placeholder="http://192.168.1.140:3870"
                          disabled={savingCsltConfig}
                          data-testid="cslt-cfg-his-url-input"
                        />
                      </div>

                      <div className="form-field">
                        <label htmlFor="cslt-cfg-his-key">
                          Khóa HIS API Key (<code>HIS_API_KEY</code>)
                        </label>
                        <input
                          id="cslt-cfg-his-key"
                          type="password"
                          value={hisApiKey}
                          onChange={(e) => setHisApiKey(e.target.value)}
                          placeholder={
                            csltConfig?.hasHisApiKey
                              ? 'Đã cấu hình — nhập để thay mới'
                              : 'Để trống nếu HIS không yêu cầu'
                          }
                          disabled={savingCsltConfig || clearHisApiKey}
                          data-testid="cslt-cfg-his-key-input"
                        />
                      </div>

                      <div className="form-field">
                        <label htmlFor="cslt-cfg-env">
                          Môi trường CSLT (<code>CSLT_ENV</code>)
                        </label>
                        <select
                          id="cslt-cfg-env"
                          value={csltEnvInput}
                          onChange={(e) => {
                            const nextEnv: CsltEnv =
                              e.target.value === 'production'
                                ? 'production'
                                : 'demo';
                            const prevDefault = CSLT_DEFAULT_URLS[csltEnvInput];
                            setCsltEnvInput(nextEnv);
                            const trimmedUrl = csltBaseUrlInput
                              .trim()
                              .replace(/\/+$/, '');
                            if (!trimmedUrl || trimmedUrl === prevDefault) {
                              setCsltBaseUrlInput(CSLT_DEFAULT_URLS[nextEnv]);
                            }
                          }}
                          disabled={savingCsltConfig}
                          data-testid="cslt-cfg-env-select"
                        >
                          <option value="demo">
                            demo (Thử nghiệm — chặn dữ liệu thật)
                          </option>
                          <option value="production">
                            production (Gửi thật Bộ Công An — bắt buộc HTTPS)
                          </option>
                        </select>
                      </div>

                      <div className="form-field">
                        <label htmlFor="cslt-cfg-base-url">
                          Địa chỉ Cổng CSLT (<code>CSLT_BASE_URL</code>)
                        </label>
                        <input
                          id="cslt-cfg-base-url"
                          type="text"
                          value={csltBaseUrlInput}
                          onChange={(e) => setCsltBaseUrlInput(e.target.value)}
                          placeholder={CSLT_DEFAULT_URLS[csltEnvInput]}
                          disabled={savingCsltConfig}
                          data-testid="cslt-cfg-base-url-input"
                        />
                      </div>

                      <div className="form-field">
                        <label htmlFor="cslt-cfg-basic-token">
                          Basic Auth API 1 Get Token (
                          <code>CSLT_BASIC_AUTH_TOKEN</code>)
                        </label>
                        <input
                          id="cslt-cfg-basic-token"
                          type="password"
                          value={csltBasicAuthToken}
                          onChange={(e) =>
                            setCsltBasicAuthToken(e.target.value)
                          }
                          placeholder={
                            csltConfig?.hasBasicAuthToken
                              ? 'Đã cấu hình — nhập để thay mới'
                              : 'Basic ... hoặc Base64'
                          }
                          disabled={savingCsltConfig}
                          data-testid="cslt-cfg-basic-token-input"
                        />
                      </div>

                      <div className="form-field">
                        <label htmlFor="cslt-cfg-basic-refresh">
                          Basic Auth API 2/3 Refresh &amp; Revoke (
                          <code>CSLT_BASIC_AUTH_REFRESH</code>)
                        </label>
                        <input
                          id="cslt-cfg-basic-refresh"
                          type="password"
                          value={csltBasicAuthRefresh}
                          onChange={(e) =>
                            setCsltBasicAuthRefresh(e.target.value)
                          }
                          placeholder={
                            csltConfig?.hasBasicAuthRefresh
                              ? 'Đã cấu hình — nhập để thay mới'
                              : 'Basic ... hoặc Base64 (khác API 1)'
                          }
                          disabled={savingCsltConfig}
                          data-testid="cslt-cfg-basic-refresh-input"
                        />
                      </div>

                      <div className="form-field">
                        <label htmlFor="cslt-cfg-batch-size">
                          Kích thước lô gửi (<code>CSLT_BATCH_SIZE</code>,
                          1..200)
                        </label>
                        <input
                          id="cslt-cfg-batch-size"
                          type="number"
                          min={1}
                          max={200}
                          value={csltBatchSizeInput}
                          onChange={(e) =>
                            setCsltBatchSizeInput(
                              Math.max(
                                1,
                                Math.min(200, Number(e.target.value) || 50),
                              ),
                            )
                          }
                          disabled={savingCsltConfig}
                          data-testid="cslt-cfg-batch-size-input"
                        />
                      </div>

                      <div
                        className="form-field"
                        style={{ justifyContent: 'flex-end' }}
                      >
                        <label className="checkbox-label">
                          <input
                            type="checkbox"
                            className="brand-checkbox"
                            checked={clearHisApiKey}
                            onChange={(e) =>
                              setClearHisApiKey(e.target.checked)
                            }
                            disabled={savingCsltConfig}
                          />
                          <span>Xóa HIS_API_KEY hiện tại</span>
                        </label>
                      </div>
                    </div>

                    <div
                      className="sys-action-row"
                      style={{ marginTop: '0.85rem', marginBottom: 0 }}
                    >
                      <button
                        type="submit"
                        className="btn-primary"
                        disabled={savingCsltConfig}
                        data-testid="save-cslt-config-btn"
                      >
                        {savingCsltConfig
                          ? '⏳ Đang lưu...'
                          : '💾 Lưu cấu hình nóng HIS & CSLT'}
                      </button>
                      <button
                        type="button"
                        className="btn-ghost"
                        onClick={() => {
                          void handleReloadCsltEnv();
                        }}
                        disabled={savingCsltConfig}
                        data-testid="reload-cslt-env-btn"
                      >
                        🔄 Đọc lại cấu hình HIS/CSLT từ .env
                      </button>
                    </div>
                  </form>
                )}
              </section>
            )}

            {canManageUsers && activeTab === 'users' && (
              <section
                aria-label="Quản trị tài khoản người dùng"
                data-testid="sys-panel-users"
              >
                {userNotice && (
                  <div
                    className="alert-banner alert-success"
                    role="status"
                    data-testid="user-admin-notice"
                  >
                    {userNotice}
                  </div>
                )}
                {userError && (
                  <div
                    className="alert-banner alert-error"
                    role="alert"
                    data-testid="user-admin-error"
                  >
                    {userError}
                  </div>
                )}

                <form
                  className="user-create-form"
                  onSubmit={(e) => {
                    void handleCreateOrUpdateUser(e);
                  }}
                >
                  <h3 className="sys-section-heading">
                    ➕ Thêm mới hoặc Cập nhật tài khoản (bảng{' '}
                    <code>dbo.gksk_users</code>)
                  </h3>
                  <div className="user-form-grid">
                    <div className="form-field">
                      <label htmlFor="new-user-username">
                        Tên đăng nhập (vd: <code>thangnh</code>)
                      </label>
                      <input
                        id="new-user-username"
                        type="text"
                        value={newUsername}
                        onChange={(e) => setNewUsername(e.target.value)}
                        placeholder="nv_gksk01"
                        disabled={savingUser}
                        data-testid="new-user-username-input"
                      />
                    </div>
                    <div className="form-field">
                      <label htmlFor="new-user-fullname">
                        Họ và tên / Bộ phận
                      </label>
                      <input
                        id="new-user-fullname"
                        type="text"
                        value={newFullName}
                        onChange={(e) => setNewFullName(e.target.value)}
                        placeholder="TEST Nguyễn Văn A"
                        disabled={savingUser}
                        data-testid="new-user-fullname-input"
                      />
                    </div>
                    <div className="form-field">
                      <label htmlFor="new-user-password">
                        Mật khẩu (tối thiểu 6 ký tự)
                      </label>
                      <input
                        id="new-user-password"
                        type="password"
                        value={newUserPassword}
                        onChange={(e) => setNewUserPassword(e.target.value)}
                        placeholder="••••••"
                        disabled={savingUser}
                        data-testid="new-user-password-input"
                      />
                    </div>
                    <div className="user-form-submit-col">
                      <button
                        type="submit"
                        className="btn-primary"
                        disabled={savingUser}
                        data-testid="save-user-btn"
                      >
                        {savingUser ? 'Đang lưu...' : '💾 Lưu tài khoản'}
                      </button>
                    </div>
                  </div>

                  {roles.length > 0 && (
                    <div
                      className="new-user-roles-box"
                      data-testid="new-user-roles-picker"
                    >
                      <div className="new-user-roles-label">
                        Gán nhóm quyền ban đầu (tùy chọn — bỏ trống nếu tạo tài
                        khoản mới sẽ có 0 quyền; cập nhật user cũ sẽ giữ nguyên
                        nhóm hiện có):
                      </div>
                      <div className="new-user-roles-chips">
                        {roles.map((role) => {
                          const isSystemRole =
                            role.code === SUPER_ADMIN_ROLE_CODE ||
                            role.isSystem;
                          const blockedForSubAdmin =
                            !isSuperAdmin &&
                            (isSystemRole ||
                              !isPermissionSubset(
                                role.permissions,
                                actorPermSet,
                              ));
                          const checked = newUserRoleIds.includes(role.id);
                          return (
                            <label
                              key={role.id}
                              className={`new-user-role-chip ${
                                checked ? 'new-user-role-chip-checked' : ''
                              } ${
                                blockedForSubAdmin
                                  ? 'new-user-role-chip-disabled'
                                  : ''
                              }`}
                              title={
                                blockedForSubAdmin
                                  ? 'Bạn không có đủ quyền để gán nhóm này.'
                                  : role.description
                              }
                            >
                              <input
                                type="checkbox"
                                className="brand-checkbox"
                                checked={checked}
                                disabled={savingUser || blockedForSubAdmin}
                                onChange={(e) =>
                                  handleToggleNewUserRole(
                                    role.id,
                                    e.target.checked,
                                  )
                                }
                                data-testid={`new-user-role-${role.code}`}
                              />
                              <span>
                                {role.name} (<code>{role.code}</code>)
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </form>

                <div className="user-list-wrapper">
                  <div className="user-list-header">
                    <h3 className="sys-section-heading">
                      📋 Danh sách tài khoản trong Database ({users.length})
                    </h3>
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      onClick={() => {
                        void loadUserListAndRoles();
                      }}
                      disabled={loadingUsers}
                    >
                      🔄 Làm mới
                    </button>
                  </div>

                  {loadingUsers ? (
                    <p className="sys-panel-desc">
                      Đang tải danh sách tài khoản...
                    </p>
                  ) : users.length === 0 ? (
                    <p className="sys-panel-desc" data-testid="users-empty-msg">
                      Chưa có tài khoản nào trong bảng{' '}
                      <code>dbo.gksk_users</code>. Bạn có thể thêm tài khoản mới
                      ở biểu mẫu bên trên.
                    </p>
                  ) : (
                    <div className="table-wrapper">
                      <table className="data-table" data-testid="users-table">
                        <thead>
                          <tr>
                            <th>ID</th>
                            <th>Tên đăng nhập</th>
                            <th>Họ và tên</th>
                            <th>Nhóm quyền &amp; Ghi đè</th>
                            <th>Trạng thái</th>
                            <th>Cập nhật</th>
                            <th>Thao tác</th>
                          </tr>
                        </thead>
                        <tbody>
                          {users.map((u) => {
                            const isSelf =
                              u.username.toLowerCase() ===
                              currentUser.username.toLowerCase();
                            const userRoles = u.roles ?? [];
                            const overrideCount = u.overrideCount ?? 0;
                            const isLockedForSubAdmin = isUserLockedForSubAdmin(
                              u,
                              roles,
                              isSuperAdmin,
                              actorPermSet,
                            );
                            const isDisableBlocked =
                              isSelf ||
                              togglingId === u.id ||
                              isLockedForSubAdmin;

                            return (
                              <tr
                                key={u.id}
                                data-testid={`user-row-${u.username}`}
                              >
                                <td>{u.id}</td>
                                <td>
                                  <strong>{u.username}</strong>
                                  {isSelf ? (
                                    <span className="self-badge"> (Bạn)</span>
                                  ) : null}
                                  {u.isEnvBreakGlass && (
                                    <div className="user-env-badge-wrap">
                                      <span
                                        className="status-pill role-system-badge"
                                        data-testid={`env-break-glass-badge-${u.username}`}
                                      >
                                        super_admin (tài khoản dự phòng .env)
                                      </span>
                                    </div>
                                  )}
                                  {isLockedForSubAdmin && (
                                    <div className="user-env-badge-wrap">
                                      <span
                                        className="status-pill conflict-badge-accepted-unchanged"
                                        data-testid={`user-locked-badge-${u.username}`}
                                      >
                                        🔒 Quyền cao hơn
                                      </span>
                                    </div>
                                  )}
                                </td>
                                <td>{u.fullName || '—'}</td>
                                <td>
                                  <div
                                    className="user-roles-badge-cell"
                                    data-testid={`user-roles-cell-${u.username}`}
                                  >
                                    {userRoles.length === 0 ? (
                                      <span className="status-pill conflict-badge-accepted-unchanged">
                                        Chưa phân quyền
                                      </span>
                                    ) : (
                                      userRoles.map((r) => (
                                        <span
                                          key={r.id}
                                          className={`status-pill ${
                                            r.code === SUPER_ADMIN_ROLE_CODE
                                              ? 'role-system-badge'
                                              : 'conflict-badge-new'
                                          }`}
                                          title={r.code}
                                        >
                                          {r.name}
                                        </span>
                                      ))
                                    )}
                                    {overrideCount > 0 && (
                                      <span
                                        className="status-pill conflict-badge-overwrite"
                                        data-testid={`user-override-count-${u.username}`}
                                      >
                                        {overrideCount} ghi đè
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td>
                                  <span
                                    className={`conn-status-pill ${
                                      u.isActive ? 'pill-ok' : 'pill-fail'
                                    }`}
                                  >
                                    {u.isActive ? 'Hoạt động' : 'Đã khóa'}
                                  </span>
                                </td>
                                <td>
                                  {new Date(u.updatedAt).toLocaleString(
                                    'vi-VN',
                                  )}
                                </td>
                                <td>
                                  {resetTargetId === u.id ? (
                                    <div className="inline-reset-box">
                                      <input
                                        type="password"
                                        value={resetPasswordVal}
                                        onChange={(e) =>
                                          setResetPasswordVal(e.target.value)
                                        }
                                        placeholder="Mật khẩu mới (>=6 ký tự)"
                                        className="inline-reset-input"
                                        data-testid={`reset-pass-input-${u.username}`}
                                      />
                                      <button
                                        type="button"
                                        className="btn-primary btn-sm"
                                        disabled={resettingId === u.id}
                                        onClick={() => {
                                          void handleConfirmResetPassword(u);
                                        }}
                                        data-testid={`confirm-reset-btn-${u.username}`}
                                      >
                                        Lưu
                                      </button>
                                      <button
                                        type="button"
                                        className="btn-ghost btn-sm"
                                        onClick={() => {
                                          setResetTargetId(null);
                                          setResetPasswordVal('');
                                        }}
                                      >
                                        Hủy
                                      </button>
                                    </div>
                                  ) : (
                                    <div className="row-actions">
                                      <button
                                        type="button"
                                        className="btn-secondary btn-sm"
                                        disabled={isLockedForSubAdmin}
                                        title={
                                          isLockedForSubAdmin
                                            ? 'Không thể chỉnh phân quyền tài khoản super_admin hoặc có quyền cao hơn bạn.'
                                            : 'Cấu hình nhóm quyền & ghi đè Allow/Deny'
                                        }
                                        onClick={() => setPermModalUserId(u.id)}
                                        data-testid={`open-user-perms-btn-${u.username}`}
                                      >
                                        🛡️ Phân quyền
                                      </button>
                                      <button
                                        type="button"
                                        className="btn-secondary btn-sm"
                                        disabled={isLockedForSubAdmin}
                                        onClick={() => {
                                          setResetTargetId(u.id);
                                          setResetPasswordVal('');
                                        }}
                                        data-testid={`open-reset-btn-${u.username}`}
                                      >
                                        🔑 Đặt lại MK
                                      </button>
                                      <button
                                        type="button"
                                        className="btn-ghost btn-sm"
                                        disabled={isDisableBlocked}
                                        onClick={() => {
                                          void handleToggleUserStatus(u);
                                        }}
                                        data-testid={`toggle-status-btn-${u.username}`}
                                      >
                                        {u.isActive ? '🔒 Khóa' : '🔓 Mở khóa'}
                                      </button>
                                    </div>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </section>
            )}

            {canManageRoles && activeTab === 'roles' && (
              <RolesAdminTab
                actorIsSuperAdmin={isSuperAdmin}
                actorPermissions={permissions}
                onRolesChanged={(nextRoles) => {
                  setRoles(nextRoles);
                  void onSessionRefresh?.();
                }}
              />
            )}

            {activeTab === 'password' && (
              <section
                aria-label="Đổi mật khẩu cá nhân"
                data-testid="sys-panel-password"
              >
                {passNotice && (
                  <div
                    className="alert-banner alert-success"
                    role="status"
                    data-testid="change-pass-notice"
                  >
                    {passNotice}
                  </div>
                )}
                {passError && (
                  <div
                    className="alert-banner alert-error"
                    role="alert"
                    data-testid="change-pass-error"
                  >
                    {passError}
                  </div>
                )}

                <form
                  className="change-password-form"
                  onSubmit={(e) => {
                    void handleChangeOwnPassword(e);
                  }}
                >
                  <div className="form-field">
                    <label htmlFor="own-current-password">
                      Mật khẩu hiện tại
                    </label>
                    <input
                      id="own-current-password"
                      type="password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      disabled={changingPass}
                      data-testid="own-current-password-input"
                    />
                  </div>
                  <div className="form-field">
                    <label htmlFor="own-next-password">
                      Mật khẩu mới (tối thiểu 6 ký tự)
                    </label>
                    <input
                      id="own-next-password"
                      type="password"
                      value={nextPassword}
                      onChange={(e) => setNextPassword(e.target.value)}
                      disabled={changingPass}
                      data-testid="own-next-password-input"
                    />
                  </div>
                  <div className="form-field">
                    <label htmlFor="own-confirm-password">
                      Nhập lại mật khẩu mới
                    </label>
                    <input
                      id="own-confirm-password"
                      type="password"
                      value={confirmNextPassword}
                      onChange={(e) => setConfirmNextPassword(e.target.value)}
                      disabled={changingPass}
                      data-testid="own-confirm-password-input"
                    />
                  </div>
                  <button
                    type="submit"
                    className="btn-primary"
                    disabled={changingPass}
                    data-testid="submit-change-password-btn"
                  >
                    {changingPass
                      ? 'Đang cập nhật...'
                      : '🔑 Cập nhật mật khẩu mới'}
                  </button>
                </form>
              </section>
            )}
          </div>
        </div>
      </div>

      {/* Hộp thoại con Phân quyền chi tiết từng User (nhiều nhóm + ghi đè Allow/Deny + xem trước hiệu lực) */}
      <UserPermissionsModal
        userId={permModalUserId}
        allRoles={roles}
        actorIsSuperAdmin={isSuperAdmin}
        actorPermissions={permissions}
        currentUsername={currentUser.username}
        onClose={() => setPermModalUserId(null)}
        onSaved={(updated) => {
          setUserNotice(
            `Đã cập nhật phân quyền cho tài khoản "${updated.user.username}" (${updated.effectivePermissions.length}/17 quyền hiệu lực).`,
          );
          void loadUserListAndRoles();
          if (
            updated.user.username.toLowerCase() ===
            currentUser.username.toLowerCase()
          ) {
            void onSessionRefresh?.();
          }
        }}
      />
    </>
  );
}
