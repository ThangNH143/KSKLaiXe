import {
  createContext,
  useContext,
  useId,
  useLayoutEffect,
} from 'react';
import type { PublicConfig } from '../api/auth';
import type { CsltSessionStatusResponse } from '../api/cslt';

export type EnvIndicatorTone = 'prod' | 'test' | 'demo';

/**
 * Mô tả chuẩn cho banner cảnh báo môi trường PRODUCTION và huy hiệu môi trường
 * trên thanh điều hướng của một phân hệ.
 * Mọi phân hệ hiện tại (`gksk`, `cslt`) và phân hệ mở rộng sau này (`<mod>`)
 * đều dùng chung cấu trúc này để hiển thị duy nhất 1 banner đỏ trên cùng ứng dụng,
 * phụ thuộc đúng biến môi trường riêng (`APP_ENV`, `CSLT_ENV`, `<MOD>_ENV`).
 */
export interface ModuleEnvBannerDescriptor {
  /** Mã định danh phân hệ (vd: 'gksk', 'cslt', hoặc '<mod>' tương lai) */
  readonly moduleKey: string;
  /** Phân hệ hiện tại có đang ở môi trường PRODUCTION hay không */
  readonly isProduction: boolean;
  /** Nhãn huy hiệu nhỏ đồng bộ trên thanh điều hướng (vd: 'PRODUCTION', 'Kiểm thử', 'DEMO') */
  readonly envBadgeLabel?: string;
  /** Tông màu huy hiệu nhỏ trên thanh điều hướng */
  readonly envBadgeTone?: EnvIndicatorTone;
  /** Biểu tượng cảnh báo đầu dòng (mặc định '⚠️') */
  readonly icon?: string;
  /** Tiêu đề in đậm của banner (luôn chứa 'MÔI TRƯỜNG SẢN XUẤT (PRODUCTION)') */
  readonly title: string;
  /** Nội dung cảnh báo của phân hệ */
  readonly description: string;
  /** Danh sách chip metadata bên phải (mã CSYT, tên đơn vị, env, host cổng...) */
  readonly chips: readonly string[];
}

export interface ActiveEnvIndicator {
  readonly moduleKey: string;
  readonly label: string;
  readonly tone: EnvIndicatorTone;
}

export interface BannerRegistration {
  readonly ownerId: string;
  readonly descriptor: ModuleEnvBannerDescriptor;
}

export interface EnvBannerContextValue {
  readonly activeRegistration: BannerRegistration | null;
  readonly registerBanner: (
    ownerId: string,
    descriptor: ModuleEnvBannerDescriptor,
  ) => void;
  readonly unregisterBanner: (ownerId: string) => void;
}

export const EnvBannerContext = createContext<EnvBannerContextValue | null>(
  null,
);

export function isSameEnvBannerDescriptor(
  a: ModuleEnvBannerDescriptor | null,
  b: ModuleEnvBannerDescriptor | null,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (
    a.moduleKey !== b.moduleKey ||
    a.isProduction !== b.isProduction ||
    a.envBadgeLabel !== b.envBadgeLabel ||
    a.envBadgeTone !== b.envBadgeTone ||
    a.icon !== b.icon ||
    a.title !== b.title ||
    a.description !== b.description ||
    a.chips.length !== b.chips.length
  ) {
    return false;
  }
  for (let i = 0; i < a.chips.length; i += 1) {
    if (a.chips[i] !== b.chips[i]) {
      return false;
    }
  }
  return true;
}

/**
 * Dựng banner cấp nền tảng cho màn hình Đăng nhập / khởi tạo (phụ thuộc `APP_ENV`).
 */
export function buildPlatformLoginBanner(
  config: PublicConfig | null,
): ModuleEnvBannerDescriptor | null {
  if (!config || config.appEnv !== 'production') {
    return null;
  }

  const chips = [
    config.facilityId ? `CSYT: ${config.facilityId}` : '',
    config.facilityName,
    config.baseUrlHost,
  ].filter((chip) => chip.trim().length > 0);

  return {
    moduleKey: 'platform',
    isProduction: true,
    envBadgeLabel: 'PRODUCTION',
    envBadgeTone: 'prod',
    icon: '⚠️',
    title: 'MÔI TRƯỜNG SẢN XUẤT (PRODUCTION):',
    description:
      'Hệ thống đang cấu hình kết nối môi trường dữ liệu chính thức. Vui lòng kiểm tra kỹ thông tin và phân hệ đang làm việc trước khi đẩy cổng.',
    chips,
  };
}

/**
 * Dựng banner mặc định cho phân hệ GKSK Lái xe (phụ thuộc `APP_ENV`).
 */
export function buildDefaultGkskBanner(
  config: PublicConfig | null,
): ModuleEnvBannerDescriptor | null {
  if (!config || config.appEnv !== 'production') {
    return null;
  }

  const chips = [
    config.facilityId ? `CSYT: ${config.facilityId}` : '',
    config.facilityName,
    config.baseUrlHost,
  ].filter((chip) => chip.trim().length > 0);

  return {
    moduleKey: 'gksk',
    isProduction: true,
    envBadgeLabel: 'PRODUCTION',
    envBadgeTone: 'prod',
    icon: '⚠️',
    title: 'MÔI TRƯỜNG SẢN XUẤT (PRODUCTION) — GKSK LÁI XE:',
    description:
      'Mọi thao tác đẩy cổng sẽ ghi dữ liệu chính thức lên Hệ thống CSDL Sức khỏe Sở Y tế Đồng Nai. Vui lòng kiểm tra kỹ trước khi gửi.',
    chips,
  };
}

