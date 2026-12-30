import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import ExcelJS from 'exceljs';
import {
  DEV_MOCK_CSLT_BASIC_AUTH_REFRESH,
  DEV_MOCK_CSLT_BASIC_AUTH_TOKEN,
  DEV_MOCK_HIS_API_KEY,
} from './dev-mock.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const EVIDENCE_DIR = path.join(ROOT_DIR, 'docs', 'evidence', 'RBAC-S3');
const E2E_LOG_PATH = path.join(EVIDENCE_DIR, 'e2e-server.log');
const VERIFY_OUTPUT_PATH = path.join(EVIDENCE_DIR, 'verify-output.txt');

let MOCK_URL = 'http://127.0.0.1:4010';
let SERVER_URL = 'http://127.0.0.1:3001';
let CLIENT_URL = 'http://127.0.0.1:5173';
const CSRF_HEADERS = { 'X-Requested-With': 'gksk' };

async function findFreePort(preferredPort) {
  const tryListen = (port) =>
    new Promise((resolve, reject) => {
      const server = net.createServer();
      server.unref();
      server.on('error', reject);
      server.listen(port, '127.0.0.1', () => {
        const addr = server.address();
        const resolvedPort =
          addr && typeof addr === 'object' ? addr.port : port;
        server.close(() => resolve(resolvedPort));
      });
    });

  try {
    return await tryListen(preferredPort);
  } catch {
    return await tryListen(0);
  }
}

const ADMIN_USER = 'admin';
const ADMIN_PASS = 'mock1234';
const GKSK_VIEW_USER = 'test_gksk_view';
const GKSK_VIEW_PASS = 'ViewPass@26';
const NO_PERM_USER = 'test_no_perm';
const NO_PERM_PASS = 'NoPerm@26';
const SUB_ADMIN_USER = 'test_sub_admin';
const SUB_ADMIN_PASS = 'SubAdm@26';
const MIX_USER = 'test_staff_mix';
const MIX_PASS = 'MixPass@26';

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function assert(condition, message) {
  if (!condition) {
    throw new Error(`VERIFY RBAC-S3 FAILED: ${message}`);
  }
}

