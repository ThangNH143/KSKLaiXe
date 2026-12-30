import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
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
  'CR-20261230-ui-unified-prod-banner',
);
const VERIFY_OUTPUT_PATH = path.join(EVIDENCE_DIR, 'verify-output.txt');
const E2E_LOG_PATH = path.join(EVIDENCE_DIR, 'e2e-server.log');
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const ADMIN_USER = 'admin';
const ADMIN_PASS = 'mock1234';
const CSLT_ONLY_USER = 'nv_cslt_only';
const CSLT_ONLY_PASS = 'CsltOnly@2026';
const CSRF_HEADERS = { 'X-Requested-With': 'gksk' };

function assert(condition, message) {
  if (!condition) {
    throw new Error(`VERIFY CR-20261230-ui-unified-prod-banner FAILED: ${message}`);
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
  log('BIEN BAN KIEM CHUNG CR-20261230-ui-unified-prod-banner');
  log(`Thoi diem: ${new Date().toISOString()}`);
  log('========================================================================');

  // Chon bo 3 cong co lap (tuyet doi khong dung cham cong 3001/5173 dang chay)
  const mockPort = await findFreePort(4120);
  const serverPort = await findFreePort(3111);
  const clientPort = await findFreePort(5283);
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
        CSLT_ENV: 'production',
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

  let browser = null;
  try {
    await Promise.all([
      waitForHttpOk(`${mockUrl}/__mock/cslt/state`, 35_000),
      waitForHttpOk(`${serverUrl}/api/health`, 35_000),
      waitForHttpOk(`${clientUrl}/`, 35_000),
    ]);

    // Tao user chi co nhom cslt_staff (khong co quyen gksk.view/gksk.import) de test RBAC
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
    assert(rolesRes.status === 200, `GET /api/roles failed (${rolesRes.status})`);
    const csltRole = rolesRes.body.items.find((r) => r.code === 'cslt_staff');
    assert(csltRole, 'Khong tim thay role cslt_staff');

    const createUserRes = await apiJson(`${serverUrl}/api/users`, {
      method: 'POST',
      headers: {
        ...CSRF_HEADERS,
        Cookie: adminCookie,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        username: CSLT_ONLY_USER,
        password: CSLT_ONLY_PASS,
        fullName: 'TEST Nhan vien CSLT',
        isActive: true,
        roleIds: [csltRole.id],
      }),
    });
    assert(
      createUserRes.status === 200 || createUserRes.status === 201,
      `Tao user RBAC that bai (${createUserRes.status})`,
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
            CSLT_ONLY_PASS.toLowerCase(),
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

    const countBanners = (page) =>
      page.evaluate(() => {
        const banners = Array.from(
          globalThis.document.querySelectorAll('.prod-env-banner'),
        );
        return {
          total: banners.length,
          modules: banners.map((el) => el.getAttribute('data-env-module')),
          duplicateCsltCount: globalThis.document.querySelectorAll(
            '[data-testid="cslt-prod-env-banner"]',
          ).length,
          texts: banners.map((el) => (el.textContent ?? '').trim()),
        };
      });

    // -------------------------------------------------------------------------
    // PHAN 1: Chay LIVE tren dev:mock (APP_ENV=test, CSLT_ENV=production)
    // -------------------------------------------------------------------------
    {
      const ctx = await browser.newContext({ viewport: { width: 1366, height: 820 } });
      const page = await ctx.newPage();
      attachGuards(page);

      await page.goto(clientUrl, { waitUntil: 'networkidle' });
      await page.fill('#login-username', ADMIN_USER);
      await page.fill('#login-password', ADMIN_PASS);
      await page.click('button[type="submit"]');
      await page.waitForSelector('[data-testid="nav-link-cslt"]', { timeout: 15_000 });

      // Tren / (GKSK test): 0 banner do & huy hieu Kiem thu
      const onGksk = await countBanners(page);
      assert(onGksk.total === 0, `APP_ENV=test tren / phai co 0 banner, nhan ${onGksk.total}`);
      const gkskHeaderBadge = await page.textContent('[data-testid="header-env-badge"]');
      assert(gkskHeaderBadge?.includes('Kiểm thử'), `header-env-badge tren / sai: ${gkskHeaderBadge}`);

      // Chuyen sang /cslt (CSLT_ENV=production): dung 1 banner do CSLT tren cung, 0 banner trung
      await page.click('[data-testid="nav-link-cslt"]');
      await page.waitForSelector('[data-testid="prod-env-banner"]', { timeout: 15_000 });
      const onCsltLive = await countBanners(page);
      assert(
        onCsltLive.total === 1 &&
          onCsltLive.modules[0] === 'cslt' &&
          onCsltLive.duplicateCsltCount === 0,
        `APP_ENV=test + CSLT_ENV=production tren /cslt sai: ${JSON.stringify(onCsltLive)}`,
      );
      const headerBadge = await page.textContent('[data-testid="header-env-badge"]');
      const csltBadge = await page.textContent('[data-testid="cslt-env-badge"]');
      assert(headerBadge?.includes('PRODUCTION'), `header-env-badge tren /cslt sai: ${headerBadge}`);
      assert(csltBadge?.includes('[PRODUCTION]'), `cslt-env-badge sai: ${csltBadge}`);
      await capture(page, '05-cslt-prod-when-gksk-test.png');
      log('PASS [1/6] Live dev:mock (APP_ENV=test + CSLT_ENV=production): 0 banner o /, dung 1 banner CSLT tren cung o /cslt');

      await ctx.close();
    }

    // -------------------------------------------------------------------------
    // PHAN 2: RBAC live tren dev:mock (user chi co cslt_staff)
    // -------------------------------------------------------------------------
    {
      const ctx = await browser.newContext({ viewport: { width: 1366, height: 820 } });
      const page = await ctx.newPage();
      attachGuards(page);

      await page.goto(clientUrl, { waitUntil: 'networkidle' });
      await page.fill('#login-username', CSLT_ONLY_USER);
      await page.fill('#login-password', CSLT_ONLY_PASS);
      await page.click('button[type="submit"]');
      await page.waitForSelector('[data-testid="cslt-page"]', { timeout: 15_000 });
      await page.waitForSelector('[data-testid="prod-env-banner"]', { timeout: 15_000 });

      const gkskLinkVisible = await page.locator('[data-testid="nav-link-gksk-list"]').count();
      const importLinkVisible = await page.locator('[data-testid="nav-link-import"]').count();
      assert(
        gkskLinkVisible === 0 && importLinkVisible === 0,
        'User chi co quyen cslt_staff khong duoc thay menu GKSK',
      );
      const rbacBanners = await countBanners(page);
      assert(
        rbacBanners.total === 1 &&
          rbacBanners.modules[0] === 'cslt' &&
          rbacBanners.duplicateCsltCount === 0,
        `RBAC cslt_staff banner sai: ${JSON.stringify(rbacBanners)}`,
      );
      await capture(page, '06-rbac-cslt-only-user-prod.png');
      log('PASS [2/6] Live dev:mock RBAC (nv_cslt_only): an menu GKSK, dung 1 banner CSLT tren cung');

      await ctx.close();
    }

    // -------------------------------------------------------------------------
    // PHAN 3: Ma tran BOTH PRODUCTION (APP_ENV=production + CSLT_ENV=production)
    //         Mo phong an toan phan hoi GET /api/config & GET /api/cslt/session
    //         tren trinh duyet (0 cham cong SYT/BCA that)
    // -------------------------------------------------------------------------
    {
      const ctx = await browser.newContext({ viewport: { width: 1366, height: 820 } });
      const page = await ctx.newPage();
      attachGuards(page);

      await page.route('**/api/config', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            appEnv: 'production',
            facilityId: '75009',
            facilityName: 'TEST BENH VIEN DA KHOA MAU',
            baseUrlHost: 'ksktd.dongnai.gov.vn',
          }),
        });
      });
      await page.route('**/api/cslt/session', async (route) => {
        if (route.request().method() !== 'GET') {
          await route.continue();
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            csltEnv: 'production',
            csltBaseUrlHost: 'api-tbltkbtt.bocongan.gov.vn',
            hisConfigured: true,
            csltConfigured: true,
            authenticated: false,
            session: null,
          }),
        });
      });

      await page.goto(clientUrl, { waitUntil: 'networkidle' });
      await page.fill('#login-username', ADMIN_USER);
      await page.fill('#login-password', ADMIN_PASS);
      await page.click('button[type="submit"]');
      await page.waitForSelector('[data-testid="nav-link-cslt"]', { timeout: 15_000 });
      await page.waitForSelector('[data-testid="prod-env-banner"]', { timeout: 15_000 });

      // 3a. Trang Danh sach GKSK (/)
      const listBanners = await countBanners(page);
      assert(
        listBanners.total === 1 && listBanners.modules[0] === 'gksk',
        `Both-prod tren / sai: ${JSON.stringify(listBanners)}`,
      );
      await capture(page, '01-gksk-list-both-prod.png');
      log('PASS [3/6] Both-Prod tren / (GKSK Danh sach): dung 1 banner do GKSK SYT tren cung');

      // 3b. Hop thoai Import Excel (GkskImportModal mo tu nut Import Excel tren /)
      await page.click('[data-testid="gksk-open-import-btn"]');
      await page.waitForSelector('[data-testid="gksk-import-modal"]', { timeout: 15_000 });
      const importBanners = await countBanners(page);
      assert(
        importBanners.total === 1 && importBanners.modules[0] === 'gksk',
        `Both-prod khi mo Import Modal sai: ${JSON.stringify(importBanners)}`,
      );
      await capture(page, '02-gksk-import-both-prod.png');
      log('PASS [4/6] Both-Prod khi mo Import Modal: dung 1 banner do GKSK SYT tren cung');
      await page.click('[data-testid="gksk-import-close-btn"]');
      await page.waitForSelector('[data-testid="gksk-import-modal"]', {
        state: 'hidden',
        timeout: 5_000,
      });

      // 3c. Trang Luu tru CSLT (/cslt) — KHAC PHUC ANH GOC CUA NGUOI DUNG!
      await page.click('[data-testid="nav-link-cslt"]');
      await page.waitForSelector('[data-testid="cslt-page"]', { timeout: 15_000 });
      await page.waitForFunction(
        () => {
          const el = globalThis.document.querySelector('[data-testid="prod-env-banner"]');
          return el?.getAttribute('data-env-module') === 'cslt';
        },
        undefined,
        { timeout: 15_000 },
      );
      const csltBothBanners = await countBanners(page);
      assert(
        csltBothBanners.total === 1 &&
          csltBothBanners.modules[0] === 'cslt' &&
          csltBothBanners.duplicateCsltCount === 0,
        `Both-prod tren /cslt van bi trung banner: ${JSON.stringify(csltBothBanners)}`,
      );
      await capture(page, '03-cslt-both-prod-single-banner.png');
      log('PASS [5/6] Both-Prod tren /cslt: CHI CON DUY NHAT 1 banner do CSLT tren cung (0 banner trung lap)');

      await ctx.close();
    }

    // -------------------------------------------------------------------------
    // PHAN 4: Ma tran APP_ENV=production + CSLT_ENV=demo tren /cslt -> 0 banner do
    // -------------------------------------------------------------------------
    {
      const ctx = await browser.newContext({ viewport: { width: 1366, height: 820 } });
      const page = await ctx.newPage();
      attachGuards(page);

      await page.route('**/api/config', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            appEnv: 'production',
            facilityId: '75009',
            facilityName: 'TEST BENH VIEN DA KHOA MAU',
            baseUrlHost: 'ksktd.dongnai.gov.vn',
          }),
        });
      });
      await page.route('**/api/cslt/session', async (route) => {
        if (route.request().method() !== 'GET') {
          await route.continue();
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            csltEnv: 'demo',
            csltBaseUrlHost: 'api-kbtt.ai-vlab.com',
            hisConfigured: true,
            csltConfigured: true,
            authenticated: false,
            session: null,
          }),
        });
      });

      await page.goto(clientUrl, { waitUntil: 'networkidle' });
      await page.fill('#login-username', ADMIN_USER);
      await page.fill('#login-password', ADMIN_PASS);
      await page.click('button[type="submit"]');
      await page.waitForSelector('[data-testid="nav-link-cslt"]', { timeout: 15_000 });
      await page.click('[data-testid="nav-link-cslt"]');
      await page.waitForSelector('[data-testid="cslt-env-badge"]', { timeout: 15_000 });
      await page.waitForFunction(
        () => {
          const el = globalThis.document.querySelector('[data-testid="cslt-env-badge"]');
          return Boolean(el?.textContent?.includes('[DEMO]'));
        },
        undefined,
        { timeout: 15_000 },
      );

      const demoOnProdApp = await countBanners(page);
      assert(
        demoOnProdApp.total === 0 && demoOnProdApp.duplicateCsltCount === 0,
        `APP_ENV=production + CSLT_ENV=demo tren /cslt phai co 0 banner do, nhan ${JSON.stringify(demoOnProdApp)}`,
      );
      await capture(page, '04-cslt-demo-when-gksk-prod.png');
      log('PASS [6/6] APP_ENV=production + CSLT_ENV=demo tren /cslt: 0 banner do (khong hien nham banner GKSK SYT)');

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
      log(`  - docs/evidence/CR-20261230-ui-unified-prod-banner/${s.name} (${s.bytes} bytes, ${s.width}x${s.height})`);
    }
    log('\nAudit Console & Network: 0 console errors, 0 page errors, 0 leaked secrets/tokens.');
    log('KET QUA KIEM CHUNG CR-20261230-ui-unified-prod-banner: PASS 6/6 HANG MUC.');
  } finally {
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
