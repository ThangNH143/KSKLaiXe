import { useCallback, useEffect, useState } from 'react';
import {
  Link,
  Navigate,
  NavLink,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { hasPermission, isSystemAdminPermissions } from '@gksk/shared';
import {
  ApiError,
  fetchCurrentUser,
  fetchPublicConfig,
  logout,
  normalizeAuthSession,
  resolveDefaultRoute,
  setUnauthorizedHandler,
  type AuthSessionResponse,
  type PublicConfig,
} from './api';
import { EnvBanner } from './components/EnvBanner';
import { SystemAdminModal } from './components/SystemAdminModal';
import { CsltPage } from './pages/CsltPage';
import { ImportPage } from './pages/ImportPage';
import { ListPage } from './pages/ListPage';
import { LoginPage } from './pages/LoginPage';
import { NoPermissionPage } from './pages/NoPermissionPage';

interface AuthenticatedShellProps {
  config: PublicConfig | null;
  session: AuthSessionResponse;
  onLogout: () => Promise<void>;
  onSessionRefresh: () => Promise<void>;
}

function AuthenticatedShell({
  config,
  session,
  onLogout,
  onSessionRefresh,
}: AuthenticatedShellProps) {
  const [loggingOut, setLoggingOut] = useState(false);
  const [systemModalOpen, setSystemModalOpen] = useState(false);

  const permissions = session.permissions;
  const user = session.user;
  const canViewGksk = hasPermission(permissions, 'gksk.view');
  const canImportGksk = hasPermission(permissions, 'gksk.import');
  const canViewCslt = hasPermission(permissions, 'cslt.view');
  const canAccessSystemAdmin =
    session.isSystemAdmin || isSystemAdminPermissions(permissions);
  const defaultRoute = resolveDefaultRoute(permissions);
  const hasAnyNavLink = canViewGksk || canImportGksk || canViewCslt;

  async function handleLogoutClick() {
    setLoggingOut(true);
    try {
      await onLogout();
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <div className="app-layout">
      <a href="#main-content" className="skip-link visually-hidden">
        Chuyển đến nội dung chính
      </a>

      <EnvBanner config={config} />

      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand-block">
            <Link to={defaultRoute ?? '/'} className="brand-link">
              <span className="brand-mark" aria-hidden="true">
                GK
              </span>
              <span className="brand-text">
                <span className="brand-title">GKSKLaiXe</span>
                <span
                  className="brand-facility"
                  data-testid="header-facility-info"
                >
                  {config
                    ? `CSYT ${config.facilityId} · ${config.facilityName}`
                    : 'Cơ sở Y tế'}
                </span>
              </span>
            </Link>
            <span
              className={`env-badge ${
                config?.appEnv === 'production'
                  ? 'env-badge-prod'
                  : 'env-badge-test'
              }`}
              data-testid="header-env-badge"
            >
              {config?.appEnv === 'production' ? 'PRODUCTION' : 'Kiểm thử'}
            </span>
          </div>

          {hasAnyNavLink && (
            <nav className="primary-nav" aria-label="Điều hướng chính">
              <ul className="nav-list">
                {canViewGksk && (
                  <li>
                    <NavLink
                      to="/"
                      end
                      className="nav-link"
                      data-testid="nav-link-gksk-list"
                    >
                      Danh sách &amp; Đối soát
                    </NavLink>
                  </li>
                )}
                {canImportGksk && (
                  <li>
                    <NavLink
                      to="/import"
                      className="nav-link"
                      data-testid="nav-link-import"
                    >
                      Import Excel
                    </NavLink>
                  </li>
                )}
                {canViewCslt && (
                  <li>
                    <NavLink
                      to="/cslt"
                      className="nav-link"
                      data-testid="nav-link-cslt"
                    >
                      Lưu trú (CSLT)
                    </NavLink>
                  </li>
                )}
              </ul>
            </nav>
          )}

          <div className="account-actions">
            <span className="user-pill" data-testid="current-username">
              {user.username}
            </span>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setSystemModalOpen(true)}
              data-testid="open-system-admin-btn"
            >
              {canAccessSystemAdmin
                ? '⚙️ Hệ thống & Tài khoản'
                : '🔑 Đổi mật khẩu'}
            </button>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => {
                void handleLogoutClick();
              }}
              disabled={loggingOut}
              data-testid="header-logout-btn"
            >
              {loggingOut ? 'Đang thoát...' : 'Đăng xuất'}
            </button>
          </div>
        </div>
      </header>

      <SystemAdminModal
        open={systemModalOpen}
        onClose={() => setSystemModalOpen(false)}
        config={config}
        currentUser={user}
        permissions={permissions}
        isSuperAdmin={session.isSuperAdmin}
        onSessionRefresh={onSessionRefresh}
      />

      <main id="main-content" className="workspace-main">
        {defaultRoute === null ? (
          <Routes>
            <Route
              path="*"
              element={
                <NoPermissionPage
                  username={user.username}
                  canAccessSystemAdmin={canAccessSystemAdmin}
                  onOpenSystemModal={() => setSystemModalOpen(true)}
                  onLogout={handleLogoutClick}
                  loggingOut={loggingOut}
                />
              }
            />
          </Routes>
        ) : (
          <Routes>
            <Route
              path="/"
              element={
                canViewGksk ? (
                  <ListPage config={config} permissions={permissions} />
                ) : (
                  <Navigate to={defaultRoute} replace />
                )
              }
            />
            <Route
              path="/import"
              element={
                canImportGksk ? (
                  <ImportPage />
                ) : (
                  <Navigate to={defaultRoute} replace />
                )
              }
            />
            <Route
              path="/cslt"
              element={
                canViewCslt ? (
                  <CsltPage permissions={permissions} />
                ) : (
                  <Navigate to={defaultRoute} replace />
                )
              }
            />
            <Route path="*" element={<Navigate to={defaultRoute} replace />} />
          </Routes>
        )}
      </main>
    </div>
  );
}

