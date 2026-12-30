import type { PublicConfig } from '../api/auth';
import {
  resolveActiveEnvBanner,
  useRegisteredModuleEnvBanner,
  type ModuleEnvBannerDescriptor,
} from './envBannerModel';

export interface EnvBannerProps {
  readonly config: PublicConfig | null;
  /**
   * Phạm vi hiển thị khi không có phân hệ ghi đè:
   * - `'module'` (mặc định): hiển thị theo phân hệ mặc định (GKSK Lái xe — `APP_ENV`).
   * - `'platform'`: hiển thị thông điệp tổng quát toàn nền tảng (dùng trên trang Đăng nhập & màn hình khởi tạo).
   */
  readonly scope?: 'module' | 'platform';
  /**
   * Tùy chọn truyền trực tiếp descriptor phân hệ (phục vụ kiểm thử đơn vị hoặc render độc lập ngoài `EnvBannerProvider`).
   * Khi bỏ trống, component tự đọc phân hệ đang hoạt động từ `EnvBannerProvider`.
   */
  readonly moduleBanner?: ModuleEnvBannerDescriptor | null;
}

/**
 * Banner cảnh báo môi trường SẢN XUẤT (PRODUCTION) DUY NHẤT ở đầu trang cho toàn bộ ứng dụng:
 * - Trên màn hình Đăng nhập / khởi tạo (`scope="platform"`): phụ thuộc `APP_ENV === 'production'`.
 * - Trên phân hệ GKSK (`/`, `/import`): phụ thuộc `APP_ENV === 'production'`.
 * - Trên phân hệ Lưu trú (`/cslt`): phụ thuộc độc lập `CSLT_ENV === 'production'`.
 * - Trên mọi phân hệ mở rộng tương lai (`/<mod>`): chỉ cần gọi `useModuleEnvBanner(...)` theo `<MOD>_ENV === 'production'`.
 * - Đảm bảo luôn hiển thị tối đa 1 banner đỏ duy nhất trên mọi màn hình.
 */
export function EnvBanner({
  config,
  scope = 'module',
  moduleBanner,
}: EnvBannerProps) {
  const registeredBanner = useRegisteredModuleEnvBanner();
  const effectiveOverride =
    moduleBanner !== undefined ? moduleBanner : registeredBanner;
  const activeBanner = resolveActiveEnvBanner(config, effectiveOverride, scope);

  if (!activeBanner) {
    return null;
  }

  return (
    <div
      className="prod-env-banner"
      role="alert"
      data-testid="prod-env-banner"
      data-env-module={activeBanner.moduleKey}
    >
      <div className="prod-env-banner-inner">
        <span className="prod-env-icon" aria-hidden="true">
          {activeBanner.icon ?? '⚠️'}
        </span>
        <div className="prod-env-copy">
          <strong>{activeBanner.title}</strong> {activeBanner.description}
        </div>
        {activeBanner.chips.length > 0 && (
          <div className="prod-env-meta">
            {activeBanner.chips.map((chip) => (
              <span key={chip} className="prod-env-chip">
                {chip}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
