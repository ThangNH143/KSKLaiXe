import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ALL_PERMISSIONS, type PermissionCode } from '@gksk/shared';
import type { CsltSessionStatusResponse, PublicConfig } from '../api';
import { APP_BRAND } from '../branding';
import { App } from '../App';
import { EnvBanner } from './EnvBanner';
import { EnvBannerProvider } from './EnvBannerContext';
import {
  useModuleEnvBanner,
  type ModuleEnvBannerDescriptor,
} from './envBannerModel';

const GKSK_TEST_CONFIG: PublicConfig = {
  appEnv: 'test',
  facilityId: '75009',
  facilityName: 'BENH VIEN DA KHOA KHU VUC LONG KHANH',
  baseUrlHost: '127.0.0.1:4010',
};

const GKSK_PROD_CONFIG: PublicConfig = {
  appEnv: 'production',
  facilityId: '75009',
  facilityName: 'BENH VIEN DA KHOA KHU VUC LONG KHANH',
  baseUrlHost: 'ksktd.dongnai.gov.vn',
};

const CSLT_DEMO_SESSION: CsltSessionStatusResponse = {
  csltEnv: 'demo',
  csltBaseUrlHost: 'api-kbtt.ai-vlab.com',
  hisConfigured: true,
  csltConfigured: true,
  authenticated: false,
  session: null,
};

const CSLT_PROD_SESSION: CsltSessionStatusResponse = {
  csltEnv: 'production',
  csltBaseUrlHost: 'api-tbltkbtt.bocongan.gov.vn',
  hisConfigured: true,
  csltConfigured: true,
  authenticated: true,
  session: {
    csltUsername: 'prod_tich_hop',
    csltId: '1000227',
    maTTCuaCslt: '713',
    maPxCuaCslt: '713926104',
    authorities: ['kbtt:create-3th'],
    hasCreateAuthority: true,
    expiresAt: '2026-12-30T12:00:00.000Z',
  },
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function mockAppFetch(options: {
  config: PublicConfig;
  csltSession?: CsltSessionStatusResponse;
  permissions?: readonly PermissionCode[];
  username?: string;
  onCsltSessionCalled?: () => void;
}) {
  const permissions = options.permissions ?? [...ALL_PERMISSIONS];
  const username = options.username ?? 'admin';
  const csltSession = options.csltSession ?? CSLT_DEMO_SESSION;

  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url === '/api/config') {
      return jsonResponse(options.config, 200);
    }
    if (url === '/api/auth/me') {
      return jsonResponse(
        {
          authenticated: true,
          user: { username },
          isSystemAdmin: permissions.includes('users.manage'),
          isSuperAdmin: permissions.length === ALL_PERMISSIONS.length,
          roles: [],
          permissions: [...permissions],
          expiresAt: '2026-12-30T17:00:00.000Z',
        },
        200,
      );
    }
    if (url === '/api/batches') {
      return jsonResponse({ items: [] }, 200);
    }
    if (url.startsWith('/api/certificates')) {
      return jsonResponse(
        {
          items: [],
          total: 0,
          page: 1,
          pageSize: 20,
          counts: {
            all: 0,
            unsent: 0,
            accepted: 0,
            attention: 0,
            ready: 0,
            invalid: 0,
            rejected: 0,
            error: 0,
            sending: 0,
          },
        },
        200,
      );
    }
    if (url === '/api/cslt/session') {
      options.onCsltSessionCalled?.();
      return jsonResponse(csltSession, 200);
    }
    if (url.startsWith('/api/cslt/catalogs/departments')) {
      return jsonResponse(
        {
          type: 'departments',
          source: 'static',
          fromCache: false,
          items: [{ khoaId: 0, name: 'Tất cả khoa (Toàn viện)' }],
        },
        200,
      );
    }
    if (url.startsWith('/api/cslt/batches')) {
      return jsonResponse({ csltEnv: csltSession.csltEnv, items: [] }, 200);
    }
    if (url.startsWith('/api/cslt/cases')) {
      return jsonResponse(
        {
          csltEnv: csltSession.csltEnv,
          items: [],
          total: 0,
          page: 1,
          pageSize: 20,
          counts: {
            all: 0,
            unsent: 0,
            sent: 0,
            attention: 0,
            checked_out: 0,
            extended: 0,
            invalid: 0,
            failed: 0,
            sending: 0,
          },
        },
        200,
      );
    }
    return jsonResponse({ ok: true }, 200);
  });
}

