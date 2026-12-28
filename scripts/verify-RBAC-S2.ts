import fs from 'node:fs';
import path from 'node:path';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import type { Express } from 'express';
import request from 'supertest';
import {
  ALL_PERMISSIONS,
  GKSK_PERMISSIONS,
  SUPER_ADMIN_ROLE_CODE,
  validatePermissionDependencies,
  type PermissionCode,
} from '../packages/shared/src/index.js';
import {
  createApp,
  DEFAULT_TEST_LOGIN_PASSWORD,
  DEFAULT_TEST_LOGIN_USER,
  type CreateAppOptions,
} from '../server/src/app.js';
import type { CsltClient } from '../server/src/cslt/csltClient.js';
import { createCsltSessionStore } from '../server/src/cslt/csltSessionStore.js';
import { createInMemoryRepositories } from '../server/src/db/inMemoryRepo.js';
import { GKSK_TABLE_NAMES } from '../server/src/db/types.js';
import { createLogger } from '../server/src/logger.js';
import {
  CSRF_HEADER_VALUE,
  listExpressRoutes,
} from '../server/src/middleware/requireAuth.js';
import {
  createRbacService,
  ensureBootstrapRbac,
  RBAC_BOOTSTRAP_MARKER,
} from '../server/src/services/rbacService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const EVIDENCE_DIR = path.join(ROOT_DIR, 'docs', 'evidence', 'RBAC-S2');
const VERIFY_OUTPUT_PATH = path.join(EVIDENCE_DIR, 'verify-output.txt');
const AUDIT_JSON_PATH = path.join(EVIDENCE_DIR, 'route-rbac-audit.json');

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
  'GET /api/roles': 'roles.manage',
  'POST /api/roles': 'roles.manage',
  'PUT /api/roles/:id': 'roles.manage',
  'DELETE /api/roles/:id': 'roles.manage',
  'GET /api/system/gksk-config': 'system.config_gksk',
  'PUT /api/system/gksk-config': 'system.config_gksk',
  'POST /api/system/check-connection': 'system.check_connection',
  'GET /api/system/cslt-config': 'system.config_cslt',
  'PUT /api/system/cslt-config': 'system.config_cslt',
};

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) {
    throw new Error(`[verify-RBAC-S2] FAILED: ${message}`);
  }
}

function createTestApp(options?: CreateAppOptions): Express {
  return createApp({
    bcryptRounds: 4,
    ...options,
  });
}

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

