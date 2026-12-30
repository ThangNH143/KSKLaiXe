export interface NoPermissionPageProps {
  readonly username: string;
  readonly canAccessSystemAdmin: boolean;
  readonly onOpenSystemModal: () => void;
  readonly onLogout: () => Promise<void> | void;
  readonly loggingOut?: boolean;
}

/**
 * Trang hiển thị thân thiện khi tài khoản đã đăng nhập nhưng chưa được cấp
 * quyền xem bất kỳ phân hệ nghiệp vụ nào (`gksk.view`, `gksk.import`, `cslt.view`).
 */
export function NoPermissionPage({
  username,
  canAccessSystemAdmin,
  onOpenSystemModal,
  onLogout,
  loggingOut = false,
}: NoPermissionPageProps) {
  return (
    <section
      className="no-permission-wrapper"
      aria-labelledby="no-permission-heading"
      data-testid="no-permission-page"
    >
      <div className="no-permission-card">
        <div className="no-permission-icon" aria-hidden="true">
          🔒
        </div>
        <h1 id="no-permission-heading" className="no-permission-title">
          Tài khoản chưa được phân quyền
        </h1>
        <p className="no-permission-desc">
          Tài khoản <strong>{username}</strong> đã đăng nhập thành công nhưng
          hiện chưa được cấp quyền truy cập phân hệ nghiệp vụ nào trên hệ thống
          (GKSK Lái xe, Lưu trú CSLT hoặc các phân hệ API tích hợp).
        </p>
        <p className="no-permission-hint">
          {canAccessSystemAdmin
            ? 'Bạn vẫn có quyền quản trị hệ thống — hãy mở mục Hệ thống & Tài khoản bên dưới để làm việc, đổi mật khẩu hoặc liên hệ Quản trị viên tối cao nếu cần bổ sung quyền nghiệp vụ.'
            : 'Vui lòng liên hệ Quản trị viên hệ thống để được gán nhóm quyền phù hợp. Bạn vẫn có thể đổi mật khẩu cá nhân hoặc đăng xuất khỏi hệ thống.'}
        </p>

        <div className="no-permission-actions">
          {canAccessSystemAdmin ? (
            <button
              type="button"
              className="btn-primary"
              onClick={onOpenSystemModal}
              data-testid="no-perm-open-admin-btn"
            >
              ⚙️ Mở Hệ thống &amp; Tài khoản
            </button>
          ) : (
            <button
              type="button"
              className="btn-secondary"
              onClick={onOpenSystemModal}
              data-testid="no-perm-change-password-btn"
            >
              🔑 Đổi mật khẩu
            </button>
          )}
          <button
            type="button"
            className="btn-ghost"
            onClick={() => {
              void onLogout();
            }}
            disabled={loggingOut}
            data-testid="no-perm-logout-btn"
          >
            {loggingOut ? 'Đang thoát...' : '🚪 Đăng xuất'}
          </button>
        </div>
      </div>
    </section>
  );
}
