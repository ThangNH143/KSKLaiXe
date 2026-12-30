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
const EVIDENCE_DIR = path.join(
  ROOT_DIR,
  'docs',
  'evidence',
  'CR-20261230-ui-gksk-unified-import-menu',
);
const VERIFY_OUTPUT_PATH = path.join(EVIDENCE_DIR, 'verify-output.txt');
const E2E_LOG_PATH = path.join(EVIDENCE_DIR, 'e2e-server.log');
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const ADMIN_USER = 'admin';
const ADMIN_PASS = 'mock1234';
const VIEWER_USER = 'nv_gksk_view_only';
const VIEWER_PASS = 'ViewOnly@2026';
const CSRF_HEADERS = { 'X-Requested-With': 'gksk' };

function assert(condition, message) {
  if (!condition) {
    throw new Error(
      `VERIFY CR-20261230-ui-gksk-unified-import-menu FAILED: ${message}`,
    );
  }
}

async function findFreePort(preferredPort) {
  const tryListen = (port) =>
    new Promise((resolve, reject) => {
      const server = net.createServer();
      server.unref();
      server.on('error', reject);
      server.listen(port, '127.0.0.1', () => {
        const addr = server.address();
        const resolved = addr && typeof addr === 'object' ? addr.port : port;
        server.close(() => resolve(resolved));
      });
    });

  try {
    return await tryListen(preferredPort);
  } catch {
    return await tryListen(0);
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
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for ${url} (${lastErr})`);
}

function killProcessTree(child) {
  if (!child || child.exitCode !== null || child.killed) return;
  if (process.platform === 'win32' && child.pid) {
    try {
      execSync(`taskkill /pid ${child.pid} /T /F`, { stdio: 'ignore' });
      return;
    } catch {
      // fallback
    }
  }
  try {
    child.kill('SIGTERM');
  } catch {
    // ignore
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
  return { status: res.status, ok: res.ok, headers: res.headers, body };
}

function extractCookie(headers) {
  const list =
    typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
  if (list.length > 0) {
    return list.map((c) => c.split(';')[0]).join('; ');
  }
  const single = headers.get('set-cookie');
  return single ? single.split(';')[0] : '';
}

async function createTempSmartOverwriteExcel(filePath) {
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

  const baseRow = (overrides) => ({
    SO: 'TEST.75001.MIX.01',
    NGAYKHAM: '05/11/2026',
    HOTEN: 'TEST NGUYEN VAN 01',
    GIOITINHVAL: '0',
    NGAYSINH: '21/05/1990',
    DIACHITHUONGTRU: 'Bien Hoa, Dong Nai',
    MATINH_THUONGTRU: '75',
    MAHUYEN_THUONGTRU: '75731',
    MAXA_THUONGTRU: '7573126041',
    SOCMND_PASSPORT: 'TESTGKSK01',
    NGAYTHANGNAMCAP: '10/01/2021',
    NOICAP: 'Cuc CS QLHC',
    HANGBANGLAI: 'B2',
    NGAYKETLUAN: '06/11/2026',
    NONGDOCON: '0',
    DVINONGDOCON: '0',
    MATUY: '0',
    BACSYKETLUAN: 'TEST BAC SI',
    KETLUAN: 'A0-1',
    NGAYKHAMLAI: '',
    LYDO: '',
    TINHTRANGBENH: '',
    STATE: 'ADD',
    ...overrides,
  });

  const rows = [
    // 1. Đã đẩy thành công & không đổi
    baseRow({
      SO: 'TEST.75001.MIX.01',
      HOTEN: 'TEST NGUYEN VAN 01',
      SOCMND_PASSPORT: 'TESTGKSK01',
    }),
    // 2. Đã đẩy thành công nhưng có sửa dữ liệu (accepted_modified)
    baseRow({
      SO: 'TEST.75001.MIX.02',
      HOTEN: 'TEST NGUYEN VAN 02 DA SUA',
      SOCMND_PASSPORT: 'TESTGKSK02',
    }),
    // 3. Dòng từng invalid nay sửa đúng ngày sinh (overwrite_pending)
    baseRow({
      SO: 'TEST.75001.MIX.BAD1',
      HOTEN: 'TEST NGUYEN VAN 04',
      SOCMND_PASSPORT: 'TESTGKSK04',
      NGAYSINH: '15/05/1991',
    }),
    // 4. Dòng mới hoàn toàn
    baseRow({
      SO: 'TEST.75001.NEW.01',
      HOTEN: 'TEST TRAN THI MOI',
      GIOITINHVAL: '1',
      SOCMND_PASSPORT: 'TESTGKSK99',
    }),
  ];

  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet('GKSK');
  sheet.addRow(headers);
  for (const r of rows) {
    sheet.addRow(headers.map((h) => r[h] ?? ''));
  }
  await wb.xlsx.writeFile(filePath);
}

async function main() {
  await fsp.mkdir(EVIDENCE_DIR, { recursive: true });
  await fsp.writeFile(E2E_LOG_PATH, '', 'utf8');
  const logStream = fs.createWriteStream(E2E_LOG_PATH, {
    flags: 'a',
    encoding: 'utf8',
  });

  const reportLines = [];
  const log = (line) => {
    reportLines.push(line);
    process.stdout.write(`${line}\n`);
  };

  log('========================================================================');
  log('BIEN BAN KIEM CHUNG CR-20261230-ui-gksk-unified-import-menu');
  log(`Thoi diem: ${new Date().toISOString()}`);
  log('========================================================================');

  const mockPort = await findFreePort(4140);
  const serverPort = await findFreePort(3131);
  const clientPort = await findFreePort(5303);
  const mockUrl = `http://127.0.0.1:${mockPort}`;
  const serverUrl = `http://127.0.0.1:${serverPort}`;
  const clientUrl = `http://127.0.0.1:${clientPort}`;
  log(`Isolated ports: mock=${mockPort}, server=${serverPort}, client=${clientPort}`);

  const devMockProc = spawn(
    process.execPath,
    [path.join(ROOT_DIR, 'scripts', 'dev-mock.mjs')],
    {
      cwd: ROOT_DIR,
      env: {
        ...process.env,
        MOCK_PORT: String(mockPort),
        PORT: String(serverPort),
        CLIENT_PORT: String(clientPort),
        APP_LOGIN_USER: ADMIN_USER,
        APP_LOGIN_PASSWORD: ADMIN_PASS,
        APP_LOGIN_PASSWORD_HASH: '',
        LOG_LEVEL: 'info',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    },
  );
  devMockProc.stdout.on('data', (c) => logStream.write(c));
  devMockProc.stderr.on('data', (c) => logStream.write(c));

  const consoleErrors = [];
  const pageErrors = [];
  const leakedResponses = [];
  const screenshots = [];
  const tempSmartExcelPath = path.join(
    EVIDENCE_DIR,
    'TEST_reimport_smart_overwrite.xlsx',
  );

  let browser = null;
  try {
    await Promise.all([
      waitForHttpOk(`${mockUrl}/__mock/cslt/state`, 35_000),
      waitForHttpOk(`${serverUrl}/api/health`, 35_000),
      waitForHttpOk(`${clientUrl}/`, 35_000),
    ]);

    await createTempSmartOverwriteExcel(tempSmartExcelPath);

    // Tao user RBAC chi co quyen viewer (co gksk.view, khong co gksk.import)
    const adminLogin = await apiJson(`${serverUrl}/api/auth/login`, {
      method: 'POST',
      headers: { ...CSRF_HEADERS, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: ADMIN_USER, password: ADMIN_PASS }),
    });
    assert(adminLogin.status === 200, `Admin login failed (${adminLogin.status})`);
    const adminCookie = extractCookie(adminLogin.headers);

    const rolesRes = await apiJson(`${serverUrl}/api/roles`, {
      headers: { Cookie: adminCookie },
    });
    const viewerRole = rolesRes.body.items.find((r) => r.code === 'viewer');
    assert(viewerRole, 'Khong tim thay role viewer');

    const createViewerRes = await apiJson(`${serverUrl}/api/users`, {
      method: 'POST',
      headers: {
        ...CSRF_HEADERS,
        Cookie: adminCookie,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        username: VIEWER_USER,
        password: VIEWER_PASS,
        fullName: 'TEST Nhan vien chi xem KSK',
        isActive: true,
        roleIds: [viewerRole.id],
      }),
    });
    assert(
      createViewerRes.status === 200 || createViewerRes.status === 201,
      `Tao ${VIEWER_USER} that bai (${createViewerRes.status})`,
    );

    const executablePath = resolveBrowserExecutablePath();
    browser = await chromium.launch({
      headless: true,
      ...(executablePath ? { executablePath } : {}),
    });

    const attachGuards = (page) => {
      page.on('console', (msg) => {
        if (msg.type() !== 'error') return;
        const txt = msg.text();
        const locUrl = msg.location()?.url ?? '';
        if (txt.includes('401') && locUrl.includes('/api/auth/me')) return;
        consoleErrors.push(`${locUrl ? `[${locUrl}] ` : ''}${txt}`);
      });
      page.on('pageerror', (err) => pageErrors.push(err.message));
      page.on('response', async (response) => {
        const url = response.url();
        if (!url.includes('/api/')) return;
        const ct = response.headers()['content-type'] ?? '';
        if (!ct.includes('application/json')) return;
        try {
          const text = (await response.text()).toLowerCase();
          const forbidden = [
            'accesstoken',
            'refreshtoken',
            DEV_MOCK_CSLT_BASIC_AUTH_TOKEN.toLowerCase(),
            DEV_MOCK_CSLT_BASIC_AUTH_REFRESH.toLowerCase(),
            DEV_MOCK_HIS_API_KEY.toLowerCase(),
            ADMIN_PASS.toLowerCase(),
            VIEWER_PASS.toLowerCase(),
          ];
          for (const needle of forbidden) {
            if (text.includes(needle)) {
              leakedResponses.push({ url, needle });
            }
          }
        } catch {
          // ignore
        }
      });
    };

    const capture = async (page, fileName) => {
      await page.evaluate(() => globalThis.scrollTo(0, 0));
      await new Promise((r) => setTimeout(r, 150));
      const target = path.join(EVIDENCE_DIR, fileName);
      await page.screenshot({ path: target, fullPage: false });
      const buf = await fsp.readFile(target);
      assert(
        buf.length > 10_000 && buf.subarray(0, 8).equals(PNG_MAGIC),
        `Anh ${fileName} khong hop le (${buf.length}B)`,
      );
      screenshots.push({
        name: fileName,
        bytes: buf.length,
        width: buf.readUInt32BE(16),
        height: buf.readUInt32BE(20),
      });
    };

    // -------------------------------------------------------------------------
    // 1. Admin login -> Topbar chi con 2 menu phan he (KSK Lái xe & Lưu trú (CSLT)) + Nut Import Excel ngay tren man hinh
    // -------------------------------------------------------------------------
    {
      const ctx = await browser.newContext({
        viewport: { width: 1366, height: 820 },
        acceptDownloads: true,
      });
      const page = await ctx.newPage();
      attachGuards(page);

      await page.goto(clientUrl, { waitUntil: 'networkidle' });
      await page.fill('#login-username', ADMIN_USER);
      await page.fill('#login-password', ADMIN_PASS);
      await page.click('button[type="submit"]');
      await page.waitForSelector('[data-testid="list-empty-state"]', {
        timeout: 15_000,
      });

      const navSummary = await page.evaluate(() => {
        const links = Array.from(
          globalThis.document.querySelectorAll('nav[aria-label="Điều hướng chính"] a'),
        ).map((el) => ({
          testId: el.getAttribute('data-testid'),
          text: el.textContent?.trim(),
          ariaCurrent: el.getAttribute('aria-current'),
        }));
        return {
          title: globalThis.document.title,
          links,
          hasImportBtn: Boolean(
            globalThis.document.querySelector('[data-testid="gksk-open-import-btn"]'),
          ),
        };
      });

      assert(
        navSummary.links.length === 2 &&
          navSummary.links[0].testId === 'nav-link-gksk-list' &&
          navSummary.links[0].text === 'KSK Lái xe' &&
          navSummary.links[0].ariaCurrent === 'page' &&
          navSummary.links[1].testId === 'nav-link-cslt' &&
          navSummary.links[1].text === 'Lưu trú (CSLT)' &&
          navSummary.hasImportBtn &&
          navSummary.title.startsWith('KSK Lái xe |'),
        `Topbar menu sai: ${JSON.stringify(navSummary)}`,
      );
      await capture(page, '01-topbar-menu-ksk-laixe.png');
      log('PASS [1/6] Topbar hien dung 2 menu phan he (KSK Lái xe, Lưu trú (CSLT)) + nut Import Excel');

      // 2. Bam nut Import Excel -> Mo GkskImportModal & Tai file mau Excel
      await page.click('[data-testid="gksk-open-import-btn"]');
      await page.waitForSelector('[data-testid="gksk-import-modal"]', {
        timeout: 10_000,
      });
      const dlPromise = page.waitForEvent('download');
      await page.click('[data-testid="download-template-btn"]');
      const dl = await dlPromise;
      assert(
        dl.suggestedFilename() === 'GKSK_mau_nhap_lieu.xlsx',
        `Ten file mau sai: ${dl.suggestedFilename()}`,
      );
      await page.waitForSelector('[data-testid="import-status-notice"]', {
        timeout: 10_000,
      });
      await capture(page, '02-gksk-import-modal-upload-template.png');
      log('PASS [2/6] Mo hop thoai GkskImportModal ngay tren KSK Lái xe & tai file mau thanh cong');

      // Nap dot 1 (mixed_valid_invalid.xlsx) -> luu 5 dong (3 ready + 2 invalid co SO), sau do day 2 giay len accepted qua API de chuan bi man xem truoc ghi de thong minh
      const mixedFixture = path.join(
        ROOT_DIR,
        'tests',
        'fixtures',
        'mixed_valid_invalid.xlsx',
      );
      await page.setInputFiles('[data-testid="excel-file-input"]', mixedFixture);
      await page.waitForSelector('[data-testid="commit-import-btn"]', {
        timeout: 10_000,
      });
      await page.click('[data-testid="commit-import-btn"]');
      await page.waitForFunction(
        () => !globalThis.document.querySelector('[data-testid="gksk-import-modal"]'),
        undefined,
        { timeout: 15_000 },
      );

      // Day 2 giay MIX.01 va MIX.02 thanh cong (accepted)
      const listRes = await apiJson(`${serverUrl}/api/certificates?tab=all&pageSize=20`, {
        headers: { Cookie: adminCookie },
      });
      assert(listRes.status === 200, 'Khong doc duoc danh sach certificates');
      for (const soTarget of ['TEST.75001.MIX.01', 'TEST.75001.MIX.02']) {
        const cert = listRes.body.items.find((x) => x.so === soTarget);
        assert(cert, `Khong tim thay ${soTarget}`);
        const sendRes = await apiJson(`${serverUrl}/api/certificates/${cert.id}/send`, {
          method: 'POST',
          headers: { ...CSRF_HEADERS, Cookie: adminCookie },
        });
        assert(
          sendRes.status === 200 && sendRes.body.status === 'accepted',
          `Day ${soTarget} that bai: ${JSON.stringify(sendRes.body)}`,
        );
      }

      // 3. Mo lai GkskImportModal -> nap file TEST_reimport_smart_overwrite.xlsx -> xem truoc 4 che do doi chieu theo SO
      await page.click('[data-testid="gksk-open-import-btn"]');
      await page.waitForSelector('[data-testid="gksk-import-modal"]', {
        timeout: 10_000,
      });
      await page.setInputFiles(
        '[data-testid="excel-file-input"]',
        tempSmartExcelPath,
      );
      await page.waitForSelector('[data-testid="import-preview-section"]', {
        timeout: 10_000,
      });
      const commitBtnText = await page.textContent('[data-testid="commit-import-btn"]');
      assert(
        commitBtnText?.includes('(2 dòng)'),
        `Mac dinh chi chon 2 dong (BAD1 ghi de + NEW.01 moi), nhan: ${commitBtnText}`,
      );
      await capture(page, '03-gksk-import-modal-preview-overwrite.png');
      log('PASS [3/6] Xem truoc ghi de thong minh theo ma SO ngay trong GkskImportModal');

      // 4. Luu trong modal -> modal tu dong & man hinh KSK Lái xe tu loc theo dot #2
      await page.click('[data-testid="commit-import-btn"]');
      await page.waitForFunction(
        () => !globalThis.document.querySelector('[data-testid="gksk-import-modal"]'),
        undefined,
        { timeout: 15_000 },
      );
      await page.waitForSelector('[data-testid="list-action-notice"]', {
        timeout: 10_000,
      });
      const noticeText = await page.textContent('[data-testid="list-action-notice"]');
      assert(
        page.url().includes('batchId=2') &&
          noticeText?.includes('TEST_reimport_smart_overwrite.xlsx'),
        `Sau commit chua tu loc batchId=2 hoac thieu notice: url=${page.url()}, notice=${noticeText}`,
      );
      await capture(page, '04-gksk-list-after-modal-commit.png');
      log('PASS [4/6] Sau khi luu: modal tu dong, danh sach tu loc dot moi (?batchId=2)');

      // 6. Mo SystemAdminModal -> Tab Nhom quyen -> Tao nhom moi de chup Ma tran 17 quyen (Phan he 1 — KSK Lái xe)
      await page.click('[data-testid="open-system-admin-btn"]');
      await page.waitForSelector('[data-testid="sys-tab-roles"]', {
        timeout: 10_000,
      });
      await page.click('[data-testid="sys-tab-roles"]');
      await page.waitForSelector('[data-testid="create-role-btn"]', {
        timeout: 10_000,
      });
      await page.click('[data-testid="create-role-btn"]');
      await page.waitForSelector('[data-testid="role-perm-matrix-group-gksk"]', {
        timeout: 10_000,
      });
      const groupTitle = await page.textContent(
        '[data-testid="role-perm-matrix-group-gksk"] legend',
      );
      assert(
        groupTitle?.includes('Phân hệ 1 — KSK Lái xe (Sở Y tế Đồng Nai)'),
        `Nhom quyen 1 chua doi ten thanh KSK Lái xe: ${groupTitle}`,
      );
      await page
        .locator('[data-testid="role-perm-matrix-group-gksk"]')
        .scrollIntoViewIfNeeded();
      await capture(page, '06-rbac-permission-matrix-ksk-laixe.png');
      log('PASS [6/6] Ma tran phan quyen RBAC dong bo ten "Phân hệ 1 — KSK Lái xe (Sở Y tế Đồng Nai)"');

      await ctx.close();
    }

    // -------------------------------------------------------------------------
    // 5. User chi co quyen viewer (gksk.view, thieu gksk.import) -> thay menu KSK Lái xe, AN nut Import Excel, va /import redirect khong mo modal
    // -------------------------------------------------------------------------
    {
      const ctx = await browser.newContext({
        viewport: { width: 1366, height: 820 },
      });
      const page = await ctx.newPage();
      attachGuards(page);

      await page.goto(clientUrl, { waitUntil: 'networkidle' });
      await page.fill('#login-username', VIEWER_USER);
      await page.fill('#login-password', VIEWER_PASS);
      await page.click('button[type="submit"]');
      await page.waitForSelector('[data-testid="reconcile-table"]', {
        timeout: 15_000,
      });

      assert(
        (await page.locator('[data-testid="nav-link-gksk-list"]').textContent())?.trim() ===
          'KSK Lái xe',
        'Viewer van phai thay menu KSK Lái xe',
      );
      assert(
        (await page.locator('[data-testid="nav-link-import"]').count()) === 0,
        'Khong duoc con link menu nav-link-import',
      );
      assert(
        (await page.locator('[data-testid="gksk-open-import-btn"]').count()) === 0,
        'Viewer thieu gksk.import phai bi an nut Import Excel',
      );

      // Thu truy cap URL cu /import -> redirect ve / ma KHONG mo modal Import
      await page.goto(`${clientUrl}/import`, { waitUntil: 'networkidle' });
      await page.waitForSelector('[data-testid="reconcile-table"]', {
        timeout: 15_000,
      });
      assert(
        new URL(page.url()).pathname === '/' &&
          (await page.locator('[data-testid="gksk-import-modal"]').count()) === 0,
        `Truy cap /import khi thieu gksk.import van phai ve / va khong mo modal: ${page.url()}`,
      );
      await capture(page, '05-rbac-view-only-hides-import-btn.png');
      log('PASS [5/6] RBAC viewer (gksk.view, khong gksk.import): an nut Import Excel & chan /import redirect');

      await ctx.close();
    }

    assert(consoleErrors.length === 0, `Co loi console: ${consoleErrors.join(' | ')}`);
    assert(pageErrors.length === 0, `Co loi pageerror: ${pageErrors.join(' | ')}`);
    assert(
      leakedResponses.length === 0,
      `Ro ri bi mat trong JSON API: ${JSON.stringify(leakedResponses)}`,
    );

    log('\nDanh sach 6 anh bang chung PNG da chup:');
    for (const s of screenshots) {
      log(
        `  - docs/evidence/CR-20261230-ui-gksk-unified-import-menu/${s.name} (${s.bytes} bytes, ${s.width}x${s.height})`,
      );
    }
    log('\nAudit Console & Network: 0 console errors, 0 page errors, 0 leaked secrets/tokens.');
    log('KET QUA KIEM CHUNG CR-20261230-ui-gksk-unified-import-menu: PASS 6/6 HANG MUC.');
  } finally {
    await fsp.rm(tempSmartExcelPath, { force: true }).catch(() => {});
    if (browser) {
      await browser.close().catch(() => {});
    }
    killProcessTree(devMockProc);
    logStream.end();
  }

  await fsp.writeFile(VERIFY_OUTPUT_PATH, `${reportLines.join('\n')}\n`, 'utf8');
  process.stdout.write(`\nDa ghi bien ban: ${VERIFY_OUTPUT_PATH}\n`);
}

main().catch((err) => {
  process.stderr.write(`${err instanceof Error ? err.stack : String(err)}\n`);
  process.exit(1);
});