function createSilentLogCollector() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _enc, cb) {
      lines.push(chunk.toString('utf8'));
      cb();
    },
  });
  const logger = createLogger({ level: 'debug', destination: stream });
  return {
    logger,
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

interface RouteAuditEntry {
  method: string;
  path: string;
  category: 'public_or_auth' | 'protected';
  requiredPermission: PermissionCode | null;
  unauthStatus: number | null;
  missingCsrfStatus: number | null;
  zeroPermStatus: number | null;
  zeroPermCode: string | null;
  zeroPermRequiredPermission: string | null;
}

interface SecurityScenarioResult {
  id: string;
  description: string;
  httpStatus: number;
  code: string;
  passed: boolean;
}

async function main(): Promise<void> {
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  const lines: string[] = [];
  const routeAuditEntries: RouteAuditEntry[] = [];
  const securityMatrix: SecurityScenarioResult[] = [];
  const quietLogger = createSilentLogCollector().logger;

  lines.push('================================================================================');
  lines.push('BIÊN BẢN KIỂM CHỨNG ĐỘC LẬP BƯỚC RBAC-S2 — GKSKLaiXe v1.3');
  lines.push('Backend rbacService, Middleware requirePermission, Routes /api/roles*');
  lines.push('& Nâng cấp toàn bộ Routes/Tests (100% InMemoryRepositories, dữ liệu giả TEST*)');
  lines.push(`Thời điểm chạy: ${new Date().toISOString()}`);
  lines.push('================================================================================');
  lines.push('');

  // ---------------------------------------------------------------------------
  // [1/7] Static Code & Schema Guard
  // ---------------------------------------------------------------------------
  lines.push('[1/7] Quét tĩnh mã nguồn server & schema (0 hardcode admin, 0 root router.use, 12 bảng gksk_*)');
  const serverSrcDir = path.join(ROOT_DIR, 'server', 'src');
  const requireAuthContent = fs.readFileSync(
    path.join(serverSrcDir, 'middleware', 'requireAuth.ts'),
    'utf8',
  );
  const bannedAuthSymbols = [
    'SYSTEM_ADMIN_USERNAMES',
    'isSystemAdminUsername',
    'createRequireSystemAdminMiddleware',
    'FORBIDDEN_SYSTEM_ADMIN',
  ];
  for (const sym of bannedAuthSymbols) {
    assert(
      !requireAuthContent.includes(sym),
      `requireAuth.ts vẫn còn chứa symbol cũ: ${sym}`,
    );
  }

  const routeFiles = fs
    .readdirSync(path.join(serverSrcDir, 'routes'))
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
    .sort();
  for (const fileName of routeFiles) {
    const content = fs.readFileSync(
      path.join(serverSrcDir, 'routes', fileName),
      'utf8',
    );
    assert(
      !content.includes('isSystemAdminUsername') &&
        !content.includes('FORBIDDEN_SYSTEM_ADMIN') &&
        !content.includes('SYSTEM_ADMIN_USERNAMES'),
      `${fileName} vẫn còn hardcode kiểm tra admin cũ`,
    );
    assert(
      !/\brouter\.use\s*\(/.test(content),
      `${fileName} chứa router.use(...) trên router không có prefix`,
    );
  }
  assert(
    GKSK_TABLE_NAMES.length === 12,
    `GKSK_TABLE_NAMES phải đúng 12 bảng (thực tế: ${GKSK_TABLE_NAMES.length})`,
  );
  lines.push(`  - Đã quét requireAuth.ts + ${routeFiles.length} file route: ${routeFiles.join(', ')}`);
  lines.push(`  - Symbol hardcode cũ còn lại: 0`);
  lines.push(`  - Lệnh router.use(...) trên route files: 0`);
  lines.push(`  - Số bảng gksk_* (không thêm bảng audit): ${GKSK_TABLE_NAMES.length}`);
  lines.push('  => PASS [1/7]');
  lines.push('');

  // ---------------------------------------------------------------------------
  // [2/7] Two-Phase Bootstrap (`rbac_bootstrap_v1`) & E2E `resetAll()` Parity
  // ---------------------------------------------------------------------------
  lines.push('[2/7] Kiểm chứng Bootstrap 2 pha (rbac_bootstrap_v1) & tương thích E2E resetAll()');
  const bootRepos = createInMemoryRepositories();
  const bootHash = bcrypt.hashSync('TestBootPass@2026', 4);
  const bAdmin = await bootRepos.users.upsertByUsername({
    username: 'admin',
    passwordHash: bootHash,
    fullName: 'TEST ADMIN',
  });
  const bThang = await bootRepos.users.upsertByUsername({
    username: 'thangnh',
    passwordHash: bootHash,
    fullName: 'TEST THANG',
  });
  const bKien = await bootRepos.users.upsertByUsername({
    username: 'KIENVD',
    passwordHash: bootHash,
    fullName: 'TEST KIEN',
  });
  const bEnv = await bootRepos.users.upsertByUsername({
    username: 'test_ops_root',
    passwordHash: bootHash,
    fullName: 'TEST ENV ROOT',
  });
  const bRegular = await bootRepos.users.upsertByUsername({
    username: 'test_regular_staff',
    passwordHash: bootHash,
    fullName: 'TEST STAFF',
  });

  const boot1 = await ensureBootstrapRbac({
    repos: bootRepos,
    envLoginUser: 'test_ops_root',
    logger: quietLogger,
  });
  assert(
    boot1.oneTimeBootstrapExecuted === true &&
      JSON.stringify(boot1.assignedSuperAdminUsernames) ===
        JSON.stringify(['admin', 'thangnh', 'KIENVD', 'test_ops_root']) &&
      (await bootRepos.roles.hasMigrationMarker(RBAC_BOOTSTRAP_MARKER)) === true,
    'Pha 2 bootstrap lần đầu phải gán đúng 4 admin và ghi marker rbac_bootstrap_v1',
  );
  const seededRoles = await bootRepos.roles.list();
  assert(seededRoles.length === 5, 'Phải seed đủ 5 nhóm mẫu');
  for (const r of seededRoles) {
    assert(
      validatePermissionDependencies(r.permissions).length === 0,
      `Nhóm mẫu ${r.code} vi phạm phụ thuộc *.view`,
    );
  }
  assert(
    (await bootRepos.roles.getUserAccess(bRegular.row.id)).roleIds.length === 0,
    'Nhân viên thường phải giữ nguyên 0 quyền sau bootstrap',
  );

  // Mô phỏng sau khi đã bootstrap: xóa viewer, gỡ thangnh, xóa KIENVD rồi tạo mới kienvd, làm thiếu quyền super_admin
  const viewerSeedRow = (await bootRepos.roles.findByCode('viewer'))!;
  await bootRepos.roles.deleteById(viewerSeedRow.id);
  await bootRepos.roles.setUserRoles(bThang.row.id, []);
  await bootRepos.users.deleteById(bKien.row.id);
  const bKienRecreated = await bootRepos.users.upsertByUsername({
    username: 'kienvd',
    passwordHash: bootHash,
    fullName: 'TEST KIEN NEW',
  });
  const superBefore = (await bootRepos.roles.findByCode(SUPER_ADMIN_ROLE_CODE))!;
  await bootRepos.roles.setRolePermissions(superBefore.id, ['gksk.view']);
  assert(bAdmin.row.id > 0 && bKien.row.id > 0 && bEnv.row.id > 0, 'seed IDs valid');

  const boot2 = await ensureBootstrapRbac({
    repos: bootRepos,
    envLoginUser: 'test_ops_root',
    logger: quietLogger,
  });
  const superAfter = (await bootRepos.roles.findByCode(SUPER_ADMIN_ROLE_CODE))!;
  assert(
    boot2.oneTimeBootstrapExecuted === false &&
      superAfter.isSystem === true &&
      superAfter.permissions.length === ALL_PERMISSIONS.length &&
      (await bootRepos.roles.findByCode('viewer')) === null &&
      (await bootRepos.roles.getUserAccess(bThang.row.id)).roleIds.length === 0 &&
      (await bootRepos.roles.getUserAccess(bKienRecreated.row.id)).roleIds.length === 0,
    'Bootstrap lần 2 chỉ khôi phục invariant super_admin 17/17, không tái tạo role mẫu đã xóa hay cấp lại super_admin',
  );

  // E2E resetAll() parity
  const resetRepos = createInMemoryRepositories();
  const resetApp = createTestApp({ repos: resetRepos, logger: quietLogger });
  const { agent: resetAdmin } = await loginAgent(resetApp);
  const rBefore = (await resetAdmin.get('/api/roles')).body.items as Array<{
    id: number;
    code: string;
  }>;
  await resetAdmin
    .delete(`/api/roles/${rBefore.find((r) => r.code === 'viewer')!.id}`)
    .set('X-Requested-With', CSRF_HEADER_VALUE);
  resetRepos.resetAll();
  const rAfterReset = await resetAdmin.get('/api/roles');
  assert(
    rAfterReset.status === 200 && rAfterReset.body.items.length === 5,
    'Sau repos.resetAll() phải tự re-bootstrap sạch 5 nhóm mặc định',
  );
  lines.push(`  - Lần 1 (chưa marker): seed 5 nhóm, gán super_admin cho [${boot1.assignedSuperAdminUsernames.join(', ')}], user thường giữ 0 quyền`);
  lines.push(`  - Lần 2 (đã có rbac_bootstrap_v1): không tái tạo viewer, không cấp lại thangnh/kienvd, tự phục hồi super_admin 17/17`);
  lines.push(`  - E2E repos.resetAll(): tự dọn cache & lazy re-bootstrap đủ 5 nhóm ở request kế tiếp`);
  lines.push('  => PASS [2/7]');
  lines.push('');

  // ---------------------------------------------------------------------------
  // [3/7] 100% Express Route Security & Permission Audit (54 routes)
  // ---------------------------------------------------------------------------
  lines.push('[3/7] Kiểm toán toàn bộ route Express (54 routes: 6 công khai/auth + 48 bảo vệ RBAC)');
  const auditApp = createTestApp({ logger: quietLogger });
  const discoveredRoutes = listExpressRoutes(auditApp);

  const cfgRes = await request(auditApp).get('/api/config');
  const cfgKeys = Object.keys(cfgRes.body).sort();
  assert(
    cfgRes.status === 200 &&
      JSON.stringify(cfgKeys) ===
        JSON.stringify(['appEnv', 'baseUrlHost', 'facilityId', 'facilityName']),
    `GET /api/config phải giữ nguyên đúng 4 khóa (thực tế: ${cfgKeys.join(', ')})`,
  );

  const protectedRoutes = discoveredRoutes.filter(
    (r) =>
      r.path !== '/api/health' &&
      r.path !== '/api/config' &&
      !r.path.startsWith('/api/auth/'),
  );
  const publicOrAuthRoutes = discoveredRoutes.filter(
    (r) =>
      r.path === '/api/health' ||
      r.path === '/api/config' ||
      r.path.startsWith('/api/auth/'),
  );

  assert(
    discoveredRoutes.length === 54 && protectedRoutes.length === 48,
    `Kỳ vọng 54 route (48 bảo vệ), thực tế: ${discoveredRoutes.length} (${protectedRoutes.length})`,
  );

  const discoveredKeys = protectedRoutes
    .map((r) => `${r.method} ${r.path}`)
    .sort();
  const expectedKeys = Object.keys(EXPECTED_PROTECTED_ROUTE_PERMISSIONS).sort();
  assert(
    JSON.stringify(discoveredKeys) === JSON.stringify(expectedKeys),
    'Tập hợp route bảo vệ thực tế không khớp bảng ánh xạ 48 route chuẩn',
  );

  for (const r of publicOrAuthRoutes) {
    routeAuditEntries.push({
      method: r.method,
      path: r.path,
      category: 'public_or_auth',
      requiredPermission: null,
      unauthStatus: null,
      missingCsrfStatus: null,
      zeroPermStatus: null,
      zeroPermCode: null,
      zeroPermRequiredPermission: null,
    });
  }

  const { agent: auditAdmin } = await loginAgent(auditApp);
  await auditAdmin
    .post('/api/users')
    .set('X-Requested-With', CSRF_HEADER_VALUE)
    .send({
      username: 'test_zero_perm',
      password: 'TestZeroPassword@2026',
      fullName: 'TEST ZERO PERM',
    });
  const { agent: zeroAgent } = await loginAgent(
    auditApp,
    'test_zero_perm',
    'TestZeroPassword@2026',
  );

  for (const route of protectedRoutes) {
    const key = `${route.method} ${route.path}`;
    const expectedPerm = EXPECTED_PROTECTED_ROUTE_PERMISSIONS[key]!;
    const url = concretePath(route.path);

    const unauthRes = await sendDynamicRequest(request(auditApp), route.method, url).set(
      'X-Requested-With',
      CSRF_HEADER_VALUE,
    );
    assert(
      unauthRes.status === 401 && unauthRes.body.error.code === 'UNAUTHORIZED',
      `${key} chưa login phải trả 401 UNAUTHORIZED`,
    );

    let missingCsrfStatus: number | null = null;
    if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(route.method)) {
      const noCsrfRes = await sendDynamicRequest(zeroAgent, route.method, url);
      missingCsrfStatus = noCsrfRes.status;
      assert(
        noCsrfRes.status === 403 &&
          noCsrfRes.body.error.code === 'CSRF_HEADER_REQUIRED',
        `${key} thiếu CSRF phải trả 403 CSRF_HEADER_REQUIRED`,
      );
    }

    const forbiddenRes = await sendDynamicRequest(zeroAgent, route.method, url).set(
      'X-Requested-With',
      CSRF_HEADER_VALUE,
    );
    assert(
      forbiddenRes.status === 403 &&
        forbiddenRes.body.error.code === 'FORBIDDEN_PERMISSION' &&
        forbiddenRes.body.error.requiredPermission === expectedPerm,
      `${key} user 0 quyền phải trả 403 FORBIDDEN_PERMISSION (${expectedPerm})`,
    );

    routeAuditEntries.push({
      method: route.method,
      path: route.path,
      category: 'protected',
      requiredPermission: expectedPerm,
      unauthStatus: unauthRes.status,
      missingCsrfStatus,
      zeroPermStatus: forbiddenRes.status,
      zeroPermCode: forbiddenRes.body.error.code as string,
      zeroPermRequiredPermission: forbiddenRes.body.error
        .requiredPermission as string,
    });
  }

  // Kiểm tra GET /api/roles mở cho cả users.manage lẫn roles.manage
  const rOnlyUsers = await auditAdmin
    .post('/api/roles')
    .set('X-Requested-With', CSRF_HEADER_VALUE)
    .send({
      code: 'test_users_only',
      name: 'TEST USERS ONLY',
      permissions: ['users.manage'],
    });
  await auditAdmin
    .post('/api/users')
    .set('X-Requested-With', CSRF_HEADER_VALUE)
    .send({
      username: 'test_u_users_only',
      password: 'TestPassword@2026',
      roleIds: [rOnlyUsers.body.role.id],
    });
  const { agent: usersOnlyAgent } = await loginAgent(
    auditApp,
    'test_u_users_only',
    'TestPassword@2026',
  );
  assert(
    (await usersOnlyAgent.get('/api/users')).status === 200 &&
      (await usersOnlyAgent.get('/api/roles')).status === 200 &&
      (
        await usersOnlyAgent
          .post('/api/roles')
          .set('X-Requested-With', CSRF_HEADER_VALUE)
          .send({ code: 'test_blocked', name: 'TEST', permissions: [] })
      ).status === 403,
    'GET /api/roles phải mở cho users.manage nhưng POST /api/roles phải chặn 403',
  );

  lines.push(`  - GET /api/config: đúng 4 khóa [${cfgKeys.join(', ')}]`);
  lines.push(`  - Tổng route quét: ${discoveredRoutes.length} (${publicOrAuthRoutes.length} công khai/auth + ${protectedRoutes.length} bảo vệ RBAC)`);
  lines.push(`  - Kết quả 48/48 route bảo vệ: 401 UNAUTHORIZED | 403 CSRF (write) | 403 FORBIDDEN_PERMISSION đúng mã quyền`);
  lines.push(`  - GET /api/roles mở cho users.manage/roles.manage, POST /api/roles chặn 403 khi thiếu roles.manage`);
  lines.push('  => PASS [3/7]');
  lines.push('');

  // ---------------------------------------------------------------------------
  // [4/7] Break-Glass `.env` (`APP_LOGIN_USER`)
  // ---------------------------------------------------------------------------
  lines.push('[4/7] Kiểm chứng tài khoản dự phòng .env (break-glass super_admin ngầm định)');
  const bgRepos = createInMemoryRepositories();
  const bgHash = await bcrypt.hash('TestBgPass@2026', 4);
  const bgRbac = createRbacService({
    repos: bgRepos,
    envLoginUser: 'TestBreakGlass',
    bcryptRounds: 4,
    logger: quietLogger,
  });
  const bgApp = createTestApp({
    repos: bgRepos,
    rbacService: bgRbac,
    auth: {
      loginUser: 'TestBreakGlass',
      loginPasswordHash: bgHash,
      sessionSecret: 'test-break-glass-session-secret-32chars',
    },
    logger: quietLogger,
  });

  const { agent: bgAgent, res: bgLogin } = await loginAgent(
    bgApp,
    'testbreakglass',
    'TestBgPass@2026',
  );
  assert(
    bgLogin.status === 200 &&
      bgLogin.body.isSuperAdmin === true &&
      bgLogin.body.permissions.length === 17,
    'Đăng nhập .env không phân biệt hoa/thường phải là super_admin 17/17',
  );

  // Đổi mật khẩu tạo dòng DB 0 nhóm
  const bgPwRes = await bgAgent
    .post('/api/auth/change-password')
    .set('X-Requested-With', CSRF_HEADER_VALUE)
    .send({
      currentPassword: 'TestBgPass@2026',
      newPassword: 'TestBgPassChanged@2027',
    });
  assert(bgPwRes.status === 200, 'change-password của .env phải trả 200');
  const bgDbRow = (await bgRepos.users.findByUsername('TestBreakGlass'))!;
  assert(
    (await bgRepos.roles.getUserAccess(bgDbRow.id)).roleIds.length === 0,
    'Sau change-password, dòng DB của .env phải đang có 0 nhóm',
  );
  assert(
    (await bgAgent.get('/api/auth/me')).body.isSuperAdmin === true &&
      (await bgAgent.get('/api/users')).status === 200 &&
      (await bgRbac.countActiveSuperAdmins()) === 1,
    'Dù dòng DB có 0 nhóm, .env vẫn giữ super_admin 17/17 và được đếm vào LAST_SUPER_ADMIN_PROTECTED',
  );

  const bgOverrideRes = await bgAgent
    .put(`/api/users/${bgDbRow.id}/permissions`)
    .set('X-Requested-With', CSRF_HEADER_VALUE)
    .send({
      roleIds: [],
      overrides: [{ permissionCode: 'gksk.delete', effect: 'deny' }],
    });
  securityMatrix.push({
    id: 'BREAK_GLASS_OVERRIDE',
    description: 'Cấm gắn override lên tài khoản .env break-glass',
    httpStatus: bgOverrideRes.status,
    code: bgOverrideRes.body.error.code as string,
    passed:
      bgOverrideRes.status === 400 &&
      bgOverrideRes.body.error.code === 'SUPER_ADMIN_OVERRIDES_NOT_ALLOWED',
  });

  // Thêm super_admin thứ 2 để khóa dòng DB .env (is_active=0) -> 401 ACCOUNT_DISABLED
  const bgSuperRole = (await bgRbac.listRoles()).find(
    (r) => r.code === SUPER_ADMIN_ROLE_CODE,
  )!;
  await bgAgent
    .post('/api/users')
    .set('X-Requested-With', CSRF_HEADER_VALUE)
    .send({
      username: 'test_sa_peer',
      password: 'TestPeerPassword@2026',
      roleIds: [bgSuperRole.id],
    });
  const { agent: peerAgent } = await loginAgent(
    bgApp,
    'test_sa_peer',
    'TestPeerPassword@2026',
  );
  const bgStripRes = await peerAgent
    .put(`/api/users/${bgDbRow.id}/permissions`)
    .set('X-Requested-With', CSRF_HEADER_VALUE)
    .send({ roleIds: [], overrides: [] });
  assert(
    bgStripRes.status === 400 &&
      bgStripRes.body.error.code === 'SYSTEM_ROLE_IMMUTABLE',
    'Cấm gỡ nhóm super_admin khỏi tài khoản .env kể cả khi có super_admin thứ 2',
  );
  await peerAgent
    .patch(`/api/users/${bgDbRow.id}/status`)
    .set('X-Requested-With', CSRF_HEADER_VALUE)
    .send({ isActive: false });
  const bgDisabledMe = await bgAgent.get('/api/auth/me');
  assert(
    bgDisabledMe.status === 401 &&
      bgDisabledMe.body.error.code === 'ACCOUNT_DISABLED',
    'Dòng DB .env có is_active=0 phải trả 401 ACCOUNT_DISABLED',
  );
  lines.push('  - Case-insensitive login + change-password (DB 0 nhóm): vẫn super_admin 17/17');
  lines.push('  - countActiveSuperAdmins = 1 | override -> 400 SUPER_ADMIN_OVERRIDES_NOT_ALLOWED | gỡ role -> 400 SYSTEM_ROLE_IMMUTABLE');
  lines.push('  - Khi dòng DB is_active=0 -> GET /api/auth/me trả 401 ACCOUNT_DISABLED');
  lines.push('  => PASS [4/7]');
  lines.push('');

  // ---------------------------------------------------------------------------
  // [5/7] Realtime Permission/Status Revocation, 30s Cache TTL & Login Bypass
  // ---------------------------------------------------------------------------
  lines.push('[5/7] Kiểm chứng hiệu lực Realtime, thu hồi CSLT API 3, Cache TTL 30s & Login Bypass');
  let fakeNowMs = Date.parse('2026-12-28T08:00:00.000Z');
  const rtRepos = createInMemoryRepositories();
  let revokeCalls = 0;
  const fakeCsltClient = {
    getToken: async () => ({
      ok: true as const,
      httpStatus: 200,
      apiCode: '200',
      message: 'OK',
      durationMs: 2,
      data: {
        AccessToken: 'test-cslt-access',
        RefreshToken: 'test-cslt-refresh',
        TokenType: 'Bearer',
        Exp: Math.floor(fakeNowMs / 1000) + 3600,
        Authorities: ['kbtt:create-3th'],
        ClientId: 1,
        LoaiTK: 'CSLT',
        CsltId: 'CSLT_TEST_VERIFY',
        CsltKhuVuc: null,
        CsltDonVi: null,
        MaTTCuaCslt: '713',
        MaPxCuaCslt: '713926104',
        IsCsltChinh: true,
      },
    }),
    revokeToken: async () => {
      revokeCalls += 1;
      return {
        ok: true as const,
        httpStatus: 200,
        apiCode: '200',
        message: 'Revoked',
        durationMs: 2,
      };
    },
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
  const csltStore = createCsltSessionStore({
    client: fakeCsltClient,
    idleSweepIntervalMs: 0,
    now: () => fakeNowMs,
    logger: quietLogger,
  });
  const rtApp = createTestApp({
    repos: rtRepos,
    rbacCacheTtlMs: 30_000,
    now: () => fakeNowMs,
    csltClient: fakeCsltClient,
    csltSessionStore: csltStore,
    logger: quietLogger,
  });

  const { agent: rtAdmin } = await loginAgent(rtApp);
  const rtRoles = (await rtAdmin.get('/api/roles')).body.items as Array<{
    id: number;
    code: string;
  }>;
  const rtCsltId = rtRoles.find((r) => r.code === 'cslt_staff')!.id;
  const rtSuperId = rtRoles.find((r) => r.code === 'super_admin')!.id;

  const uRt = await rtAdmin
    .post('/api/users')
    .set('X-Requested-With', CSRF_HEADER_VALUE)
    .send({
      username: 'test_rt_user',
      password: 'TestPassword@2026',
      roleIds: [rtCsltId],
    });
  const uMe = await rtAdmin
    .post('/api/users')
    .set('X-Requested-With', CSRF_HEADER_VALUE)
    .send({ username: 'test_rt_me', password: 'TestPassword@2026' });
  const uPw = await rtAdmin
    .post('/api/users')
    .set('X-Requested-With', CSRF_HEADER_VALUE)
    .send({ username: 'test_rt_pw', password: 'TestPassword@2026' });

  const { agent: rtUserAgent } = await loginAgent(
    rtApp,
    'test_rt_user',
    'TestPassword@2026',
  );
  const { agent: rtMeAgent } = await loginAgent(
    rtApp,
    'test_rt_me',
    'TestPassword@2026',
  );
  const { agent: rtPwAgent } = await loginAgent(
    rtApp,
    'test_rt_pw',
    'TestPassword@2026',
  );

  // Mở phiên CSLT cá nhân
  const csltLoginRes = await rtUserAgent
    .post('/api/cslt/session/login')
    .set('X-Requested-With', CSRF_HEADER_VALUE)
    .send({ username: 'test_cslt_acc', password: 'mock' });
  assert(
    csltLoginRes.status === 200 && csltStore.activeSessionCount === 1,
    'Đăng nhập CSLT phải mở 1 phiên trên RAM',
  );

  // Tước quyền -> 403 tức thì
  await rtAdmin
    .put(`/api/users/${uRt.body.user.id}/permissions`)
    .set('X-Requested-With', CSRF_HEADER_VALUE)
    .send({ roleIds: [], overrides: [] });
  const afterPermRevoke = await rtUserAgent.get('/api/cslt/cases');
  assert(
    afterPermRevoke.status === 403 &&
      afterPermRevoke.body.error.code === 'FORBIDDEN_PERMISSION',
    'Tước quyền phải có hiệu lực 403 ngay lập tức',
  );

  // Khóa 3 tài khoản -> 401 ACCOUNT_DISABLED trên business route (kèm API 3 Revoke), /auth/me, và /auth/change-password
  for (const uid of [
    uRt.body.user.id as number,
    uMe.body.user.id as number,
    uPw.body.user.id as number,
  ]) {
    await rtAdmin
      .patch(`/api/users/${uid}/status`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ isActive: false });
  }
  const rtBizLocked = await rtUserAgent.get('/api/cslt/cases');
  const rtMeLocked = await rtMeAgent.get('/api/auth/me');
  const rtPwLocked = await rtPwAgent
    .post('/api/auth/change-password')
    .set('X-Requested-With', CSRF_HEADER_VALUE)
    .send({
      currentPassword: 'TestPassword@2026',
      newPassword: 'TestNewPassword@2027',
    });
  assert(
    rtBizLocked.status === 401 &&
      rtBizLocked.body.error.code === 'ACCOUNT_DISABLED' &&
      csltStore.activeSessionCount === 0 &&
      revokeCalls === 1 &&
      rtMeLocked.status === 401 &&
      rtMeLocked.body.error.code === 'ACCOUNT_DISABLED' &&
      rtPwLocked.status === 401 &&
      rtPwLocked.body.error.code === 'ACCOUNT_DISABLED',
    'Khóa Realtime phải chặn 401 ACCOUNT_DISABLED trên route nghiệp vụ (+ revoke CSLT), /auth/me, và /auth/change-password',
  );

  // Cache TTL 30s + Login Bypass
  const uTtl = await rtAdmin
    .post('/api/users')
    .set('X-Requested-With', CSRF_HEADER_VALUE)
    .send({ username: 'test_cli_ttl', password: 'TestPassword@2026' });
  const { agent: ttlOld } = await loginAgent(
    rtApp,
    'test_cli_ttl',
    'TestPassword@2026',
  );
  assert((await ttlOld.get('/api/users')).status === 403, 'Ban đầu 0 quyền -> 403');
  // Ghi thẳng DB (giả lập CLI --super-admin)
  await rtRepos.roles.setUserRoles(uTtl.body.user.id, [rtSuperId]);
  fakeNowMs += 10_000;
  assert(
    (await ttlOld.get('/api/users')).status === 403,
    'Sau +10s (< TTL 30s), phiên cũ vẫn đọc cache -> 403',
  );
  const { agent: ttlRelogin } = await loginAgent(
    rtApp,
    'test_cli_ttl',
    'TestPassword@2026',
  );
  assert(
    (await ttlRelogin.get('/api/users')).status === 200,
    'Đăng nhập lại tại +10s phải bypass cache -> 200',
  );
  await rtRepos.roles.setUserRoles(uTtl.body.user.id, []);
  fakeNowMs += 15_000;
  assert(
    (await ttlRelogin.get('/api/users')).status === 200,
    'Sau +15s tiếp (< 30s từ lần nạp cache), vẫn hit cache -> 200',
  );
  fakeNowMs += 16_000;
  assert(
    (await ttlRelogin.get('/api/users')).status === 403,
    'Sau +31s từ lần nạp cache, cache hết hạn -> đọc lại DB -> 403',
  );
  lines.push('  - Tước quyền tức thì -> 403 FORBIDDEN_PERMISSION');
  lines.push(`  - Khóa tài khoản tức thì -> 401 ACCOUNT_DISABLED (route nghiệp vụ + ${revokeCalls} lần CSLT API 3 Revoke + /auth/me + /auth/change-password)`);
  lines.push('  - Cache TTL 30s: +10s hit cache | login bypass tức thì | +31s hết hạn TTL');
  lines.push('  => PASS [5/7]');
  lines.push('');

  // ---------------------------------------------------------------------------
  // [6/7] Anti-Lockout, Dependencies, Role Validation & Symmetric Anti-Escalation
  // ---------------------------------------------------------------------------
  lines.push('[6/7] Kiểm chứng ma trận Anti-Lockout, phụ thuộc *.view, validate Role & chống leo thang đối xứng');
  const secRepos = createInMemoryRepositories();
  const secApp = createTestApp({ repos: secRepos, logger: quietLogger });
  const { agent: secAdmin } = await loginAgent(secApp);
  const secRoles = (await secAdmin.get('/api/roles')).body.items as Array<{
    id: number;
    code: string;
  }>;
  const sSuperId = secRoles.find((r) => r.code === 'super_admin')!.id;
  const sGkskId = secRoles.find((r) => r.code === 'gksk_staff')!.id;
  const sViewerId = secRoles.find((r) => r.code === 'viewer')!.id;

  const recordCase = (
    id: string,
    description: string,
    res: { status: number; body: { error?: { code?: string } } },
    expectedStatus: number,
    expectedCode: string,
  ) => {
    const actualCode = res.body.error?.code ?? 'NONE';
    const passed = res.status === expectedStatus && actualCode === expectedCode;
    securityMatrix.push({
      id,
      description,
      httpStatus: res.status,
      code: actualCode,
      passed,
    });
    assert(
      passed,
      `${id}: kỳ vọng ${expectedStatus} ${expectedCode}, thực tế ${res.status} ${actualCode}`,
    );
  };

  // Validate Role & system role immutable
  recordCase(
    'INVALID_ROLE_CODE',
    'Mã role sai định dạng / trùng super_admin',
    await secAdmin
      .post('/api/roles')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ code: 'super_admin', name: 'TEST', permissions: ['gksk.view'] }),
    400,
    'INVALID_ROLE_CODE',
  );
  recordCase(
    'ROLE_CODE_EXISTS',
    'Trùng mã nhóm đã tồn tại',
    await secAdmin
      .post('/api/roles')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ code: 'viewer', name: 'TEST DUP', permissions: ['gksk.view'] }),
    409,
    'ROLE_CODE_EXISTS',
  );
  recordCase(
    'UNKNOWN_PERMISSION_CODE',
    'Mã quyền ngoài 17 mã chuẩn',
    await secAdmin
      .post('/api/roles')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ code: 'test_bad_perm', name: 'TEST', permissions: ['gksk.magic'] }),
    400,
    'UNKNOWN_PERMISSION_CODE',
  );
  recordCase(
    'SYSTEM_ROLE_IMMUTABLE',
    'Cấm xóa nhóm hệ thống super_admin',
    await secAdmin
      .delete(`/api/roles/${sSuperId}`)
      .set('X-Requested-With', CSRF_HEADER_VALUE),
    400,
    'SYSTEM_ROLE_IMMUTABLE',
  );
  recordCase(
    'PERMISSION_DEPENDENCY_ROLE',
    'Tạo role có gksk.send thiếu gksk.view',
    await secAdmin
      .post('/api/roles')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ code: 'test_dep_role', name: 'TEST', permissions: ['gksk.send'] }),
    400,
    'PERMISSION_DEPENDENCY_VIOLATION',
  );

  // ROLE_IN_USE
  const tempRole = await secAdmin
    .post('/api/roles')
    .set('X-Requested-With', CSRF_HEADER_VALUE)
    .send({ code: 'test_in_use', name: 'TEST IN USE', permissions: ['gksk.view'] });
  const tempMember = await secAdmin
    .post('/api/users')
    .set('X-Requested-With', CSRF_HEADER_VALUE)
    .send({
      username: 'test_member',
      password: 'TestPassword@2026',
      roleIds: [tempRole.body.role.id],
    });
  recordCase(
    'ROLE_IN_USE',
    'Chặn xóa role đang còn thành viên',
    await secAdmin
      .delete(`/api/roles/${tempRole.body.role.id}`)
      .set('X-Requested-With', CSRF_HEADER_VALUE),
    409,
    'ROLE_IN_USE',
  );

  // PERMISSION_DEPENDENCY_USER
  const gkskMember = await secAdmin
    .post('/api/users')
    .set('X-Requested-With', CSRF_HEADER_VALUE)
    .send({
      username: 'test_gksk_dep',
      password: 'TestPassword@2026',
      roleIds: [sGkskId],
    });
  recordCase(
    'PERMISSION_DEPENDENCY_USER',
    'Deny gksk.view khi nhóm vẫn còn gksk.send',
    await secAdmin
      .put(`/api/users/${gkskMember.body.user.id}/permissions`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        roleIds: [sGkskId],
        overrides: [{ permissionCode: 'gksk.view', effect: 'deny' }],
      }),
    400,
    'PERMISSION_DEPENDENCY_VIOLATION',
  );

  // CANNOT_DISABLE_SELF
  recordCase(
    'CANNOT_DISABLE_SELF',
    'Cấm tự khóa tài khoản đang đăng nhập',
    await secAdmin
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: DEFAULT_TEST_LOGIN_USER,
        password: DEFAULT_TEST_LOGIN_PASSWORD,
        isActive: false,
      }),
    400,
    'CANNOT_DISABLE_SELF',
  );

  // Upsert preserves existing roles when roleIds omitted
  const upsertKeep = await secAdmin
    .post('/api/users')
    .set('X-Requested-With', CSRF_HEADER_VALUE)
    .send({
      username: 'test_gksk_dep',
      password: 'TestNewPassword@2027',
      fullName: 'TEST GKSK KEEP ROLE',
    });
  assert(
    upsertKeep.status === 200 &&
      upsertKeep.body.user.roles.map((r: { code: string }) => r.code).join(',') ===
        'gksk_staff',
    'POST /api/users upsert không truyền roleIds phải giữ nguyên nhóm cũ',
  );

  // Sub-admin with users.manage + roles.manage + gksk.{view,import,export,send} (NO gksk.delete, NO cslt.*)
  const subAdminRole = await secAdmin
    .post('/api/roles')
    .set('X-Requested-With', CSRF_HEADER_VALUE)
    .send({
      code: 'test_sub_admin',
      name: 'TEST SUB ADMIN',
      permissions: [
        'users.manage',
        'roles.manage',
        'gksk.view',
        'gksk.import',
        'gksk.export',
        'gksk.send',
      ],
    });
  const subAdminRoleId = subAdminRole.body.role.id as number;
  const subAdminUser = await secAdmin
    .post('/api/users')
    .set('X-Requested-With', CSRF_HEADER_VALUE)
    .send({
      username: 'test_sub_admin_u',
      password: 'TestPassword@2026',
      roleIds: [subAdminRoleId],
    });
  const { agent: subAgent } = await loginAgent(
    secApp,
    'test_sub_admin_u',
    'TestPassword@2026',
  );

  recordCase(
    'CANNOT_REVOKE_OWN_ADMIN_ROLE_EDIT',
    'Cấm sửa role chính mình làm mất roles.manage',
    await subAgent
      .put(`/api/roles/${subAdminRoleId}`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ permissions: ['users.manage', 'gksk.view'] }),
    400,
    'CANNOT_REVOKE_OWN_ADMIN',
  );
  recordCase(
    'CANNOT_REVOKE_OWN_ADMIN_ROLE_DEL',
    'Cấm xóa role chính mình làm mất users.manage/roles.manage',
    await subAgent
      .delete(`/api/roles/${subAdminRoleId}`)
      .set('X-Requested-With', CSRF_HEADER_VALUE),
    400,
    'CANNOT_REVOKE_OWN_ADMIN',
  );
  recordCase(
    'CANNOT_REVOKE_OWN_ADMIN_USER',
    'Cấm tự gỡ nhóm quản trị khỏi chính mình',
    await subAgent
      .put(`/api/users/${subAdminUser.body.user.id}/permissions`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ roleIds: [], overrides: [] }),
    400,
    'CANNOT_REVOKE_OWN_ADMIN',
  );

  // Symmetric anti-escalation
  recordCase(
    'ESCALATION_UPSERT_ENV',
    'Admin phụ upsert chiếm tài khoản .env',
    await subAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: DEFAULT_TEST_LOGIN_USER,
        password: 'TestHackPassword@999',
      }),
    403,
    'PRIVILEGE_ESCALATION_DENIED',
  );
  recordCase(
    'ESCALATION_UPSERT_HIGHER_USER',
    'Admin phụ upsert tài khoản có gksk.delete ngoài quyền',
    await subAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: 'test_gksk_dep',
        password: 'TestHackPassword@999',
      }),
    403,
    'PRIVILEGE_ESCALATION_DENIED',
  );
  recordCase(
    'ESCALATION_RESET_PW',
    'Admin phụ reset password user quyền cao hơn',
    await subAgent
      .patch(`/api/users/${gkskMember.body.user.id}/password`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ newPassword: 'TestHackPassword@999' }),
    403,
    'PRIVILEGE_ESCALATION_DENIED',
  );
  recordCase(
    'ESCALATION_STATUS',
    'Admin phụ khóa user quyền cao hơn',
    await subAgent
      .patch(`/api/users/${gkskMember.body.user.id}/status`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ isActive: false }),
    403,
    'PRIVILEGE_ESCALATION_DENIED',
  );

  // Masked user with deny gksk.delete -> subAdmin cannot remove deny
  const maskedUser = await secAdmin
    .post('/api/users')
    .set('X-Requested-With', CSRF_HEADER_VALUE)
    .send({
      username: 'test_masked_gksk',
      password: 'TestPassword@2026',
      roleIds: [sGkskId],
    });
  await secAdmin
    .put(`/api/users/${maskedUser.body.user.id}/permissions`)
    .set('X-Requested-With', CSRF_HEADER_VALUE)
    .send({
      roleIds: [sGkskId],
      overrides: [{ permissionCode: 'gksk.delete', effect: 'deny' }],
    });
  recordCase(
    'ESCALATION_REMOVE_DENY',
    'Admin phụ gỡ deny gksk.delete hồi sinh quyền ngoài phạm vi',
    await subAgent
      .put(`/api/users/${maskedUser.body.user.id}/permissions`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ roleIds: [sGkskId], overrides: [] }),
    403,
    'PRIVILEGE_ESCALATION_DENIED',
  );
  recordCase(
    'ESCALATION_ROLE_CREATE',
    'Admin phụ tạo role chứa quyền ngoài phạm vi (gksk.delete)',
    await subAgent
      .post('/api/roles')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ code: 'test_esc_role', name: 'TEST', permissions: ['gksk.view', 'gksk.delete'] }),
    403,
    'PRIVILEGE_ESCALATION_DENIED',
  );
  recordCase(
    'ESCALATION_ROLE_UPDATE',
    'Admin phụ sửa role gksk_staff (quyền trước sửa ngoài phạm vi)',
    await subAgent
      .put(`/api/roles/${sGkskId}`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ permissions: ['gksk.view'] }),
    403,
    'PRIVILEGE_ESCALATION_DENIED',
  );
  recordCase(
    'ESCALATION_ROLE_DELETE',
    'Admin phụ xóa role viewer (chứa cslt.* ngoài phạm vi)',
    await subAgent
      .delete(`/api/roles/${sViewerId}`)
      .set('X-Requested-With', CSRF_HEADER_VALUE),
    403,
    'PRIVILEGE_ESCALATION_DENIED',
  );

  // LAST_SUPER_ADMIN_PROTECTED
  const envRow = await secAdmin
    .post('/api/users')
    .set('X-Requested-With', CSRF_HEADER_VALUE)
    .send({
      username: DEFAULT_TEST_LOGIN_USER,
      password: DEFAULT_TEST_LOGIN_PASSWORD,
    });
  const soleSuper = await secAdmin
    .post('/api/users')
    .set('X-Requested-With', CSRF_HEADER_VALUE)
    .send({
      username: 'test_sa_sole',
      password: 'TestPassword@2026',
      roleIds: [sSuperId],
    });
  const { agent: soleAgent } = await loginAgent(
    secApp,
    'test_sa_sole',
    'TestPassword@2026',
  );
  await soleAgent
    .patch(`/api/users/${envRow.body.user.id}/status`)
    .set('X-Requested-With', CSRF_HEADER_VALUE)
    .send({ isActive: false });
  recordCase(
    'LAST_SUPER_ADMIN_PROTECTED',
    'Cấm hạ quyền tài khoản super_admin hoạt động cuối cùng',
    await soleAgent
      .put(`/api/users/${soleSuper.body.user.id}/permissions`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ roleIds: [subAdminRoleId], overrides: [] }),
    400,
    'LAST_SUPER_ADMIN_PROTECTED',
  );
  assert(tempMember.status === 201 && GKSK_PERMISSIONS.length === 5, 'sanity');

  for (const item of securityMatrix) {
    lines.push(
      `  - ${item.id.padEnd(34)} | ${String(item.httpStatus).padEnd(3)} | ${item.code.padEnd(33)} | ${item.passed ? 'PASS' : 'FAIL'}`,
    );
  }
  lines.push(`  - POST /api/users upsert không truyền roleIds: giữ nguyên nhóm gksk_staff`);
  lines.push('  => PASS [6/7]');
  lines.push('');

  // ---------------------------------------------------------------------------
  // [7/7] Pino Admin Audit Log & Zero-PII / Zero-Secret Scan
  // ---------------------------------------------------------------------------
  lines.push('[7/7] Kiểm chứng nhật ký quản trị pino (rbac_*) & quét 0 rò rỉ PII / mật khẩu / bcrypt hash');
  const logCollector = createSilentLogCollector();
  const auditLogApp = createTestApp({ logger: logCollector.logger });
  const canaryPassword = 'TEST_CANARY_SECRET_PASS_2026!';
  const canaryFullName = 'TEST NGUYEN VAN BI MAT PII';

  const { agent: logAdmin } = await loginAgent(auditLogApp);
  const logRole = await logAdmin
    .post('/api/roles')
    .set('X-Requested-With', CSRF_HEADER_VALUE)
    .send({ code: 'test_audit_role', name: 'TEST AUDIT', permissions: ['gksk.view'] });
  await logAdmin
    .put(`/api/roles/${logRole.body.role.id}`)
    .set('X-Requested-With', CSRF_HEADER_VALUE)
    .send({ permissions: ['gksk.view', 'gksk.export'] });
  const logUser = await logAdmin
    .post('/api/users')
    .set('X-Requested-With', CSRF_HEADER_VALUE)
    .send({
      username: 'test_audit_user',
      password: canaryPassword,
      fullName: canaryFullName,
      roleIds: [logRole.body.role.id],
    });
  await logAdmin
    .put(`/api/users/${logUser.body.user.id}/permissions`)
    .set('X-Requested-With', CSRF_HEADER_VALUE)
    .send({ roleIds: [], overrides: [] });
  await logAdmin
    .delete(`/api/roles/${logRole.body.role.id}`)
    .set('X-Requested-With', CSRF_HEADER_VALUE);

  const parsedLogs = logCollector.getParsed();
  const events = parsedLogs
    .map((e) => e.event)
    .filter((e): e is string => typeof e === 'string');
  const requiredEvents = [
    'rbac_bootstrap_completed',
    'rbac_role_created',
    'rbac_role_updated',
    'rbac_role_deleted',
    'rbac_user_access_updated',
  ];
  for (const ev of requiredEvents) {
    assert(events.includes(ev), `Thiếu sự kiện log quản trị bắt buộc: ${ev}`);
  }
  const rawLogs = logCollector.getRaw();
  assert(!rawLogs.includes(canaryPassword), 'Phát hiện rò rỉ mật khẩu trong log!');
  assert(!rawLogs.includes(canaryFullName), 'Phát hiện rò rỉ họ tên PII trong log!');
  assert(!/\$2[abxy]\$\d{2}\$/.test(rawLogs), 'Phát hiện rò rỉ bcrypt hash trong log!');

  lines.push(`  - Sự kiện rbac_* đã ghi (${requiredEvents.length}/5): ${requiredEvents.join(', ')}`);
  lines.push(`  - Tổng dòng log kiểm tra: ${parsedLogs.length} (0 rò rỉ password, 0 rò rỉ fullName PII, 0 bcrypt hash)`);
  lines.push('  => PASS [7/7]');
  lines.push('');

  const auditSnapshot = {
    step: 'RBAC-S2',
    generatedAt: new Date().toISOString(),
    dbTablesCount: GKSK_TABLE_NAMES.length,
    totalDiscoveredRoutes: discoveredRoutes.length,
    publicOrAuthRoutesCount: publicOrAuthRoutes.length,
    protectedRoutesCount: protectedRoutes.length,
    publicConfigKeys: cfgKeys,
    seededRoles: seededRoles.map((r) => ({
      code: r.code,
      isSystem: r.isSystem,
      permissionCount: r.permissions.length,
      permissions: r.permissions,
    })),
    routes: routeAuditEntries,
    securityMatrix,
    auditEventsVerified: requiredEvents,
    logLinesScanned: parsedLogs.length,
    piiOrSecretLeaks: 0,
  };
  fs.writeFileSync(
    AUDIT_JSON_PATH,
    `${JSON.stringify(auditSnapshot, null, 2)}\n`,
    'utf8',
  );

  lines.push('================================================================================');
  lines.push('KẾT LUẬN TỔNG HỢP RBAC-S2: PASS 7/7 HẠNG MỤC KIỂM CHỨNG');
  lines.push(`File biên bản:  ${VERIFY_OUTPUT_PATH}`);
  lines.push(`File kiểm toán: ${AUDIT_JSON_PATH}`);
  lines.push('================================================================================');

  const finalReport = `${lines.join('\n')}\n`;
  fs.writeFileSync(VERIFY_OUTPUT_PATH, finalReport, 'utf8');
  process.stdout.write(finalReport);
}

main().catch((err) => {
  process.stderr.write(
    `${err instanceof Error ? err.stack ?? err.message : String(err)}\n`,
  );
  process.exit(1);
});
