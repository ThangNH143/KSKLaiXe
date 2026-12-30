import { useRef, useState, type FormEvent } from 'react';
import {
  ApiError,
  login,
  normalizeAuthSession,
  type AuthSessionResponse,
  type PublicConfig,
} from '../api';
import { APP_BRAND } from '../branding';
import { BrandLogo } from '../components/BrandLogo';
import { EnvBanner } from '../components/EnvBanner';

export interface LoginPageProps {
  config: PublicConfig | null;
  sessionNotice?: string | null;
  onLoginSuccess: (session: AuthSessionResponse) => void;
}

export function LoginPage({
  config,
  sessionNotice,
  onLoginSuccess,
}: LoginPageProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [touchedUsername, setTouchedUsername] = useState(false);
  const [touchedPassword, setTouchedPassword] = useState(false);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const usernameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const usernameInvalid =
    (touchedUsername || submitAttempted) && username.trim().length === 0;
  const passwordInvalid =
    (touchedPassword || submitAttempted) && password.length === 0;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitAttempted(true);
    setErrorMessage(null);

    const trimmedUser = username.trim();
    if (trimmedUser.length === 0) {
      usernameRef.current?.focus();
      return;
    }
    if (password.length === 0) {
      passwordRef.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const session = await login(trimmedUser, password);
      onLoginSuccess(normalizeAuthSession(session));
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage('Đăng nhập thất bại. Vui lòng thử lại.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="login-page-shell">
      <EnvBanner config={config} scope="platform" />

      <main id="main-content" className="login-main">
        <div className="login-card">
          <div className="login-hero-banner" data-testid="login-brand-banner">
            <div className="login-hero-top">
              <div className="login-hero-brand">
                <BrandLogo size="lg" />
                <div className="login-hero-copy">
                  <div className="login-hero-name">{APP_BRAND.name}</div>
                  <div className="login-hero-tagline">{APP_BRAND.tagline}</div>
                </div>
              </div>
              <span
                className={`env-badge ${
                  config?.appEnv === 'production'
                    ? 'env-badge-prod'
                    : 'env-badge-test'
                }`}
                data-testid="login-env-badge"
              >
                {config?.appEnv === 'production'
                  ? 'Sản xuất'
                  : 'Kiểm thử'}
              </span>
            </div>
            <div className="login-hero-modules" aria-label="Các phân hệ tích hợp">
              {APP_BRAND.moduleTags.map((tag) => (
                <span key={tag} className="login-hero-module-pill">
                  {tag}
                </span>
              ))}
            </div>
          </div>

          <div className="login-card-body">
            <header className="login-header">
              <h1>Đăng nhập hệ thống</h1>
              <p className="login-subtitle">
                Sử dụng tài khoản nội bộ để truy cập các phân hệ API được cấp
                quyền tại cơ sở y tế
              </p>

              {config && (
                <div
                  className="facility-summary-box"
                  data-testid="login-facility-info"
                >
                  <div>
                    <span className="facility-label">Mã CSYT:</span>{' '}
                    <strong>{config.facilityId}</strong>
                  </div>
                  <div className="facility-name">{config.facilityName}</div>
                  <div className="facility-host">
                    Cổng GKSK mặc định: {config.baseUrlHost}
                  </div>
                </div>
              )}
            </header>

          {sessionNotice && !errorMessage && (
            <div
              className="alert-banner alert-warning"
              role="alert"
              data-testid="session-notice"
            >
              {sessionNotice}
            </div>
          )}

          {errorMessage && (
            <div
              className="alert-banner alert-error"
              role="alert"
              data-testid="login-error"
            >
              {errorMessage}
            </div>
          )}

          <form
            className="login-form"
            onSubmit={(e) => {
              void handleSubmit(e);
            }}
            noValidate
          >
            <div className="form-field">
              <label htmlFor="login-username">Tên đăng nhập</label>
              <input
                ref={usernameRef}
                id="login-username"
                name="username"
                type="text"
                className={usernameInvalid ? 'user-invalid-fallback' : undefined}
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  if (errorMessage) setErrorMessage(null);
                }}
                onBlur={() => setTouchedUsername(true)}
                autoComplete="username"
                spellCheck={false}
                autoCapitalize="none"
                autoCorrect="off"
                enterKeyHint="next"
                required
                aria-invalid={usernameInvalid ? 'true' : 'false'}
                aria-describedby={
                  usernameInvalid ? 'login-username-error' : undefined
                }
                disabled={submitting}
              />
              {usernameInvalid && (
                <div id="login-username-error" className="field-error-text">
                  <span role="img" aria-label="Lỗi">
                    ⛔
                  </span>{' '}
                  Vui lòng nhập tên đăng nhập nội bộ.
                </div>
              )}
            </div>

            <div className="form-field">
              <label htmlFor="login-password">Mật khẩu</label>
              <div className="password-input-group">
                <input
                  ref={passwordRef}
                  id="login-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  className={passwordInvalid ? 'user-invalid-fallback' : undefined}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  onBlur={() => setTouchedPassword(true)}
                  autoComplete="current-password"
                  enterKeyHint="done"
                  required
                  aria-invalid={passwordInvalid ? 'true' : 'false'}
                  aria-describedby={
                    passwordInvalid ? 'login-password-error' : undefined
                  }
                  disabled={submitting}
                />
                <button
                  type="button"
                  className="password-toggle-btn"
                  aria-pressed={showPassword}
                  aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  onClick={() => setShowPassword((prev) => !prev)}
                  disabled={submitting}
                >
                  {showPassword ? 'Ẩn' : 'Hiện'}
                </button>
              </div>
              {passwordInvalid && (
                <div id="login-password-error" className="field-error-text">
                  <span role="img" aria-label="Lỗi">
                    ⛔
                  </span>{' '}
                  Vui lòng nhập mật khẩu.
                </div>
              )}
            </div>

            <button
              type="submit"
              className="btn-primary login-submit-btn"
              disabled={submitting}
            >
              {submitting ? 'Đang đăng nhập...' : 'Đăng nhập'}
            </button>
          </form>

            <footer className="login-footer">{APP_BRAND.loginFooter}</footer>
          </div>
        </div>
      </main>
    </div>
  );
}
