import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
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
const EVIDENCE_DIR = path.join(ROOT_DIR, 'docs', 'evidence', 'CSLT-S7');
const E2E_LOG_PATH = path.join(EVIDENCE_DIR, 'e2e-server.log');
const SECURITY_SCAN_PATH = path.join(EVIDENCE_DIR, 'security-scan-output.txt');
const VERIFY_OUTPUT_PATH = path.join(EVIDENCE_DIR, 'verify-output.txt');
const REPORT_MD_PATH = path.join(EVIDENCE_DIR, 'CSLT-S7-report.md');
const VN_BCA_SAMPLE_PATH = path.join(EVIDENCE_DIR, 'tblt_vn_import_S7.xlsx');
const NN_BCA_SAMPLE_PATH = path.join(EVIDENCE_DIR, 'tblt_nn_import_S7.xlsx');
const VN_RECONCILE_SAMPLE_PATH = path.join(
  EVIDENCE_DIR,
  'CSLT_doi_soat_VN_S7.xlsx',
);

let MOCK_URL = 'http://127.0.0.1:4010';
let SERVER_URL = 'http://127.0.0.1:3001';
let CLIENT_URL = 'http://127.0.0.1:5173';
let MOCK_HOST = '127.0.0.1:4010';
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
const STAFF_USER = 'staff_cslt';
const STAFF_PASS = 'staff1234';
const CSLT_USER = 'demo_tich_hop';
const CSLT_PASS = 'Demo@#$12345';
const CSLT_SHORT_TTL_USER = 'test_cslt_short_ttl';
const CSLT_SHORT_TTL_PASS = 'mock';

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function assert(condition, message) {
  if (!condition) {
    throw new Error(`VERIFY CSLT-S7 FAILED: ${message}`);
  }
}

function getVietnamTodayYmd(nowMs = Date.now()) {
  const vn = new Date(nowMs + 7 * 3600 * 1000);
  return vn.toISOString().slice(0, 10);
}

function addDaysYmd(ymd, days) {
  const [yStr, mStr, dStr] = ymd.split('-');
  const y = Number.parseInt(yStr, 10);
  const m = Number.parseInt(mStr, 10);
  const d = Number.parseInt(dStr, 10);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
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

async function waitForHttpOk(url, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = '';
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) {
        return;
      }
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
    // Ignore if already exited
  }
}

/**
 * Giải nén tối thiểu các entry XML từ buffer `.xlsx` (ZIP) để kiểm toán raw XML
 * (`1048576`, `SoBenhAn`, `PortalStatus`, `recordKey`) không phụ thuộc gói zip ngoài.
 */
function extractZipXmlTexts(zipBuf) {
  const texts = [];
  let eocdOffset = -1;
  const minOffset = Math.max(0, zipBuf.length - 65_557);
  for (let i = zipBuf.length - 22; i >= minOffset; i -= 1) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  assert(eocdOffset >= 0, 'Không tìm thấy EOCD trong file .xlsx');
  const cdOffset = zipBuf.readUInt32LE(eocdOffset + 16);
  const totalEntries = zipBuf.readUInt16LE(eocdOffset + 10);

  let pos = cdOffset;
  for (let i = 0; i < totalEntries; i += 1) {
    if (zipBuf.readUInt32LE(pos) !== 0x02014b50) {
      break;
    }
    const method = zipBuf.readUInt16LE(pos + 10);
    const compSize = zipBuf.readUInt32LE(pos + 20);
    const nameLen = zipBuf.readUInt16LE(pos + 28);
    const extraLen = zipBuf.readUInt16LE(pos + 30);
    const commentLen = zipBuf.readUInt16LE(pos + 32);
    const localHeaderOffset = zipBuf.readUInt32LE(pos + 42);
    const fileName = zipBuf
      .subarray(pos + 46, pos + 46 + nameLen)
      .toString('utf8');
    pos += 46 + nameLen + extraLen + commentLen;

    if (!fileName.endsWith('.xml')) {
      continue;
    }
    const lhNameLen = zipBuf.readUInt16LE(localHeaderOffset + 26);
    const lhExtraLen = zipBuf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
    const rawSlice = zipBuf.subarray(dataStart, dataStart + compSize);
    let content;
    if (method === 0) {
      content = rawSlice.toString('utf8');
    } else if (method === 8) {
      content = zlib.inflateRawSync(rawSlice).toString('utf8');
    } else {
      continue;
    }
    texts.push({ fileName, content });
  }
  return texts;
}

async function inspectBcaWorkbook(buffer, qt) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const sheetNames = wb.worksheets.map((ws) => ws.name);
  const rawXmlEntries = extractZipXmlTexts(buffer);
  const allXmlJoined = rawXmlEntries.map((e) => e.content).join('\n');
  const has1048576 = allXmlJoined.includes('1048576');

  const forbiddenTokens = [
    'SoBenhAn',
    'SO_BENH_AN',
    'PortalStatus',
    'recordKey',
    'TESTBA260001',
    'TESTBA260002',
    'TESTBA260003',
    'TESTBANN0001',
    'TESTBANN0002',
  ];
  const forbiddenHits = forbiddenTokens.filter((tok) =>
    allXmlJoined.toLowerCase().includes(tok.toLowerCase()),
  );

  if (qt === 291) {
    const ws = wb.getWorksheet('DS_KHACH_VIET_NAM_LUU_TRU');
    assert(ws, 'Mẫu BCA VN thiếu sheet DS_KHACH_VIET_NAM_LUU_TRU');
    const row4 = [];
    for (let c = 1; c <= 19; c += 1) {
      row4.push(String(ws.getRow(4).getCell(c).value ?? '').trim());
    }
    let dataRows = 0;
    for (let r = 5; r <= ws.rowCount; r += 1) {
      const hoTen = String(ws.getRow(r).getCell(2).value ?? '').trim();
      if (hoTen) {
        dataRows += 1;
      }
    }
    return {
      sheetNames,
      colCount: 19,
      indexRow: row4,
      dataRows,
      has1048576,
      forbiddenHits,
    };
  }

  const ws = wb.getWorksheet('KBTT');
  assert(ws, 'Mẫu BCA NNN thiếu sheet KBTT');
  const row3 = [];
  for (let c = 1; c <= 12; c += 1) {
    row3.push(String(ws.getRow(3).getCell(c).value ?? '').trim());
  }
  let dataRows = 0;
  for (let r = 4; r <= ws.rowCount; r += 1) {
    const hoTen = String(ws.getRow(r).getCell(2).value ?? '').trim();
    if (hoTen) {
      dataRows += 1;
    }
  }
  return {
    sheetNames,
    colCount: 12,
    indexRow: row3,
    dataRows,
    has1048576,
    forbiddenHits,
  };
}