export function App() {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [initializing, setInitializing] = useState(true);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  const location = useLocation();
  const navigate = useNavigate();

  const handleUnauthorized = useCallback(
    (err: ApiError) => {
      setSession(null);
      if (err.code === 'ACCOUNT_DISABLED') {
        setSessionNotice(
          'Tài khoản của bạn đã bị khóa. Vui lòng liên hệ quản trị viên.',
        );
      } else {
        setSessionNotice(
          'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
        );
      }
      navigate('/login', { replace: true });
    },
    [navigate],
  );

  useEffect(() => {
    setUnauthorizedHandler(handleUnauthorized);
    return () => {
      setUnauthorizedHandler(null);
    };
  }, [handleUnauthorized]);

  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      const [configResult, userResult] = await Promise.allSettled([
        fetchPublicConfig(),
        fetchCurrentUser(),
      ]);

      if (cancelled) {
        return;
      }

      if (configResult.status === 'fulfilled') {
        setConfig(configResult.value);
      }

      if (userResult.status === 'fulfilled') {
        setSession(normalizeAuthSession(userResult.value));
      } else {
        setSession(null);
      }

      setInitializing(false);
    }

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, []);

  const refreshSession = useCallback(async () => {
    try {
      const latest = await fetchCurrentUser();
      setSession(normalizeAuthSession(latest));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleUnauthorized(err);
      }
    }
  }, [handleUnauthorized]);

  // Cập nhật tiêu đề trang SPA theo từng route (WCAG 2.4.2 Page Titled)
  useEffect(() => {
    if (!session || location.pathname === '/login') {
      document.title = 'Đăng nhập | GKSKLaiXe';
    } else if (resolveDefaultRoute(session.permissions) === null) {
      document.title = 'Chưa được phân quyền | GKSKLaiXe';
    } else if (location.pathname === '/import') {
      document.title = 'Import Excel | GKSKLaiXe';
    } else if (location.pathname === '/cslt') {
      document.title = 'Lưu trú (CSLT) | GKSKLaiXe';
    } else {
      document.title = 'Danh sách & Đối soát | GKSKLaiXe';
    }
  }, [session, location.pathname]);

  async function handleLogout() {
    try {
      await logout();
    } catch {
      // Vẫn xóa trạng thái cục bộ ngay cả khi máy chủ đã thu hồi phiên trước đó
    } finally {
      setSession(null);
      setSessionNotice(null);
      navigate('/login', { replace: true });
    }
  }

  function handleLoginSuccess(nextSession: AuthSessionResponse) {
    const normalized = normalizeAuthSession(nextSession);
    setSession(normalized);
    setSessionNotice(null);
    const target = resolveDefaultRoute(normalized.permissions) ?? '/';
    navigate(target, { replace: true });
  }

  if (initializing) {
    return (
      <div className="bootstrap-screen">
        <EnvBanner config={config} />
        <main id="main-content" className="bootstrap-main">
          <div className="bootstrap-card" role="status">
            <div className="spinner-dot" aria-hidden="true" />
            <span>Đang khởi tạo phiên làm việc GKSKLaiXe...</span>
          </div>
        </main>
      </div>
    );
  }

  if (!session) {
    return (
      <Routes>
        <Route
          path="/login"
          element={
            <LoginPage
              config={config}
              sessionNotice={sessionNotice}
              onLoginSuccess={handleLoginSuccess}
            />
          }
        />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  const landingRoute = resolveDefaultRoute(session.permissions) ?? '/';

  return (
    <Routes>
      <Route path="/login" element={<Navigate to={landingRoute} replace />} />
      <Route
        path="/*"
        element={
          <AuthenticatedShell
            config={config}
            session={session}
            onLogout={handleLogout}
            onSessionRefresh={refreshSession}
          />
        }
      />
    </Routes>
  );
}
