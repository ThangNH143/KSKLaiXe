import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ApiError,
  checkCsltConnection,
  fetchCsltSession,
  loginCsltSession,
  logoutCsltSession,
  type CsltConnectionCheckResponse,
  type CsltSessionStatusResponse,
} from '../../api';

export interface CsltConnectionBarProps {
  /** Nếu truyền từ `CsltPage` sẽ dùng đồng bộ; nếu bỏ trống component tự gọi `GET /api/cslt/session`. */
  readonly sessionStatus?: CsltSessionStatusResponse | null;
  readonly loadingSession?: boolean;
  readonly onSessionChanged?: (next: CsltSessionStatusResponse) => void;
}

function formatExpiryVn(iso: string | null | undefined): string {
  if (!iso) {
    return '—';
  }
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return iso;
  }
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(parsed);
  } catch {
    return parsed.toISOString();
  }
}

/**
 * Thanh kết nối Phân hệ Lưu trú (CSLT):
 * - Lấy `csltEnv` từ `GET /api/cslt/session`, hiển thị badge `[DEMO]` / `[PRODUCTION]`.
 * - Hiển thị banner đỏ cảnh báo nổi bật khi `csltEnv === 'production'` (độc lập `APP_ENV`).
 * - Form đăng nhập / đổi tài khoản / ngắt kết nối CSLT cá nhân (tự xóa trắng mật khẩu sau submit).
 * - Nút **🔌 Kiểm tra kết nối HIS & CSLT** mở cho **mọi người dùng đã đăng nhập**.
 */