function FutureModulePage({
  descriptor,
}: {
  readonly descriptor: ModuleEnvBannerDescriptor;
}) {
  useModuleEnvBanner(descriptor);
  return <div data-testid="future-module-page">Phân hệ mở rộng tương lai</div>;
}

describe('Unified EnvBanner — 1 Banner đỏ Production duy nhất cho mọi phân hệ hiện tại & tương lai', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('1. APP_ENV=production & CSLT_ENV=production: trên /, /import và /cslt luôn chỉ có DUY NHẤT 1 banner đỏ trên cùng (không còn 2 banner chồng nhau)', async () => {
    mockAppFetch({
      config: GKSK_PROD_CONFIG,
      csltSession: CSLT_PROD_SESSION,
    });

    render(
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>,
    );

    // Trang Danh sách KSK Lái xe (/): đúng 1 banner đỏ GKSK và tên menu KSK Lái xe
    await screen.findByRole('heading', {
      name: /Danh sách & Đối soát GKSK Lái xe/i,
    });
    expect(screen.getByTestId('nav-link-gksk-list')).toHaveTextContent(
      'KSK Lái xe',
    );
    expect(screen.queryByTestId('nav-link-import')).not.toBeInTheDocument();
    const gkskBanners = screen.getAllByTestId('prod-env-banner');
    expect(gkskBanners).toHaveLength(1);
    expect(gkskBanners[0]).toHaveAttribute('data-env-module', 'gksk');
    expect(gkskBanners[0]).toHaveTextContent('Sở Y tế Đồng Nai');
    expect(gkskBanners[0]).toHaveTextContent('ksktd.dongnai.gov.vn');

    // Mở hộp thoại Import Excel ngay trên màn hình KSK Lái xe: vẫn đúng 1 banner đỏ GKSK
    fireEvent.click(screen.getByTestId('gksk-open-import-btn'));
    expect(await screen.findByTestId('gksk-import-modal')).toBeInTheDocument();
    expect(screen.getAllByTestId('prod-env-banner')).toHaveLength(1);
    expect(screen.getByTestId('prod-env-banner')).toHaveAttribute(
      'data-env-module',
      'gksk',
    );
    fireEvent.click(screen.getByTestId('gksk-import-close-btn'));

    // Chuyển sang Lưu trú CSLT (/cslt): chỉ có DUY NHẤT 1 banner đỏ trên cùng mang nội dung CSLT BCA, 0 banner trùng lặp
    fireEvent.click(screen.getByTestId('nav-link-cslt'));
    await screen.findByTestId('cslt-page');

    await waitFor(() => {
      const banners = screen.getAllByTestId('prod-env-banner');
      expect(banners).toHaveLength(1);
      expect(banners[0]).toHaveAttribute('data-env-module', 'cslt');
    });
    const csltBanner = screen.getByTestId('prod-env-banner');
    expect(csltBanner).toHaveTextContent('CSLT BỘ CÔNG AN');
    expect(csltBanner).toHaveTextContent('CSLT_ENV: PRODUCTION');
    expect(csltBanner).toHaveTextContent('api-tbltkbtt.bocongan.gov.vn');
    expect(csltBanner).toHaveTextContent('CSLT ID: 1000227');
    expect(csltBanner).toHaveTextContent('CSYT: 75009');
    expect(
      screen.queryByTestId('cslt-prod-env-banner'),
    ).not.toBeInTheDocument();
  });

  it('2. APP_ENV=production & CSLT_ENV=demo: ở GKSK hiện 1 banner đỏ SYT; chuyển sang /cslt ẩn hoàn toàn banner đỏ vì CSLT đang DEMO', async () => {
    mockAppFetch({
      config: GKSK_PROD_CONFIG,
      csltSession: CSLT_DEMO_SESSION,
    });

    render(
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>,
    );

    await screen.findByRole('heading', {
      name: /Danh sách & Đối soát GKSK Lái xe/i,
    });
    expect(screen.getAllByTestId('prod-env-banner')).toHaveLength(1);
    expect(screen.getByTestId('prod-env-banner')).toHaveAttribute(
      'data-env-module',
      'gksk',
    );

    fireEvent.click(screen.getByTestId('nav-link-cslt'));
    await screen.findByTestId('cslt-page');
    await waitFor(() => {
      expect(screen.getByTestId('cslt-env-badge')).toHaveTextContent('[DEMO]');
    });

    expect(screen.queryByTestId('prod-env-banner')).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('cslt-prod-env-banner'),
    ).not.toBeInTheDocument();
    // Huy hiệu cạnh logo trên topbar đồng bộ về DEMO theo CSLT_ENV
    expect(screen.getByTestId('header-env-badge')).toHaveTextContent('DEMO');
    expect(screen.getByTestId('header-env-badge')).toHaveAttribute(
      'data-env-module',
      'cslt',
    );

    // Quay lại GKSK -> banner đỏ GKSK và huy hiệu PRODUCTION xuất hiện lại đồng bộ
    fireEvent.click(screen.getByTestId('nav-link-gksk-list'));
    await screen.findByRole('heading', {
      name: /Danh sách & Đối soát GKSK Lái xe/i,
    });
    expect(screen.getAllByTestId('prod-env-banner')).toHaveLength(1);
    expect(screen.getByTestId('prod-env-banner')).toHaveAttribute(
      'data-env-module',
      'gksk',
    );
    expect(screen.getByTestId('header-env-badge')).toHaveTextContent(
      'PRODUCTION',
    );
  });

  it('3. APP_ENV=test & CSLT_ENV=production: ở GKSK không hiện banner đỏ; chuyển sang /cslt hiện đúng 1 banner đỏ CSLT trên cùng', async () => {
    mockAppFetch({
      config: GKSK_TEST_CONFIG,
      csltSession: CSLT_PROD_SESSION,
    });

    render(
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>,
    );

    await screen.findByRole('heading', {
      name: /Danh sách & Đối soát GKSK Lái xe/i,
    });
    expect(screen.queryByTestId('prod-env-banner')).not.toBeInTheDocument();
    expect(screen.getByTestId('header-env-badge')).toHaveTextContent('Kiểm thử');

    fireEvent.click(screen.getByTestId('nav-link-cslt'));
    await screen.findByTestId('cslt-page');

    await waitFor(() => {
      const banners = screen.getAllByTestId('prod-env-banner');
      expect(banners).toHaveLength(1);
      expect(banners[0]).toHaveAttribute('data-env-module', 'cslt');
    });
    // Huy hiệu cạnh logo trên topbar tự đồng bộ sang PRODUCTION theo CSLT_ENV
    expect(screen.getByTestId('header-env-badge')).toHaveTextContent(
      'PRODUCTION',
    );
    expect(screen.getByTestId('header-env-badge')).toHaveAttribute(
      'data-env-module',
      'cslt',
    );
    expect(screen.getByTestId('cslt-env-badge')).toHaveTextContent(
      '[PRODUCTION]',
    );
  });

  it('4. Mở rộng cho phân hệ tương lai (<MOD>_ENV): dùng chung 1 EnvBanner duy nhất qua useModuleEnvBanner và tự hoàn tác khi rời trang', () => {
    const futureProdBanner: ModuleEnvBannerDescriptor = {
      moduleKey: 'bhxh_xml',
      isProduction: true,
      title: 'MÔI TRƯỜNG SẢN XUẤT (PRODUCTION) — GIÁM ĐỊNH BHXH:',
      description: 'Dữ liệu sẽ đẩy chính thức lên Cổng Giám định BHXH.',
      chips: ['CSYT: 75009', 'BHXH_ENV: PRODUCTION', 'gdbhyt.baohiemxahoi.gov.vn'],
    };

    const futureDemoBanner: ModuleEnvBannerDescriptor = {
      ...futureProdBanner,
      isProduction: false,
    };

    const { rerender } = render(
      <EnvBannerProvider>
        <EnvBanner config={GKSK_PROD_CONFIG} />
        <FutureModulePage descriptor={futureProdBanner} />
      </EnvBannerProvider>,
    );

    const banners = screen.getAllByTestId('prod-env-banner');
    expect(banners).toHaveLength(1);
    expect(banners[0]).toHaveAttribute('data-env-module', 'bhxh_xml');
    expect(banners[0]).toHaveTextContent('GIÁM ĐỊNH BHXH');
    expect(banners[0]).toHaveTextContent('BHXH_ENV: PRODUCTION');

    // Khi <MOD>_ENV=test/demo -> ẩn hoàn toàn dù APP_ENV=production
    rerender(
      <EnvBannerProvider>
        <EnvBanner config={GKSK_PROD_CONFIG} />
        <FutureModulePage descriptor={futureDemoBanner} />
      </EnvBannerProvider>,
    );
    expect(screen.queryByTestId('prod-env-banner')).not.toBeInTheDocument();

    // Khi unmount phân hệ mới (rời về trang mặc định) -> quay lại banner GKSK theo APP_ENV
    rerender(
      <EnvBannerProvider>
        <EnvBanner config={GKSK_PROD_CONFIG} />
      </EnvBannerProvider>,
    );
    expect(screen.getAllByTestId('prod-env-banner')).toHaveLength(1);
    expect(screen.getByTestId('prod-env-banner')).toHaveAttribute(
      'data-env-module',
      'gksk',
    );
  });

  it('5. RBAC: user chỉ có gksk.view ẩn menu CSLT và KHÔNG gọi /api/cslt/session; user chỉ có cslt.view tự vào /cslt và chỉ thấy 1 banner đỏ theo CSLT_ENV', async () => {
    let csltSessionCalls = 0;
    mockAppFetch({
      config: GKSK_PROD_CONFIG,
      csltSession: CSLT_PROD_SESSION,
      username: 'nv_gksk_only',
      permissions: ['gksk.view'],
      onCsltSessionCalled: () => {
        csltSessionCalls += 1;
      },
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>,
    );

    await screen.findByRole('heading', {
      name: /Danh sách & Đối soát GKSK Lái xe/i,
    });
    expect(screen.queryByTestId('nav-link-cslt')).not.toBeInTheDocument();
    expect(screen.getAllByTestId('prod-env-banner')).toHaveLength(1);
    expect(screen.getByTestId('prod-env-banner')).toHaveAttribute(
      'data-env-module',
      'gksk',
    );
    expect(csltSessionCalls).toBe(0);
    unmount();

    // User chỉ có quyền cslt.view (thiếu gksk.view & gksk.import) -> tự redirect vào /cslt
    vi.restoreAllMocks();
    mockAppFetch({
      config: GKSK_TEST_CONFIG,
      csltSession: CSLT_PROD_SESSION,
      username: 'nv_cslt_only',
      permissions: ['cslt.view'],
    });

    render(
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>,
    );

    await screen.findByTestId('cslt-page');
    expect(screen.queryByTestId('nav-link-gksk-list')).not.toBeInTheDocument();
    expect(screen.queryByTestId('nav-link-import')).not.toBeInTheDocument();
    expect(screen.getByTestId('nav-link-cslt')).toBeInTheDocument();

    await waitFor(() => {
      const banners = screen.getAllByTestId('prod-env-banner');
      expect(banners).toHaveLength(1);
      expect(banners[0]).toHaveAttribute('data-env-module', 'cslt');
    });
    expect(
      screen.queryByTestId('cslt-prod-env-banner'),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('brand-title')).toHaveTextContent(APP_BRAND.name);
    expect(screen.getByTestId('app-brand-logo')).toBeInTheDocument();
  });

  it('6. Đồng bộ nhận diện chung (BrandLogo SVG + tên nền tảng + banner Login cấp platform) trên toàn bộ màn hình', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/config') {
        return jsonResponse(GKSK_PROD_CONFIG, 200);
      }
      if (url === '/api/auth/me') {
        return jsonResponse(
          { error: { code: 'UNAUTHORIZED', message: 'Chưa đăng nhập.' } },
          401,
        );
      }
      return jsonResponse({ ok: true }, 200);
    });

    render(
      <MemoryRouter initialEntries={['/login']}>
        <App />
      </MemoryRouter>,
    );

    const loginBanner = await screen.findByTestId('login-brand-banner');
    expect(loginBanner).toHaveTextContent(APP_BRAND.name);
    expect(loginBanner).toHaveTextContent(APP_BRAND.tagline);
    expect(screen.getByTestId('app-brand-logo')).toBeInTheDocument();

    const prodBanners = screen.getAllByTestId('prod-env-banner');
    expect(prodBanners).toHaveLength(1);
    expect(prodBanners[0]).toHaveAttribute('data-env-module', 'platform');
    expect(prodBanners[0]).toHaveTextContent('MÔI TRƯỜNG SẢN XUẤT (PRODUCTION)');
    expect(prodBanners[0]).toHaveTextContent('CSYT: 75009');
  });

  it('7. RBAC 0 quyền (NoPermissionPage) khi APP_ENV=production hiển thị banner cấp platform thay vì GKSK', async () => {
    mockAppFetch({
      config: GKSK_PROD_CONFIG,
      username: 'nv_khong_quyen',
      permissions: [],
    });

    render(
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>,
    );

    await screen.findByTestId('no-permission-page');
    const banners = screen.getAllByTestId('prod-env-banner');
    expect(banners).toHaveLength(1);
    expect(banners[0]).toHaveAttribute('data-env-module', 'platform');
    expect(banners[0]).not.toHaveTextContent('GKSK LÁI XE');
  });

  it('8. Đổi nóng CSLT_ENV (demo -> production) trong SystemAdminModal tự đồng bộ banner đỏ, huy hiệu Topbar và tải lại danh sách HSBA CSLT', async () => {
    let currentCsltEnv: 'demo' | 'production' = 'demo';
    let csltCasesCalls = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/config') {
        return jsonResponse(GKSK_TEST_CONFIG, 200);
      }
      if (url === '/api/auth/me') {
        return jsonResponse(
          {
            authenticated: true,
            user: { username: 'admin' },
            isSystemAdmin: true,
            isSuperAdmin: true,
            roles: [],
            permissions: [...ALL_PERMISSIONS],
            expiresAt: '2026-12-30T17:00:00.000Z',
          },
          200,
        );
      }
      if (url === '/api/cslt/session') {
        return jsonResponse(
          currentCsltEnv === 'production'
            ? CSLT_PROD_SESSION
            : CSLT_DEMO_SESSION,
          200,
        );
      }
      if (url.startsWith('/api/cslt/catalogs/departments')) {
        return jsonResponse(
          {
            type: 'departments',
            source: 'static',
            fromCache: false,
            items: [{ khoaId: 0, name: 'Tất cả khoa (Toàn viện)' }],
          },
          200,
        );
      }
      if (url.startsWith('/api/cslt/batches')) {
        return jsonResponse({ csltEnv: currentCsltEnv, items: [] }, 200);
      }
      if (url.startsWith('/api/cslt/cases')) {
        csltCasesCalls += 1;
        return jsonResponse(
          {
            csltEnv: currentCsltEnv,
            items: [],
            total: 0,
            page: 1,
            pageSize: 20,
            counts: {
              all: 0,
              unsent: 0,
              sent: 0,
              attention: 0,
              checked_out: 0,
              extended: 0,
              invalid: 0,
              failed: 0,
              sending: 0,
            },
          },
          200,
        );
      }
      if (url === '/api/system/gksk-config') {
        return jsonResponse(
          {
            config: {
              baseUrl: 'http://127.0.0.1:4010',
              baseUrlHost: '127.0.0.1:4010',
              username: '75009',
              facilityId: '75009',
              facilityName: 'TEST',
              senderId: '75009',
              hasPassword: true,
              passwordLength: 4,
            },
          },
          200,
        );
      }
      if (url === '/api/system/cslt-config' && (!init?.method || init.method === 'GET')) {
        return jsonResponse(
          {
            config: {
              hisApiServerUrl: 'http://127.0.0.1:4010',
              hisTimeoutMs: 60000,
              hasHisApiKey: false,
              hisConfigured: true,
              csltEnv: currentCsltEnv,
              csltBaseUrl: 'https://api-kbtt.ai-vlab.com',
              csltBaseUrlHost: 'api-kbtt.ai-vlab.com',
              hasBasicAuthToken: true,
              hasBasicAuthRefresh: true,
              csltConfigured: true,
              csltTimeoutMs: 30000,
              csltBatchSize: 50,
              activeCsltSessionCount: 0,
            },
          },
          200,
        );
      }
      if (url === '/api/system/cslt-config' && init?.method === 'PUT') {
        currentCsltEnv = 'production';
        return jsonResponse(
          {
            ok: true,
            reloadedFromEnv: false,
            envPersisted: true,
            sessionsRevokedCount: 0,
            catalogCacheCleared: true,
            config: {
              hisApiServerUrl: 'http://127.0.0.1:4010',
              hisTimeoutMs: 60000,
              hasHisApiKey: false,
              hisConfigured: true,
              csltEnv: 'production',
              csltBaseUrl: 'https://api-tbltkbtt.bocongan.gov.vn',
              csltBaseUrlHost: 'api-tbltkbtt.bocongan.gov.vn',
              hasBasicAuthToken: true,
              hasBasicAuthRefresh: true,
              csltConfigured: true,
              csltTimeoutMs: 30000,
              csltBatchSize: 50,
              activeCsltSessionCount: 0,
            },
            message: 'Đã chuyển nóng sang production.',
          },
          200,
        );
      }
      return jsonResponse({ ok: true }, 200);
    });

    render(
      <MemoryRouter initialEntries={['/cslt']}>
        <App />
      </MemoryRouter>,
    );

    await screen.findByTestId('cslt-page');
    await waitFor(() => {
      expect(screen.getByTestId('header-env-badge')).toHaveTextContent('DEMO');
    });
    expect(screen.queryByTestId('prod-env-banner')).not.toBeInTheDocument();
    const casesCallsBeforeSwitch = csltCasesCalls;

    fireEvent.click(screen.getByTestId('open-system-admin-btn'));
    const envSelect = await screen.findByTestId('cslt-cfg-env-select');
    fireEvent.change(envSelect, { target: { value: 'production' } });
    fireEvent.click(screen.getByTestId('save-cslt-config-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('prod-env-banner')).toHaveAttribute(
        'data-env-module',
        'cslt',
      );
      expect(screen.getByTestId('header-env-badge')).toHaveTextContent(
        'PRODUCTION',
      );
      expect(csltCasesCalls).toBeGreaterThan(casesCallsBeforeSwitch);
    });
  });
});
