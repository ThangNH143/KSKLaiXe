import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ALL_PERMISSIONS } from '@gksk/shared';
import {
  CSRF_HEADER_NAME,
  CSRF_HEADER_VALUE,
  listCertificates,
  setUnauthorizedHandler,
  type PublicConfig,
} from './api';
import { APP_BRAND } from './branding';
import { App } from './App';
import { EnvBanner } from './components/EnvBanner';

const TEST_CONFIG: PublicConfig = {
  appEnv: 'test',
  facilityId: '75001',
  facilityName: 'Benh vien Da khoa Dong Nai',
  baseUrlHost: '127.0.0.1:4010',
};

const PROD_CONFIG: PublicConfig = {
  appEnv: 'production',
  facilityId: '75001',
  facilityName: 'Benh vien Da khoa Dong Nai',
  baseUrlHost: 'gksk.dongnai.gov.vn',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('S13 — EnvBanner, LoginPage và khung ứng dụng (App Shell)', () => {
  afterEach(() => {
    setUnauthorizedHandler(null);
    vi.restoreAllMocks();
  });

  it('1. EnvBanner hiển thị banner đỏ khi appEnv=production và KHÔNG hiển thị khi appEnv=test', () => {
    const { rerender } = render(<EnvBanner config={TEST_CONFIG} />);
    expect(screen.queryByTestId('prod-env-banner')).not.toBeInTheDocument();

    rerender(<EnvBanner config={PROD_CONFIG} />);
    const banner = screen.getByTestId('prod-env-banner');
    expect(banner).toBeInTheDocument();
    expect(banner).toHaveAttribute('role', 'alert');
    expect(banner).toHaveTextContent('MÔI TRƯỜNG SẢN XUẤT (PRODUCTION)');
    expect(banner).toHaveTextContent('75001');
    expect(banner).toHaveTextContent('Benh vien Da khoa Dong Nai');
  });

  it('2. Luồng đăng nhập sai báo lỗi rõ ràng, đăng nhập đúng vào trang Danh sách & Đối soát với đúng 2 mục menu (không có Nhập liệu)', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url === '/api/config') {
          return jsonResponse(TEST_CONFIG, 200);
        }
        if (url === '/api/auth/me') {
          return jsonResponse(
            { error: { code: 'UNAUTHORIZED', message: 'Chưa đăng nhập.' } },
            401,
          );
        }
        if (url === '/api/auth/login') {
          const headers = new Headers(init?.headers);
          expect(headers.get(CSRF_HEADER_NAME)).toBe(CSRF_HEADER_VALUE);
          const body = JSON.parse(String(init?.body ?? '{}')) as {
            username?: string;
            password?: string;
          };
          if (body.username === 'admin' && body.password === 'correct-pass') {
            return jsonResponse(
              {
                authenticated: true,
                user: { username: 'admin' },
                isSystemAdmin: true,
                isSuperAdmin: true,
                roles: [
                  { id: 1, code: 'super_admin', name: 'Quản trị hệ thống' },
                ],
                permissions: [...ALL_PERMISSIONS],
                expiresAt: '2026-11-25T17:00:00.000Z',
              },
              200,
            );
          }
          return jsonResponse(
            {
              error: {
                code: 'INVALID_CREDENTIALS',
                message: 'Tên đăng nhập hoặc mật khẩu không đúng.',
              },
            },
            401,
          );
        }
        return jsonResponse({ ok: true }, 200);
      });

    render(
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>,
    );

    // Chưa đăng nhập -> tự chuyển về trang Đăng nhập với logo/tên chung và hiển thị mã CSYT
    const loginHeading = await screen.findByRole('heading', {
      name: /Đăng nhập hệ thống/i,
    });
    expect(loginHeading).toBeInTheDocument();
    expect(screen.getByTestId('login-brand-banner')).toHaveTextContent(
      APP_BRAND.name,
    );
    expect(screen.getByTestId('app-brand-logo')).toBeInTheDocument();
    expect(screen.getByTestId('login-facility-info')).toHaveTextContent('75001');
    expect(screen.queryByTestId('prod-env-banner')).not.toBeInTheDocument();

    // Thử sai mật khẩu -> hiển thị thông báo lỗi
    fireEvent.change(screen.getByLabelText('Tên đăng nhập'), {
      target: { value: 'admin' },
    });
    fireEvent.change(screen.getByLabelText('Mật khẩu'), {
      target: { value: 'wrong-pass' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));

    const errBox = await screen.findByTestId('login-error');
    expect(errBox).toHaveTextContent('Tên đăng nhập hoặc mật khẩu không đúng.');

    // Nhập đúng mật khẩu -> vào trang Danh sách & Đối soát
    fireEvent.change(screen.getByLabelText('Mật khẩu'), {
      target: { value: 'correct-pass' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));

    const mainHeading = await screen.findByRole('heading', {
      name: /Danh sách & Đối soát GKSK Lái xe/i,
    });
    expect(mainHeading).toBeInTheDocument();
    expect(screen.getByTestId('brand-title')).toHaveTextContent(APP_BRAND.name);
    expect(screen.getByTestId('app-brand-logo')).toBeInTheDocument();
    expect(screen.getByTestId('header-facility-info')).toHaveTextContent('75001');
    expect(screen.getByTestId('current-username')).toHaveTextContent('admin');
    expect(screen.queryByTestId('prod-env-banner')).not.toBeInTheDocument();

    // Kiểm tra thanh điều hướng có đúng 2 mục theo phân hệ: KSK Lái xe (/) và Lưu trú (CSLT) (/cslt) — không có Nhập liệu hay Import Excel rời
    const nav = screen.getByRole('navigation', { name: 'Điều hướng chính' });
    const navLinks = Array.from(nav.querySelectorAll('a'));
    expect(navLinks).toHaveLength(2);
    expect(navLinks[0]).toHaveTextContent('KSK Lái xe');
    expect(navLinks[0]).toHaveAttribute('aria-current', 'page');
    expect(navLinks[1]).toHaveTextContent('Lưu trú (CSLT)');
    expect(nav.textContent).not.toMatch(/Nhập liệu/i);
    expect(screen.queryByTestId('nav-link-import')).not.toBeInTheDocument();

    // Mở hộp thoại Import Excel ngay trên màn hình KSK Lái xe
    fireEvent.click(screen.getByTestId('gksk-open-import-btn'));
    expect(await screen.findByTestId('gksk-import-modal')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('gksk-import-close-btn'));
    expect(screen.queryByTestId('gksk-import-modal')).not.toBeInTheDocument();

    expect(fetchSpy).toHaveBeenCalled();
  });

  it('3. Khi phiên hết hạn (HTTP 401 từ API nghiệp vụ) tự động chuyển về trang đăng nhập và hiển thị thông báo', async () => {
    let certCalls = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/config') {
        return jsonResponse(PROD_CONFIG, 200);
      }
      if (url === '/api/auth/me') {
        return jsonResponse(
          {
            authenticated: true,
            user: { username: 'admin' },
            isSystemAdmin: true,
            isSuperAdmin: true,
            roles: [
              { id: 1, code: 'super_admin', name: 'Quản trị hệ thống' },
            ],
            permissions: [...ALL_PERMISSIONS],
            expiresAt: '2026-11-25T17:00:00.000Z',
          },
          200,
        );
      }
      if (url.startsWith('/api/certificates')) {
        certCalls += 1;
        if (certCalls === 1) {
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
        return jsonResponse(
          {
            error: {
              code: 'UNAUTHORIZED',
              message: 'Phiên đăng nhập đã hết hạn.',
            },
          },
          401,
        );
      }
      return jsonResponse({ ok: true }, 200);
    });

    render(
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>,
    );

    // Đang ở trang chính và ở chế độ production -> banner đỏ phải hiển thị
    expect(
      await screen.findByRole('heading', {
        name: /Danh sách & Đối soát GKSK Lái xe/i,
      }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('prod-env-banner')).toBeInTheDocument();

    // Một lời gọi API nghiệp vụ trả HTTP 401 -> tự động quay về trang đăng nhập
    await act(async () => {
      await expect(listCertificates()).rejects.toMatchObject({ status: 401 });
    });

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /Đăng nhập hệ thống/i }),
      ).toBeInTheDocument();
    });
    expect(screen.getByTestId('session-notice')).toHaveTextContent(
      'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
    );
    expect(screen.getByTestId('prod-env-banner')).toBeInTheDocument();
  });

  it('4. Hộp thoại Hệ thống & Tài khoản (SystemAdminModal): Kiểm tra kết nối SYT/Database, Quản trị người dùng và Đổi mật khẩu cá nhân', async () => {
    const usersStore = [
      {
        id: 1,
        username: 'admin',
        fullName: 'Quản trị viên CSYT',
        isActive: true,
        createdAt: '2026-11-27T01:00:00.000Z',
        updatedAt: '2026-11-27T01:00:00.000Z',
      },
    ];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/config') {
        return jsonResponse(PROD_CONFIG, 200);
      }
      if (url === '/api/auth/me') {
        return jsonResponse(
          {
            authenticated: true,
            user: { username: 'admin' },
            isSystemAdmin: true,
            isSuperAdmin: true,
            roles: [
              { id: 1, code: 'super_admin', name: 'Quản trị hệ thống' },
            ],
            permissions: [...ALL_PERMISSIONS],
            expiresAt: '2026-11-27T17:00:00.000Z',
          },
          200,
        );
      }
      if (url === '/api/roles') {
        return jsonResponse(
          {
            items: [
              {
                id: 1,
                code: 'super_admin',
                name: 'Quản trị hệ thống',
                description: 'Khóa cứng',
                isSystem: true,
                permissions: [...ALL_PERMISSIONS],
                userCount: 1,
                createdAt: '2026-12-28T00:00:00.000Z',
                updatedAt: '2026-12-28T00:00:00.000Z',
              },
            ],
          },
          200,
        );
      }
      if (url === '/api/system/gksk-config' && (!init?.method || init.method === 'GET')) {
        return jsonResponse(
          {
            config: {
              baseUrl: 'https://ksktd.dongnai.gov.vn',
              baseUrlHost: 'ksktd.dongnai.gov.vn',
              username: '75009',
              facilityId: '75009',
              facilityName: 'BENH VIEN DA KHOA KHU VUC LONG KHANH',
              senderId: '75009',
              hasPassword: true,
              passwordLength: 14,
            },
          },
          200,
        );
      }
      if (url === '/api/system/gksk-config' && init?.method === 'PUT') {
        return jsonResponse(
          {
            ok: true,
            reloadedFromEnv: false,
            envPersisted: true,
            config: {
              baseUrl: 'https://ksktd.dongnai.gov.vn',
              baseUrlHost: 'ksktd.dongnai.gov.vn',
              username: '75009',
              facilityId: '75009',
              facilityName: 'BENH VIEN DA KHOA KHU VUC LONG KHANH',
              senderId: '75009',
              hasPassword: true,
              passwordLength: 16,
            },
            message:
              'Đã cập nhật nóng cấu hình CSYT (Tài khoản: 75009, sender_id: 75009, mật khẩu mới: 16 ký tự) và lưu an toàn vào file .env.',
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
              hasHisApiKey: true,
              hisConfigured: true,
              csltEnv: 'demo',
              csltBaseUrl: 'http://127.0.0.1:4010',
              csltBaseUrlHost: '127.0.0.1:4010',
              hasBasicAuthToken: true,
              hasBasicAuthRefresh: true,
              csltConfigured: true,
              csltTimeoutMs: 30000,
              csltBatchSize: 50,
              activeCsltSessionCount: 1,
            },
          },
          200,
        );
      }
      if (url === '/api/system/cslt-config' && init?.method === 'PUT') {
        return jsonResponse(
          {
            ok: true,
            reloadedFromEnv: false,
            envPersisted: true,
            sessionsRevokedCount: 1,
            catalogCacheCleared: true,
            config: {
              hisApiServerUrl: 'http://127.0.0.1:4010',
              hisTimeoutMs: 60000,
              hasHisApiKey: true,
              hisConfigured: true,
              csltEnv: 'demo',
              csltBaseUrl: 'http://127.0.0.1:4010',
              csltBaseUrlHost: '127.0.0.1:4010',
              hasBasicAuthToken: true,
              hasBasicAuthRefresh: true,
              csltConfigured: true,
              csltTimeoutMs: 30000,
              csltBatchSize: 25,
              activeCsltSessionCount: 0,
            },
            message:
              'Đã cập nhật nóng cấu hình HIS/CSLT (CSLT_ENV=demo, batchSize=25), thu hồi 1 phiên CSLT.',
          },
          200,
        );
      }
      if (url === '/api/system/check-connection') {
        return jsonResponse(
          {
            ok: true,
            checkedAt: '2026-11-27T02:00:00.000Z',
            database: {
              ok: true,
              kind: 'mssql',
              tables: [
                'gksk_schema_migrations',
                'gksk_import_batches',
                'gksk_certificates',
                'gksk_submissions',
                'gksk_users',
              ],
              userCount: usersStore.length,
              batchCount: 2,
              certificateCount: 15,
              message: 'Kết nối MSSQL thành công (5 bảng gksk_* sẵn sàng).',
            },
            sytGateway: {
              ok: true,
              facilityId: '75009',
              facilityName: 'BENH VIEN DA KHOA KHU VUC LONG KHANH',
              username: '75009',
              senderId: '75009',
              baseUrlHost: 'ksktd.dongnai.gov.vn',
              httpStatus: 200,
              resCode: 'CM_SUCCESS',
              resMsg: 'Đăng nhập thành công',
              durationMinutes: 720,
              expiresAt: '2026-11-27T14:00:00.000Z',
              message:
                'Đăng nhập tài khoản CSYT 75009 lên Cổng Sở Y tế (ksktd.dongnai.gov.vn) thành công (hiệu lực token 720 phút).',
              loginStep: {
                ok: true,
                endpoint: 'POST /api/auth/login',
                httpStatus: 200,
                resCode: 'CM_SUCCESS',
                resMsg: 'Đăng nhập thành công',
                message:
                  'Bước 1 (Đăng nhập CSYT "75009"): Thành công HTTP 200 (CM_SUCCESS), cấp Bearer Token hiệu lực 720 phút.',
              },
              apiPermissionStep: {
                ok: true,
                endpoint: 'GET /api/platform/gksk-lai-xe/status',
                httpStatus: 404,
                resCode: 'CM_INVALID_REQUEST',
                resMsg: 'Không tìm thấy gói tin GKSK lái xe với msg_id này.',
                message:
                  'Bước 2 (Quyền API GKSK Lái xe & sender_id="75009"): Hợp lệ (HTTP 404 CM_INVALID_REQUEST). Sẵn sàng đẩy giấy GKSK lái xe!',
              },
            },
          },
          200,
        );
      }
      if (url === '/api/users' && (!init?.method || init.method === 'GET')) {
        return jsonResponse({ items: usersStore }, 200);
      }
      if (url === '/api/users' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body ?? '{}')) as {
          username: string;
          fullName?: string;
        };
        const newUser = {
          id: usersStore.length + 1,
          username: body.username,
          fullName: body.fullName ?? '',
          isActive: true,
          createdAt: '2026-11-27T02:01:00.000Z',
          updatedAt: '2026-11-27T02:01:00.000Z',
        };
        usersStore.push(newUser);
        return jsonResponse({ user: newUser, created: true }, 201);
      }
      if (url === '/api/auth/change-password' && init?.method === 'POST') {
        return jsonResponse(
          { ok: true, message: 'Đã cập nhật mật khẩu mới thành công.' },
          200,
        );
      }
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
    });

    render(
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>,
    );

    const openBtn = await screen.findByTestId('open-system-admin-btn');
    fireEvent.click(openBtn);

    expect(screen.getByTestId('system-admin-modal')).toBeInTheDocument();

    // Tab 1: Kiểm tra kết nối SYT & DB + Cập nhật nóng tài khoản CSYT
    fireEvent.change(screen.getByTestId('csyt-password-input'), {
      target: { value: 'MasterFlow#New2026' },
    });
    fireEvent.click(screen.getByTestId('save-gksk-config-btn'));
    expect(
      await screen.findByTestId('conn-config-notice'),
    ).toHaveTextContent('Đã cập nhật nóng cấu hình CSYT');
    const connResult = await screen.findByTestId('conn-check-result');
    expect(connResult).toHaveTextContent('Kết nối MSSQL thành công');
    expect(connResult).toHaveTextContent('75009');
    expect(connResult).toHaveTextContent('ksktd.dongnai.gov.vn');
    expect(screen.getByTestId('conn-syt-step1')).toHaveTextContent(
      'POST /api/auth/login',
    );
    expect(screen.getByTestId('conn-syt-step2')).toHaveTextContent(
      'GET /api/platform/gksk-lai-xe/status',
    );

    // Khung cấu hình nóng HIS & Cổng CSLT hiện cho admin và cập nhật thành công
    expect(screen.getByTestId('cslt-config-form')).toBeInTheDocument();
    fireEvent.change(screen.getByTestId('cslt-cfg-batch-size-input'), {
      target: { value: '25' },
    });
    fireEvent.click(screen.getByTestId('save-cslt-config-btn'));
    expect(
      await screen.findByTestId('cslt-config-notice'),
    ).toHaveTextContent('Đã cập nhật nóng cấu hình HIS/CSLT');

    // Tab 2: Quản trị người dùng -> thêm user thangnh
    fireEvent.click(screen.getByTestId('sys-tab-users'));
    await screen.findByTestId('users-table');

    fireEvent.change(screen.getByTestId('new-user-username-input'), {
      target: { value: 'thangnh' },
    });
    fireEvent.change(screen.getByTestId('new-user-fullname-input'), {
      target: { value: 'Nguyễn Hoàng Thắng' },
    });
    fireEvent.change(screen.getByTestId('new-user-password-input'), {
      target: { value: 'Thang@2026' },
    });
    fireEvent.click(screen.getByTestId('save-user-btn'));

    expect(
      await screen.findByTestId('user-admin-notice'),
    ).toHaveTextContent('thangnh');
    expect(screen.getByTestId('user-row-thangnh')).toBeInTheDocument();

    // Tab 3: Đổi mật khẩu cá nhân
    fireEvent.click(screen.getByTestId('sys-tab-password'));
    fireEvent.change(screen.getByTestId('own-current-password-input'), {
      target: { value: 'OldPass123' },
    });
    fireEvent.change(screen.getByTestId('own-next-password-input'), {
      target: { value: 'NewPass456' },
    });
    fireEvent.change(screen.getByTestId('own-confirm-password-input'), {
      target: { value: 'NewPass456' },
    });
    fireEvent.click(screen.getByTestId('submit-change-password-btn'));

    expect(
      await screen.findByTestId('change-pass-notice'),
    ).toHaveTextContent('Đã cập nhật mật khẩu mới thành công.');
  });

  it('5. Tài khoản nhân viên thường (không thuộc admin, thangnh, kienvd) chỉ thấy nút Đổi mật khẩu và bị ẩn hoàn toàn chức năng Hệ thống & Cấu hình nóng CSYT', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/config') {
        return jsonResponse(PROD_CONFIG, 200);
      }
      if (url === '/api/auth/me') {
        return jsonResponse(
          {
            authenticated: true,
            user: { username: 'nhanvien_khth' },
            isSystemAdmin: false,
            isSuperAdmin: false,
            roles: [
              { id: 3, code: 'gksk_staff', name: 'Nhân viên GKSK Lái xe' },
            ],
            permissions: [
              'gksk.view',
              'gksk.import',
              'gksk.export',
              'gksk.send',
              'gksk.delete',
            ],
            expiresAt: '2026-11-27T17:00:00.000Z',
          },
          200,
        );
      }
      if (url === '/api/auth/change-password' && init?.method === 'POST') {
        return jsonResponse(
          { ok: true, message: 'Đã cập nhật mật khẩu mới thành công.' },
          200,
        );
      }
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
    });

    render(
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>,
    );

    const openBtn = await screen.findByTestId('open-system-admin-btn');
    expect(openBtn).toHaveTextContent('🔑 Đổi mật khẩu');
    expect(openBtn).not.toHaveTextContent('Hệ thống & Tài khoản');

    fireEvent.click(openBtn);
    expect(screen.getByTestId('system-admin-modal')).toBeInTheDocument();

    // Ẩn hoàn toàn 2 tab Kiểm tra kết nối SYT & DB (kèm Cấu hình nóng CSYT + HIS/CSLT) và Quản trị người dùng
    expect(screen.queryByTestId('sys-tab-connection')).not.toBeInTheDocument();
    expect(screen.queryByTestId('sys-tab-users')).not.toBeInTheDocument();
    expect(screen.queryByTestId('csyt-config-form')).not.toBeInTheDocument();
    expect(screen.queryByTestId('cslt-config-form')).not.toBeInTheDocument();

    // Chỉ hiển thị duy nhất tab & form Đổi mật khẩu cá nhân
    expect(screen.getByTestId('sys-tab-password')).toBeInTheDocument();
    expect(screen.getByTestId('sys-panel-password')).toBeInTheDocument();

    fireEvent.change(screen.getByTestId('own-current-password-input'), {
      target: { value: 'StaffOld123' },
    });
    fireEvent.change(screen.getByTestId('own-next-password-input'), {
      target: { value: 'StaffNew456' },
    });
    fireEvent.change(screen.getByTestId('own-confirm-password-input'), {
      target: { value: 'StaffNew456' },
    });
    fireEvent.click(screen.getByTestId('submit-change-password-btn'));

    expect(
      await screen.findByTestId('change-pass-notice'),
    ).toHaveTextContent('Đã cập nhật mật khẩu mới thành công.');
  });

  it('6. Tài khoản 0 quyền hiển thị NoPermissionPage, ẩn toàn bộ menu nghiệp vụ nhưng vẫn đổi mật khẩu & đăng xuất được', async () => {
    let loggedOut = false;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/config') {
        return jsonResponse(TEST_CONFIG, 200);
      }
      if (url === '/api/auth/me') {
        return jsonResponse(
          {
            authenticated: true,
            user: { username: 'nv_chua_cap_quyen' },
            isSystemAdmin: false,
            isSuperAdmin: false,
            roles: [],
            permissions: [],
            expiresAt: '2026-12-28T17:00:00.000Z',
          },
          200,
        );
      }
      if (url === '/api/auth/logout' && init?.method === 'POST') {
        loggedOut = true;
        return jsonResponse({ ok: true }, 200);
      }
      return jsonResponse({ ok: true }, 200);
    });

    render(
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>,
    );

    expect(await screen.findByTestId('no-permission-page')).toBeInTheDocument();
    expect(screen.getByTestId('no-permission-page')).toHaveTextContent(
      'Tài khoản chưa được phân quyền',
    );
    expect(
      screen.queryByRole('navigation', { name: 'Điều hướng chính' }),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('open-system-admin-btn')).toHaveTextContent(
      '🔑 Đổi mật khẩu',
    );

    fireEvent.click(screen.getByTestId('no-perm-logout-btn'));
    await waitFor(() => expect(loggedOut).toBe(true));
    expect(
      await screen.findByRole('heading', { name: /Đăng nhập hệ thống/i }),
    ).toBeInTheDocument();
  });

  it('7. Tài khoản chỉ có gksk.view truy cập /cslt tự redirect về / và ẩn Import Excel & Lưu trú (CSLT)', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/config') {
        return jsonResponse(TEST_CONFIG, 200);
      }
      if (url === '/api/auth/me') {
        return jsonResponse(
          {
            authenticated: true,
            user: { username: 'gksk_viewer' },
            isSystemAdmin: false,
            isSuperAdmin: false,
            roles: [],
            permissions: ['gksk.view'],
            expiresAt: '2026-12-28T17:00:00.000Z',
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
      return jsonResponse({ ok: true }, 200);
    });

    render(
      <MemoryRouter initialEntries={['/cslt']}>
        <App />
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole('heading', {
        name: /Danh sách & Đối soát GKSK Lái xe/i,
      }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('nav-link-gksk-list')).toHaveTextContent(
      'KSK Lái xe',
    );
    expect(screen.queryByTestId('nav-link-import')).not.toBeInTheDocument();
    expect(screen.queryByTestId('gksk-open-import-btn')).not.toBeInTheDocument();
    expect(screen.queryByTestId('nav-link-cslt')).not.toBeInTheDocument();
  });

  it('8. Admin phụ chỉ có users.manage thấy nút Hệ thống & Tài khoản nhưng chỉ hiện tab Quản trị người dùng & Đổi mật khẩu', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/config') {
        return jsonResponse(TEST_CONFIG, 200);
      }
      if (url === '/api/auth/me') {
        return jsonResponse(
          {
            authenticated: true,
            user: { username: 'sub_admin' },
            isSystemAdmin: true,
            isSuperAdmin: false,
            roles: [],
            permissions: ['users.manage'],
            expiresAt: '2026-12-28T17:00:00.000Z',
          },
          200,
        );
      }
      if (url === '/api/users') {
        return jsonResponse({ items: [] }, 200);
      }
      if (url === '/api/roles') {
        return jsonResponse({ items: [] }, 200);
      }
      return jsonResponse({ ok: true }, 200);
    });

    render(
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>,
    );

    expect(await screen.findByTestId('no-permission-page')).toBeInTheDocument();
    const openBtn = screen.getByTestId('open-system-admin-btn');
    expect(openBtn).toHaveTextContent('⚙️ Hệ thống & Tài khoản');
    fireEvent.click(openBtn);

    expect(await screen.findByTestId('sys-panel-users')).toBeInTheDocument();
    expect(screen.queryByTestId('sys-tab-connection')).not.toBeInTheDocument();
    expect(screen.queryByTestId('sys-tab-roles')).not.toBeInTheDocument();
    expect(screen.getByTestId('sys-tab-users')).toBeInTheDocument();
    expect(screen.getByTestId('sys-tab-password')).toBeInTheDocument();
  });

  it('9. Tương thích ngược đường dẫn cũ /import: chuyển hướng về / và mở GkskImportModal nếu có gksk.import (không mở nếu thiếu)', async () => {
    let activePerms: string[] = ['gksk.view', 'gksk.import'];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/config') {
        return jsonResponse(TEST_CONFIG, 200);
      }
      if (url === '/api/auth/me') {
        return jsonResponse(
          {
            authenticated: true,
            user: { username: 'gksk_staff_user' },
            isSystemAdmin: false,
            isSuperAdmin: false,
            roles: [],
            permissions: activePerms,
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
      return jsonResponse({ ok: true }, 200);
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={['/import']}>
        <App />
      </MemoryRouter>,
    );

    expect(await screen.findByTestId('gksk-import-modal')).toBeInTheDocument();
    unmount();

    // User chỉ có gksk.view -> /import redirect về / và KHÔNG mở modal
    activePerms = ['gksk.view'];
    render(
      <MemoryRouter initialEntries={['/import']}>
        <App />
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole('heading', {
        name: /Danh sách & Đối soát GKSK Lái xe/i,
      }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('gksk-import-modal')).not.toBeInTheDocument();
  });
});