/**
 * Dựng banner cho phân hệ Lưu trú CSLT Bộ Công An (phụ thuộc độc lập `CSLT_ENV`).
 * Luôn trả về descriptor với `moduleKey: 'cslt'` để trên `/cslt`, cả banner đầu trang
 * lẫn huy hiệu môi trường cạnh logo đều đồng bộ theo `CSLT_ENV` (kể cả khi `APP_ENV=production` và `CSLT_ENV=demo`).
 */
export function buildCsltBanner(
  sessionStatus: CsltSessionStatusResponse | null,
  config?: PublicConfig | null,
): ModuleEnvBannerDescriptor {
  const isProd = sessionStatus?.csltEnv === 'production';
  const chips: string[] = [];

  if (config?.facilityId) {
    chips.push(`CSYT: ${config.facilityId}`);
  }
  chips.push('CSLT_ENV: PRODUCTION');
  if (sessionStatus?.csltBaseUrlHost) {
    chips.push(sessionStatus.csltBaseUrlHost);
  }
  if (sessionStatus?.session?.csltId) {
    chips.push(`CSLT ID: ${sessionStatus.session.csltId}`);
  }

  return {
    moduleKey: 'cslt',
    isProduction: isProd,
    envBadgeLabel: isProd ? 'PRODUCTION' : 'DEMO',
    envBadgeTone: isProd ? 'prod' : 'demo',
    icon: '⚠️',
    title: 'MÔI TRƯỜNG SẢN XUẤT (PRODUCTION) — CSLT BỘ CÔNG AN:',
    description:
      'Mọi lệnh Khai báo / Trả sớm (TS) / Gia hạn (GH) sẽ gửi dữ liệu lưu trú chính thức lên Cổng CSLT Bộ Công An. Vui lòng kiểm tra kỹ trước khi xác nhận gửi thật.',
    chips,
  };
}

/**
 * Hàm thuần quyết định duy nhất 1 banner Production hiển thị ở đầu ứng dụng:
 * - Nếu phân hệ đang mở có đăng ký `moduleOverride` → phụ thuộc tuyệt đối vào `moduleOverride.isProduction`.
 * - Nếu không có `moduleOverride`:
 *   + `scope === 'platform'` (`/login`, khởi tạo) → banner cấp nền tảng theo `APP_ENV`.
 *   + `scope === 'module'` (mặc định: GKSK `/`, `/import`) → banner GKSK theo `APP_ENV`.
 */
export function resolveActiveEnvBanner(
  config: PublicConfig | null,
  moduleOverride: ModuleEnvBannerDescriptor | null,
  scope: 'module' | 'platform' = 'module',
): ModuleEnvBannerDescriptor | null {
  if (moduleOverride !== null) {
    return moduleOverride.isProduction ? moduleOverride : null;
  }
  return scope === 'platform'
    ? buildPlatformLoginBanner(config)
    : buildDefaultGkskBanner(config);
}

/**
 * Hàm thuần tính huy hiệu môi trường nhỏ cạnh logo trên thanh điều hướng (`header-env-badge`),
 * đồng bộ 100% với phân hệ đang mở (`APP_ENV` cho GKSK, `CSLT_ENV` cho CSLT, `<MOD>_ENV` cho tương lai).
 */
export function resolveActiveEnvIndicator(
  config: PublicConfig | null,
  moduleOverride: ModuleEnvBannerDescriptor | null,
): ActiveEnvIndicator {
  if (moduleOverride !== null) {
    const tone: EnvIndicatorTone =
      moduleOverride.envBadgeTone ??
      (moduleOverride.isProduction ? 'prod' : 'demo');
    const label =
      moduleOverride.envBadgeLabel ??
      (moduleOverride.isProduction ? 'PRODUCTION' : 'DEMO');
    return {
      moduleKey: moduleOverride.moduleKey,
      label,
      tone,
    };
  }

  const isProd = config?.appEnv === 'production';
  return {
    moduleKey: 'gksk',
    label: isProd ? 'PRODUCTION' : 'Kiểm thử',
    tone: isProd ? 'prod' : 'test',
  };
}

/**
 * Hook dành cho mọi trang phân hệ riêng (`/cslt` hiện tại hoặc `/<mod>` tương lai)
 * đăng ký trạng thái môi trường của phân hệ mình vào banner đỏ duy nhất trên cùng
 * và huy hiệu môi trường cạnh logo. Tự động gỡ đăng ký khi rời trang.
 */
export function useModuleEnvBanner(
  descriptor: ModuleEnvBannerDescriptor | null,
): void {
  const ctx = useContext(EnvBannerContext);
  const ownerId = useId();
  const registerBanner = ctx?.registerBanner;
  const unregisterBanner = ctx?.unregisterBanner;

  useLayoutEffect(() => {
    if (!registerBanner || !unregisterBanner) {
      return;
    }
    if (descriptor === null) {
      unregisterBanner(ownerId);
      return;
    }
    registerBanner(ownerId, descriptor);
    return () => {
      unregisterBanner(ownerId);
    };
  }, [registerBanner, unregisterBanner, ownerId, descriptor]);
}

/**
 * Đọc descriptor đang được phân hệ hiện tại đăng ký (hoặc `null` nếu đang ở màn hình mặc định).
 */
export function useRegisteredModuleEnvBanner(): ModuleEnvBannerDescriptor | null {
  const ctx = useContext(EnvBannerContext);
  return ctx?.activeRegistration?.descriptor ?? null;
}