export function CsltConnectionBar({
  sessionStatus: controlledSession,
  loadingSession = false,
  onSessionChanged,
}: CsltConnectionBarProps) {
  const [internalSession, setInternalSession] =
    useState<CsltSessionStatusResponse | null>(null);
  const [internalLoading, setInternalLoading] = useState<boolean>(
    controlledSession === undefined,
  );

  const sessionStatus =
    controlledSession !== undefined ? controlledSession : internalSession;
  const isSessionLoading =
    controlledSession !== undefined ? loadingSession : internalLoading;

  const [showLoginForm, setShowLoginForm] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submittingLogin, setSubmittingLogin] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [checkingConn, setCheckingConn] = useState(false);
  const [connResult, setConnResult] =
    useState<CsltConnectionCheckResponse | null>(null);
  const [connError, setConnError] = useState<string | null>(null);

  const loadStandaloneSession = useCallback(async () => {
    setInternalLoading(true);
    try {
      const res = await fetchCsltSession();
      setInternalSession(res);
      onSessionChanged?.(res);
    } catch {
      // Không chặn giao diện
    } finally {
      setInternalLoading(false);
    }
  }, [onSessionChanged]);

  useEffect(() => {
    if (controlledSession === undefined) {
      void loadStandaloneSession();
    }
  }, [controlledSession, loadStandaloneSession]);

  function applySessionUpdate(next: CsltSessionStatusResponse) {
    if (controlledSession === undefined) {
      setInternalSession(next);
    }
    onSessionChanged?.(next);
  }

  async function handleLoginSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAuthError(null);
    setAuthNotice(null);

    const trimmedUser = username.trim();
    const rawPassword = password;
    // Xóa trắng ô mật khẩu ngay sau submit (CSLT-S6 security rule)
    setPassword('');

    if (!trimmedUser || !rawPassword) {
      setAuthError('Vui lòng nhập đầy đủ tài khoản và mật khẩu CSLT.');
      return;
    }

    setSubmittingLogin(true);
    try {
      const next = await loginCsltSession(trimmedUser, rawPassword);
      applySessionUpdate(next);
      setShowLoginForm(false);
      setUsername('');
      setAuthNotice(
        `Đã kết nối tài khoản CSLT "${next.session?.csltUsername ?? trimmedUser}" (Mã CSLT: ${next.session?.csltId ?? '—'}).`,
      );
    } catch (err) {
      setAuthError(
        err instanceof ApiError
          ? err.message
          : 'Không thể đăng nhập tài khoản CSLT Bộ Công An.',
      );
    } finally {
      setSubmittingLogin(false);
    }
  }

  async function handleDisconnect() {
    setAuthError(null);
    setAuthNotice(null);
    setDisconnecting(true);
    try {
      const next = await logoutCsltSession();
      applySessionUpdate({
        csltEnv: next.csltEnv,
        csltBaseUrlHost: next.csltBaseUrlHost,
        hisConfigured: next.hisConfigured,
        csltConfigured: next.csltConfigured,
        authenticated: next.authenticated,
        session: next.session,
      });
      setAuthNotice('Đã ngắt kết nối và thu hồi phiên CSLT cá nhân.');
    } catch (err) {
      setAuthError(
        err instanceof ApiError
          ? err.message
          : 'Không thể ngắt kết nối phiên CSLT.',
      );
    } finally {
      setDisconnecting(false);
    }
  }

  async function handleCheckConnection() {
    setCheckingConn(true);
    setConnError(null);
    try {
      const result = await checkCsltConnection();
      setConnResult(result);
    } catch (err) {
      setConnError(
        err instanceof ApiError
          ? err.message
          : 'Lỗi khi kiểm tra kết nối HIS & Cổng CSLT.',
      );
    } finally {
      setCheckingConn(false);
    }
  }

  const csltEnv = sessionStatus?.csltEnv ?? 'demo';
  const isProdCslt = csltEnv === 'production';
  const session = sessionStatus?.session ?? null;

  return (
    <section
      className="cslt-connection-section"
      aria-label="Kết nối Cổng Lưu trú CSLT Bộ Công An"
      data-testid="cslt-connection-bar"
    >
      {/* Banner cảnh báo ĐỎ độc lập theo CSLT_ENV === 'production' (KHÔNG phụ thuộc APP_ENV) */}
      {isProdCslt && (
        <div
          className="prod-env-banner cslt-prod-banner"
          role="alert"
          data-testid="cslt-prod-env-banner"
        >
          <div className="prod-env-banner-inner cslt-prod-banner-inner">
            <span className="prod-env-icon" aria-hidden="true">
              🚨
            </span>
            <div className="prod-env-copy">
              <strong>
                CẢNH BÁO MÔI TRƯỜNG CSLT PRODUCTION (BỘ CÔNG AN):
              </strong>{' '}
              Mọi lệnh <strong>Khai báo / Trả sớm (TS) / Gia hạn (GH)</strong>{' '}
              sẽ gửi dữ liệu lưu trú chính thức lên Cổng CSLT Bộ Công An (
              <code>{sessionStatus?.csltBaseUrlHost || 'production'}</code>).
              Vui lòng kiểm tra kỹ trước khi xác nhận gửi thật.
            </div>
            <div className="prod-env-meta">
              <span className="prod-env-chip">CSLT_ENV: PRODUCTION</span>
              {session?.csltId && (
                <span className="prod-env-chip">CSLT ID: {session.csltId}</span>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="cslt-conn-card">
        <div className="cslt-conn-top-row">
          <div className="cslt-conn-status-block">
            <div className="cslt-conn-badges">
              <span
                className={`env-badge ${
                  isProdCslt ? 'cslt-env-badge-prod' : 'cslt-env-badge-demo'
                }`}
                data-testid="cslt-env-badge"
              >
                {isProdCslt ? '[PRODUCTION]' : '[DEMO]'}
              </span>
              <span className="cslt-host-meta" data-testid="cslt-host-label">
                Cổng CSLT:{' '}
                <code>{sessionStatus?.csltBaseUrlHost || 'Chưa cấu hình'}</code>
              </span>
              {!isProdCslt && (
                <span className="cslt-demo-hint-pill">
                  🛡️ Chế độ Demo: chặn gửi thật dữ liệu bệnh nhân thật (chỉ nhận{' '}
                  <code>TESTBA*</code> / <code>TEST*</code>)
                </span>
              )}
            </div>

            <div className="cslt-session-line" data-testid="cslt-session-summary">
              {isSessionLoading ? (
                <span className="cslt-muted-text">
                  Đang kiểm tra phiên CSLT cá nhân...
                </span>
              ) : session ? (
                <>
                  <span className="status-pill cert-badge-accepted">
                    ✅ Đã kết nối CSLT: <strong>{session.csltUsername}</strong>
                  </span>
                  <span className="cslt-session-chip">
                    Mã CSLT: <strong>{session.csltId ?? '—'}</strong>
                  </span>
                  <span
                    className={`status-pill ${
                      session.hasCreateAuthority
                        ? 'cert-badge-accepted'
                        : 'cert-badge-invalid'
                    }`}
                    data-testid="cslt-authority-badge"
                  >
                    {session.hasCreateAuthority
                      ? '🔑 Có quyền kbtt:create-3th'
                      : '⛔ Thiếu quyền kbtt:create-3th'}
                  </span>
                  <span className="cslt-session-chip">
                    Hết hạn token: {formatExpiryVn(session.expiresAt)}
                  </span>
                </>
              ) : (
                <span className="status-pill cert-badge-error">
                  ⚠️ Chưa đăng nhập tài khoản CSLT cá nhân (cần đăng nhập trước
                  khi đẩy cổng)
                </span>
              )}
            </div>
          </div>

          <div className="cslt-conn-actions">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                void handleCheckConnection();
              }}
              disabled={checkingConn}
              data-testid="cslt-check-connection-btn"
            >
              {checkingConn
                ? '⏳ Đang kiểm tra...'
                : '🔌 Kiểm tra kết nối HIS & CSLT'}
            </button>

            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                setAuthError(null);
                setAuthNotice(null);
                setShowLoginForm((prev) => !prev);
              }}
              data-testid="cslt-toggle-login-btn"
            >
              {session ? '🔄 Đổi tài khoản CSLT' : '🔐 Đăng nhập CSLT'}
            </button>

            {session && (
              <button
                type="button"
                className="btn-ghost"
                onClick={() => {
                  void handleDisconnect();
                }}
                disabled={disconnecting}
                data-testid="cslt-disconnect-btn"
              >
                {disconnecting ? 'Đang ngắt...' : '🔌 Ngắt kết nối'}
              </button>
            )}
          </div>
        </div>

        {authNotice && (
          <div
            className="alert-banner alert-success cslt-inline-banner"
            role="status"
            data-testid="cslt-auth-notice"
          >
            {authNotice}
          </div>
        )}

        {authError && (
          <div
            className="alert-banner alert-error cslt-inline-banner"
            role="alert"
            data-testid="cslt-auth-error"
          >
            {authError}
          </div>
        )}

        {showLoginForm && (
          <form
            className="cslt-login-inline-form"
            onSubmit={(e) => {
              void handleLoginSubmit(e);
            }}
            data-testid="cslt-login-form"
          >
            <div className="cslt-login-grid">
              <div className="form-field">
                <label htmlFor="cslt-login-username">
                  Tài khoản CSLT (Bộ Công An)
                </label>
                <input
                  id="cslt-login-username"
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="vd: demo_tich_hop"
                  disabled={submittingLogin}
                  data-testid="cslt-login-username-input"
                />
              </div>

              <div className="form-field">
                <label htmlFor="cslt-login-password">Mật khẩu CSLT</label>
                <div className="password-input-group">
                  <input
                    id="cslt-login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Nhập mật khẩu tài khoản CSLT"
                    disabled={submittingLogin}
                    data-testid="cslt-login-password-input"
                  />
                  <button
                    type="button"
                    className="password-toggle-btn"
                    onClick={() => setShowPassword((prev) => !prev)}
                    disabled={submittingLogin}
                  >
                    {showPassword ? 'Ẩn' : 'Hiện'}
                  </button>
                </div>
              </div>

              <div className="cslt-login-submit-col">
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={submittingLogin}
                  data-testid="cslt-login-submit-btn"
                >
                  {submittingLogin ? 'Đang xác thực...' : 'Đăng nhập CSLT'}
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => {
                    setShowLoginForm(false);
                    setPassword('');
                  }}
                  disabled={submittingLogin}
                >
                  Hủy
                </button>
              </div>
            </div>
            <p className="cslt-login-security-note">
              🔒 Mật khẩu chỉ dùng 1 lần để xin AccessToken trên RAM máy chủ,
              tuyệt đối không lưu xuống CSDL hay trình duyệt và tự xóa trắng sau
              khi bấm đăng nhập.
            </p>
          </form>
        )}

        {connError && (
          <div
            className="alert-banner alert-error cslt-inline-banner"
            role="alert"
            data-testid="cslt-conn-check-error"
          >
            {connError}
          </div>
        )}

        {connResult && (
          <div
            className="cslt-conn-result-panel"
            data-testid="cslt-conn-check-result"
          >
            <div className="cslt-conn-result-header">
              <strong>
                📋 Kết quả kiểm tra kết nối HIS &amp; CSLT (
                {formatExpiryVn(connResult.checkedAt)})
              </strong>
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={() => setConnResult(null)}
              >
                ✕ Ẩn
              </button>
            </div>

            <div className="cslt-conn-result-grid">
              <div
                className={`conn-card ${
                  connResult.database.ok ? 'conn-card-ok' : 'conn-card-fail'
                }`}
                data-testid="cslt-check-db-card"
              >
                <div className="conn-card-title">
                  <span>🗄️ CSDL ({connResult.database.kind.toUpperCase()})</span>
                  <span
                    className={`conn-status-pill ${
                      connResult.database.ok ? 'pill-ok' : 'pill-fail'
                    }`}
                  >
                    {connResult.database.ok ? '✅ Sẵn sàng' : '⛔ Lỗi'}
                  </span>
                </div>
                <p className="conn-card-msg">{connResult.database.message}</p>
                <p className="cslt-check-sub">
                  Bảng: <code>{connResult.database.tables.join(', ')}</code> ·
                  Đợt: <strong>{connResult.database.batchCount}</strong> · HSBA:{' '}
                  <strong>{connResult.database.caseCount}</strong>
                </p>
              </div>

              <div
                className={`conn-card ${
                  connResult.his.ok ? 'conn-card-ok' : 'conn-card-fail'
                }`}
                data-testid="cslt-check-his-card"
              >
                <div className="conn-card-title">
                  <span>🏥 Máy chủ HIS/C#</span>
                  <span
                    className={`conn-status-pill ${
                      connResult.his.ok ? 'pill-ok' : 'pill-fail'
                    }`}
                  >
                    {connResult.his.ok ? '✅ Thông mạng' : '⛔ Lỗi / Chưa cấu hình'}
                  </span>
                </div>
                <p className="conn-card-msg">{connResult.his.message}</p>
                <p className="cslt-check-sub">
                  HTTP: <strong>{connResult.his.httpStatus ?? 'N/A'}</strong> ·
                  Thời gian: <strong>{connResult.his.durationMs} ms</strong>
                </p>
              </div>

              <div
                className={`conn-card ${
                  connResult.csltPublic.ok ? 'conn-card-ok' : 'conn-card-fail'
                }`}
                data-testid="cslt-check-portal-card"
              >
                <div className="conn-card-title">
                  <span>
                    🏛️ Cổng CSLT ({connResult.csltPublic.baseUrlHost || 'N/A'})
                  </span>
                  <span
                    className={`conn-status-pill ${
                      connResult.csltPublic.ok ? 'pill-ok' : 'pill-fail'
                    }`}
                  >
                    {connResult.csltPublic.ok ? '✅ Thông mạng' : '⛔ Lỗi'}
                  </span>
                </div>
                <p className="conn-card-msg">{connResult.csltPublic.message}</p>
                <p className="cslt-check-sub">
                  HTTP:{' '}
                  <strong>{connResult.csltPublic.httpStatus ?? 'N/A'}</strong> ·
                  Danh mục API 10:{' '}
                  <strong>{connResult.csltPublic.itemCount ?? '—'}</strong> mục
                </p>
              </div>

              <div
                className={`conn-card ${
                  connResult.csltSession.authenticated &&
                  connResult.csltSession.hasCreateAuthority &&
                  !connResult.csltSession.expired
                    ? 'conn-card-ok'
                    : 'conn-card-fail'
                }`}
                data-testid="cslt-check-session-card"
              >
                <div className="conn-card-title">
                  <span>🔐 Phiên CSLT cá nhân</span>
                  <span
                    className={`conn-status-pill ${
                      connResult.csltSession.authenticated &&
                      connResult.csltSession.hasCreateAuthority &&
                      !connResult.csltSession.expired
                        ? 'pill-ok'
                        : 'pill-fail'
                    }`}
                  >
                    {connResult.csltSession.authenticated
                      ? connResult.csltSession.hasCreateAuthority
                        ? '✅ Hợp lệ'
                        : '⛔ Thiếu quyền'
                      : '⚠️ Chưa đăng nhập'}
                  </span>
                </div>
                <p className="conn-card-msg">{connResult.csltSession.message}</p>
                {connResult.csltSession.session && (
                  <p className="cslt-check-sub">
                    TK: <strong>{connResult.csltSession.session.csltUsername}</strong>{' '}
                    · CSLT ID:{' '}
                    <strong>
                      {connResult.csltSession.session.csltId ?? '—'}
                    </strong>
                  </p>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