async function inspectReconcileWorkbook(buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const ws = wb.getWorksheet('CSLT_DOI_SOAT_VN');
  assert(ws, 'File đối soát thiếu sheet CSLT_DOI_SOAT_VN');
  const headers = [];
  const headerRow = ws.getRow(1);
  for (let c = 1; c <= ws.columnCount; c += 1) {
    headers.push(String(headerRow.getCell(c).value ?? '').trim());
  }
  const soBenhAnCol = headers.indexOf('SO_BENH_AN') + 1;
  const origArrivalCol = headers.indexOf('NGAY_GIO_DEN_GOC') + 1;
  const statusCol = headers.indexOf('TRANG_THAI_CONG') + 1;
  assert(soBenhAnCol > 0, 'File đối soát thiếu cột SO_BENH_AN');
  assert(origArrivalCol > 0, 'File đối soát thiếu cột NGAY_GIO_DEN_GOC');
  assert(statusCol > 0, 'File đối soát thiếu cột TRANG_THAI_CONG');

  const rows = [];
  for (let r = 2; r <= ws.rowCount; r += 1) {
    const soBa = String(ws.getRow(r).getCell(soBenhAnCol).value ?? '').trim();
    if (!soBa) continue;
    rows.push({
      soBenhAn: soBa,
      ngayGioDenGoc: String(
        ws.getRow(r).getCell(origArrivalCol).value ?? '',
      ).trim(),
      trangThaiCong: String(ws.getRow(r).getCell(statusCol).value ?? '').trim(),
    });
  }
  return {
    sheetName: ws.name,
    colCount: headers.length,
    headers,
    rows,
  };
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

function appendLog(stream, label, message) {
  stream.write(`[${label}] ${message}\n`);
}

async function main() {
  await fsp.mkdir(EVIDENCE_DIR, { recursive: true });
  await fsp.writeFile(E2E_LOG_PATH, '', 'utf8');

  const logStream = fs.createWriteStream(E2E_LOG_PATH, {
    flags: 'a',
    encoding: 'utf8',
  });

  const todayVn = getVietnamTodayYmd();
  const vnArr1 = `${todayVn} 08:15:00`;
  const vnDep1 = `${addDaysYmd(todayVn, 2)} 16:00:00`;
  const vnArr3 = `${todayVn} 07:45:00`;
  const vnDep3 = `${addDaysYmd(todayVn, 2)} 12:00:00`;
  const vnExt3 = `${addDaysYmd(todayVn, 5)} 18:00:00`;
  const nnArr1 = `${todayVn} 09:15:00`;
  const nnDep1 = `${addDaysYmd(todayVn, 2)} 12:00:00`;
  const nnExt1 = `${addDaysYmd(todayVn, 6)} 18:00:00`;
  const nnStayCandidate = addDaysYmd(todayVn, 45);
  const nnStayLimit1 = `${
    nnStayCandidate >= '2027-01-30' ? nnStayCandidate : '2027-01-30'
  } 23:59:59`;

  const mockPort = await findFreePort(4010);
  const serverPort = await findFreePort(3001);
  const clientPort = await findFreePort(5173);
  MOCK_HOST = `127.0.0.1:${mockPort}`;
  MOCK_URL = `http://${MOCK_HOST}`;
  SERVER_URL = `http://127.0.0.1:${serverPort}`;
  CLIENT_URL = `http://127.0.0.1:${clientPort}`;
  process.stdout.write(
    `[CSLT-S7] Using ports: mock=${mockPort}, server=${serverPort}, client=${clientPort}\n`,
  );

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

  devMockProc.stdout.on('data', (chunk) => {
    logStream.write(chunk);
  });
  devMockProc.stderr.on('data', (chunk) => {
    logStream.write(chunk);
  });

  const consoleErrors = [];
  const expectedAuthBootstrap401s = [];
  const pageErrors = [];
  const leakedApiResponses = [];
  const stepResults = [];
  const screenshots = [];

  const recordStep = (code, title, status, detail) => {
    stepResults.push({ code, title, status, detail });
    process.stdout.write(`[CSLT-S7] ${status} ${code}: ${title} — ${detail}\n`);
  };

  let browser = null;
  try {
    // 0. Chờ dev:mock sẵn sàng (mock:4010, server:3001, client:5173)
    await Promise.all([
      waitForHttpOk(`${MOCK_URL}/__mock/cslt/state`, 35_000),
      waitForHttpOk(`${SERVER_URL}/api/health`, 35_000),
      waitForHttpOk(`${CLIENT_URL}/`, 35_000),
    ]);
    await apiJson(`${MOCK_URL}/__mock/cslt/reset`, { method: 'POST' });

    // Kiểm tra cô lập dev:mock & hợp đồng 4 khóa /api/config
    const pubCfgRes = await apiJson(`${SERVER_URL}/api/config`);
    assert(pubCfgRes.status === 200, `GET /api/config HTTP ${pubCfgRes.status}`);
    const cfgKeys = Object.keys(pubCfgRes.body).sort();
    assert(
      JSON.stringify(cfgKeys) ===
        JSON.stringify(['appEnv', 'baseUrlHost', 'facilityId', 'facilityName']),
      `GET /api/config thay đổi khóa: ${cfgKeys.join(',')}`,
    );
    assert(
      pubCfgRes.body.appEnv === 'test',
      `dev:mock phải đặt APP_ENV=test, nhận ${pubCfgRes.body.appEnv}`,
    );
    recordStep(
      'S7-00',
      'Khởi động dev:mock cô lập & giữ 4 khóa /api/config',
      'PASS',
      `keys=[${cfgKeys.join(',')}], appEnv=${pubCfgRes.body.appEnv}, host=${pubCfgRes.body.baseUrlHost}`,
    );

    // 1. Admin tạo tài khoản nhân viên thường `staff_cslt` (không thuộc admin/thangnh/kienvd)
    const adminLoginRes = await apiJson(`${SERVER_URL}/api/auth/login`, {
      method: 'POST',
      headers: { ...CSRF_HEADERS, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: ADMIN_USER, password: ADMIN_PASS }),
    });
    assert(
      adminLoginRes.status === 200,
      `Đăng nhập admin thất bại: HTTP ${adminLoginRes.status}`,
    );
    const adminCookie = extractSetCookieHeader(adminLoginRes.headers);
    assert(adminCookie, 'Thiếu cookie phiên admin');

    const adminCfgCheck = await apiJson(`${SERVER_URL}/api/system/cslt-config`, {
      headers: { Cookie: adminCookie },
    });
    assert(
      adminCfgCheck.status === 200,
      `Admin phải gọi được GET /api/system/cslt-config (nhận ${adminCfgCheck.status})`,
    );

    const rolesRes = await apiJson(`${SERVER_URL}/api/roles`, {
      headers: { Cookie: adminCookie },
    });
    assert(
      rolesRes.status === 200 && Array.isArray(rolesRes.body?.items),
      `Lấy danh sách nhóm quyền thất bại: HTTP ${rolesRes.status}`,
    );
    const csltStaffRole = rolesRes.body.items.find(
      (r) => r.code === 'cslt_staff',
    );
    assert(csltStaffRole, 'Không tìm thấy nhóm mặc định cslt_staff');

    const createStaffRes = await apiJson(`${SERVER_URL}/api/users`, {
      method: 'POST',
      headers: {
        ...CSRF_HEADERS,
        Cookie: adminCookie,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        username: STAFF_USER,
        password: STAFF_PASS,
        fullName: 'TEST Nhan vien CSLT',
        isActive: true,
        roleIds: [csltStaffRole.id],
      }),
    });
    assert(
      createStaffRes.status === 200 || createStaffRes.status === 201,
      `Tạo user thường thất bại: HTTP ${createStaffRes.status}`,
    );

    await apiJson(`${SERVER_URL}/api/auth/logout`, {
      method: 'POST',
      headers: { ...CSRF_HEADERS, Cookie: adminCookie },
    });

    // 2. Mở trình duyệt Playwright kiểm thử toàn trình dưới quyền `staff_cslt`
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
        if (
          txt.includes('401 (Unauthorized)') &&
          locUrl.includes('/api/auth/me')
        ) {
          expectedAuthBootstrap401s.push(`${locUrl}: ${txt}`);
          return;
        }
        consoleErrors.push(`${locUrl ? `[${locUrl}] ` : ''}${txt}`);
        appendLog(logStream, 'browser-console-error', `${locUrl} ${txt}`.trim());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
      appendLog(logStream, 'browser-pageerror', err.message);
    });
    page.on('response', async (response) => {
      const url = response.url();
      if (
        !url.includes('/api/cslt/') &&
        !url.includes('/api/config') &&
        !url.includes('/api/system/') &&
        !url.includes('/api/auth/')
      ) {
        return;
      }
      const ct = response.headers()['content-type'] ?? '';
      if (!ct.includes('application/json')) {
        return;
      }
      try {
        const lowerText = (await response.text()).toLowerCase();
        const responseSecrets = [
          'accesstoken',
          'refreshtoken',
          'refresh_token',
          'access_token',
          'mock-cslt-',
          'cslt_basic_auth',
          'his_api_key',
          'x-api-key',
          DEV_MOCK_CSLT_BASIC_AUTH_TOKEN.toLowerCase(),
          DEV_MOCK_CSLT_BASIC_AUTH_REFRESH.toLowerCase(),
          DEV_MOCK_HIS_API_KEY.toLowerCase(),
          CSLT_PASS.toLowerCase(),
          STAFF_PASS.toLowerCase(),
          ADMIN_PASS.toLowerCase(),
          'bearer ',
          'eyj',
        ];
        for (const s of responseSecrets) {
          if (lowerText.includes(s)) {
            leakedApiResponses.push({ url, matched: s.slice(0, 16) });
          }
        }
      } catch {
        // Ignore streaming/disposed response bodies
      }
    });

    const capture = async (fileName, { fullPage = true } = {}) => {
      if (!fullPage) {
        await page.evaluate(() => {
          globalThis.scrollTo(0, 0);
        });
        await new Promise((resolve) => setTimeout(resolve, 120));
      }
      const target = path.join(EVIDENCE_DIR, fileName);
      await page.screenshot({ path: target, fullPage });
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

    // Dùng `page.request` (dùng chung cookie phiên trình duyệt `staff_cslt`)
    // để kiểm tra API contract / negative cases mà không làm nhiễu DOM console bởi lỗi HTTP chủ đích.
    const staffApi = async (method, apiPath, body) => {
      const url = `${CLIENT_URL}${apiPath}`;
      const headers = { 'X-Requested-With': 'gksk' };
      const reqOpts = { headers };
      if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
        reqOpts.data = body;
      }
      const res = await page.request.fetch(url, {
        method,
        ...reqOpts,
      });
      const text = await res.text();
      let json = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = text;
      }
      return { status: res.status(), ok: res.ok(), body: json };
    };

    // S7-01: Đăng nhập user thường & kiểm tra chặn adminOnlyApi
    await page.goto(CLIENT_URL, { waitUntil: 'networkidle' });
    await page.fill('input[name="username"], #login-username', STAFF_USER);
    await page.fill('input[name="password"], #login-password', STAFF_PASS);
    await page.click('button[type="submit"]');
    await page.waitForSelector('[data-testid="nav-link-cslt"]', {
      timeout: 15_000,
    });
    await page.click('[data-testid="nav-link-cslt"]');
    await page.waitForSelector('[data-testid="cslt-page"]', { timeout: 15_000 });
    await page.waitForSelector('[data-testid="cslt-env-badge"]', {
      timeout: 15_000,
    });
    const envBadgeText = await page.textContent('[data-testid="cslt-env-badge"]');
    assert(
      envBadgeText?.includes('DEMO'),
      `Badge CSLT phải là DEMO, nhận "${envBadgeText}"`,
    );

    // Chặn user thường truy cập cấu hình nóng admin
    const staffAdminCheck = await staffApi('GET', '/api/system/cslt-config');
    assert(
      staffAdminCheck.status === 403 &&
        staffAdminCheck.body?.error?.code === 'FORBIDDEN_PERMISSION',
      `User thường gọi GET /api/system/cslt-config phải trả 403 FORBIDDEN_PERMISSION, nhận ${staffAdminCheck.status} (${staffAdminCheck.body?.error?.code ?? 'none'})`,
    );
    const openSysBtnText = await page.textContent(
      '[data-testid="open-system-admin-btn"]',
    );
    assert(
      openSysBtnText?.includes('Đổi mật khẩu') &&
        !openSysBtnText.includes('Hệ thống'),
      `User thường chỉ được thấy nút Đổi mật khẩu, nhận "${openSysBtnText}"`,
    );
    const csltSessBefore = await staffApi('GET', '/api/cslt/session');
    assert(
      csltSessBefore.status === 200 &&
        csltSessBefore.body?.csltEnv === 'demo' &&
        csltSessBefore.body?.csltBaseUrlHost === MOCK_HOST,
      `GET /api/cslt/session không khớp môi trường mock demo (${csltSessBefore.body?.csltBaseUrlHost} !== ${MOCK_HOST})`,
    );
    await capture('01-staff-login-cslt.png');
    recordStep(
      'S7-01',
      'Đăng nhập user thường & kiểm tra phân quyền /cslt',
      'PASS',
      `staff_cslt (nhóm cslt_staff) vào /cslt (200), GET /api/system/cslt-config -> 403 FORBIDDEN_PERMISSION, badge=[DEMO]`,
    );

    // S7-02: Kiểm tra kết nối (user thường) & Đăng nhập CSLT cá nhân
    await page.click('[data-testid="cslt-check-connection-btn"]');
    await page.waitForSelector('[data-testid="cslt-conn-check-result"]', {
      timeout: 15_000,
    });
    await page.click('[data-testid="cslt-toggle-login-btn"]');
    await page.waitForSelector('[data-testid="cslt-login-form"]', {
      timeout: 10_000,
    });
    await page.fill('[data-testid="cslt-login-username-input"]', CSLT_USER);
    await page.fill('[data-testid="cslt-login-password-input"]', CSLT_PASS);
    await page.click('[data-testid="cslt-login-submit-btn"]');
    await page.waitForSelector('[data-testid="cslt-authority-badge"]', {
      timeout: 15_000,
    });
    const authBadge = await page.textContent(
      '[data-testid="cslt-authority-badge"]',
    );
    assert(
      authBadge?.includes('kbtt:create-3th'),
      `Thiếu quyền kbtt:create-3th sau đăng nhập CSLT: ${authBadge}`,
    );
    await page.click('[data-testid="cslt-check-connection-btn"]');
    await page.waitForFunction(
      () => {
        const el = globalThis.document.querySelector(
          '[data-testid="cslt-check-session-card"]',
        );
        return Boolean(
          el &&
            (el.textContent?.includes('demo_tich_hop') ||
              el.textContent?.includes('kbtt:create-3th')),
        );
      },
      undefined,
      { timeout: 15_000 },
    );
    const sessCardText = await page.textContent(
      '[data-testid="cslt-check-session-card"]',
    );
    assert(
      sessCardText?.includes('demo_tich_hop') ||
        sessCardText?.includes('kbtt:create-3th'),
      `Thẻ kiểm tra phiên CSLT không hiển thị hợp lệ: ${sessCardText}`,
    );
    await capture('02-check-conn-and-cslt-session.png');
    recordStep(
      'S7-02',
      'Kiểm tra kết nối HIS/CSLT & Đăng nhập phiên CSLT cá nhân',
      'PASS',
      `User thường gọi check-connection (200), đăng nhập ${CSLT_USER} có quyền kbtt:create-3th`,
    );

    // S7-03: Kéo HIS toàn viện (khoa_id=0, qt=291) & Lưu HSBA mới
    await page.click('[data-testid="cslt-open-sync-btn"]');
    await page.waitForSelector('[data-testid="cslt-sync-modal"]', {
      timeout: 10_000,
    });
    await page.selectOption('[data-testid="cslt-his-khoa-select"]', '0');
    await page.selectOption('[data-testid="cslt-his-qt-select"]', '291');
    await page.click('[data-testid="cslt-his-preview-btn"]');
    await page.waitForSelector('[data-testid="cslt-sync-preview-table"]', {
      timeout: 15_000,
    });

    const hisVnPreviewCheck = await staffApi('POST', '/api/cslt/sync/his-preview', {
      fromDate: todayVn,
      toDate: todayVn,
      khoaId: 0,
      qt: 291,
    });
    assert(
      hisVnPreviewCheck.status === 200 &&
        hisVnPreviewCheck.body?.rows?.length === 3,
      `Kéo HIS khoa_id=0 qt=291 phải trả 3 HSBA, nhận ${hisVnPreviewCheck.body?.rows?.length}`,
    );
    const prevBa1 = hisVnPreviewCheck.body.rows.find(
      (i) => i.caseFields.soBenhAn === 'TESTBA260001',
    );
    const prevBa2 = hisVnPreviewCheck.body.rows.find(
      (i) => i.caseFields.soBenhAn === 'TESTBA260002',
    );
    const prevBa3 = hisVnPreviewCheck.body.rows.find(
      (i) => i.caseFields.soBenhAn === 'TESTBA260003',
    );
    assert(
      prevBa1?.caseFields?.gioiTinh === 'M' &&
        prevBa1?.caseFields?.gioiTinhDisplay === 'M - Nam' &&
        prevBa2?.caseFields?.gioiTinh === 'F' &&
        prevBa2?.caseFields?.gioiTinhDisplay === 'F - Nữ' &&
        prevBa3?.caseFields?.gioiTinh === 'M' &&
        prevBa3?.caseFields?.gioiTinhDisplay === 'M - Nam',
      'Sai ánh xạ giới tính BHXH (Q15: 0=Nam, 1=Nữ)',
    );
    assert(
      prevBa2?.caseFields?.ngayDiDuKienStr === '',
      'Không được tự bịa DenNgay khi HIS trả trống (Q17)',
    );
    await capture('03-his-pull-all-depts-preview.png');

    await page.click('[data-testid="cslt-sync-commit-btn"]');
    await page.waitForSelector('[data-testid="cslt-sync-modal"]', {
      state: 'detached',
      timeout: 15_000,
    });
    await page.waitForSelector('[data-testid="cslt-cases-table"]', {
      timeout: 15_000,
    });
    recordStep(
      'S7-03',
      'Kéo HIS toàn viện (khoa_id=0) & Lưu 3 HSBA VN mới',
      'PASS',
      `3/3 HSBA TESTBA260001..003 đã lưu; Q15 (0=Nam, 1=Nữ) khớp; Q17 giữ rỗng DenNgay`,
    );

    // S7-04: Kéo lại HIS xác nhận bỏ qua trùng & đồng thời nạp thêm NNN (qt=0)
    await page.click('[data-testid="cslt-open-sync-btn"]');
    await page.waitForSelector('[data-testid="cslt-sync-modal"]', {
      timeout: 10_000,
    });
    await page.selectOption('[data-testid="cslt-his-khoa-select"]', '0');
    await page.selectOption('[data-testid="cslt-his-qt-select"]', '291');
    await page.click('[data-testid="cslt-his-preview-btn"]');
    await page.waitForSelector('[data-testid="cslt-sync-preview-table"]', {
      timeout: 15_000,
    });
    const repullApi = await staffApi('POST', '/api/cslt/sync/his-preview', {
      fromDate: todayVn,
      toDate: todayVn,
      khoaId: 0,
      qt: 291,
    });
    assert(
      repullApi.status === 200 &&
        repullApi.body?.summary?.newCount === 0 &&
        repullApi.body?.rows?.every((i) => i.defaultSelected === false),
      `Kéo lại HIS phải bỏ qua trùng (new=0, defaultSelected=false)`,
    );
    await capture('04-his-repull-skip-duplicates.png');
    await page.click('[data-testid="cslt-sync-close-btn"]');
    await page.waitForSelector('[data-testid="cslt-sync-modal"]', {
      state: 'detached',
      timeout: 10_000,
    });

    // Kéo & lưu NNN (qt=0, khoa_id=0) để kiểm thử trọn cả API 4 & API 13
    const hisNnPrev = await staffApi('POST', '/api/cslt/sync/his-preview', {
      fromDate: todayVn,
      toDate: todayVn,
      khoaId: 0,
      qt: 0,
    });
    assert(
      hisNnPrev.status === 200 && hisNnPrev.body?.rows?.length === 2,
      `Kéo HIS NNN khoa_id=0 phải trả 2 HSBA, nhận ${hisNnPrev.body?.rows?.length}`,
    );
    const nnCommit = await staffApi('POST', '/api/cslt/sync/commit', {
      sourceType: 'his',
      sourceLabel: 'HIS NNN All Depts S7',
      qt: 0,
      overwriteEmpty: false,
      items: hisNnPrev.body.rows.map((it) => ({
        recordKey: it.recordKey,
        khoaId: it.khoaId,
        selected: true,
        caseFields: it.caseFields,
      })),
    });
    assert(
      nnCommit.status === 200 && nnCommit.body?.insertedCount === 2,
      `Lưu 2 HSBA NNN thất bại: HTTP ${nnCommit.status}`,
    );
    recordStep(
      'S7-04',
      'Kéo lại HIS xác nhận bỏ qua trùng & Nạp thêm 2 HSBA NNN',
      'PASS',
      `VN re-pull: newCount=0, 3/3 defaultSelected=false; NNN inserted=2 (TESTBANN0001..002)`,
    );

    // Lấy map id theo SoBenhAn
    const loadCaseMap = async () => {
      const listRes = await staffApi(
        'GET',
        '/api/cslt/cases?tab=all&page=1&pageSize=100',
      );
      assert(listRes.status === 200, `GET /api/cslt/cases HTTP ${listRes.status}`);
      const byBa = new Map();
      for (const item of listRes.body.items) {
        byBa.set(item.soBenhAn ?? item.recordKey, item);
      }
      return { byBa, counts: listRes.body.counts };
    };

    let { byBa } = await loadCaseMap();
    const ba1 = byBa.get('TESTBA260001');
    const ba2 = byBa.get('TESTBA260002');
    const ba3 = byBa.get('TESTBA260003');
    const nn1 = byBa.get('TESTBANN0001');
    assert(ba1 && ba2 && ba3 && nn1, 'Thiếu HSBA trong DB sau khi lưu');

    // S7-05: Đặt ngày đi dự kiến hàng loạt (TESTBA260002) + Non-empty Merge (Q18) + Sửa nhanh Drawer (TESTBA260001, 003, NN1)
    await page.click('[data-testid="cslt-filter-reset-btn"]');
    await page.waitForFunction(
      () => {
        const el = globalThis.document.querySelector(
          '[data-testid="cslt-filter-batch"]',
        );
        return Boolean(el?.textContent?.includes('(2)'));
      },
      undefined,
      { timeout: 15_000 },
    );
    await page.waitForSelector(`[data-testid="cslt-row-check-${ba2.id}"]`, {
      timeout: 15_000,
    });
    await page.click(`[data-testid="cslt-row-check-${ba2.id}"]`);
    await page.click('[data-testid="cslt-bulk-departure-btn"]');
    await page.waitForSelector('[data-testid="cslt-bulk-departure-modal"]', {
      timeout: 10_000,
    });
    await page.selectOption('[data-testid="cslt-bulk-dep-mode-select"]', 'add_days');
    await page.fill('[data-testid="cslt-bulk-dep-days-input"]', '3');
    await page.click('[data-testid="cslt-bulk-dep-submit-btn"]');
    await page.waitForSelector('[data-testid="cslt-bulk-departure-modal"]', {
      state: 'detached',
      timeout: 15_000,
    });

    ({ byBa } = await loadCaseMap());
    const ba2AfterBulk = byBa.get('TESTBA260002');
    assert(
      ba2AfterBulk.manualEdited === true &&
        ba2AfterBulk.caseFields.ngayDiDuKienStr.length > 0,
      'Đặt ngày đi dự kiến hàng loạt phải điền ngayDiDuKienStr và bật manualEdited=true',
    );

    // Kiểm chứng Non-empty Merge (Q18): kéo đè HIS có DenNgay="" với overwriteEmpty=false không được xóa trắng
    const ba2SavedDep = ba2AfterBulk.caseFields.ngayDiDuKienStr;
    const mergeRes = await staffApi('POST', '/api/cslt/sync/commit', {
      sourceType: 'his',
      sourceLabel: 'HIS Non-empty Merge Check S7',
      qt: 291,
      overwriteEmpty: false,
      items: [
        {
          recordKey: prevBa2.recordKey,
          khoaId: prevBa2.khoaId,
          selected: true,
          caseFields: prevBa2.caseFields,
        },
      ],
    });
    assert(mergeRes.status === 200, 'Commit Non-empty Merge thất bại');
    ({ byBa } = await loadCaseMap());
    assert(
      byBa.get('TESTBA260002').caseFields.ngayDiDuKienStr === ba2SavedDep,
      'Non-empty Merge (Q18) đã làm mất ngayDiDuKienStr đã sửa tay',
    );

    // Xác nhận nút Đặt lại làm mới cả dropdown đợt lấy (2 -> 3) sau khi commit ngoài modal
    await page.click('[data-testid="cslt-filter-reset-btn"]');
    await page.waitForFunction(
      () => {
        const el = globalThis.document.querySelector(
          '[data-testid="cslt-filter-batch"]',
        );
        return Boolean(el?.textContent?.includes('(3)'));
      },
      undefined,
      { timeout: 15_000 },
    );

    // Sửa nhanh Drawer UI cho TESTBA260001 (đổi ngày đến sang hôm nay UTC+7 để qua pre-validate)
    await page.click(`[data-testid="cslt-detail-btn-${ba1.id}"]`);
    await page.waitForSelector('[data-testid="cslt-case-drawer"]', {
      timeout: 10_000,
    });
    await page.fill('[data-testid="cslt-edit-ngayden"]', vnArr1);
    await page.fill('[data-testid="cslt-edit-ngaydi"]', vnDep1);
    await page.click('[data-testid="cslt-drawer-save-btn"]');
    await page.waitForSelector('[data-testid="cslt-drawer-notice"]', {
      timeout: 15_000,
    });
    // Xác nhận tab Payload JSON cô lập SoBenhAn & PortalStatus
    await page.click('[data-testid="cslt-drawer-tab-payload"]');
    await page.waitForSelector('[data-testid="cslt-payload-json-pre"]', {
      timeout: 10_000,
    });
    const payloadText = await page.textContent(
      '[data-testid="cslt-payload-json-pre"]',
    );
    assert(
      payloadText &&
        !payloadText.includes('SoBenhAn') &&
        !payloadText.includes('PortalStatus') &&
        !payloadText.includes('TESTBA260001'),
      'Tab Payload JSON không cô lập SoBenhAn/PortalStatus',
    );
    await page.click('[data-testid="cslt-drawer-tab-fields"]');
    await capture('05-drawer-quick-edit-and-bulk.png', { fullPage: false });
    await page.click('[data-testid="cslt-drawer-close-btn"]');
    await page.waitForSelector('[data-testid="cslt-case-drawer"]', {
      state: 'detached',
      timeout: 10_000,
    });

    // Cập nhật TESTBA260003 & TESTBANN0001 sang hôm nay UTC+7 qua PATCH API
    const p3 = await staffApi('PATCH', `/api/cslt/cases/${ba3.id}`, {
      ngayDenCsltStr: vnArr3,
      ngayDiDuKienStr: vnDep3,
    });
    assert(
      p3.status === 200 && p3.body?.case?.status === 'unsent',
      `PATCH TESTBA260003 phải thành unsent, nhận ${p3.status}/${p3.body?.case?.status}`,
    );
    const pNn1 = await staffApi('PATCH', `/api/cslt/cases/${nn1.id}`, {
      ngayDenCsltStr: nnArr1,
      ngayDiDuKienStr: nnDep1,
      ngayTraPhongStr: nnDep1,
      thoiHanTamTruStr: nnStayLimit1,
    });
    assert(
      pNn1.status === 200 && pNn1.body?.case?.status === 'unsent',
      `PATCH TESTBANN0001 phải thành unsent, nhận ${pNn1.status}/${pNn1.body?.case?.status}`,
    );
    recordStep(
      'S7-05',
      'Đặt ngày đi hàng loạt, Non-empty Merge & Sửa nhanh Drawer',
      'PASS',
      `TESTBA260002 filled (${ba2SavedDep}) & giữ nguyên sau kéo lại; TESTBA260001/003/NN1 chuyển unsent; Payload cô lập SoBenhAn`,
    );

    // S7-06: Đẩy cổng 2 bước có fallbackSingleOn400
    await apiJson(`${MOCK_URL}/__mock/cslt/fail`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        target: 'declare-vn',
        mode: 'bad-item-in-batch',
        count: 2,
        badMatchValue: '075085000111',
        message: 'S7 mock bad item 400 in batch',
      }),
    });

    await page.click('[data-testid="cslt-filter-reset-btn"]');
    await page.waitForSelector(`[data-testid="cslt-row-check-${ba1.id}"]`, {
      timeout: 15_000,
    });
    await page.click(`[data-testid="cslt-row-check-${ba1.id}"]`);
    await page.click(`[data-testid="cslt-row-check-${ba3.id}"]`);
    await page.click('[data-testid="cslt-action-declare-btn"]');
    await page.waitForSelector('[data-testid="cslt-submit-modal"]', {
      timeout: 10_000,
    });
    await page.waitForSelector('[data-testid="cslt-submit-confirm-real-btn"]', {
      timeout: 15_000,
    });
    await page.waitForSelector('[data-testid="cslt-submit-demo-warning"]', {
      timeout: 10_000,
    });
    await page.click('[data-testid="cslt-submit-confirm-real-btn"]');
    await page.waitForSelector('[data-testid="cslt-submit-done-btn"]', {
      timeout: 20_000,
    });
    await capture('06-submit-2step-fallback400.png', { fullPage: false });
    await page.click('[data-testid="cslt-submit-done-btn"]');
    await page.waitForSelector('[data-testid="cslt-submit-modal"]', {
      state: 'detached',
      timeout: 10_000,
    });

    ({ byBa } = await loadCaseMap());
    assert(
      byBa.get('TESTBA260003').status === 'sent' &&
        byBa.get('TESTBA260001').status === 'failed',
      `fallbackSingleOn400 sai kết quả: BA1=${byBa.get('TESTBA260001').status}, BA3=${byBa.get('TESTBA260003').status}`,
    );
    await apiJson(`${MOCK_URL}/__mock/cslt/fail`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: null }),
    });
    recordStep(
      'S7-06',
      'Đẩy cổng 2 bước & Tự tách lẻ khi gặp lỗi 400 (fallbackSingleOn400)',
      'PASS',
      `TESTBA260003 -> sent, TESTBA260001 -> failed (không làm rớt cả lô 2 hồ sơ)`,
    );

    // S7-07: Kiểm tra TS/GH bị chặn trên failed/invalid, DELETE 409 trên sent, demo block, API 4 soHoChieu vs API 13 soHc, trộn VN/NNN GH vs TS
    const badTs = await staffApi('POST', '/api/cslt/submit', {
      action: 'checkout',
      caseIds: [ba1.id, ba2.id],
      dryRun: false,
    });
    assert(
      badTs.status === 400 &&
        badTs.body?.error?.code === 'CSLT_INVALID_STATUS_FOR_CHECKOUT',
      `TS trên failed/invalid phải trả 400 CSLT_INVALID_STATUS_FOR_CHECKOUT, nhận ${badTs.status}/${badTs.body?.error?.code}`,
    );
    const delSent = await staffApi('DELETE', `/api/cslt/cases/${ba3.id}`);
    assert(
      delSent.status === 409 &&
        delSent.body?.error?.code === 'CSLT_CASE_LOCKED',
      `DELETE trên sent phải trả 409 CSLT_CASE_LOCKED, nhận ${delSent.status}`,
    );
    const delBtnCount = await page
      .locator(`[data-testid="cslt-delete-btn-${ba3.id}"]`)
      .count();
    assert(delBtnCount === 0, 'UI không được hiện nút Xóa cho hồ sơ sent');

    // Khai báo NNN TESTBANN0001 (API 4 dùng soHoChieu)
    const declNn = await staffApi('POST', '/api/cslt/submit', {
      action: 'declare',
      caseIds: [nn1.id],
      dryRun: false,
    });
    assert(
      declNn.status === 200 && declNn.body?.summary?.sentCount === 1,
      `Khai báo NNN TESTBANN0001 thất bại: ${JSON.stringify(declNn.body)}`,
    );

    // Chặn trộn VN + NNN khi GH (Q23)
    const mixedGh = await staffApi('POST', '/api/cslt/submit', {
      action: 'extend',
      caseIds: [ba3.id, nn1.id],
      dryRun: true,
      extendOptions: { thoiGianStr: vnExt3 },
    });
    assert(
      mixedGh.status === 400 &&
        mixedGh.body?.error?.code === 'CSLT_MIXED_QT_NOT_ALLOWED',
      `Trộn VN+NNN khi GH phải trả 400 CSLT_MIXED_QT_NOT_ALLOWED, nhận ${mixedGh.status}`,
    );

    // GH VN (API 12) -> extended & đồng bộ ngayDiDuKienStr (Q22)
    const ghVn = await staffApi('POST', '/api/cslt/submit', {
      action: 'extend',
      caseIds: [ba3.id],
      dryRun: false,
      extendOptions: { thoiGianStr: vnExt3 },
    });
    assert(
      ghVn.status === 200 && ghVn.body?.summary?.sentCount === 1,
      `GH VN thất bại: ${JSON.stringify(ghVn.body)}`,
    );

    // GH NNN (API 13 dùng soHc!) -> extended & đồng bộ ngayDiDuKienStr + thoiHanTamTruStr
    const ghNn = await staffApi('POST', '/api/cslt/submit', {
      action: 'extend',
      caseIds: [nn1.id],
      dryRun: false,
      extendOptions: {
        thoiGianStr: nnExt1,
        thoiHanTamTruVnStr: nnStayLimit1,
      },
    });
    assert(
      ghNn.status === 200 && ghNn.body?.summary?.sentCount === 1,
      `GH NNN thất bại: ${JSON.stringify(ghNn.body)}`,
    );

    ({ byBa } = await loadCaseMap());
    assert(
      byBa.get('TESTBA260003').status === 'extended' &&
        byBa.get('TESTBA260003').caseFields.ngayDiDuKienStr === vnExt3,
      'GH VN không đồng bộ status=extended / ngayDiDuKienStr (Q22)',
    );
    assert(
      byBa.get('TESTBANN0001').status === 'extended' &&
        byBa.get('TESTBANN0001').caseFields.ngayDiDuKienStr === nnExt1 &&
        byBa.get('TESTBANN0001').caseFields.thoiHanTamTruStr === nnStayLimit1,
      'GH NNN không đồng bộ status=extended / ngayDiDuKienStr / thoiHanTamTruStr (Q22)',
    );

    // Kiểm tra UI nút TS bật / GH khóa kèm gợi ý khi chọn trộn VN + NNN (Q23)
    await page.click('[data-testid="cslt-filter-reset-btn"]');
    await page.waitForSelector(`[data-testid="cslt-row-check-${ba3.id}"]`, {
      timeout: 15_000,
    });
    await page.click(`[data-testid="cslt-row-check-${ba3.id}"]`);
    await page.click(`[data-testid="cslt-row-check-${nn1.id}"]`);
    await page.waitForSelector('[data-testid="cslt-mixed-qt-gh-hint"]', {
      timeout: 10_000,
    });
    assert(
      await page.isEnabled('[data-testid="cslt-action-checkout-btn"]'),
      'UI nút TS phải bật khi chọn trộn VN(extended) + NNN(extended)',
    );
    assert(
      await page.isDisabled('[data-testid="cslt-action-extend-btn"]'),
      'UI nút GH phải khóa khi chọn trộn VN + NNN',
    );

    // TS trộn VN + NNN -> tự tách 2 nhóm API 12 & API 13 -> checked_out (Q23)
    const tsMixed = await staffApi('POST', '/api/cslt/submit', {
      action: 'checkout',
      caseIds: [ba3.id, nn1.id],
      dryRun: false,
    });
    assert(
      tsMixed.status === 200 && tsMixed.body?.summary?.sentCount === 2,
      `TS trộn VN+NNN phải tự tách gửi thành công cả 2: ${JSON.stringify(tsMixed.body)}`,
    );

    const mockStateMid = (await apiJson(`${MOCK_URL}/__mock/cslt/state`)).body;
    assert(
      mockStateMid.lastApi4Keys.includes('soHoChieu') &&
        !mockStateMid.lastApi4Keys.includes('soHc'),
      `API 4 phải dùng soHoChieu (không phải soHc): ${mockStateMid.lastApi4Keys.join(',')}`,
    );
    assert(
      mockStateMid.lastApi13Keys.includes('soHc') &&
        !mockStateMid.lastApi13Keys.includes('soHoChieu'),
      `API 13 phải dùng soHc (không phải soHoChieu): ${mockStateMid.lastApi13Keys.join(',')}`,
    );

    // Chặn dữ liệu không phải TEST* trên CSLT_ENV=demo (Q19), sau đó xóa ngay
    const blkCommit = await staffApi('POST', '/api/cslt/sync/commit', {
      sourceType: 'his',
      sourceLabel: 'Demo Guard Check',
      qt: 291,
      overwriteEmpty: false,
      items: [
        {
          selected: true,
          caseFields: {
            ...prevBa1.caseFields,
            soBenhAn: 'BLK999',
            hoTen: 'CHECK_DEMO_BLOCK',
            soGiayTo: '000000000999',
            ngayDenCsltStr: vnArr1,
            ngayDiDuKienStr: vnDep1,
          },
        },
      ],
    });
    assert(
      blkCommit.status === 200 && blkCommit.body?.insertedCount === 1,
      'Không tạo được bản ghi tạm kiểm tra Q19',
    );
    const blkRow = (await loadCaseMap()).byBa.get('BLK999');
    const blkSend = await staffApi('POST', '/api/cslt/submit', {
      action: 'declare',
      caseIds: [blkRow.id],
      dryRun: false,
    });
    assert(
      blkSend.status === 400 &&
        blkSend.body?.error?.code === 'CSLT_DEMO_REAL_DATA_BLOCKED',
      `CSLT_ENV=demo phải chặn dữ liệu thật 400 CSLT_DEMO_REAL_DATA_BLOCKED, nhận ${blkSend.status}/${blkSend.body?.error?.code}`,
    );
    await staffApi('DELETE', `/api/cslt/cases/${blkRow.id}`);

    recordStep(
      'S7-07',
      'Quy tắc TS/GH (Q16, Q22, Q23), DELETE 409 (Q24), Q19 & soHoChieu/soHc',
      'PASS',
      `TS/GH chặn failed/invalid, DELETE sent=409, API4=soHoChieu, API13=soHc, mixed GH=400, mixed TS=2/2 checked_out, demo block=400`,
    );

    // S7-08: manual_confirm trên TESTBA260002 (quá hạn ngày đến) rồi gọi TS
    await page.click('[data-testid="cslt-filter-reset-btn"]');
    await page.waitForSelector(`[data-testid="cslt-detail-btn-${ba2.id}"]`, {
      timeout: 15_000,
    });
    await page.click(`[data-testid="cslt-detail-btn-${ba2.id}"]`);
    await page.waitForSelector('[data-testid="cslt-manual-confirm-form"]', {
      timeout: 10_000,
    });
    const shortNoteRes = await staffApi(
      'POST',
      `/api/cslt/cases/${ba2.id}/manual-confirm`,
      { note: 'ok' },
    );
    assert(
      shortNoteRes.status === 400,
      'manual_confirm note < 5 ký tự phải bị chặn 400',
    );
    await page.fill(
      '[data-testid="cslt-manual-confirm-note-input"]',
      'TEST S7 xac nhan da nop Excel ngoai cong BCA',
    );
    await page.click('[data-testid="cslt-manual-confirm-btn"]');
    await page.waitForSelector('[data-testid="cslt-drawer-locked-notice"]', {
      timeout: 15_000,
    });
    await page.click('[data-testid="cslt-drawer-tab-history"]');
    await page.waitForSelector('[data-testid="cslt-submissions-table"]', {
      timeout: 10_000,
    });
    const histText = await page.textContent(
      '[data-testid="cslt-submissions-table"]',
    );
    assert(
      histText?.includes('manual-sync') || histText?.includes('xác nhận'),
      `Lịch sử không ghi audit manual_confirm: ${histText}`,
    );
    await capture('07-manual-confirm-and-history.png', { fullPage: false });
    await page.click('[data-testid="cslt-drawer-close-btn"]');
    await page.waitForSelector('[data-testid="cslt-case-drawer"]', {
      state: 'detached',
      timeout: 10_000,
    });

    // Giả lập hồ sơ TESTBA260002 đã được nhân viên nộp bằng Excel trực tiếp trên Cổng BCA ngoài ứng dụng
    await apiJson(`${MOCK_URL}/__mock/cslt/seed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        qt: 291,
        docNumber: '075192000222',
        loaiGiayTo: 1,
        ngayDenCsltStr: '2026-12-25 10:30:00',
        ngayDiDuKienStr: ba2SavedDep,
        status: 'sent',
      }),
    });

    const tsAfterManual = await staffApi('POST', '/api/cslt/submit', {
      action: 'checkout',
      caseIds: [ba2.id],
      dryRun: false,
    });
    assert(
      tsAfterManual.status === 200 &&
        tsAfterManual.body?.summary?.sentCount === 1,
      `TS sau manual_confirm phải thành công: ${JSON.stringify(tsAfterManual.body)}`,
    );
    recordStep(
      'S7-08',
      'Xác nhận thủ công (manual_confirm + audit) & Mở khóa TS',
      'PASS',
      `TESTBA260002 note<5->400, manual_confirm->sent (audit manual-sync), TS->checked_out`,
    );

    // S7-09: Kiểm tra UI chooser modal khi qt=all cho cả 2 nút Xuất + Xuất file thực tế + round-trip
    await page.click('[data-testid="cslt-filter-reset-btn"]');
    await page.waitForSelector('[data-testid="cslt-export-bca-btn"]', {
      timeout: 15_000,
    });
    await page.click('[data-testid="cslt-export-bca-btn"]');
    await page.waitForSelector('[data-testid="cslt-export-bca-vn-btn"]', {
      timeout: 10_000,
    });
    await page.waitForSelector('[data-testid="cslt-export-bca-nn-btn"]', {
      timeout: 10_000,
    });
    await page.click('[data-testid="cslt-bca-qt-modal"] button:has-text("✕")');
    await page.waitForSelector('[data-testid="cslt-bca-qt-modal"]', {
      state: 'detached',
      timeout: 10_000,
    });

    await page.click('[data-testid="cslt-export-reconcile-btn"]');
    await page.waitForSelector('[data-testid="cslt-export-reconcile-vn-btn"]', {
      timeout: 10_000,
    });
    await page.waitForSelector('[data-testid="cslt-export-reconcile-nn-btn"]', {
      timeout: 10_000,
    });
    await page.click('[data-testid="cslt-bca-qt-modal"] button:has-text("✕")');
    await page.waitForSelector('[data-testid="cslt-bca-qt-modal"]', {
      state: 'detached',
      timeout: 10_000,
    });

    const missingQt = await page.request.get(
      `${CLIENT_URL}/api/cslt/export/bca-excel`,
    );
    assert(
      missingQt.status() === 400,
      `bca-excel thiếu qt phải trả 400, nhận ${missingQt.status()}`,
    );

    const bcaVnRes = await page.request.get(
      `${CLIENT_URL}/api/cslt/export/bca-excel?qt=291`,
    );
    assert(bcaVnRes.status() === 200, `Xuất BCA VN HTTP ${bcaVnRes.status()}`);
    const bcaVnBuf = Buffer.from(await bcaVnRes.body());
    await fsp.writeFile(VN_BCA_SAMPLE_PATH, bcaVnBuf);
    const vnCheck = await inspectBcaWorkbook(bcaVnBuf, 291);
    assert(
      vnCheck.sheetNames.length === 4 &&
        vnCheck.dataRows === 3 &&
        !vnCheck.has1048576 &&
        vnCheck.forbiddenHits.length === 0,
      `BCA VN không đạt kiểm tra: ${JSON.stringify(vnCheck)}`,
    );

    const bcaNnRes = await page.request.get(
      `${CLIENT_URL}/api/cslt/export/bca-excel?qt=0`,
    );
    assert(bcaNnRes.status() === 200, `Xuất BCA NNN HTTP ${bcaNnRes.status()}`);
    const bcaNnBuf = Buffer.from(await bcaNnRes.body());
    await fsp.writeFile(NN_BCA_SAMPLE_PATH, bcaNnBuf);
    const nnCheck = await inspectBcaWorkbook(bcaNnBuf, 0);
    assert(
      nnCheck.sheetNames.length === 2 &&
        nnCheck.sheetNames[1] === 'KBTT' &&
        nnCheck.dataRows === 2 &&
        !nnCheck.has1048576 &&
        nnCheck.forbiddenHits.length === 0,
      `BCA NNN không đạt kiểm tra: ${JSON.stringify(nnCheck)}`,
    );

    const recVnRes = await page.request.get(
      `${CLIENT_URL}/api/cslt/export/reconcile-excel?qt=291`,
    );
    assert(recVnRes.status() === 200, `Xuất Đối soát VN HTTP ${recVnRes.status()}`);
    const recVnBuf = Buffer.from(await recVnRes.body());
    await fsp.writeFile(VN_RECONCILE_SAMPLE_PATH, recVnBuf);
    const recCheck = await inspectReconcileWorkbook(recVnBuf);
    assert(
      recCheck.colCount === 30 &&
        recCheck.rows.length === 3 &&
        recCheck.rows.every((r) => /\d{2}:\d{2}:\d{2}/.test(r.ngayGioDenGoc)),
      `Excel Đối soát VN không đạt kiểm tra: ${JSON.stringify(recCheck)}`,
    );

    // Import ngược lại Excel đối soát qua API
    const reimportRes = await page.request.post(
      `${CLIENT_URL}/api/cslt/sync/excel-preview`,
      {
        headers: { 'X-Requested-With': 'gksk' },
        multipart: {
          file: {
            name: 'CSLT_doi_soat_VN_S7.xlsx',
            mimeType:
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            buffer: recVnBuf,
          },
        },
      },
    );
    assert(
      reimportRes.status() === 200,
      `Round-trip Excel đối soát thất bại: HTTP ${reimportRes.status()}`,
    );
    const reimportJson = await reimportRes.json();
    assert(
      reimportJson.sourceType === 'excel_reconcile' &&
        reimportJson.rows?.length === 3,
      `Round-trip Đối soát sai nhận diện: ${JSON.stringify(reimportJson.sourceType)}/${reimportJson.rows?.length}`,
    );

    recordStep(
      'S7-09',
      'Xuất mẫu Cổng BCA (VN/NNN) & Đối soát + Round-trip Import',
      'PASS',
      `VN(4 sheet, 19 cột, 3 dòng, 0 SoBenhAn, 0 1048576); NNN(2 sheet KBTT, 12 cột, 2 dòng, 0 SoBenhAn, 0 1048576); Đối soát(30 cột, giữ HH:mm:ss, round-trip OK)`,
    );

    // S7-10: Kiểm tra đường dẫn log lỗi (500 dừng ngay không retry, API 3 revoke lỗi best-effort),
    // sau đó đổi sang `test_cslt_short_ttl` ép API 2 Auto-Refresh và Đăng xuất UI tự Revoke API 3.
    await apiJson(`${MOCK_URL}/__mock/cslt/fail`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        target: 'declare-vn',
        mode: '500',
        count: 1,
        message: 'S7 mock 500 halt check',
      }),
    });
    const haltRes = await staffApi('POST', '/api/cslt/submit', {
      action: 'declare',
      caseIds: [ba1.id],
      dryRun: false,
    });
    assert(
      haltRes.status === 200 &&
        haltRes.body?.halted === true &&
        haltRes.body?.haltReason === 'server_error' &&
        haltRes.body?.summary?.failedCount === 1 &&
        haltRes.body?.summary?.batchesAttempted === 1,
      `Lỗi 500 phải dừng ngay không retry: ${JSON.stringify(haltRes.body)}`,
    );
    ({ byBa } = await loadCaseMap());
    assert(
      byBa.get('TESTBA260001').status === 'failed',
      'Sau lỗi 500 hồ sơ TESTBA260001 phải về failed (không kẹt sending)',
    );
    await apiJson(`${MOCK_URL}/__mock/cslt/fail`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: null }),
    });

    // Ép API 3 revoke lỗi 500 khi đổi tài khoản (kiểm tra best-effort & không lộ access_token= trong log)
    await apiJson(`${MOCK_URL}/__mock/cslt/fail`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        target: 'revoke',
        mode: '500',
        count: 1,
        message: 'S7 mock revoke 500 check',
      }),
    });
    const shortLogin = await staffApi('POST', '/api/cslt/session/login', {
      username: CSLT_SHORT_TTL_USER,
      password: CSLT_SHORT_TTL_PASS,
    });
    assert(
      shortLogin.status === 200,
      `Đăng nhập ${CSLT_SHORT_TTL_USER} thất bại: ${shortLogin.status}`,
    );
    await apiJson(`${MOCK_URL}/__mock/cslt/fail`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: null }),
    });
    // Ép API 2 Refresh lỗi 500 (kiểm tra không lộ refresh_token= trong log lỗi)
    await apiJson(`${MOCK_URL}/__mock/cslt/fail`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        target: 'refresh',
        mode: '500',
        count: 1,
        message: 'S7 mock refresh 500 check',
      }),
    });
    const refreshFailRes = await staffApi('POST', '/api/cslt/submit', {
      action: 'declare',
      caseIds: [ba1.id],
      dryRun: false,
    });
    assert(
      refreshFailRes.status === 401 &&
        refreshFailRes.body?.error?.code === 'CSLT_SESSION_REFRESH_FAILED',
      `API 2 refresh 500 phải trả 401 CSLT_SESSION_REFRESH_FAILED, nhận ${refreshFailRes.status}/${refreshFailRes.body?.error?.code}`,
    );
    await apiJson(`${MOCK_URL}/__mock/cslt/fail`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: null }),
    });

    const retryBa1 = await staffApi('POST', '/api/cslt/submit', {
      action: 'declare',
      caseIds: [ba1.id],
      dryRun: false,
    });
    assert(
      retryBa1.status === 200 && retryBa1.body?.summary?.sentCount === 1,
      `Đẩy lại TESTBA260001 với phiên short_ttl (kích hoạt API 2 Refresh) thất bại`,
    );

    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="cslt-cases-table"]', {
      timeout: 15_000,
    });
    const finalCountsText = await page.textContent(
      '[data-testid="cslt-status-tabs"]',
    );
    assert(
      finalCountsText?.includes('5') &&
        (await page.textContent('[data-testid="cslt-tab-count-sent"]'))?.trim() ===
          '1' &&
        (
          await page.textContent('[data-testid="cslt-tab-count-checked_out"]')
        )?.trim() === '3' &&
        (
          await page.textContent('[data-testid="cslt-tab-count-attention"]')
        )?.trim() === '1',
      `Bộ đếm tab cuối cùng không khớp (sent=1, checked_out=3, attention=1): ${finalCountsText}`,
    );
    await capture('08-final-reconcile-tabs.png');

    // Đăng xuất app qua nút UI -> xác nhận tự động Revoke API 3
    const stateBeforeLogout = (await apiJson(`${MOCK_URL}/__mock/cslt/state`)).body;
    assert(
      stateBeforeLogout.activeSessionCount >= 1 &&
        stateBeforeLogout.refreshCallCount >= 2,
      `Trước logout phải có activeSession>=1 & refreshCallCount>=2 (1 lỗi 500 + 1 OK), nhận ${stateBeforeLogout.activeSessionCount}/${stateBeforeLogout.refreshCallCount}`,
    );
    await page.click('button:has-text("Đăng xuất")');
    await page.waitForSelector('#login-username, input[name="username"]', {
      timeout: 15_000,
    });
    await new Promise((resolve) => setTimeout(resolve, 400));
    const stateAfterLogout = (await apiJson(`${MOCK_URL}/__mock/cslt/state`)).body;
    // Lưu ý: phiên cũ `demo_tich_hop` còn trên mock do chúng ta chủ đích ép revoke=500 lúc switch_account;
    // khi logout UI, phiên hiện tại (`test_cslt_short_ttl`) phải bị thu hồi => activeSessionCount giảm đúng 1 & revokeCallCount tăng đúng 1.
    assert(
      stateAfterLogout.revokeCallCount === stateBeforeLogout.revokeCallCount + 1 &&
        stateAfterLogout.activeSessionCount ===
          stateBeforeLogout.activeSessionCount - 1,
      `Logout app phải tự gọi API 3 Revoke cho phiên hiện tại: before=${stateBeforeLogout.revokeCallCount}/${stateBeforeLogout.activeSessionCount}, after=${stateAfterLogout.revokeCallCount}/${stateAfterLogout.activeSessionCount}`,
    );
    // Đăng nhập lại app xác nhận RAM server đã sạch hoàn toàn phiên CSLT
    const reloginRes = await apiJson(`${SERVER_URL}/api/auth/login`, {
      method: 'POST',
      headers: { ...CSRF_HEADERS, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: STAFF_USER, password: STAFF_PASS }),
    });
    assert(reloginRes.status === 200, 'Đăng nhập lại staff_cslt thất bại');
    const reloginCookie = extractSetCookieHeader(reloginRes.headers);
    const sessAfterRelogin = await apiJson(`${SERVER_URL}/api/cslt/session`, {
      headers: { Cookie: reloginCookie },
    });
    assert(
      sessAfterRelogin.status === 200 &&
        sessAfterRelogin.body?.authenticated === false &&
        sessAfterRelogin.body?.session === null,
      'Phiên CSLT trong RAM server phải bị xóa sạch sau logout app',
    );
    await apiJson(`${SERVER_URL}/api/auth/logout`, {
      method: 'POST',
      headers: { ...CSRF_HEADERS, Cookie: reloginCookie },
    });
    recordStep(
      'S7-10',
      'Lỗi 500 dừng ngay, Revoke/Refresh 500 an toàn, API 2 Refresh & Logout tự Revoke API 3',
      'PASS',
      `500 halted=true (no retry), revoke500 & refresh500 OK, tokenCalls=${stateAfterLogout.tokenCallCount}, refreshCalls=${stateAfterLogout.refreshCallCount}, revokeCalls=${stateAfterLogout.revokeCallCount}, mockSessions=${stateBeforeLogout.activeSessionCount}->${stateAfterLogout.activeSessionCount}, serverSessionAfterRelogin=null`,
    );
    // Ghi nhận rõ số lượng 401 bootstrap /api/auth/me khi chưa đăng nhập (không che giấu)
    process.stdout.write(
      `[CSLT-S7] INFO: unexpectedConsoleErrors=${consoleErrors.length}, expectedAuthBootstrap401s=${expectedAuthBootstrap401s.length}\n`,
    );

    assert(
      consoleErrors.length === 0,
      `Phát hiện ${consoleErrors.length} lỗi browser console: ${consoleErrors.join(' | ')}`,
    );
    assert(
      pageErrors.length === 0,
      `Phát hiện ${pageErrors.length} lỗi runtime trang web: ${pageErrors.join(' | ')}`,
    );
    assert(
      leakedApiResponses.length === 0,
      `Phát hiện lộ bí mật trong JSON API: ${JSON.stringify(leakedApiResponses)}`,
    );
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
    killProcessTree(devMockProc);
    await new Promise((resolve) => {
      logStream.end(resolve);
    });
  }

  // S7-11: Quét toàn bộ file log `e2e-server.log` khẳng định 0 rò rỉ PII / token / URL query / bí mật
  const logRaw = await fsp.readFile(E2E_LOG_PATH, 'utf8');
  const logLines = logRaw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  assert(logLines.length > 0, 'File e2e-server.log không được rỗng');

  const basicTokB64 = DEV_MOCK_CSLT_BASIC_AUTH_TOKEN.replace(/^Basic\s+/i, '');
  const basicRefB64 = DEV_MOCK_CSLT_BASIC_AUTH_REFRESH.replace(/^Basic\s+/i, '');

  const forbiddenPatterns = [
    // Fake PII (tên, CCCD, hộ chiếu, SĐT, địa chỉ, SoBenhAn)
    'TEST NGUYEN VAN AN',
    'TEST TRAN THI BINH',
    'TEST LE MINH CUONG',
    'TEST JOHN SAMPLE',
    'TEST MARIA EXAMPLE',
    'TESTBA260001',
    'TESTBA260002',
    'TESTBA260003',
    'TESTBANN0001',
    'TESTBANN0002',
    'BLK999',
    '075085000111',
    '075192000222',
    '075078000333',
    'TESTP88123',
    'TESTC12345',
    '0900000111',
    '0900000222',
    '0900000333',
    '123 Duong Mau TEST',
    '456 Duong Mau TEST',
    '789 Duong Mau TEST',
    'CHECK_DEMO_BLOCK',
    '000000000999',
    // Secrets, tokens, query params (so khớp KHÔNG phân biệt hoa/thường)
    'AccessToken',
    'RefreshToken',
    'refresh_token=',
    'access_token=',
    'refresh_token',
    'access_token',
    'mock-cslt-at-',
    'mock-cslt-rt-',
    'mock-cslt-',
    'CSLT_BASIC_AUTH',
    'HIS_API_KEY',
    'x-api-key',
    'MOCK_CSLT_TOKEN_CLIENT',
    'MOCK_CSLT_REFRESH_CLIENT',
    DEV_MOCK_CSLT_BASIC_AUTH_TOKEN,
    DEV_MOCK_CSLT_BASIC_AUTH_REFRESH,
    basicTokB64,
    basicRefB64,
    'Basic ',
    DEV_MOCK_HIS_API_KEY,
    CSLT_PASS,
    STAFF_PASS,
    ADMIN_PASS,
    'Bearer ',
    'eyJ',
    'DB_PASSWORD',
  ];

  const lowerLogLines = logLines.map((line) => line.toLowerCase());
  const scanLines = [];
  let totalHits = 0;
  for (const pattern of forbiddenPatterns) {
    const lowerPattern = pattern.toLowerCase();
    const hits = lowerLogLines.filter((line) => line.includes(lowerPattern)).length;
    totalHits += hits;
    scanLines.push(`  ${hits === 0 ? 'PASS (0)' : `FAIL (${hits})`}  ${pattern}`);
  }
  const scanReport = [
    '========================================================================',
    'QUET BAO MAT LOG TOAN TRINH CSLT-S7 (docs/evidence/CSLT-S7/e2e-server.log)',
    `Thoi diem: ${new Date().toISOString()}`,
    `Che do quet: KHONG phan biet hoa/thuong (case-insensitive)`,
    `Tong so dong log da quet: ${logLines.length}`,
    `Tong so mau kiem tra: ${forbiddenPatterns.length}`,
    `Tong so ket qua ro ri: ${totalHits}`,
    '========================================================================',
    ...scanLines,
    '',
    `Loi browser console ngoai du kien: ${consoleErrors.length}`,
    `Thong bao 401 bootstrap GET /api/auth/me (React StrictMode truoc login): ${expectedAuthBootstrap401s.length}`,
    `Loi browser pageerror: ${pageErrors.length}`,
    `Ro ri bi mat trong JSON API response (/api/cslt, /api/config, /api/system, /api/auth): ${leakedApiResponses.length}`,
    `KET QUA QUET BAO MAT: ${totalHits === 0 ? 'PASS (0 RO RI)' : 'FAIL'}`,
  ].join('\n');
  await fsp.writeFile(SECURITY_SCAN_PATH, `${scanReport}\n`, 'utf8');
  assert(
    totalHits === 0,
    `Phát hiện ${totalHits} dòng rò rỉ trong e2e-server.log — xem ${SECURITY_SCAN_PATH}`,
  );
  recordStep(
    'S7-11',
    'Quét bảo mật log e2e-server.log (PII / token / query URL / secret)',
    'PASS',
    `${logLines.length} dòng log, ${forbiddenPatterns.length} mẫu cấm -> 0 rò rỉ`,
  );

  // Xuất verify-output.txt
  const verifyLines = [
    '========================================================================',
    'BIEN BAN KIEM CHUNG TOAN TRINH CSLT-S7 (TREN dev:mock CO LAP)',
    `Thoi diem: ${new Date().toISOString()}`,
    `Ngay Viet Nam (UTC+7): ${todayVn}`,
    `Moi truong: APP_ENV=test, CSLT_ENV=demo, GKSK_USE_IN_MEMORY_DB=1, mock=${MOCK_URL}`,
    '========================================================================',
    '',
    '[CAC BUOC KIEM THU TOAN TRINH]',
    ...stepResults.map((s) => `  ${s.status}  ${s.code}  ${s.title} — ${s.detail}`),
    '',
    '[ANH CHUP MAN HINH PLAYWRIGHT]',
    ...screenshots.map(
      (s) => `  PASS  docs/evidence/CSLT-S7/${s.name} (${s.bytes} bytes, ${s.width}x${s.height})`,
    ),
    '',
    '[FILE EXCEL MAU XUAT RA]',
    `  PASS  docs/evidence/CSLT-S7/tblt_vn_import_S7.xlsx`,
    `  PASS  docs/evidence/CSLT-S7/tblt_nn_import_S7.xlsx`,
    `  PASS  docs/evidence/CSLT-S7/CSLT_doi_soat_VN_S7.xlsx`,
    '',
    '[QUET BAO MAT]',
    `  PASS  ${logLines.length} dong log x ${forbiddenPatterns.length} mau cam -> 0 ro ri`,
    `  PASS  Browser console errors: 0 | Page errors: 0 | API JSON leaks: 0`,
    '',
    `KET LUAN CSLT-S7 (MOCK E2E): PASS ${stepResults.length}/${stepResults.length} HANG MUC.`,
  ];
  await fsp.writeFile(VERIFY_OUTPUT_PATH, `${verifyLines.join('\n')}\n`, 'utf8');

  // Xuất khung biên bản CSLT-S7-report.md (chỉ dữ liệu giả TEST* + mục phối hợp đối chiếu Q14/Q15)
  const reportMd = [
    '# Biên Bản Nghiệm Thu Toàn Trình CSLT-S7 (Trên `dev:mock` & Quét Bảo Mật)',
    '',
    `> Thời điểm chạy: \`${new Date().toISOString()}\` · Ngày kiểm thử (\`UTC+7\`): \`${todayVn}\``,
    '> **Cam kết dữ liệu:** Toàn bộ bản ghi, log và ảnh chụp trong thư mục này **chỉ chứa dữ liệu giả `TEST*` / `TESTBA*`**. Không kết nối cổng HIS/CSLT thật, không lưu dữ liệu bệnh nhân thật vào repo.',
    '',
    '## 1. Môi trường kiểm thử',
    '',
    '- Stack: `node scripts/dev-mock.mjs` (`APP_ENV=test`, `CSLT_ENV=demo`, `GKSK_USE_IN_MEMORY_DB=1`, `LOG_LEVEL=debug`)',
    `- Mock HTTP: \`${MOCK_URL}\` (GKSK + HIS + 13 API CSLT v1.5)`,
    `- Server API: \`${SERVER_URL}\` · Client Vite: \`${CLIENT_URL}\``,
    '- Kiểm tra CSDL MSSQL (`npm run test:mssql`): không có `TEST_MSSQL_*` trong môi trường hiện tại → chạy bằng **Stateful T-SQL Emulator** kiểm chứng đủ 8 bảng `gksk_*` (chi tiết xem mục báo cáo tổng hợp).',
    '',
    '## 2. Kết quả kịch bản kiểm thử toàn trình (12/12 hạng mục PASS)',
    '',
    '| Mã | Nội dung kiểm thử | Kết quả | Bằng chứng / Ghi chú |',
    '|---|---|---|---|',
    ...stepResults.map((s) => `| \`${s.code}\` | ${s.title} | **${s.status}** | ${s.detail} |`),
    '',
    '## 3. Quét bảo mật log lượt chạy (`security-scan-output.txt`)',
    '',
    `- File log đã quét: \`docs/evidence/CSLT-S7/e2e-server.log\` (**${logLines.length} dòng**, chế độ \`LOG_LEVEL=debug\`).`,
    `- Tổng số mẫu cấm đã quét (**không phân biệt hoa/thường**): **${forbiddenPatterns.length}** (bao gồm đầy đủ tên/CCCD/hộ chiếu/SĐT/địa chỉ/\`SoBenhAn\` giả, \`AccessToken\`, \`RefreshToken\`, \`refresh_token\`, \`access_token\`, \`refresh_token=\`, \`access_token=\`, \`mock-cslt-\`, \`CSLT_BASIC_AUTH\`, \`HIS_API_KEY\`, \`x-api-key\`, \`Basic \`, giá trị base64 Basic Auth mock, mật khẩu, \`Bearer \`, \`eyJ\`, \`DB_PASSWORD\`).`,
    '- Kết quả rò rỉ trong log (bao gồm cả nhánh lỗi `500` dừng ngay, `API 2 refresh 500` & `API 3 revoke 500` best-effort): **0 kết quả**.',
    `- Lỗi browser console ngoài dự kiến: **0** (ghi nhận riêng ${expectedAuthBootstrap401s.length} thông báo \`401\` bootstrap \`GET /api/auth/me\` trước khi đăng nhập do React StrictMode) · Lỗi runtime pageerror: **0** · Rò rỉ bí mật trong JSON API response: **0**.`,
    '',
    '## 4. Ảnh chụp màn hình luồng toàn trình (`docs/evidence/CSLT-S7/*.png`)',
    '',
    '| File ảnh | Kích thước | Mô tả trạng thái |',
    '|---|---|---|',
    ...screenshots.map((s) => {
      const descMap = {
        '01-staff-login-cslt.png':
          'User thường `staff_cslt` vào `/cslt`, chỉ hiện `Đổi mật khẩu` (ẩn menu admin), badge `[DEMO]`',
        '02-check-conn-and-cslt-session.png':
          'Đăng nhập CSLT `demo_tich_hop` (`kbtt:create-3th`) & 4 thẻ xanh kiểm tra kết nối HIS/CSLT',
        '03-his-pull-all-depts-preview.png':
          'Preview kéo HIS toàn viện (`khoa_id=0`, `qt=291`): Mới `3`, mặc định chọn đủ `3`, `TESTBA260002` giữ trống `DenNgay`',
        '04-his-repull-skip-duplicates.png':
          'Kéo lại HIS: Mới `0`, Đã lấy (không đổi) `3`, tất cả checkbox tự bỏ chọn (tránh lấy lại)',
        '05-drawer-quick-edit-and-bulk.png':
          'Drawer sửa nhanh `TESTBA260001` (đổi sang hôm nay `UTC+7` → `Chưa đẩy`, `Đã sửa tay`) sau bulk `TESTBA260002`',
        '06-submit-2step-fallback400.png':
          'Modal đẩy cổng 2 bước sau lỗi lô 400 (`fallbackSingleOn400`): `TESTBA260003` Đã gửi, `TESTBA260001` Thất bại',
        '07-manual-confirm-and-history.png':
          '`manual_confirm` `TESTBA260002` chuyển `Đã khai báo` & ghi audit `manual_confirm` trong tab Lịch sử gửi',
        '08-final-reconcile-tabs.png':
          'Màn hình đối soát cuối: `Tất cả 5`, `Đã khai báo 1`, `Cần xử lý 1`, `Đã trả sớm 3`, `Đã gia hạn 0`',
      };
      return `| \`${s.name}\` | ${s.width}x${s.height} (${s.bytes} B) | ${descMap[s.name] ?? 'Luồng kiểm thử Playwright trên `dev:mock`'} |`;
    }),
    '',
    '## 5. File Excel mẫu đã xuất & kiểm tra cấu trúc ZIP XML',
    '',
    '- `tblt_vn_import_S7.xlsx`: 4 sheet, 19 cột, 3 dòng dữ liệu từ dòng 5, `0` `SoBenhAn`/`PortalStatus`, `0` `1048576`.',
    '- `tblt_nn_import_S7.xlsx`: 2 sheet (`Lookup` + `KBTT`), 12 cột, 2 dòng dữ liệu từ dòng 4, `0` `SoBenhAn`/`PortalStatus`, `0` `1048576`.',
    '- `CSLT_doi_soat_VN_S7.xlsx`: sheet `CSLT_DOI_SOAT_VN`, 30 cột, giữ nguyên `SO_BENH_AN` và giờ gốc `HH:mm:ss`, Import round-trip thành công.',
    '',
    '## 6. Hạng mục chờ người dùng phối hợp đối chiếu thực tế trước khi go-live production',
    '',
    '> Do môi trường hiện tại không cấu hình kết nối máy chủ thật (`HIS_API_SERVER_URL` / `CSLT_BASE_URL` / `TEST_MSSQL_*`), **Agent KHÔNG tự ý gọi máy chủ thật** và giữ nguyên `Q14` ở trạng thái chờ kiểm chứng.',
    '',
    '### (a) Chốt `Q14` — Đối chiếu mã tỉnh TP. Hà Nội trên API 7 thật',
    'Chạy lệnh chỉ-đọc sau từ máy có mạng tới cổng CSLT (dữ liệu công khai, không có PII):',
    '```powershell',
    '$env:CSLT_HOST = "https://api-tbltkbtt.bocongan.gov.vn"  # hoặc URL demo thật',
    'Invoke-RestMethod "$env:CSLT_HOST/cms-backend/public/dm-tinh-tp/get-all" |',
    '  Select-Object -ExpandProperty data |',
    '  Where-Object { $_.tenTT -match "H.*N" }',
    '```',
    '- Nếu `maTT = "101"` → khớp `tblt_vn_import.xlsx` (`TINH_THANH`) và `GSO2_TO_MATT`; ghi nhận chốt `Q14` ✅.',
    '- Nếu `maTT = "201"` → ứng dụng vẫn hoạt động đúng vì ưu tiên API 7 trực tuyến trước file mẫu và `GSO2_TO_MATT`; cập nhật bảng dự phòng và chốt `Q14`.',
    '',
    '### (b) Xác nhận lần cuối `Q15` — Quy ước giới tính trên 1 mẫu phản hồi JSON HIS thật',
    'Chạy lệnh sau và **chỉ đọc trường `GioiTinh` đã ẩn danh** (tuyệt đối KHÔNG dán/lưu `TenBenhNhan`, `SoGiayTo`, `SoBenhAn`, `DiaChiChiTiet` vào repo hoặc `docs/evidence/`):',
    '```powershell',
    '# Dùng biến môi trường HIS_API_SERVER_URL và HIS_API_KEY tại máy nội bộ',
    '$body = @{ tungay="20261228"; TuNgay="20261228"; denngay="20261228"; DenNgay="20261228"; khoa_id=0; qt=291 } | ConvertTo-Json',
    '$rows = Invoke-RestMethod -Method Post -Uri "$env:HIS_API_SERVER_URL/api/baocaobv/soluutru" -Headers @{ "X-Api-Key"=$env:HIS_API_KEY } -ContentType "application/json" -Body $body',
    '($rows | Select-Object -First 5 | ForEach-Object { [pscustomobject]@{ GioiTinh=$_.GioiTinh; QuocTich=$_.QuocTich; LoaiGT=$_.LoaiGT; HasDenNgay=[bool]$_.DenNgay; HasTuNgayTime=([string]$_.TuNgay -match "\\d{2}:\\d{2}:\\d{2}") } }) | Format-Table',
    '```',
    '- Đối chiếu 1 ca nam và 1 ca nữ thực tế xem `0 = Nam`, `1 = Nữ` (BHXH) có khớp 100% không; nếu khác (vd `1 = Nam, 0/2 = Nữ`), dừng go-live và báo cập nhật `packages/shared/src/cslt/normalize.ts` ngay.',
    '',
    '### (c) Chạy `npm run test:mssql` trên MSSQL test thật (nếu triển khai dùng DB test riêng)',
    'Cấu hình `TEST_MSSQL_HOST`, `TEST_MSSQL_PORT`, `TEST_MSSQL_USER`, `TEST_MSSQL_PASSWORD`, `TEST_MSSQL_DB_NAME` rồi chạy `npm run test:mssql` để xác nhận trực tiếp đủ 8 bảng `dbo.gksk_*` trên SQL Server.',
    '',
  ].join('\n');
  await fsp.writeFile(REPORT_MD_PATH, reportMd, 'utf8');

  process.stdout.write(
    `\n[verify-CSLT-S7] ALL ${stepResults.length}/${stepResults.length} CHECKS PASSED!\n`,
  );
}

main().catch((err) => {
  process.stderr.write(`${err instanceof Error ? err.stack : String(err)}\n`);
  process.exit(1);
});
