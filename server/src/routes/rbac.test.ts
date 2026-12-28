import fs from 'node:fs';
import path from 'node:path';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import type { Express } from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import {
  ALL_PERMISSIONS,
  CSLT_PERMISSIONS,
  GKSK_PERMISSIONS,
  SUPER_ADMIN_ROLE_CODE,
  validatePermissionDependencies,
  type PermissionCode,
} from '@gksk/shared';
import {
  createApp,
  DEFAULT_TEST_LOGIN_PASSWORD,
  DEFAULT_TEST_LOGIN_USER,
  type CreateAppOptions,
} from '../app.js';

function createTestApp(options?: CreateAppOptions): Express {
  return createApp({
    bcryptRounds: 4,
    ...options,
  });
}
import type { CsltClient } from '../cslt/csltClient.js';
import { createCsltSessionStore } from '../cslt/csltSessionStore.js';
import { createInMemoryRepositories } from '../db/inMemoryRepo.js';
import { GKSK_TABLE_NAMES } from '../db/types.js';
import { createLogger } from '../logger.js';
import {
  CSRF_HEADER_VALUE,
  listExpressRoutes,
} from '../middleware/requireAuth.js';
import {
  createRbacService,
  ensureBootstrapRbac,
  RBAC_BOOTSTRAP_MARKER,
} from '../services/rbacService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function concretePath(routePath: string): string {
  return routePath.replace(/:([a-zA-Z0-9_]+)/g, (_match, paramName: string) => {
    if (paramName === 'jobId') {
      return 'test-job-id';
    }
    if (paramName === 'type') {
      return 'departments';
    }
    return '1';
  });
}

function sendDynamicRequest(
  target: ReturnType<typeof request> | ReturnType<typeof request.agent>,
  method: string,
  urlPath: string,
) {
  switch (method.toLowerCase()) {
    case 'get':
      return target.get(urlPath);
    case 'post':
      return target.post(urlPath);
    case 'put':
      return target.put(urlPath);
    case 'delete':
      return target.delete(urlPath);
    case 'patch':
      return target.patch(urlPath);
    default:
      throw new Error(`Unsupported HTTP method: ${method}`);
  }
}

async function loginAgent(
  app: Express,
  username = DEFAULT_TEST_LOGIN_USER,
  password = DEFAULT_TEST_LOGIN_PASSWORD,
) {
  const agent = request.agent(app);
  const res = await agent
    .post('/api/auth/login')
    .set('X-Requested-With', CSRF_HEADER_VALUE)
    .send({ username, password });
  return { agent, res };
}

function createLogCollector() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _enc, cb) {
      lines.push(chunk.toString('utf8'));
      cb();
    },
  });
  const logger = createLogger({ level: 'debug', destination: stream });
  const infoSpy = vi.spyOn(logger, 'info');
  return {
    logger,
    lines,
    infoSpy,
    getRaw(): string {
      return lines.join('');
    },
    getParsed(): Array<Record<string, unknown>> {
      return lines
        .join('')
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as Record<string, unknown>);
    },
  };
}

/**
 * Bảng ánh xạ chuẩn 100% 48 endpoint nghiệp vụ & quản trị sang mã quyền RBAC yêu cầu
 * theo đúng `docs/ARCHITECTURE.md §4`.
 */
const EXPECTED_PROTECTED_ROUTE_PERMISSIONS: Readonly<
  Record<string, PermissionCode>
> = {
  // Phân hệ 1 — GKSK Lái xe
  'GET /api/import/template': 'gksk.import',
  'POST /api/import/excel': 'gksk.import',
  'POST /api/import/commit': 'gksk.import',
  'GET /api/batches': 'gksk.view',
  'GET /api/certificates': 'gksk.view',
  'GET /api/certificates/export-excel': 'gksk.export',
  'POST /api/certificates/xml-zip': 'gksk.export',
  'GET /api/certificates/:id': 'gksk.view',
  'DELETE /api/certificates/:id': 'gksk.delete',
  'GET /api/certificates/:id/xml': 'gksk.export',
  'GET /api/certificates/:id/submissions': 'gksk.view',
  'POST /api/certificates/:id/send': 'gksk.send',
  'POST /api/send': 'gksk.send',
  'GET /api/jobs/:jobId': 'gksk.send',
  'POST /api/submissions/:id/refresh': 'gksk.send',
  // Phân hệ 2 — Lưu trú CSLT
  'GET /api/cslt/session': 'cslt.view',
  'POST /api/cslt/session/login': 'cslt.view',
  'POST /api/cslt/session/logout': 'cslt.view',
  'POST /api/cslt/check-connection': 'cslt.view',
  'GET /api/cslt/catalogs/:type': 'cslt.view',
  'POST /api/cslt/sync/his-preview': 'cslt.sync',
  'POST /api/cslt/sync/excel-preview': 'cslt.sync',
  'POST /api/cslt/sync/commit': 'cslt.sync',
  'GET /api/cslt/batches': 'cslt.view',
  'GET /api/cslt/cases': 'cslt.view',
  'POST /api/cslt/cases/bulk-expected-departure': 'cslt.edit',
  'GET /api/cslt/cases/:id': 'cslt.view',
  'PATCH /api/cslt/cases/:id': 'cslt.edit',
  'DELETE /api/cslt/cases/:id': 'cslt.delete',
  'POST /api/cslt/cases/:id/manual-confirm': 'cslt.manual_confirm',
  'POST /api/cslt/submit': 'cslt.submit',
  'GET /api/cslt/export/bca-excel': 'cslt.export',
  'GET /api/cslt/export/reconcile-excel': 'cslt.export',
  // Hệ thống & Quản trị
  'GET /api/users': 'users.manage',
  'POST /api/users': 'users.manage',
  'PATCH /api/users/:id/password': 'users.manage',
  'PATCH /api/users/:id/status': 'users.manage',
  'GET /api/users/:id/permissions': 'users.manage',
  'PUT /api/users/:id/permissions': 'users.manage',
  'GET /api/roles': 'roles.manage', // requireAnyPermission(['roles.manage', 'users.manage']) -> primary requiredPermission = 'roles.manage'
  'POST /api/roles': 'roles.manage',
  'PUT /api/roles/:id': 'roles.manage',
  'DELETE /api/roles/:id': 'roles.manage',
  'GET /api/system/gksk-config': 'system.config_gksk',
  'PUT /api/system/gksk-config': 'system.config_gksk',
  'POST /api/system/check-connection': 'system.check_connection',
  'GET /api/system/cslt-config': 'system.config_cslt',
  'PUT /api/system/cslt-config': 'system.config_cslt',
};