function resolveBrowserExecutablePath() {
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

async function waitForHttpOk(url, timeoutMs = 35_000) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = '';
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
      lastErr = `HTTP ${res.status}`;
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for ${url} (${lastErr})`);
}

function killProcessTree(child) {
  if (!child || child.exitCode !== null || child.killed) {
    return;
  }
  if (process.platform === 'win32' && child.pid) {
    try {
      execSync(`taskkill /pid ${child.pid} /T /F`, { stdio: 'ignore' });
      return;
    } catch {
      // Fallback below
    }
  }
  try {
    child.kill('SIGTERM');
  } catch {
    // Ignore
  }
}

async function apiJson(url, options = {}) {
  const res = await fetch(url, options);
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: res.status, ok: res.ok, headers: res.headers, body, text };
}

function extractSetCookieHeader(resHeaders) {
  const cookies =
    typeof resHeaders.getSetCookie === 'function'
      ? resHeaders.getSetCookie()
      : [];
  if (cookies.length > 0) {
    return cookies.map((c) => c.split(';')[0]).join('; ');
  }
  const single = resHeaders.get('set-cookie');
  return single ? single.split(';')[0] : '';
}

async function walkFiles(dirPath) {
  const entries = await fsp.readdir(dirPath, { withFileTypes: true });
  const results = [];
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await walkFiles(full)));
    } else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

async function buildSampleGkskImportBuffer() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('GKSK');
  const headers = [
    'SO',
    'NGAYKHAM',
    'HOTEN',
    'GIOITINHVAL',
    'NGAYSINH',
    'DIACHITHUONGTRU',
    'MATINH_THUONGTRU',
    'MAHUYEN_THUONGTRU',
    'MAXA_THUONGTRU',
    'SOCMND_PASSPORT',
    'NGAYTHANGNAMCAP',
    'NOICAP',
    'HANGBANGLAI',
    'NGAYKETLUAN',
    'NONGDOCON',
    'DVINONGDOCON',
    'MATUY',
    'BACSYKETLUAN',
    'KETLUAN',
    'NGAYKHAMLAI',
    'LYDO',
    'TINHTRANGBENH',
    'STATE',
  ];
  ws.addRow(headers);
  ws.addRow([
    'TEST.75001.RBAC01',
    '28/12/2026',
    'TEST NGUYEN VAN RBAC',
    '0',
    '15/05/1990',
    '123 Duong Mau TEST',
    '75',
    '731',
    '25993',
    'TESTGKSK01',
    '10/10/2022',
    'Cuc CS QLHC',
    'B2',
    '28/12/2026',
    '0',
    '0',
    '0',
    'BS. TEST TRAN B',
    'A0-1',
    '',
    '',
    'Binh thuong',
    'ADD',
  ]);
  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

async function loginUi(page, username, password) {
  await page.goto(CLIENT_URL, { waitUntil: 'networkidle' });
  await page.waitForSelector('#login-username', { timeout: 15_000 });
  await page.fill('#login-username', username);
  await page.fill('#login-password', password);
  await page.click('button[type="submit"]');
}

async function logoutUi(page) {
  const logoutBtn = page.locator('[data-testid="header-logout-btn"]');
  if (await logoutBtn.isVisible().catch(() => false)) {
    await logoutBtn.click();
  } else {
    await page.locator('[data-testid="no-perm-logout-btn"]').click();
  }
  await page.waitForSelector('#login-username', { timeout: 15_000 });
}

async function main() {
  await fsp.mkdir(EVIDENCE_DIR, { recursive: true });
  await fsp.writeFile(E2E_LOG_PATH, '', 'utf8');

  const logStream = fs.createWriteStream(E2E_LOG_PATH, {
    flags: 'a',
    encoding: 'utf8',
  });

  const checks = [];
  const screenshots = [];
  const recordCheck = (code, title, detail) => {
    checks.push({ code, title, status: 'PASS', detail });
    process.stdout.write(`[RBAC-S3] PASS ${code}: ${title} — ${detail}\n`);
  };

  // 0. Quét tĩnh mã nguồn client
  const clientFiles = await walkFiles(path.join(ROOT_DIR, 'client', 'src'));
  const forbiddenCodeTokens = [
    'SYSTEM_ADMIN_USERNAMES',
    'isSystemAdminUsername',
    'FORBIDDEN_SYSTEM_ADMIN',
    'window.alert(',
    'window.confirm(',
  ];
  const staticViolations = [];
  for (const file of clientFiles) {
    const content = await fsp.readFile(file, 'utf8');
    for (const token of forbiddenCodeTokens) {
      if (content.includes(token)) {
        staticViolations.push({
          file: path.relative(ROOT_DIR, file),
          token,
        });
      }
    }
  }
  assert(
    staticViolations.length === 0,
    `Phát hiện hardcode/alert cấm ở client: ${JSON.stringify(staticViolations)}`,
  );
  recordCheck(
    'S3-STATIC',
    'Quét tĩnh client/src không còn hardcode admin & alert/confirm',
    `Đã quét ${clientFiles.length} file, 0 vi phạm`,
  );

  // Chọn cổng trống (ưu tiên 4010/3001/5173, tự đổi nếu máy đang chạy sẵn tiến trình khác)
  const mockPort = await findFreePort(4010);
  const serverPort = await findFreePort(3001);
  const clientPort = await findFreePort(5173);
  MOCK_URL = `http://127.0.0.1:${mockPort}`;
  SERVER_URL = `http://127.0.0.1:${serverPort}`;
  CLIENT_URL = `http://127.0.0.1:${clientPort}`;
  process.stdout.write(
    `[RBAC-S3] Using ports: mock=${mockPort}, server=${serverPort}, client=${clientPort}\n`,
  );

  // Khởi động dev:mock cô lập
  const devMockScript = path.join(ROOT_DIR, 'scripts', 'dev-mock.mjs');
  const devMockProc = spawn(process.execPath, [devMockScript], {
    cwd: ROOT_DIR,
    env: {
      ...process.env,
      MOCK_PORT: String(mockPort),
      PORT: String(serverPort),
      CLIENT_PORT: String(clientPort),
      APP_LOGIN_USER: ADMIN_USER,
      APP_LOGIN_PASSWORD: ADMIN_PASS,
      APP_LOGIN_PASSWORD_HASH: '',
      CSLT_ENV: 'demo',
      LOG_LEVEL: 'debug',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  devMockProc.stdout.on('data', (chunk) => logStream.write(chunk));
  devMockProc.stderr.on('data', (chunk) => logStream.write(chunk));

  const consoleErrors = [];
  const pageErrors = [];
  const leakedApiResponses = [];
  let expectedAuth401Count = 0;

  let browser = null;
  try {
    await Promise.all([
      waitForHttpOk(`${MOCK_URL}/__mock/cslt/state`, 35_000),
      waitForHttpOk(`${SERVER_URL}/api/health`, 35_000),
      waitForHttpOk(`${CLIENT_URL}/`, 35_000),
    ]);

    // Seed 1 giấy GKSK giả (TEST.75001.RBAC01) & 4 tài khoản test qua API admin
    const adminLoginRes = await apiJson(`${SERVER_URL}/api/auth/login`, {
      method: 'POST',
      headers: { ...CSRF_HEADERS, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: ADMIN_USER, password: ADMIN_PASS }),
    });
    assert(adminLoginRes.status === 200, 'Đăng nhập admin seed thất bại');
    const adminCookie = extractSetCookieHeader(adminLoginRes.headers);

    // Import 1 giấy GKSK mẫu
    const excelBuf = await buildSampleGkskImportBuffer();
    const form = new FormData();
    form.append(
      'file',
      new Blob([excelBuf], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
      'rbac_s3_sample.xlsx',
    );
    const previewRes = await fetch(`${SERVER_URL}/api/import/excel`, {
      method: 'POST',
      headers: { ...CSRF_HEADERS, Cookie: adminCookie },
      body: form,
    });
    assert(previewRes.status === 200, `Preview import HTTP ${previewRes.status}`);
    const previewJson = await previewRes.json();
    const commitRes = await apiJson(`${SERVER_URL}/api/import/commit`, {
      method: 'POST',
      headers: {
        ...CSRF_HEADERS,
        Cookie: adminCookie,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        filename: 'rbac_s3_sample.xlsx',
        rows: previewJson.rows.map((r) => ({
          rowNumber: r.rowNumber,
          fields: r.fields,
          selected: true,
        })),
      }),
    });
    assert(
      commitRes.status === 200 || commitRes.status === 201,
      `Commit import GKSK mẫu thất bại: HTTP ${commitRes.status}`,
    );

    // Lấy danh sách role mặc định
    const rolesRes = await apiJson(`${SERVER_URL}/api/roles`, {
      headers: { Cookie: adminCookie },
    });
    assert(rolesRes.status === 200, 'GET /api/roles thất bại');
    const rolesList = rolesRes.body.items;
    const roleByCode = new Map(rolesList.map((r) => [r.code, r]));
    assert(
      ['super_admin', 'staff_all', 'gksk_staff', 'cslt_staff', 'viewer'].every(
        (c) => roleByCode.has(c),
      ),
      'Thiếu 1 trong 5 nhóm quyền mặc định',
    );

    // Tạo nhóm chỉ có users.manage để test Admin phụ chống leo thang
    const subAdminRoleRes = await apiJson(`${SERVER_URL}/api/roles`, {
      method: 'POST',
      headers: {
        ...CSRF_HEADERS,
        Cookie: adminCookie,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        code: 'user_admin_only',
        name: 'Quản lý tài khoản (phụ)',
        description: 'Chỉ có quyền users.manage để kiểm chứng chống leo thang.',
        permissions: ['users.manage'],
      }),
    });
    assert(
      subAdminRoleRes.status === 201,
      `Tạo nhóm user_admin_only thất bại: ${subAdminRoleRes.status}`,
    );
    const subAdminRoleId = subAdminRoleRes.body.role.id;

    // Tạo nhóm chỉ có gksk.view
    const gkskViewRoleRes = await apiJson(`${SERVER_URL}/api/roles`, {
      method: 'POST',
      headers: {
        ...CSRF_HEADERS,
        Cookie: adminCookie,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        code: 'gksk_view_only',
        name: 'Xem GKSK (Chỉ đọc)',
        description: 'Chỉ xem danh sách & XML GKSK, không xuất file/đẩy/xóa.',
        permissions: ['gksk.view'],
      }),
    });
    assert(
      gkskViewRoleRes.status === 201,
      `Tạo nhóm gksk_view_only thất bại: ${gkskViewRoleRes.status}`,
    );
    const gkskViewRoleId = gkskViewRoleRes.body.role.id;

    // Tạo 4 tài khoản test (bao gồm cả admin đã có dòng DB để hiện badge break-glass .env)
    const usersToSeed = [
      {
        username: GKSK_VIEW_USER,
        password: GKSK_VIEW_PASS,
        fullName: 'TEST Nhan vien Xem GKSK',
        roleIds: [gkskViewRoleId],
      },
      {
        username: NO_PERM_USER,
        password: NO_PERM_PASS,
        fullName: 'TEST Tai khoan 0 Quyen',
        roleIds: [],
      },
      {
        username: SUB_ADMIN_USER,
        password: SUB_ADMIN_PASS,
        fullName: 'TEST Admin Phu',
        roleIds: [subAdminRoleId],
      },
      {
        username: MIX_USER,
        password: MIX_PASS,
        fullName: 'TEST Nhan vien Mix Quyen',
        roleIds: [roleByCode.get('gksk_staff').id, roleByCode.get('cslt_staff').id],
      },
    ];

    for (const u of usersToSeed) {
      const res = await apiJson(`${SERVER_URL}/api/users`, {
        method: 'POST',
        headers: {
          ...CSRF_HEADERS,
          Cookie: adminCookie,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ...u, isActive: true }),
      });
      assert(
        res.status === 200 || res.status === 201,
        `Tạo user ${u.username} thất bại: HTTP ${res.status}`,
      );
    }

    await apiJson(`${SERVER_URL}/api/auth/logout`, {
      method: 'POST',
      headers: { ...CSRF_HEADERS, Cookie: adminCookie },
    });

    // Mở Playwright
    const executablePath = resolveBrowserExecutablePath();
    browser = await chromium.launch({
      headless: true,
      ...(executablePath ? { executablePath } : {}),
    });
    const context = await browser.newContext({
      viewport: { width: 1366, height: 920 },
    });
    const page = await context.newPage();

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const txt = msg.text();
        const locUrl = msg.location()?.url ?? '';
        if (txt.includes('401') && locUrl.includes('/api/auth/me')) {
          expectedAuth401Count += 1;
          return;
        }
        consoleErrors.push(`${locUrl ? `[${locUrl}] ` : ''}${txt}`);
      }
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', async (response) => {
      const url = response.url();
      if (!url.includes('/api/')) return;
      const ct = response.headers()['content-type'] ?? '';
      if (!ct.includes('application/json')) return;
      try {
        const lower = (await response.text()).toLowerCase();
        const secrets = [
          'passwordhash',
          'password_hash',
          '$2a$10$',
          '$2b$10$',
          'accesstoken',
          'refreshtoken',
          'mock-cslt-',
          DEV_MOCK_CSLT_BASIC_AUTH_TOKEN.toLowerCase(),
          DEV_MOCK_CSLT_BASIC_AUTH_REFRESH.toLowerCase(),
          DEV_MOCK_HIS_API_KEY.toLowerCase(),
          ADMIN_PASS.toLowerCase(),
          GKSK_VIEW_PASS.toLowerCase(),
          NO_PERM_PASS.toLowerCase(),
          SUB_ADMIN_PASS.toLowerCase(),
          MIX_PASS.toLowerCase(),
        ];
        for (const s of secrets) {
          if (lower.includes(s)) {
            leakedApiResponses.push({ url, matched: s.slice(0, 12) });
          }
        }
      } catch {
        // Ignore streaming body
      }
    });

    const capture = async (fileName) => {
      const target = path.join(EVIDENCE_DIR, fileName);
      await page.waitForTimeout(250);
      await page.screenshot({ path: target, fullPage: false });
      const buf = await fsp.readFile(target);
      assert(buf.length > 10_000, `Ảnh ${fileName} quá nhỏ (${buf.length}B)`);
      assert(
        buf.subarray(0, 8).equals(PNG_MAGIC),
        `Ảnh ${fileName} sai chữ ký PNG`,
      );
      screenshots.push({
        name: fileName,
        bytes: buf.length,
        width: buf.readUInt32BE(16),
        height: buf.readUInt32BE(20),
      });
    };

    // === ẢNH 1: Super Admin -> Tab Nhóm quyền + Ma trận 17 quyền 3 khối ===
    await loginUi(page, ADMIN_USER, ADMIN_PASS);
    await page.waitForSelector('[data-testid="open-system-admin-btn"]', {
      timeout: 15_000,
    });
    const superAdminBtnText = await page.textContent(
      '[data-testid="open-system-admin-btn"]',
    );
    assert(
      superAdminBtnText?.includes('Hệ thống & Tài khoản'),
      `Super admin thiếu nút Hệ thống & Tài khoản: ${superAdminBtnText}`,
    );
    await page.click('[data-testid="open-system-admin-btn"]');
    await page.waitForSelector('[data-testid="sys-tab-roles"]', {
      timeout: 10_000,
    });
    await page.click('[data-testid="sys-tab-roles"]');
    await page.waitForSelector('[data-testid="roles-table"]', {
      timeout: 10_000,
    });
    await page.click('[data-testid="view-role-btn-super_admin"]');
    await page.waitForSelector('[data-testid="role-perm-matrix"]', {
      timeout: 10_000,
    });
    await page
      .locator('[data-testid="role-editor-form"]')
      .scrollIntoViewIfNeeded();
    await capture('01-roles-admin-tab.png');
    recordCheck(
      'S3-01',
      'Tab Nhóm quyền hiển thị nhóm mặc định & ma trận 17 quyền 3 khối',
      '01-roles-admin-tab.png',
    );

    // === ẢNH 2: Tạo nhóm tùy chỉnh mới (`gksk_audit`) kiểm tra tự động tick gksk.view ===
    await page.click('[data-testid="create-role-btn"]');
    await page.waitForSelector('[data-testid="role-code-input"]');
    await page.fill('[data-testid="role-code-input"]', 'gksk_audit');
    await page.fill('[data-testid="role-name-input"]', 'Đối soát GKSK');
    await page.fill(
      '[data-testid="role-desc-input"]',
      'Xem danh sách & xuất đối soát GKSK lái xe.',
    );
    await page.click('[data-testid="role-perm-matrix-check-gksk.export"]');
    const autoViewChecked = await page
      .locator('[data-testid="role-perm-matrix-check-gksk.view"]')
      .isChecked();
    assert(
      autoViewChecked,
      'Tick gksk.export phải tự động tick kèm gksk.view',
    );
    await page.click('[data-testid="save-role-btn"]');
    await page.waitForSelector('[data-testid="role-row-gksk_audit"]', {
      timeout: 10_000,
    });
    await page
      .locator('[data-testid="role-row-gksk_audit"]')
      .scrollIntoViewIfNeeded();
    await capture('02-create-custom-role.png');
    recordCheck(
      'S3-02',
      'Tạo nhóm tùy chỉnh gksk_audit (tự tick gksk.view) thành công',
      '02-create-custom-role.png',
    );

    // === ẢNH 3: Tab Quản trị người dùng có badge nhóm, ghi đè & badge .env break-glass ===
    await page.click('[data-testid="sys-tab-users"]');
    await page.waitForSelector('[data-testid="users-table"]', {
      timeout: 10_000,
    });
    const envBadge = await page.textContent(
      `[data-testid="env-break-glass-badge-${ADMIN_USER}"]`,
    );
    assert(
      envBadge?.includes('super_admin (tài khoản dự phòng .env)'),
      `Thiếu badge break-glass .env cho ${ADMIN_USER}: ${envBadge}`,
    );
    await page
      .locator('[data-testid="user-row-test_staff_mix"]')
      .scrollIntoViewIfNeeded();
    await capture('03-users-list-with-roles.png');
    recordCheck(
      'S3-03',
      'Tab Quản trị người dùng hiển thị nhóm quyền & badge tài khoản .env',
      '03-users-list-with-roles.png',
    );

    // === ẢNH 4: UserPermissionsModal chọn nhiều nhóm + ghi đè Allow/Deny + xem trước hiệu lực ===
    await page.click(`[data-testid="open-user-perms-btn-${MIX_USER}"]`);
    await page.waitForSelector('[data-testid="user-permissions-modal"]', {
      timeout: 10_000,
    });
    await page.click('[data-testid="user-override-matrix-deny-gksk.delete"]');
    await page.click('[data-testid="user-override-matrix-deny-cslt.delete"]');
    await page.click(
      '[data-testid="user-override-matrix-allow-system.check_connection"]',
    );
    await page.click('[data-testid="save-user-perms-btn"]');
    await page.waitForSelector('[data-testid="user-perms-notice"]', {
      timeout: 10_000,
    });
    const effCountText = await page.textContent(
      '[data-testid="user-perms-effective-count"]',
    );
    assert(
      effCountText?.includes('11/17'),
      `Quyền hiệu lực của ${MIX_USER} (12 - 2 deny + 1 allow) phải là 11/17, nhận ${effCountText}`,
    );
    await page
      .locator('[data-testid="user-perms-effective-preview"]')
      .scrollIntoViewIfNeeded();
    await capture('04-user-permissions-override.png');
    await page.click('[data-testid="close-user-perms-btn"]');
    await page.click('[data-testid="system-admin-close-btn"]');
    await logoutUi(page);
    recordCheck(
      'S3-04',
      'UserPermissionsModal nhiều nhóm + Allow/Deny + xem trước 11/17 quyền',
      '04-user-permissions-override.png',
    );

    // === ẢNH 5: User chỉ có gksk.view -> ẩn menu/nút thừa, Drawer Tab 2 xem XML nhưng ẩn Tải <SO>.xml ===
    await loginUi(page, GKSK_VIEW_USER, GKSK_VIEW_PASS);
    await page.waitForSelector('[data-testid="reconcile-table"]', {
      timeout: 15_000,
    });
    assert(
      (await page.locator('[data-testid="nav-link-gksk-list"]').textContent())?.trim() ===
        'KSK Lái xe',
      'Menu Phân hệ 1 phải hiển thị tên "KSK Lái xe"',
    );
    assert(
      (await page.locator('[data-testid="nav-link-import"]').count()) === 0,
      'User gksk.view không được thấy link Import Excel rời',
    );
    assert(
      (await page.locator('[data-testid="gksk-open-import-btn"]').count()) === 0,
      'User gksk.view không được thấy nút Import Excel trên màn hình KSK Lái xe',
    );
    assert(
      (await page.locator('[data-testid="nav-link-cslt"]').count()) === 0,
      'User gksk.view không được thấy link Lưu trú (CSLT)',
    );
    assert(
      (await page.locator('[data-testid="batch-send-btn"]').count()) === 0,
      'User gksk.view không được thấy nút Đẩy cổng',
    );
    assert(
      (await page.locator('[data-testid="export-reconcile-excel-btn"]').count()) ===
        0,
      'User gksk.view không được thấy nút Xuất Excel',
    );
    const viewOnlyBtnText = await page.textContent(
      '[data-testid="open-system-admin-btn"]',
    );
    assert(
      viewOnlyBtnText?.includes('Đổi mật khẩu') &&
        !viewOnlyBtnText.includes('Hệ thống'),
      `User gksk.view chỉ được thấy nút Đổi mật khẩu, nhận ${viewOnlyBtnText}`,
    );

    // Truy cập tay /cslt phải tự redirect về /
    await page.goto(`${CLIENT_URL}/cslt`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="reconcile-table"]', {
      timeout: 15_000,
    });
    assert(
      new URL(page.url()).pathname === '/',
      `Truy cập /cslt phải redirect về /, nhận ${page.url()}`,
    );

    // Mở Drawer Tab 2 xem XML: có Sao chép XML nhưng ẩn Tải <SO>.xml
    await page.locator('[data-testid^="view-detail-btn-"]').first().click();
    await page.waitForSelector('[data-testid="certificate-detail-drawer"]', {
      timeout: 10_000,
    });
    await page.click('[data-testid="drawer-tab-btn-xml"]');
    await page.waitForSelector('[data-testid="xml-preview-code"]', {
      timeout: 10_000,
    });
    assert(
      (await page.locator('[data-testid="copy-xml-btn"]').count()) === 1,
      'User gksk.view phải thấy nút Sao chép XML',
    );
    assert(
      (await page.locator('[data-testid="drawer-download-xml-btn"]').count()) ===
        0,
      'User gksk.view phải bị ẩn nút Tải <SO>.xml',
    );
    await capture('05-restricted-staff-gksk-view-only.png');
    await page.click('[data-testid="drawer-close-btn"]');
    await logoutUi(page);
    recordCheck(
      'S3-05',
      'User gksk.view ẩn menu/nút thừa, redirect /cslt -> /, Drawer xem XML nhưng ẩn tải',
      '05-restricted-staff-gksk-view-only.png',
    );

    // === ẢNH 6: User 0 quyền -> NoPermissionPage thân thiện ===
    await loginUi(page, NO_PERM_USER, NO_PERM_PASS);
    await page.waitForSelector('[data-testid="no-permission-page"]', {
      timeout: 15_000,
    });
    assert(
      (await page.locator('nav[aria-label="Điều hướng chính"]').count()) === 0,
      'User 0 quyền không được thấy thanh menu nghiệp vụ',
    );
    await capture('06-no-permission-user-page.png');
    await logoutUi(page);
    recordCheck(
      'S3-06',
      'User 0 quyền hiển thị NoPermissionPage và vẫn đăng xuất được',
      '06-no-permission-user-page.png',
    );

    // === ẢNH 7: Admin phụ (chỉ có users.manage) chống leo thang ===
    await loginUi(page, SUB_ADMIN_USER, SUB_ADMIN_PASS);
    await page.waitForSelector('[data-testid="no-permission-page"]', {
      timeout: 15_000,
    });
    await page.click('[data-testid="no-perm-open-admin-btn"]');
    await page.waitForSelector('[data-testid="sys-panel-users"]', {
      timeout: 10_000,
    });
    assert(
      (await page.locator('[data-testid="sys-tab-connection"]').count()) === 0,
      'Admin phụ chỉ có users.manage không được thấy tab Kết nối',
    );
    assert(
      (await page.locator('[data-testid="sys-tab-roles"]').count()) === 0,
      'Admin phụ chỉ có users.manage không được thấy tab Nhóm quyền',
    );
    const editAdminDisabled = await page
      .locator(`[data-testid="open-user-perms-btn-${ADMIN_USER}"]`)
      .isDisabled();
    assert(
      editAdminDisabled,
      'Admin phụ phải bị khóa nút Phân quyền trên super_admin',
    );

    // Kiểm chứng backend chặn 403 PRIVILEGE_ESCALATION_DENIED khi Admin phụ cố sửa admin qua API
    const escalationRes = await page.request.fetch(
      `${CLIENT_URL}/api/users`,
      {
        method: 'POST',
        headers: { ...CSRF_HEADERS, 'Content-Type': 'application/json' },
        data: {
          username: ADMIN_USER,
          password: 'HackedPassword@123',
        },
      },
    );
    const escalationJson = await escalationRes.json();
    assert(
      escalationRes.status() === 403 &&
        escalationJson?.error?.code === 'PRIVILEGE_ESCALATION_DENIED',
      `Admin phụ upsert super_admin phải trả 403 PRIVILEGE_ESCALATION_DENIED, nhận ${escalationRes.status()} (${escalationJson?.error?.code})`,
    );

    await capture('07-sub-admin-anti-escalation.png');
    recordCheck(
      'S3-07',
      'Admin phụ chỉ thấy tab Người dùng/Đổi MK, khóa super_admin & backend chặn 403 PRIVILEGE_ESCALATION_DENIED',
      '07-sub-admin-anti-escalation.png',
    );

    assert(
      consoleErrors.length === 0,
      `Phát hiện lỗi browser console: ${consoleErrors.join(' | ')}`,
    );
    assert(
      pageErrors.length === 0,
      `Phát hiện lỗi pageerror: ${pageErrors.join(' | ')}`,
    );
    assert(
      leakedApiResponses.length === 0,
      `Phát hiện rò rỉ bí mật JSON API: ${JSON.stringify(leakedApiResponses)}`,
    );
    recordCheck(
      'S3-SECURITY',
      'Kiểm tra console & API JSON responses',
      `0 lỗi console bất ngờ (bỏ qua ${expectedAuth401Count} bootstrap 401 /api/auth/me), 0 pageerror, 0 rò rỉ bí mật`,
    );
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
    killProcessTree(devMockProc);
    await new Promise((resolve) => logStream.end(resolve));
  }

  // Quét log server khẳng định 0 rò rỉ mật khẩu/hash/token
  const logRaw = await fsp.readFile(E2E_LOG_PATH, 'utf8');
  const logForbidden = [
    ADMIN_PASS,
    GKSK_VIEW_PASS,
    NO_PERM_PASS,
    SUB_ADMIN_PASS,
    MIX_PASS,
    '$2a$10$',
    '$2b$10$',
    DEV_MOCK_CSLT_BASIC_AUTH_TOKEN,
    DEV_MOCK_CSLT_BASIC_AUTH_REFRESH,
    DEV_MOCK_HIS_API_KEY,
    'AccessToken',
    'RefreshToken',
  ];
  const lowerLog = logRaw.toLowerCase();
  const logLeaks = logForbidden.filter((p) => lowerLog.includes(p.toLowerCase()));
  assert(
    logLeaks.length === 0,
    `Phát hiện rò rỉ trong e2e-server.log: ${logLeaks.join(', ')}`,
  );
  recordCheck(
    'S3-LOG-SCAN',
    'Quét e2e-server.log chống lộ mật khẩu/hash/token',
    `Đã quét ${logRaw.split(/\r?\n/).length} dòng, ${logForbidden.length} mẫu cấm -> 0 rò rỉ`,
  );

  const reportLines = [
    '=== BIEN BAN KIEM CHUNG RBAC-S3 (Frontend & E2E dev:mock) ===',
    `Thoi gian: ${new Date().toISOString()}`,
    `Tong so hang muc: ${checks.length} PASS`,
    '',
    '--- Chi tiet kiem chung ---',
    ...checks.map((c) => `  [PASS] ${c.code}: ${c.title} | ${c.detail}`),
    '',
    '--- Anh chup man hinh thuc te (docs/evidence/RBAC-S3/) ---',
    ...screenshots.map(
      (s) => `  - ${s.name} (${s.width}x${s.height}, ${s.bytes} bytes)`,
    ),
    '',
  ];
  await fsp.writeFile(VERIFY_OUTPUT_PATH, reportLines.join('\n'), 'utf8');
  process.stdout.write(
    `\n[RBAC-S3] HOAN TAT: ${checks.length} hang muc PASS, ${screenshots.length} anh chup tai docs/evidence/RBAC-S3/\n`,
  );
}

main().catch((err) => {
  process.stderr.write(`${err instanceof Error ? err.stack : String(err)}\n`);
  process.exit(1);
});