describe('RBAC-S2 — Backend rbacService, Middleware requirePermission, Routes /api/roles* & Bảo mật chống leo thang', () => {
  it('1. Bootstrap 2 pha (lần chạy đầu): seed đủ 5 nhóm mẫu, gán super_admin cho admin/thangnh/kienvd + envLoginUser, giữ 0 quyền cho nhân viên thường và đánh dấu rbac_bootstrap_v1', async () => {
    const repos = createInMemoryRepositories();
    const passHash = bcrypt.hashSync('SeedPass@2026', 4);

    // Seed trước vào gksk_users các tài khoản quản trị cũ + tài khoản .env tùy chỉnh + 1 nhân viên thường
    const uAdmin = await repos.users.upsertByUsername({
      username: 'admin',
      passwordHash: passHash,
      fullName: 'Admin 1',
    });
    const uThang = await repos.users.upsertByUsername({
      username: 'thangnh',
      passwordHash: passHash,
      fullName: 'Admin 2',
    });
    const uKien = await repos.users.upsertByUsername({
      username: 'KIENVD',
      passwordHash: passHash,
      fullName: 'Admin 3',
    });
    const uEnv = await repos.users.upsertByUsername({
      username: 'ops_root',
      passwordHash: passHash,
      fullName: 'Env Root',
    });
    const uStaff = await repos.users.upsertByUsername({
      username: 'nhanvien_khoa_noi',
      passwordHash: passHash,
      fullName: 'Nhân viên thường',
    });

    const boot = await ensureBootstrapRbac({
      repos,
      envLoginUser: 'ops_root',
    });

    expect(boot.oneTimeBootstrapExecuted).toBe(true);
    expect(boot.assignedSuperAdminUsernames).toEqual([
      'admin',
      'thangnh',
      'KIENVD',
      'ops_root',
    ]);
    expect(await repos.roles.hasMigrationMarker(RBAC_BOOTSTRAP_MARKER)).toBe(
      true,
    );

    const roles = await repos.roles.list();
    expect(roles.map((r) => r.code)).toEqual([
      'super_admin',
      'staff_all',
      'gksk_staff',
      'cslt_staff',
      'viewer',
    ]);

    const superRole = roles.find((r) => r.code === 'super_admin')!;
    expect(superRole.isSystem).toBe(true);
    expect(superRole.permissions).toEqual([...ALL_PERMISSIONS]);

    const viewerRole = roles.find((r) => r.code === 'viewer')!;
    expect(viewerRole.isSystem).toBe(false);
    expect(viewerRole.permissions).toEqual([
      'gksk.view',
      'gksk.export',
      'cslt.view',
      'cslt.export',
    ]);

    for (const r of roles) {
      expect(validatePermissionDependencies(r.permissions)).toEqual([]);
    }

    for (const adminId of [
      uAdmin.row.id,
      uThang.row.id,
      uKien.row.id,
      uEnv.row.id,
    ]) {
      const access = await repos.roles.getUserAccess(adminId);
      expect(access.roles.map((r) => r.code)).toEqual(['super_admin']);
    }

    // Tài khoản nhân viên thường có sẵn giữ nguyên 0 nhóm / 0 quyền
    const staffAccess = await repos.roles.getUserAccess(uStaff.row.id);
    expect(staffAccess.roleIds).toEqual([]);
    expect(staffAccess.overrides).toEqual([]);
  });

  it('2. Bootstrap 2 pha (sau khi đã có marker rbac_bootstrap_v1): không tái tạo nhóm mẫu đã xóa, không cấp lại super_admin cho user đã gỡ/mới tạo, nhưng vẫn giữ invariant super_admin đủ 17/17 quyền', async () => {
    const repos = createInMemoryRepositories();
    const passHash = bcrypt.hashSync('SeedPass@2026', 4);

    const uAdmin = await repos.users.upsertByUsername({
      username: 'admin',
      passwordHash: passHash,
    });
    const uThang = await repos.users.upsertByUsername({
      username: 'thangnh',
      passwordHash: passHash,
    });

    await ensureBootstrapRbac({ repos, envLoginUser: 'admin' });

    // Giả lập Admin xóa nhóm mẫu `viewer`, gỡ `super_admin` khỏi `thangnh`, và tạo mới `kienvd` (0 nhóm)
    const viewer = await repos.roles.findByCode('viewer');
    expect(viewer).not.toBeNull();
    await repos.roles.deleteById(viewer!.id);
    await repos.roles.setUserRoles(uThang.row.id, []);
    const uKienNew = await repos.users.upsertByUsername({
      username: 'kienvd',
      passwordHash: passHash,
    });

    // Giả lập nhóm super_admin bị thiếu quyền trong DB -> Pha 1 phải tự sửa lại đủ 17/17 quyền
    const superBefore = (await repos.roles.findByCode('super_admin'))!;
    await repos.roles.setRolePermissions(superBefore.id, ['gksk.view']);

    // Khởi động lại server (chạy lại ensureBootstrapRbac)
    const reboot = await ensureBootstrapRbac({ repos, envLoginUser: 'admin' });
    expect(reboot.oneTimeBootstrapExecuted).toBe(false);

    // Pha 1 invariant: super_admin luôn được khôi phục đủ 17/17 quyền & isSystem=true
    const superAfter = (await repos.roles.findByCode('super_admin'))!;
    expect(superAfter.isSystem).toBe(true);
    expect(superAfter.permissions).toEqual([...ALL_PERMISSIONS]);

    // Pha 2 không chạy lại: `viewer` không bị tạo lại, `thangnh` và `kienvd` mới tạo vẫn giữ 0 nhóm
    expect(await repos.roles.findByCode('viewer')).toBeNull();
    expect((await repos.roles.getUserAccess(uAdmin.row.id)).roleIds).toEqual([
      superAfter.id,
    ]);
    expect((await repos.roles.getUserAccess(uThang.row.id)).roleIds).toEqual([]);
    expect((await repos.roles.getUserAccess(uKienNew.row.id)).roleIds).toEqual(
      [],
    );
  });

  it('3. Quét tĩnh mã nguồn server: không còn hardcode SYSTEM_ADMIN_USERNAMES/FORBIDDEN_SYSTEM_ADMIN và không dùng router.use trên router không có prefix', () => {
    const serverSrcDir = path.resolve(__dirname, '..');
    const requireAuthContent = fs.readFileSync(
      path.join(serverSrcDir, 'middleware', 'requireAuth.ts'),
      'utf8',
    );
    expect(requireAuthContent).not.toContain('SYSTEM_ADMIN_USERNAMES');
    expect(requireAuthContent).not.toContain('isSystemAdminUsername');
    expect(requireAuthContent).not.toContain('createRequireSystemAdminMiddleware');
    expect(requireAuthContent).not.toContain('FORBIDDEN_SYSTEM_ADMIN');

    const routeFiles = [
      'auth.ts',
      'users.ts',
      'roles.ts',
      'system.ts',
      'import.ts',
      'certificates.ts',
      'send.ts',
      'cslt.ts',
    ];
    for (const fileName of routeFiles) {
      const content = fs.readFileSync(
        path.join(serverSrcDir, 'routes', fileName),
        'utf8',
      );
      expect(content, `${fileName} không được chứa isSystemAdminUsername`).not.toContain(
        'isSystemAdminUsername',
      );
      expect(content, `${fileName} không được chứa FORBIDDEN_SYSTEM_ADMIN`).not.toContain(
        'FORBIDDEN_SYSTEM_ADMIN',
      );
      expect(
        content,
        `${fileName} không được gọi router.use(...) trên router không có prefix`,
      ).not.toMatch(/\brouter\.use\s*\(/);
    }

    // Đúng 12 bảng gksk_* (không phát sinh bảng audit ngoài quy định)
    expect(GKSK_TABLE_NAMES).toHaveLength(12);
  });

  it('4. Kiểm toán 100% route Express (54 routes): GET /api/config giữ đúng 4 khóa; 48 route bảo vệ trả 401 chưa login, 403 thiếu CSRF, và 403 FORBIDDEN_PERMISSION đúng mã quyền với user 0 quyền', async () => {
    const app = createTestApp();
    const routes = listExpressRoutes(app);

    // GET /api/config giữ nguyên chính xác 4 khóa công khai
    const cfgRes = await request(app).get('/api/config');
    expect(cfgRes.status).toBe(200);
    expect(Object.keys(cfgRes.body).sort()).toEqual([
      'appEnv',
      'baseUrlHost',
      'facilityId',
      'facilityName',
    ]);

    const protectedRoutes = routes.filter(
      (r) =>
        r.path !== '/api/health' &&
        r.path !== '/api/config' &&
        !r.path.startsWith('/api/auth/'),
    );

    const discoveredKeys = protectedRoutes
      .map((r) => `${r.method} ${r.path}`)
      .sort();
    const expectedKeys = Object.keys(EXPECTED_PROTECTED_ROUTE_PERMISSIONS).sort();
    expect(discoveredKeys).toEqual(expectedKeys);
    expect(protectedRoutes).toHaveLength(48);

    // Tạo 1 user 0 quyền để kiểm toán toàn bộ 48 route
    const { agent: adminAgent } = await loginAgent(app);
    const createZeroRes = await adminAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: 'zero_perm_user',
        password: 'ZeroPermPassword@2026',
        fullName: 'Nhân viên 0 quyền',
      });
    expect(createZeroRes.status).toBe(201);

    const { agent: zeroAgent, res: zeroLogin } = await loginAgent(
      app,
      'zero_perm_user',
      'ZeroPermPassword@2026',
    );
    expect(zeroLogin.status).toBe(200);
    expect(zeroLogin.body.permissions).toEqual([]);
    expect(zeroLogin.body.isSystemAdmin).toBe(false);
    expect(zeroLogin.body.isSuperAdmin).toBe(false);

    for (const route of protectedRoutes) {
      const key = `${route.method} ${route.path}`;
      const expectedPerm = EXPECTED_PROTECTED_ROUTE_PERMISSIONS[key];
      const url = concretePath(route.path);

      // (a) Chưa đăng nhập -> 401 UNAUTHORIZED
      const unauthRes = await sendDynamicRequest(request(app), route.method, url).set(
        'X-Requested-With',
        CSRF_HEADER_VALUE,
      );
      expect(unauthRes.status, `Chưa login phải 401 tại ${key}`).toBe(401);
      expect(unauthRes.body.error.code).toBe('UNAUTHORIZED');

      // (b) Method ghi thiếu CSRF -> 403 CSRF_HEADER_REQUIRED
      if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(route.method)) {
        const noCsrfRes = await sendDynamicRequest(zeroAgent, route.method, url);
        expect(noCsrfRes.status, `Thiếu CSRF phải 403 tại ${key}`).toBe(403);
        expect(noCsrfRes.body.error.code).toBe('CSRF_HEADER_REQUIRED');
      }

      // (c) User 0 quyền (có đủ CSRF) -> 403 FORBIDDEN_PERMISSION kèm đúng requiredPermission
      const forbiddenRes = await sendDynamicRequest(
        zeroAgent,
        route.method,
        url,
      ).set('X-Requested-With', CSRF_HEADER_VALUE);
      expect(
        forbiddenRes.status,
        `User 0 quyền phải nhận 403 FORBIDDEN_PERMISSION tại ${key}`,
      ).toBe(403);
      expect(forbiddenRes.body.error.code).toBe('FORBIDDEN_PERMISSION');
      expect(forbiddenRes.body.error.requiredPermission).toBe(expectedPerm);
    }
  });

  it('5. Cách ly quyền per-route (không chặn lây cross-router) & GET /api/roles mở cho cả users.manage hoặc roles.manage', async () => {
    const app = createTestApp();
    const { agent: adminAgent } = await loginAgent(app);

    // Tạo nhóm chỉ có users.manage và nhóm chỉ có roles.manage
    const rUsersOnly = await adminAgent
      .post('/api/roles')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        code: 'only_users_mgr',
        name: 'Chỉ quản lý người dùng',
        permissions: ['users.manage'],
      });
    expect(rUsersOnly.status).toBe(201);

    const rRolesOnly = await adminAgent
      .post('/api/roles')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        code: 'only_roles_mgr',
        name: 'Chỉ quản lý nhóm quyền',
        permissions: ['roles.manage'],
      });
    expect(rRolesOnly.status).toBe(201);

    const rGkskViewOnly = await adminAgent
      .post('/api/roles')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        code: 'only_gksk_view',
        name: 'Chỉ xem GKSK',
        permissions: ['gksk.view'],
      });
    expect(rGkskViewOnly.status).toBe(201);

    await adminAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: 'u_users_mgr',
        password: 'Password@2026',
        roleIds: [rUsersOnly.body.role.id],
      });
    await adminAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: 'u_roles_mgr',
        password: 'Password@2026',
        roleIds: [rRolesOnly.body.role.id],
      });
    await adminAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: 'u_gksk_view',
        password: 'Password@2026',
        roleIds: [rGkskViewOnly.body.role.id],
      });

    const { agent: usersMgrAgent } = await loginAgent(
      app,
      'u_users_mgr',
      'Password@2026',
    );
    const { agent: rolesMgrAgent } = await loginAgent(
      app,
      'u_roles_mgr',
      'Password@2026',
    );
    const { agent: gkskViewAgent } = await loginAgent(
      app,
      'u_gksk_view',
      'Password@2026',
    );

    // u_users_mgr gọi được GET /api/users (200) và GET /api/roles (200), nhưng bị chặn POST /api/roles (403 roles.manage) & GET /api/system/gksk-config (403)
    expect((await usersMgrAgent.get('/api/users')).status).toBe(200);
    expect((await usersMgrAgent.get('/api/roles')).status).toBe(200);
    const blockedCreateRole = await usersMgrAgent
      .post('/api/roles')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ code: 'tmp_role', name: 'Tmp', permissions: [] });
    expect(blockedCreateRole.status).toBe(403);
    expect(blockedCreateRole.body.error.code).toBe('FORBIDDEN_PERMISSION');
    expect(blockedCreateRole.body.error.requiredPermission).toBe('roles.manage');
    expect((await usersMgrAgent.get('/api/system/gksk-config')).status).toBe(403);

    // u_roles_mgr gọi được GET /api/roles (200), nhưng bị chặn GET /api/users (403 users.manage)
    expect((await rolesMgrAgent.get('/api/roles')).status).toBe(200);
    const blockedGetUsers = await rolesMgrAgent.get('/api/users');
    expect(blockedGetUsers.status).toBe(403);
    expect(blockedGetUsers.body.error.requiredPermission).toBe('users.manage');

    // u_gksk_view gọi được GET /api/certificates & GET /api/batches (200), nhưng bị chặn GET /api/certificates/export-excel, GET /api/import/template, GET /api/cslt/cases
    expect((await gkskViewAgent.get('/api/certificates')).status).toBe(200);
    expect((await gkskViewAgent.get('/api/batches')).status).toBe(200);
    expect(
      (await gkskViewAgent.get('/api/certificates/export-excel')).body.error
        .requiredPermission,
    ).toBe('gksk.export');
    expect(
      (await gkskViewAgent.get('/api/import/template')).body.error
        .requiredPermission,
    ).toBe('gksk.import');
    expect(
      (await gkskViewAgent.get('/api/cslt/cases')).body.error.requiredPermission,
    ).toBe('cslt.view');
  });

  it('6. Break-glass .env (APP_LOGIN_USER): so khớp không phân biệt hoa/thường và sau POST /api/auth/change-password (tự upsert dòng DB 0 nhóm) vẫn giữ nguyên super_admin 17/17 quyền', async () => {
    const repos = createInMemoryRepositories();
    const envPassHash = await bcrypt.hash('InitEnvPass@2026', 4);
    const app = createTestApp({
      repos,
      auth: {
        loginUser: 'BreakGlassAdmin',
        loginPasswordHash: envPassHash,
        sessionSecret: 'break-glass-test-secret-at-least-32-chars',
      },
    });

    // Đăng nhập chữ thường/hoa khác cấu hình vẫn khớp tài khoản .env
    const { agent, res: loginRes } = await loginAgent(
      app,
      'breakglassadmin',
      'InitEnvPass@2026',
    );
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.isSuperAdmin).toBe(true);
    expect(loginRes.body.isSystemAdmin).toBe(true);
    expect(loginRes.body.permissions).toEqual([...ALL_PERMISSIONS]);

    // Đổi mật khẩu cá nhân -> tự upsert dòng BreakGlassAdmin vào gksk_users với 0 nhóm trong gksk_user_roles
    const changeRes = await agent
      .post('/api/auth/change-password')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        currentPassword: 'InitEnvPass@2026',
        newPassword: 'UpdatedEnvPass@2027',
      });
    expect(changeRes.status).toBe(200);

    const dbRow = await repos.users.findByUsername('BreakGlassAdmin');
    expect(dbRow).not.toBeNull();
    const rawDbAccess = await repos.roles.getUserAccess(dbRow!.id);
    expect(rawDbAccess.roleIds).toEqual([]); // Dòng DB có 0 nhóm!

    // Nhưng nhờ xét break-glass .env TRƯỚC khi đọc nhóm DB: /auth/me, GET /api/users, PUT /api/roles/:id vẫn 200 đủ 17/17 quyền!
    const meRes = await agent.get('/api/auth/me');
    expect(meRes.status).toBe(200);
    expect(meRes.body.isSuperAdmin).toBe(true);
    expect(meRes.body.isSystemAdmin).toBe(true);
    expect(meRes.body.permissions).toEqual([...ALL_PERMISSIONS]);

    const usersRes = await agent.get('/api/users');
    expect(usersRes.status).toBe(200);
    expect(usersRes.body.items[0].isSuperAdmin).toBe(true);
    expect(usersRes.body.items[0].isEnvBreakGlass).toBe(true);

    const rolesRes = await agent.get('/api/roles');
    const viewerRole = (
      rolesRes.body.items as Array<{ id: number; code: string }>
    ).find((r) => r.code === 'viewer')!;
    const updateRoleRes = await agent
      .put(`/api/roles/${viewerRole.id}`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ description: 'Cập nhật bởi break-glass sau change-password' });
    expect(updateRoleRes.status).toBe(200);
  });

  it('7. Break-glass .env được tính vào LAST_SUPER_ADMIN_PROTECTED, cấm gỡ quyền/gắn override, và vẫn bị chặn 401 ACCOUNT_DISABLED khi dòng DB có is_active = 0', async () => {
    const repos = createInMemoryRepositories();
    const rbacService = createRbacService({
      repos,
      envLoginUser: DEFAULT_TEST_LOGIN_USER,
      bcryptRounds: 4,
    });
    const app = createTestApp({ repos, rbacService });

    const { agent: envAgent } = await loginAgent(app);

    // Đổi mật khẩu để tạo dòng DB 0 nhóm cho tài khoản .env
    await envAgent
      .post('/api/auth/change-password')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        currentPassword: DEFAULT_TEST_LOGIN_PASSWORD,
        newPassword: 'EnvChangedPass@2026',
      });
    const envDbUser = (await repos.users.findByUsername(DEFAULT_TEST_LOGIN_USER))!;

    // Tài khoản .env (dù 0 nhóm trong DB) vẫn được tính là 1 active super_admin (không bị đếm trùng = 2)
    expect(await rbacService.countActiveSuperAdmins()).toBe(1);

    // Cấm gắn override lên tài khoản .env -> 400 SUPER_ADMIN_OVERRIDES_NOT_ALLOWED
    const overrideEnvRes = await envAgent
      .put(`/api/users/${envDbUser.id}/permissions`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        roleIds: [],
        overrides: [{ permissionCode: 'gksk.delete', effect: 'deny' }],
      });
    expect(overrideEnvRes.status).toBe(400);
    expect(overrideEnvRes.body.error.code).toBe(
      'SUPER_ADMIN_OVERRIDES_NOT_ALLOWED',
    );

    // Tạo thêm super_admin thứ 2 `sa_peer` -> tổng active super_admin = 2
    const roles = await rbacService.listRoles();
    const superRole = roles.find((r) => r.code === SUPER_ADMIN_ROLE_CODE)!;

    const createPeer = await envAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: 'sa_peer',
        password: 'PeerPassword@2026',
        roleIds: [superRole.id],
      });
    expect(createPeer.status).toBe(201);
    const peerId = createPeer.body.user.id as number;
    expect(await rbacService.countActiveSuperAdmins()).toBe(2);

    const { agent: peerAgent } = await loginAgent(
      app,
      'sa_peer',
      'PeerPassword@2026',
    );

    // Kể cả khi có super_admin thứ 2, vẫn cấm gỡ nhóm super_admin của tài khoản break-glass .env qua API -> 400 SYSTEM_ROLE_IMMUTABLE
    const stripEnvRes = await peerAgent
      .put(`/api/users/${envDbUser.id}/permissions`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ roleIds: [], overrides: [] });
    expect(stripEnvRes.status).toBe(400);
    expect(stripEnvRes.body.error.code).toBe('SYSTEM_ROLE_IMMUTABLE');

    // Khóa sa_peer trước -> chỉ còn tài khoản .env là super_admin hoạt động cuối cùng (count = 1)
    await envAgent
      .patch(`/api/users/${peerId}/status`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ isActive: false });
    expect(await rbacService.countActiveSuperAdmins()).toBe(1);

    // Khẳng định tài khoản .env được bảo vệ bởi LAST_SUPER_ADMIN_PROTECTED khi là super_admin hoạt động cuối cùng
    const subMgrRole = await envAgent
      .post('/api/roles')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        code: 'admin_delegated',
        name: 'Quản trị phụ',
        permissions: ['users.manage', 'roles.manage'],
      });
    const demoteLastEnvRes = await envAgent
      .put(`/api/users/${envDbUser.id}/permissions`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ roleIds: [subMgrRole.body.role.id], overrides: [] });
    expect(demoteLastEnvRes.status).toBe(400);
    expect(demoteLastEnvRes.body.error.code).toBe('LAST_SUPER_ADMIN_PROTECTED');

    // Mở khóa lại sa_peer (count = 2), rồi sa_peer khóa tài khoản .env (is_active = 0 trong DB)
    await envAgent
      .patch(`/api/users/${peerId}/status`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ isActive: true });

    const disableEnvRes = await peerAgent
      .patch(`/api/users/${envDbUser.id}/status`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ isActive: false });
    expect(disableEnvRes.status).toBe(200);

    // Phiên đang mở của tài khoản .env bị chặn ngay 401 ACCOUNT_DISABLED và đăng nhập lại cũng trả 401 ACCOUNT_DISABLED
    const envMeAfterLock = await envAgent.get('/api/auth/me');
    expect(envMeAfterLock.status).toBe(401);
    expect(envMeAfterLock.body.error.code).toBe('ACCOUNT_DISABLED');

    const envRelogin = await loginAgent(
      app,
      DEFAULT_TEST_LOGIN_USER,
      'EnvChangedPass@2026',
    );
    expect(envRelogin.res.status).toBe(401);
    expect(envRelogin.res.body.error.code).toBe('ACCOUNT_DISABLED');
  });

  it('8. Hiệu lực Realtime khi tước quyền user đang đăng nhập: request kế tiếp trả ngay 403 FORBIDDEN_PERMISSION', async () => {
    const app = createTestApp();
    const { agent: adminAgent } = await loginAgent(app);

    const rolesRes = await adminAgent.get('/api/roles');
    const gkskRole = (
      rolesRes.body.items as Array<{ id: number; code: string }>
    ).find((r) => r.code === 'gksk_staff')!;

    const created = await adminAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: 'realtime_staff',
        password: 'StaffPassword@2026',
        roleIds: [gkskRole.id],
      });
    const staffId = created.body.user.id as number;

    const { agent: staffAgent } = await loginAgent(
      app,
      'realtime_staff',
      'StaffPassword@2026',
    );
    expect((await staffAgent.get('/api/certificates')).status).toBe(200);

    // Admin tước nhóm gksk_staff -> cache bị xóa tức thì
    const revokeRes = await adminAgent
      .put(`/api/users/${staffId}/permissions`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ roleIds: [], overrides: [] });
    expect(revokeRes.status).toBe(200);

    // Ngay request kế tiếp của staffAgent bị chặn 403 FORBIDDEN_PERMISSION
    const nextRes = await staffAgent.get('/api/certificates');
    expect(nextRes.status).toBe(403);
    expect(nextRes.body.error.code).toBe('FORBIDDEN_PERMISSION');
    expect(nextRes.body.error.requiredPermission).toBe('gksk.view');
  });

  it('9. Hiệu lực Realtime khi khóa tài khoản trên route nghiệp vụ: trả 401 ACCOUNT_DISABLED, thu hồi phiên app và revoke phiên CSLT best-effort', async () => {
    const repos = createInMemoryRepositories();
    const fakeCsltClient = {
      getToken: vi.fn(async () => ({
        ok: true as const,
        httpStatus: 200,
        apiCode: '200',
        message: 'Thành công',
        durationMs: 5,
        data: {
          AccessToken: 'fake-access-token',
          RefreshToken: 'fake-refresh-token',
          TokenType: 'Bearer',
          Exp: Math.floor(Date.now() / 1000) + 3600,
          Authorities: ['kbtt:create-3th'],
          ClientId: 1,
          LoaiTK: 'CSLT',
          CsltId: 'CSLT_TEST_01',
          CsltKhuVuc: null,
          CsltDonVi: null,
          MaTTCuaCslt: '713',
          MaPxCuaCslt: '713926104',
          IsCsltChinh: true,
        },
      })),
      revokeToken: vi.fn(async () => ({
        ok: true as const,
        httpStatus: 200,
        apiCode: '200',
        message: 'Đã thu hồi token',
        durationMs: 3,
      })),
      getConfigSummary: () => ({
        configured: true,
        baseUrl: 'http://127.0.0.1:4010',
        baseUrlHost: '127.0.0.1:4010',
        hasBasicAuthToken: true,
        hasBasicAuthRefresh: true,
        timeoutMs: 10000,
        batchSize: 50,
        catalogTtlMs: 3600000,
      }),
    } as unknown as CsltClient;

    const csltSessionStore = createCsltSessionStore({
      client: fakeCsltClient,
      idleSweepIntervalMs: 0,
    });
    const app = createTestApp({ repos, csltClient: fakeCsltClient, csltSessionStore });
    const { agent: adminAgent } = await loginAgent(app);

    const rolesRes = await adminAgent.get('/api/roles');
    const csltRole = (
      rolesRes.body.items as Array<{ id: number; code: string }>
    ).find((r) => r.code === 'cslt_staff')!;

    const created = await adminAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: 'cslt_locked_user',
        password: 'StaffPassword@2026',
        roleIds: [csltRole.id],
      });
    const staffId = created.body.user.id as number;

    const { agent: staffAgent } = await loginAgent(
      app,
      'cslt_locked_user',
      'StaffPassword@2026',
    );
    const csltLogin = await staffAgent
      .post('/api/cslt/session/login')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ username: 'cslt_acc', password: 'mock' });
    expect(csltLogin.status).toBe(200);
    expect(csltSessionStore.activeSessionCount).toBe(1);

    // Admin khóa tài khoản cslt_locked_user
    const lockRes = await adminAgent
      .patch(`/api/users/${staffId}/status`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ isActive: false });
    expect(lockRes.status).toBe(200);

    // Request kế tiếp vào route nghiệp vụ trả 401 ACCOUNT_DISABLED + tự động gọi API 3 Revoke phiên CSLT
    const blockedRes = await staffAgent.get('/api/cslt/cases');
    expect(blockedRes.status).toBe(401);
    expect(blockedRes.body.error.code).toBe('ACCOUNT_DISABLED');
    expect(csltSessionStore.activeSessionCount).toBe(0);
    expect(fakeCsltClient.revokeToken).toHaveBeenCalledTimes(1);

    // Cookie phiên cũng đã bị thu hồi hoàn toàn (gọi lại trả 401 UNAUTHORIZED)
    const afterRevokeRes = await staffAgent.get('/api/cslt/cases');
    expect(afterRevokeRes.status).toBe(401);
    expect(afterRevokeRes.body.error.code).toBe('UNAUTHORIZED');
  });

  it('10. Hiệu lực Realtime khi khóa tài khoản trên cả GET /api/auth/me lẫn POST /api/auth/change-password (401 ACCOUNT_DISABLED)', async () => {
    const app = createTestApp();
    const { agent: adminAgent } = await loginAgent(app);

    const u1 = await adminAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ username: 'me_lock_user', password: 'Password@2026' });
    const u2 = await adminAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ username: 'pw_lock_user', password: 'Password@2026' });

    const { agent: agent1 } = await loginAgent(
      app,
      'me_lock_user',
      'Password@2026',
    );
    const { agent: agent2 } = await loginAgent(
      app,
      'pw_lock_user',
      'Password@2026',
    );

    expect((await agent1.get('/api/auth/me')).status).toBe(200);
    expect((await agent2.get('/api/auth/me')).status).toBe(200);

    // Khóa cả 2 tài khoản
    await adminAgent
      .patch(`/api/users/${u1.body.user.id}/status`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ isActive: false });
    await adminAgent
      .patch(`/api/users/${u2.body.user.id}/status`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ isActive: false });

    // GET /api/auth/me -> 401 ACCOUNT_DISABLED
    const meLocked = await agent1.get('/api/auth/me');
    expect(meLocked.status).toBe(401);
    expect(meLocked.body.error.code).toBe('ACCOUNT_DISABLED');

    // POST /api/auth/change-password -> 401 ACCOUNT_DISABLED
    const pwLocked = await agent2
      .post('/api/auth/change-password')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        currentPassword: 'Password@2026',
        newPassword: 'NewPassword@2027',
      });
    expect(pwLocked.status).toBe(401);
    expect(pwLocked.body.error.code).toBe('ACCOUNT_DISABLED');
  });

  it('11. Cache Realtime TTL 30 giây & Login Bypass: thay đổi trực tiếp trong DB (như CLI --super-admin) tự hết hạn sau 30s hoặc ăn ngay khi POST /api/auth/login', async () => {
    let fakeNowMs = Date.parse('2026-12-28T08:00:00.000Z');
    const repos = createInMemoryRepositories();
    const app = createTestApp({
      repos,
      rbacCacheTtlMs: 30_000,
      now: () => fakeNowMs,
    });

    const { agent: adminAgent } = await loginAgent(app);
    const created = await adminAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: 'cli_rescue_user',
        password: 'CliPassword@2026',
      });
    const userId = created.body.user.id as number;

    // t = 0s: cli_rescue_user đăng nhập khi đang 0 quyền -> cache ghi nhận 0 quyền
    const { agent: sessionA } = await loginAgent(
      app,
      'cli_rescue_user',
      'CliPassword@2026',
    );
    expect((await sessionA.get('/api/users')).status).toBe(403);

    // Giả lập tiến trình CLI riêng biệt `npm run user:set -- ... --super-admin` ghi thẳng vào DB (không gọi invalidate cache của tiến trình web)
    const superRole = (await repos.roles.findByCode('super_admin'))!;
    await repos.roles.setUserRoles(userId, [superRole.id]);

    // t = +10s (< 30s TTL): phiên cũ sessionA vẫn đang đọc từ cache RAM (403)
    fakeNowMs += 10_000;
    expect((await sessionA.get('/api/users')).status).toBe(403);

    // Nhưng nếu user thực hiện POST /api/auth/login ở t = +10s -> bypass/xóa cache ngay lập tức -> có đủ 17/17 quyền!
    const { agent: sessionRelogin, res: reloginRes } = await loginAgent(
      app,
      'cli_rescue_user',
      'CliPassword@2026',
    );
    expect(reloginRes.status).toBe(200);
    expect(reloginRes.body.isSuperAdmin).toBe(true);
    expect((await sessionRelogin.get('/api/users')).status).toBe(200);

    // Kiểm tra tiếp chiều hết hạn tự động sau 31s mà KHÔNG đăng nhập lại:
    // Gỡ trực tiếp quyền trong DB ở t = +10s (cache vừa nạp mới có hạn đến t = +40s)
    await repos.roles.setUserRoles(userId, []);
    fakeNowMs += 15_000; // t = +25s (< 40s) -> vẫn hit cache 200
    expect((await sessionRelogin.get('/api/users')).status).toBe(200);

    fakeNowMs += 16_000; // t = +41s (> 40s, đã qua 31s kể từ lần nạp cache) -> cache hết hạn, đọc lại DB -> 403!
    const afterTtlRes = await sessionRelogin.get('/api/users');
    expect(afterTtlRes.status).toBe(403);
    expect(afterTtlRes.body.error.code).toBe('FORBIDDEN_PERMISSION');
  });

  it('12. Công thức giải quyết quyền hiệu lực qua HTTP: hợp nhiều nhóm + ghi đè User Deny > User Allow > Role Grants', async () => {
    const app = createTestApp();
    const { agent: adminAgent } = await loginAgent(app);

    const rolesRes = await adminAgent.get('/api/roles');
    const roles = rolesRes.body.items as Array<{ id: number; code: string }>;
    const viewerId = roles.find((r) => r.code === 'viewer')!.id;
    const csltStaffId = roles.find((r) => r.code === 'cslt_staff')!.id;

    const created = await adminAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: 'hybrid_staff',
        password: 'StaffPassword@2026',
        roleIds: [viewerId, csltStaffId],
      });
    const staffId = created.body.user.id as number;

    // Ghi đè: thêm allow `gksk.import` (ngoài nhóm viewer) và chặn deny `cslt.delete` (đã có trong nhóm cslt_staff)
    const putPermRes = await adminAgent
      .put(`/api/users/${staffId}/permissions`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        roleIds: [viewerId, csltStaffId],
        overrides: [
          { permissionCode: 'gksk.import', effect: 'allow' },
          { permissionCode: 'cslt.delete', effect: 'deny' },
        ],
      });
    expect(putPermRes.status).toBe(200);
    expect(putPermRes.body.effectivePermissions).toContain('gksk.import');
    expect(putPermRes.body.effectivePermissions).not.toContain('cslt.delete');

    const getPermRes = await adminAgent.get(`/api/users/${staffId}/permissions`);
    expect(getPermRes.status).toBe(200);
    expect(getPermRes.body.overrides).toEqual([
      { permissionCode: 'gksk.import', effect: 'allow' },
      { permissionCode: 'cslt.delete', effect: 'deny' },
    ]);
    expect(getPermRes.body.user.passwordHash).toBeUndefined();

    // Kiểm tra GET /api/users trả đúng roles[] và overrideCount = 2
    const usersList = await adminAgent.get('/api/users');
    const hybridItem = (
      usersList.body.items as Array<{
        id: number;
        overrideCount: number;
        roles: Array<{ code: string }>;
      }>
    ).find((u) => u.id === staffId)!;
    expect(hybridItem.overrideCount).toBe(2);
    expect(hybridItem.roles.map((r) => r.code).sort()).toEqual([
      'cslt_staff',
      'viewer',
    ]);

    const { agent: staffAgent } = await loginAgent(
      app,
      'hybrid_staff',
      'StaffPassword@2026',
    );
    // Được phép tải mẫu Excel GKSK nhờ override allow `gksk.import`
    expect((await staffAgent.get('/api/import/template')).status).toBe(200);
    // Bị chặn xóa HSBA CSLT do override deny `cslt.delete` thắng nhóm `cslt_staff`
    const delCsltRes = await staffAgent
      .delete('/api/cslt/cases/1')
      .set('X-Requested-With', CSRF_HEADER_VALUE);
    expect(delCsltRes.status).toBe(403);
    expect(delCsltRes.body.error.code).toBe('FORBIDDEN_PERMISSION');
    expect(delCsltRes.body.error.requiredPermission).toBe('cslt.delete');
  });

  it('13. Cấm gắn ghi đè allow/deny trên tài khoản thuộc super_admin (400 SUPER_ADMIN_OVERRIDES_NOT_ALLOWED)', async () => {
    const app = createTestApp();
    const { agent: adminAgent } = await loginAgent(app);

    const rolesRes = await adminAgent.get('/api/roles');
    const superRole = (
      rolesRes.body.items as Array<{ id: number; code: string }>
    ).find((r) => r.code === 'super_admin')!;

    const created = await adminAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: 'second_super',
        password: 'SuperPassword@2026',
        roleIds: [superRole.id],
      });
    const superUserId = created.body.user.id as number;

    const denyOnSuper = await adminAgent
      .put(`/api/users/${superUserId}/permissions`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        roleIds: [superRole.id],
        overrides: [{ permissionCode: 'gksk.delete', effect: 'deny' }],
      });
    expect(denyOnSuper.status).toBe(400);
    expect(denyOnSuper.body.error.code).toBe(
      'SUPER_ADMIN_OVERRIDES_NOT_ALLOWED',
    );

    const allowOnSuper = await adminAgent
      .put(`/api/users/${superUserId}/permissions`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        roleIds: [superRole.id],
        overrides: [{ permissionCode: 'gksk.view', effect: 'allow' }],
      });
    expect(allowOnSuper.status).toBe(400);
    expect(allowOnSuper.body.error.code).toBe(
      'SUPER_ADMIN_OVERRIDES_NOT_ALLOWED',
    );
  });

  it('14. Phụ thuộc quyền *.view trên Role (POST/PUT /api/roles -> 400 PERMISSION_DEPENDENCY_VIOLATION)', async () => {
    const app = createTestApp();
    const { agent: adminAgent } = await loginAgent(app);

    // Tạo nhóm có gksk.send nhưng thiếu gksk.view -> 400 PERMISSION_DEPENDENCY_VIOLATION
    const badGkskRole = await adminAgent
      .post('/api/roles')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        code: 'bad_gksk_role',
        name: 'Thiếu quyền xem GKSK',
        permissions: ['gksk.send'],
      });
    expect(badGkskRole.status).toBe(400);
    expect(badGkskRole.body.error.code).toBe('PERMISSION_DEPENDENCY_VIOLATION');

    // Tạo nhóm hợp lệ rồi sửa bỏ cslt.view trong khi vẫn giữ cslt.submit -> 400 PERMISSION_DEPENDENCY_VIOLATION
    const okRole = await adminAgent
      .post('/api/roles')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        code: 'custom_cslt_sub',
        name: 'Đẩy cổng CSLT',
        permissions: ['cslt.view', 'cslt.submit'],
      });
    expect(okRole.status).toBe(201);

    const badUpdate = await adminAgent
      .put(`/api/roles/${okRole.body.role.id}`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ permissions: ['cslt.submit'] });
    expect(badUpdate.status).toBe(400);
    expect(badUpdate.body.error.code).toBe('PERMISSION_DEPENDENCY_VIOLATION');
  });

  it('15. Phụ thuộc quyền *.view trên User (PUT /api/users/:id/permissions đặt deny gksk.view khi còn gksk.send từ nhóm -> 400 PERMISSION_DEPENDENCY_VIOLATION)', async () => {
    const app = createTestApp();
    const { agent: adminAgent } = await loginAgent(app);

    const rolesRes = await adminAgent.get('/api/roles');
    const gkskStaffId = (
      rolesRes.body.items as Array<{ id: number; code: string }>
    ).find((r) => r.code === 'gksk_staff')!.id;

    const created = await adminAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: 'dep_test_user',
        password: 'StaffPassword@2026',
        roleIds: [gkskStaffId],
      });
    const uid = created.body.user.id as number;

    const badOverride = await adminAgent
      .put(`/api/users/${uid}/permissions`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        roleIds: [gkskStaffId],
        overrides: [{ permissionCode: 'gksk.view', effect: 'deny' }],
      });
    expect(badOverride.status).toBe(400);
    expect(badOverride.body.error.code).toBe('PERMISSION_DEPENDENCY_VIOLATION');
  });

  it('16. Validate Role & mã quyền chuẩn: 400 INVALID_ROLE_CODE (gồm cấm mã super_admin), 409 ROLE_CODE_EXISTS, 400 UNKNOWN_PERMISSION_CODE', async () => {
    const app = createTestApp();
    const { agent: adminAgent } = await loginAgent(app);

    for (const invalidCode of [
      'a',
      'UPPER_CODE',
      'bad-dash-code',
      'has space',
      'super_admin',
      'x'.repeat(65),
    ]) {
      const res = await adminAgent
        .post('/api/roles')
        .set('X-Requested-With', CSRF_HEADER_VALUE)
        .send({
          code: invalidCode,
          name: 'Invalid Code Test',
          permissions: ['gksk.view'],
        });
      expect(res.status, `code="${invalidCode}" phải bị chặn 400`).toBe(400);
      expect(res.body.error.code).toBe('INVALID_ROLE_CODE');
    }

    // Trùng mã nhóm đã tồn tại (`viewer`) -> 409 ROLE_CODE_EXISTS
    const dupRes = await adminAgent
      .post('/api/roles')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        code: 'viewer',
        name: 'Trùng viewer',
        permissions: ['gksk.view'],
      });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe('ROLE_CODE_EXISTS');

    // Mã quyền không nằm trong 17 mã chuẩn -> 400 UNKNOWN_PERMISSION_CODE (trên cả Role lẫn User overrides)
    const unknownRolePerm = await adminAgent
      .post('/api/roles')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        code: 'unknown_perm_role',
        name: 'Quyền lạ',
        permissions: ['gksk.view', 'gksk.unknown_magic'],
      });
    expect(unknownRolePerm.status).toBe(400);
    expect(unknownRolePerm.body.error.code).toBe('UNKNOWN_PERMISSION_CODE');

    const userCreated = await adminAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ username: 'u_unknown_perm', password: 'Password@2026' });
    const unknownUserPerm = await adminAgent
      .put(`/api/users/${userCreated.body.user.id}/permissions`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        roleIds: [],
        overrides: [{ permissionCode: 'cslt.hack', effect: 'allow' }],
      });
    expect(unknownUserPerm.status).toBe(400);
    expect(unknownUserPerm.body.error.code).toBe('UNKNOWN_PERMISSION_CODE');
  });

  it('17. Khóa cứng nhóm hệ thống super_admin (400 SYSTEM_ROLE_IMMUTABLE) và chặn xóa nhóm đang có thành viên (409 ROLE_IN_USE)', async () => {
    const app = createTestApp();
    const { agent: adminAgent } = await loginAgent(app);

    const rolesRes = await adminAgent.get('/api/roles');
    const superRole = (
      rolesRes.body.items as Array<{ id: number; code: string }>
    ).find((r) => r.code === 'super_admin')!;

    const editSuperRes = await adminAgent
      .put(`/api/roles/${superRole.id}`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ name: 'Đổi tên super', permissions: ['gksk.view'] });
    expect(editSuperRes.status).toBe(400);
    expect(editSuperRes.body.error.code).toBe('SYSTEM_ROLE_IMMUTABLE');

    const delSuperRes = await adminAgent
      .delete(`/api/roles/${superRole.id}`)
      .set('X-Requested-With', CSRF_HEADER_VALUE);
    expect(delSuperRes.status).toBe(400);
    expect(delSuperRes.body.error.code).toBe('SYSTEM_ROLE_IMMUTABLE');

    // Tạo nhóm tùy chỉnh + gán 1 user vào nhóm -> xóa trả 409 ROLE_IN_USE; gỡ user ra -> xóa trả 200
    const customRoleRes = await adminAgent
      .post('/api/roles')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        code: 'temp_dept_role',
        name: 'Nhóm khoa tạm',
        permissions: ['gksk.view'],
      });
    const customRoleId = customRoleRes.body.role.id as number;

    const memberRes = await adminAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: 'dept_member',
        password: 'Password@2026',
        roleIds: [customRoleId],
      });
    const memberId = memberRes.body.user.id as number;

    const delInUse = await adminAgent
      .delete(`/api/roles/${customRoleId}`)
      .set('X-Requested-With', CSRF_HEADER_VALUE);
    expect(delInUse.status).toBe(409);
    expect(delInUse.body.error.code).toBe('ROLE_IN_USE');

    await adminAgent
      .put(`/api/users/${memberId}/permissions`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ roleIds: [], overrides: [] });

    const delOk = await adminAgent
      .delete(`/api/roles/${customRoleId}`)
      .set('X-Requested-With', CSRF_HEADER_VALUE);
    expect(delOk.status).toBe(200);
    expect(delOk.body).toEqual({ ok: true, id: customRoleId });
  });

  it('18. Chống tự khóa chính mình (400 CANNOT_DISABLE_SELF) trên cả PATCH /api/users/:id/status và POST /api/users upsert', async () => {
    const app = createTestApp();
    const { agent: adminAgent } = await loginAgent(app);

    const selfUpsertDisable = await adminAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: DEFAULT_TEST_LOGIN_USER,
        password: DEFAULT_TEST_LOGIN_PASSWORD,
        isActive: false,
      });
    expect(selfUpsertDisable.status).toBe(400);
    expect(selfUpsertDisable.body.error.code).toBe('CANNOT_DISABLE_SELF');

    // Tạo dòng DB cho admin rồi thử PATCH status=false lên chính mình
    const selfUpsertOk = await adminAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: DEFAULT_TEST_LOGIN_USER,
        password: DEFAULT_TEST_LOGIN_PASSWORD,
        isActive: true,
      });
    expect(selfUpsertOk.status).toBe(201);

    const selfPatchDisable = await adminAgent
      .patch(`/api/users/${selfUpsertOk.body.user.id}/status`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ isActive: false });
    expect(selfPatchDisable.status).toBe(400);
    expect(selfPatchDisable.body.error.code).toBe('CANNOT_DISABLE_SELF');
  });

  it('19. Chống tự tước quyền quản trị trên User (400 CANNOT_REVOKE_OWN_ADMIN) qua PUT /api/users/:id/permissions và POST /api/users', async () => {
    const app = createTestApp();
    const { agent: adminAgent } = await loginAgent(app);

    const roleRes = await adminAgent
      .post('/api/roles')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        code: 'sub_admin_pair',
        name: 'Quản trị phụ',
        permissions: ['users.manage', 'roles.manage', 'gksk.view'],
      });
    const subRoleId = roleRes.body.role.id as number;

    const userRes = await adminAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: 'sub_admin_1',
        password: 'SubPassword@2026',
        roleIds: [subRoleId],
      });
    const subUserId = userRes.body.user.id as number;

    const { agent: subAgent } = await loginAgent(
      app,
      'sub_admin_1',
      'SubPassword@2026',
    );

    // Tự gỡ nhóm khỏi chính mình -> 400 CANNOT_REVOKE_OWN_ADMIN
    const stripSelfRoles = await subAgent
      .put(`/api/users/${subUserId}/permissions`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ roleIds: [], overrides: [] });
    expect(stripSelfRoles.status).toBe(400);
    expect(stripSelfRoles.body.error.code).toBe('CANNOT_REVOKE_OWN_ADMIN');

    // Tự gắn deny lên users.manage của chính mình -> 400 CANNOT_REVOKE_OWN_ADMIN
    const denySelfAdmin = await subAgent
      .put(`/api/users/${subUserId}/permissions`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        roleIds: [subRoleId],
        overrides: [{ permissionCode: 'users.manage', effect: 'deny' }],
      });
    expect(denySelfAdmin.status).toBe(400);
    expect(denySelfAdmin.body.error.code).toBe('CANNOT_REVOKE_OWN_ADMIN');

    // Tự upsert chính mình với roleIds=[] -> 400 CANNOT_REVOKE_OWN_ADMIN
    const upsertStripSelf = await subAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: 'sub_admin_1',
        password: 'SubPassword@2026',
        roleIds: [],
      });
    expect(upsertStripSelf.status).toBe(400);
    expect(upsertStripSelf.body.error.code).toBe('CANNOT_REVOKE_OWN_ADMIN');
  });

  it('20. Chống tự tước quyền quản trị mở rộng trên thao tác Role (PUT / DELETE /api/roles/:id -> 400 CANNOT_REVOKE_OWN_ADMIN)', async () => {
    const app = createTestApp();
    const { agent: adminAgent } = await loginAgent(app);

    const roleRes = await adminAgent
      .post('/api/roles')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        code: 'own_admin_role',
        name: 'Nhóm của Admin phụ',
        permissions: ['users.manage', 'roles.manage', 'gksk.view'],
      });
    const roleId = roleRes.body.role.id as number;

    await adminAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: 'role_self_admin',
        password: 'SubPassword@2026',
        roleIds: [roleId],
      });

    const { agent: subAgent } = await loginAgent(
      app,
      'role_self_admin',
      'SubPassword@2026',
    );

    // Sửa role mà chính mình đang thuộc để bỏ roles.manage -> 400 CANNOT_REVOKE_OWN_ADMIN
    const dropRolesManage = await subAgent
      .put(`/api/roles/${roleId}`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ permissions: ['users.manage', 'gksk.view'] });
    expect(dropRolesManage.status).toBe(400);
    expect(dropRolesManage.body.error.code).toBe('CANNOT_REVOKE_OWN_ADMIN');

    // Xóa role mà chính mình đang thuộc (gây mất users.manage + roles.manage) -> 400 CANNOT_REVOKE_OWN_ADMIN
    const deleteOwnRole = await subAgent
      .delete(`/api/roles/${roleId}`)
      .set('X-Requested-With', CSRF_HEADER_VALUE);
    expect(deleteOwnRole.status).toBe(400);
    expect(deleteOwnRole.body.error.code).toBe('CANNOT_REVOKE_OWN_ADMIN');
  });

  it('21. Bảo vệ tài khoản super_admin hoạt động cuối cùng (400 LAST_SUPER_ADMIN_PROTECTED)', async () => {
    const repos = createInMemoryRepositories();
    const rbacService = createRbacService({
      repos,
      envLoginUser: DEFAULT_TEST_LOGIN_USER,
      bcryptRounds: 4,
    });
    const app = createTestApp({ repos, rbacService });
    const { agent: envAgent } = await loginAgent(app);

    // Tạo dòng DB cho tài khoản .env + tạo thêm 1 super_admin `sa_sole` + 1 nhóm sub-admin đủ users.manage & roles.manage
    const envCreated = await envAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: DEFAULT_TEST_LOGIN_USER,
        password: DEFAULT_TEST_LOGIN_PASSWORD,
      });
    const envUserId = envCreated.body.user.id as number;

    const roles = await rbacService.listRoles();
    const superRole = roles.find((r) => r.code === SUPER_ADMIN_ROLE_CODE)!;
    const subAdminRole = await envAgent
      .post('/api/roles')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        code: 'delegated_mgr',
        name: 'Quản trị ủy quyền',
        permissions: ['users.manage', 'roles.manage'],
      });

    const soleRes = await envAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: 'sa_sole',
        password: 'SolePassword@2026',
        roleIds: [superRole.id],
      });
    const soleId = soleRes.body.user.id as number;

    const { agent: soleAgent } = await loginAgent(
      app,
      'sa_sole',
      'SolePassword@2026',
    );

    // sa_sole khóa tài khoản .env -> lúc này sa_sole là super_admin hoạt động DUY NHẤT còn lại (count = 1)
    const lockEnvRes = await soleAgent
      .patch(`/api/users/${envUserId}/status`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ isActive: false });
    expect(lockEnvRes.status).toBe(200);
    expect(await rbacService.countActiveSuperAdmins()).toBe(1);

    // sa_sole thử chuyển mình từ super_admin sang delegated_mgr (vẫn còn đủ users.manage & roles.manage nhưng mất super_admin cuối cùng!)
    const demoteViaPut = await soleAgent
      .put(`/api/users/${soleId}/permissions`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ roleIds: [subAdminRole.body.role.id], overrides: [] });
    expect(demoteViaPut.status).toBe(400);
    expect(demoteViaPut.body.error.code).toBe('LAST_SUPER_ADMIN_PROTECTED');

    const demoteViaUpsert = await soleAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: 'sa_sole',
        password: 'SolePassword@2026',
        roleIds: [subAdminRole.body.role.id],
      });
    expect(demoteViaUpsert.status).toBe(400);
    expect(demoteViaUpsert.body.error.code).toBe('LAST_SUPER_ADMIN_PROTECTED');
  });

  it('22. POST /api/users (upsert): tạo mới không truyền roleIds -> [] (0 quyền); cập nhật user đã tồn tại không truyền roleIds -> giữ nguyên nhóm hiện có', async () => {
    const app = createTestApp();
    const { agent: adminAgent } = await loginAgent(app);

    const rolesRes = await adminAgent.get('/api/roles');
    const gkskStaffId = (
      rolesRes.body.items as Array<{ id: number; code: string }>
    ).find((r) => r.code === 'gksk_staff')!.id;

    // 1. Tạo mới không truyền roleIds -> 0 nhóm / 0 quyền
    const createdZero = await adminAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: 'new_default_zero',
        password: 'Password@2026',
        fullName: 'Nhân viên mới',
      });
    expect(createdZero.status).toBe(201);
    expect(createdZero.body.user.roles).toEqual([]);

    // 2. Tạo mới có truyền roleIds=[gksk_staff], sau đó gọi lại POST /api/users KHÔNG truyền roleIds để cập nhật mật khẩu/họ tên
    const createdGksk = await adminAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: 'keep_role_user',
        password: 'OldPassword@2026',
        fullName: 'Tên Cũ',
        roleIds: [gkskStaffId],
      });
    expect(createdGksk.status).toBe(201);
    expect(createdGksk.body.user.roles.map((r: { code: string }) => r.code)).toEqual([
      'gksk_staff',
    ]);

    const updatedWithoutRoleIds = await adminAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: 'keep_role_user',
        password: 'NewPassword@2027',
        fullName: 'Tên Mới Đã Sửa',
      });
    expect(updatedWithoutRoleIds.status).toBe(200);
    expect(updatedWithoutRoleIds.body.created).toBe(false);
    expect(updatedWithoutRoleIds.body.user.fullName).toBe('Tên Mới Đã Sửa');
    expect(
      updatedWithoutRoleIds.body.user.roles.map((r: { code: string }) => r.code),
    ).toEqual(['gksk_staff']);

    const { res: staffLogin } = await loginAgent(
      app,
      'keep_role_user',
      'NewPassword@2027',
    );
    expect(staffLogin.status).toBe(200);
    expect(staffLogin.body.permissions).toEqual([...GKSK_PERMISSIONS]);
  });

  it('23. Luật chống leo thang đối xứng trên POST /api/users (upsert): chặn Admin phụ chiếm tài khoản .env / super_admin / user quyền cao hơn hoặc gán nhóm vượt quyền', async () => {
    const repos = createInMemoryRepositories();
    const app = createTestApp({ repos });
    const { agent: adminAgent } = await loginAgent(app);

    const rolesRes = await adminAgent.get('/api/roles');
    const roles = rolesRes.body.items as Array<{ id: number; code: string }>;
    const superId = roles.find((r) => r.code === 'super_admin')!.id;
    const gkskStaffId = roles.find((r) => r.code === 'gksk_staff')!.id;

    // Tạo nhóm Admin phụ chỉ có [users.manage, gksk.view] (KHÔNG có gksk.delete, cslt.*)
    const subRoleRes = await adminAgent
      .post('/api/roles')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        code: 'limited_user_mgr',
        name: 'Quản lý user giới hạn',
        permissions: ['users.manage', 'gksk.view'],
      });
    const limitedRoleId = subRoleRes.body.role.id as number;

    await adminAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: 'sub_mgr',
        password: 'SubMgrPassword@2026',
        roleIds: [limitedRoleId],
      });

    // Tạo 1 user đang có nhóm gksk_staff (chứa gksk.delete vượt quyền sub_mgr)
    await adminAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: 'senior_gksk',
        password: 'SeniorOriginalPassword@2026',
        roleIds: [gkskStaffId],
      });

    const { agent: subAgent } = await loginAgent(
      app,
      'sub_mgr',
      'SubMgrPassword@2026',
    );

    // (a) Admin phụ cố upsert chiếm tài khoản .env `admin` (ngay cả khi `admin` chưa có dòng trong gksk_users!) -> 403 PRIVILEGE_ESCALATION_DENIED
    const hijackEnv = await subAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: DEFAULT_TEST_LOGIN_USER,
        password: 'HackedEnvPassword@999',
      });
    expect(hijackEnv.status).toBe(403);
    expect(hijackEnv.body.error.code).toBe('PRIVILEGE_ESCALATION_DENIED');
    expect(await repos.users.findByUsername(DEFAULT_TEST_LOGIN_USER)).toBeNull();

    // (b) Admin phụ cố upsert đặt lại mật khẩu cho senior_gksk (đang có gksk.delete ngoài quyền sub_mgr) -> 403 PRIVILEGE_ESCALATION_DENIED
    const hijackSenior = await subAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: 'senior_gksk',
        password: 'HackedSeniorPassword@999',
      });
    expect(hijackSenior.status).toBe(403);
    expect(hijackSenior.body.error.code).toBe('PRIVILEGE_ESCALATION_DENIED');
    // Xác nhận mật khẩu gốc của senior_gksk hoàn toàn không bị ghi đè
    expect(
      (await loginAgent(app, 'senior_gksk', 'SeniorOriginalPassword@2026')).res
        .status,
    ).toBe(200);

    // (c) Admin phụ cố tạo user mới gắn nhóm super_admin hoặc gksk_staff -> 403 PRIVILEGE_ESCALATION_DENIED
    for (const forbiddenRoleId of [superId, gkskStaffId]) {
      const escalateNew = await subAgent
        .post('/api/users')
        .set('X-Requested-With', CSRF_HEADER_VALUE)
        .send({
          username: `escalated_${forbiddenRoleId}`,
          password: 'Password@2026',
          roleIds: [forbiddenRoleId],
        });
      expect(escalateNew.status).toBe(403);
      expect(escalateNew.body.error.code).toBe('PRIVILEGE_ESCALATION_DENIED');
      expect(
        await repos.users.findByUsername(`escalated_${forbiddenRoleId}`),
      ).toBeNull();
    }
  });

  it('24. Luật chống leo thang đối xứng trên PATCH /api/users/:id/password và PATCH /api/users/:id/status', async () => {
    const app = createTestApp();
    const { agent: adminAgent } = await loginAgent(app);

    const rolesRes = await adminAgent.get('/api/roles');
    const roles = rolesRes.body.items as Array<{ id: number; code: string }>;
    const superId = roles.find((r) => r.code === 'super_admin')!.id;
    const csltStaffId = roles.find((r) => r.code === 'cslt_staff')!.id;

    const subRoleRes = await adminAgent
      .post('/api/roles')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        code: 'gksk_user_mgr',
        name: 'Quản lý user GKSK',
        permissions: ['users.manage', 'gksk.view'],
      });

    await adminAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: 'sub_patch_mgr',
        password: 'Password@2026',
        roleIds: [subRoleRes.body.role.id],
      });

    const otherSuper = await adminAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: 'other_super',
        password: 'Password@2026',
        roleIds: [superId],
      });
    const csltUser = await adminAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: 'cslt_member',
        password: 'Password@2026',
        roleIds: [csltStaffId],
      });

    const { agent: subAgent } = await loginAgent(
      app,
      'sub_patch_mgr',
      'Password@2026',
    );

    for (const targetId of [
      otherSuper.body.user.id as number,
      csltUser.body.user.id as number,
    ]) {
      const pwRes = await subAgent
        .patch(`/api/users/${targetId}/password`)
        .set('X-Requested-With', CSRF_HEADER_VALUE)
        .send({ newPassword: 'HackedPassword@999' });
      expect(pwRes.status).toBe(403);
      expect(pwRes.body.error.code).toBe('PRIVILEGE_ESCALATION_DENIED');

      const stRes = await subAgent
        .patch(`/api/users/${targetId}/status`)
        .set('X-Requested-With', CSRF_HEADER_VALUE)
        .send({ isActive: false });
      expect(stRes.status).toBe(403);
      expect(stRes.body.error.code).toBe('PRIVILEGE_ESCALATION_DENIED');
    }
  });

  it('25. Luật chống leo thang đối xứng khi gỡ bản ghi deny (PUT /api/users/:id/permissions -> 403 PRIVILEGE_ESCALATION_DENIED)', async () => {
    const app = createTestApp();
    const { agent: adminAgent } = await loginAgent(app);

    const rolesRes = await adminAgent.get('/api/roles');
    const gkskStaffId = (
      rolesRes.body.items as Array<{ id: number; code: string }>
    ).find((r) => r.code === 'gksk_staff')!.id;

    // Admin phụ có 4 quyền GKSK + users.manage, NHƯNG KHÔNG CÓ `gksk.delete`
    const subRoleRes = await adminAgent
      .post('/api/roles')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        code: 'no_delete_mgr',
        name: 'Quản lý không có quyền xóa',
        permissions: [
          'users.manage',
          'gksk.view',
          'gksk.import',
          'gksk.export',
          'gksk.send',
        ],
      });

    await adminAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: 'sub_no_delete',
        password: 'Password@2026',
        roleIds: [subRoleRes.body.role.id],
      });

    // Super Admin tạo nhân viên thuộc nhóm gksk_staff nhưng gắn `deny: gksk.delete`
    // -> Tập quyền hiệu lực TRƯỚC khi sửa của nhân viên này là [view, import, export, send] ⊆ tập quyền của sub_no_delete!
    const maskedStaff = await adminAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: 'masked_staff',
        password: 'Password@2026',
        roleIds: [gkskStaffId],
      });
    const maskedId = maskedStaff.body.user.id as number;

    const maskRes = await adminAgent
      .put(`/api/users/${maskedId}/permissions`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        roleIds: [gkskStaffId],
        overrides: [{ permissionCode: 'gksk.delete', effect: 'deny' }],
      });
    expect(maskRes.status).toBe(200);
    expect(maskRes.body.effectivePermissions).not.toContain('gksk.delete');

    const { agent: subAgent } = await loginAgent(
      app,
      'sub_no_delete',
      'Password@2026',
    );

    // Admin phụ cố gắng gỡ `deny: gksk.delete` để hồi sinh quyền `gksk.delete` cho masked_staff -> CHẶN 403 PRIVILEGE_ESCALATION_DENIED!
    const removeDenyAttempt = await subAgent
      .put(`/api/users/${maskedId}/permissions`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        roleIds: [gkskStaffId],
        overrides: [],
      });
    expect(removeDenyAttempt.status).toBe(403);
    expect(removeDenyAttempt.body.error.code).toBe(
      'PRIVILEGE_ESCALATION_DENIED',
    );
  });

  it('26. Luật chống leo thang đối xứng trên thao tác Role (POST / PUT / DELETE /api/roles -> 403 PRIVILEGE_ESCALATION_DENIED)', async () => {
    const app = createTestApp();
    const { agent: adminAgent } = await loginAgent(app);

    const rolesRes = await adminAgent.get('/api/roles');
    const roles = rolesRes.body.items as Array<{ id: number; code: string }>;
    const gkskStaffId = roles.find((r) => r.code === 'gksk_staff')!.id;
    const viewerId = roles.find((r) => r.code === 'viewer')!.id;

    // Admin phụ chỉ có [roles.manage, gksk.view, gksk.import]
    const subRoleRes = await adminAgent
      .post('/api/roles')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        code: 'limited_role_mgr',
        name: 'Quản lý role giới hạn',
        permissions: ['roles.manage', 'gksk.view', 'gksk.import'],
      });

    await adminAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: 'sub_role_mgr',
        password: 'Password@2026',
        roleIds: [subRoleRes.body.role.id],
      });

    const { agent: subAgent } = await loginAgent(
      app,
      'sub_role_mgr',
      'Password@2026',
    );

    // 1. Tạo role mới chứa quyền ngoài tập quyền của mình (`gksk.delete`) -> 403 PRIVILEGE_ESCALATION_DENIED
    const badCreate = await subAgent
      .post('/api/roles')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        code: 'escalate_role',
        name: 'Leo thang',
        permissions: ['gksk.view', 'gksk.delete'],
      });
    expect(badCreate.status).toBe(403);
    expect(badCreate.body.error.code).toBe('PRIVILEGE_ESCALATION_DENIED');

    // 2. Sửa role `gksk_staff` (tập quyền TRƯỚC sửa không ⊆ sub_role_mgr, kể cả khi thu hẹp về ['gksk.view']) -> 403 PRIVILEGE_ESCALATION_DENIED
    const badUpdate = await subAgent
      .put(`/api/roles/${gkskStaffId}`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ permissions: ['gksk.view'] });
    expect(badUpdate.status).toBe(403);
    expect(badUpdate.body.error.code).toBe('PRIVILEGE_ESCALATION_DENIED');

    // 3. Xóa role `viewer` (chứa cslt.view, cslt.export, gksk.export ngoài quyền sub_role_mgr) -> 403 PRIVILEGE_ESCALATION_DENIED
    const badDelete = await subAgent
      .delete(`/api/roles/${viewerId}`)
      .set('X-Requested-With', CSRF_HEADER_VALUE);
    expect(badDelete.status).toBe(403);
    expect(badDelete.body.error.code).toBe('PRIVILEGE_ESCALATION_DENIED');

    // 4. Tạo/sửa/xóa role nằm trọn trong phạm vi quyền của mình ([gksk.view, gksk.import]) -> thành công 201 / 200 / 200
    const okCreate = await subAgent
      .post('/api/roles')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        code: 'allowed_sub_role',
        name: 'Nhóm con hợp lệ',
        permissions: ['gksk.view'],
      });
    expect(okCreate.status).toBe(201);
    const okRoleId = okCreate.body.role.id as number;

    const okUpdate = await subAgent
      .put(`/api/roles/${okRoleId}`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ permissions: ['gksk.view', 'gksk.import'] });
    expect(okUpdate.status).toBe(200);
    expect(okUpdate.body.role.permissions).toEqual(['gksk.view', 'gksk.import']);

    const okDelete = await subAgent
      .delete(`/api/roles/${okRoleId}`)
      .set('X-Requested-With', CSRF_HEADER_VALUE);
    expect(okDelete.status).toBe(200);
  });

  it('27. Tương thích E2E repos.resetAll(): tự động xóa cache cũ và re-bootstrap sạch 5 nhóm mặc định & super_admin ở request kế tiếp', async () => {
    const repos = createInMemoryRepositories();
    const app = createTestApp({ repos });

    const { agent: adminAgent } = await loginAgent(app);

    // Xóa nhóm viewer sau bootstrap lần 1
    const roles1 = (await adminAgent.get('/api/roles')).body.items as Array<{
      id: number;
      code: string;
    }>;
    expect(roles1).toHaveLength(5);
    const viewer1 = roles1.find((r) => r.code === 'viewer')!;
    expect(
      (
        await adminAgent
          .delete(`/api/roles/${viewer1.id}`)
          .set('X-Requested-With', CSRF_HEADER_VALUE)
      ).status,
    ).toBe(200);
    expect((await adminAgent.get('/api/roles')).body.items).toHaveLength(4);

    // Gọi trực tiếp repos.resetAll() (mô phỏng /__e2e/reset xóa toàn bộ DB + migrationMarkers)
    repos.resetAll();

    // Request kế tiếp tự động phát hiện mất marker, dọn cache cũ và re-bootstrap lại đủ 5 nhóm mặc định!
    const rolesAfterReset = await adminAgent.get('/api/roles');
    expect(rolesAfterReset.status).toBe(200);
    expect(
      (rolesAfterReset.body.items as Array<{ code: string }>).map(
        (r) => r.code,
      ),
    ).toEqual([
      'super_admin',
      'staff_all',
      'gksk_staff',
      'cslt_staff',
      'viewer',
    ]);
    expect(CSLT_PERMISSIONS).toHaveLength(7);
  });

  it('28. Nhật ký quản trị bằng pino (rbac_bootstrap_completed, rbac_role_created|updated|deleted, rbac_user_access_updated) ghi đủ metadata và tuyệt đối 0 rò rỉ mật khẩu/hash/họ tên PII', async () => {
    const logCollector = createLogCollector();
    const repos = createInMemoryRepositories();
    const app = createTestApp({ repos, logger: logCollector.logger });

    const canaryPassword = 'TopSecretAuditPassword!2026';
    const canaryFullName = 'NGUYỄN VĂN BÍ MẬT PII CANARY';

    const { agent: adminAgent } = await loginAgent(app);

    // 1. Tạo role -> rbac_role_created
    const createdRole = await adminAgent
      .post('/api/roles')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        code: 'audit_role',
        name: 'Nhóm kiểm toán',
        permissions: ['gksk.view'],
      });
    expect(createdRole.status).toBe(201);
    const roleId = createdRole.body.role.id as number;

    // 2. Sửa role -> rbac_role_updated
    const updatedRole = await adminAgent
      .put(`/api/roles/${roleId}`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        permissions: ['gksk.view', 'gksk.export'],
      });
    expect(updatedRole.status).toBe(200);

    // 3. Tạo user kèm nhóm & mật khẩu/họ tên canary -> rbac_user_access_updated
    const createdUser = await adminAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: 'audit_target_user',
        password: canaryPassword,
        fullName: canaryFullName,
        roleIds: [roleId],
      });
    expect(createdUser.status).toBe(201);
    const targetUserId = createdUser.body.user.id as number;

    // 4. Cập nhật nhóm + ghi đè user -> rbac_user_access_updated
    const updatedAccess = await adminAgent
      .put(`/api/users/${targetUserId}/permissions`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        roleIds: [],
        overrides: [],
      });
    expect(updatedAccess.status).toBe(200);

    // 5. Xóa role -> rbac_role_deleted
    const deletedRole = await adminAgent
      .delete(`/api/roles/${roleId}`)
      .set('X-Requested-With', CSRF_HEADER_VALUE);
    expect(deletedRole.status).toBe(200);

    expect(logCollector.infoSpy).toHaveBeenCalled();

    const parsedEntries = logCollector.getParsed();
    const events = parsedEntries
      .map((e) => e.event)
      .filter((e): e is string => typeof e === 'string');

    expect(events).toContain('rbac_bootstrap_completed');
    expect(events).toContain('rbac_role_created');
    expect(events).toContain('rbac_role_updated');
    expect(events).toContain('rbac_role_deleted');
    expect(events).toContain('rbac_user_access_updated');

    const roleUpdatedEntry = parsedEntries.find(
      (e) => e.event === 'rbac_role_updated',
    )!;
    expect(roleUpdatedEntry.actorUsername).toBe(DEFAULT_TEST_LOGIN_USER);
    expect(roleUpdatedEntry.roleCode).toBe('audit_role');
    expect(roleUpdatedEntry.addedPermissions).toEqual(['gksk.export']);
    expect(roleUpdatedEntry.removedPermissions).toEqual([]);

    const userAccessEntries = parsedEntries.filter(
      (e) => e.event === 'rbac_user_access_updated',
    );
    expect(userAccessEntries.length).toBeGreaterThanOrEqual(2);
    expect(userAccessEntries[1]!.actorUsername).toBe(DEFAULT_TEST_LOGIN_USER);
    expect(userAccessEntries[1]!.targetUsername).toBe('audit_target_user');
    expect(userAccessEntries[1]!.roleIdsBefore).toEqual([roleId]);
    expect(userAccessEntries[1]!.roleIdsAfter).toEqual([]);
    expect(userAccessEntries[1]!.removedPermissions).toEqual([
      'gksk.view',
      'gksk.export',
    ]);

    // Khẳng định tuyệt đối KHÔNG rò rỉ mật khẩu, bcrypt hash ($2a$/$2b$) hay họ tên PII trong toàn bộ log JSON
    const rawLogs = logCollector.getRaw();
    expect(rawLogs).not.toContain(canaryPassword);
    expect(rawLogs).not.toContain(canaryFullName);
    expect(rawLogs).not.toMatch(/\$2[abxy]\$\d{2}\$/);
  });

  it('29. Mặc định production giữ nguyên bcrypt cost=10 khi tạo tài khoản qua POST /api/users (không truyền bcryptRounds)', async () => {
    const defaultCostRepos = createInMemoryRepositories();
    const defaultCostApp = createApp({ repos: defaultCostRepos });
    const { agent: adminAgent } = await loginAgent(defaultCostApp);

    const createRes = await adminAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: 'default_cost_user',
        password: 'DefaultCostPassword@2026',
        fullName: 'TEST DEFAULT COST',
      });
    expect(createRes.status).toBe(201);

    const saved = await defaultCostRepos.users.findByUsername('default_cost_user');
    expect(saved).not.toBeNull();
    expect(saved!.passwordHash).toMatch(/^\$2[ab]\$10\$/);
  });
});
