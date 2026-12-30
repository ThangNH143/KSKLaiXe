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
  'CR-20261230-ui-unified-brand-logo-banner',
);
const VERIFY_OUTPUT_PATH = path.join(EVIDENCE_DIR, 'verify-output.txt');
const E2E_LOG_PATH = path.join(EVIDENCE_DIR, 'e2e-server.log');
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const EXPECTED_BRAND_NAME = 'Cổng Liên thông Y tế';
const ADMIN_USER = 'admin';
const ADMIN_PASS = 'mock1234';
const CSLT_ONLY_USER = 'nv_cslt_only';
const CSLT_ONLY_PASS = 'CsltOnly@2026';
const ZERO_PERM_USER = 'nv_chua_cap_quyen';
const ZERO_PERM_PASS = 'ZeroPerm@2026';
const CSRF_HEADERS = { 'X-Requested-With': 'gksk' };

function assert(condition, message) {
  if (!condition) {
    throw new Error(
      `VERIFY CR-20261230-ui-unified-brand-logo-banner FAILED: ${message}`,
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
  log('BIEN BAN KIEM CHUNG CR-20261230-ui-unified-brand-logo-banner');
  log(`Thoi diem: ${new Date().toISOString()}`);
  log('========================================================================');

  // Chon bo 3 cong co lap (tuyet doi khong dung cham cong 3001/5173 dang chay)
  const mockPort = await findFreePort(4130);
  const serverPort = await findFreePort(3121);
  const clientPort = await findFreePort(5293);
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

    // Kiem tra favicon.svg tai truc tiep
    const favRes = await fetch(`${clientUrl}/favicon.svg`);
    const favText = await favRes.text();
    assert(
      favRes.status === 200 && favText.includes('<svg'),
      `Favicon SVG khong san sang (HTTP ${favRes.status})`,
    );

    // Tao 2 user RBAC: nv_cslt_only (cslt_staff) va nv_chua_cap_quyen (0 quyen)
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
    const csltRole = rolesRes.body.items.find((r) => r.code === 'cslt_staff');
    assert(csltRole, 'Khong tim thay role cslt_staff');

    const createCsltUser = await apiJson(`${serverUrl}/api/users`, {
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
      createCsltUser.status === 200 || createCsltUser.status === 201,
      `Tao nv_cslt_only that bai (${createCsltUser.status})`,
    );

    const createZeroUser = await apiJson(`${serverUrl}/api/users`, {
      method: 'POST',
      headers: {
        ...CSRF_HEADERS,
        Cookie: adminCookie,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        username: ZERO_PERM_USER,
        password: ZERO_PERM_PASS,
        fullName: 'TEST User Chua Cap Quyen',
        isActive: true,
        roleIds: [],
      }),
    });
    assert(
      createZeroUser.status === 200 || createZeroUser.status === 201,
      `Tao nv_chua_cap_quyen that bai (${createZeroUser.status})`,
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
            ZERO_PERM_PASS.toLowerCase(),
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

    const inspectChrome = (page) =>
      page.evaluate(() => {
        const banners = Array.from(
          globalThis.document.querySelectorAll('.prod-env-banner'),
        );
        const brandTitle =
          globalThis.document.querySelector('[data-testid="brand-title"]')?.textContent?.trim() ??
          null;
        const logoCount = globalThis.document.querySelectorAll(
          '[data-testid="app-brand-logo"] svg',
        ).length;
        const headerBadge = globalThis.document.querySelector(
          '[data-testid="header-env-badge"]',
        );
        return {
          title: globalThis.document.title,
          brandTitle,
          logoCount,
          bannerCount: banners.length,
          bannerModules: banners.map((el) => el.getAttribute('data-env-module')),
          duplicateCsltCount: globalThis.document.querySelectorAll(
            '[data-testid="cslt-prod-env-banner"]',
          ).length,
          headerBadgeText: headerBadge?.textContent?.trim() ?? null,
          headerBadgeModule: headerBadge?.getAttribute('data-env-module') ?? null,
        };
      });

    // -------------------------------------------------------------------------
    // 1. Login Page + Both-Production (APP_ENV=prod & CSLT_ENV=prod): /login, /, /cslt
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

      // 1a. Login Page voi Brand Hero Banner + Logo SVG + Banner Production chung
      await page.goto(clientUrl, { waitUntil: 'networkidle' });
      await page.waitForSelector('[data-testid="login-brand-banner"]', { timeout: 15_000 });
      const loginInfo = await inspectChrome(page);
      const heroText = await page.textContent('[data-testid="login-brand-banner"]');
      assert(
        heroText?.includes(EXPECTED_BRAND_NAME) &&
          loginInfo.logoCount >= 1 &&
          loginInfo.bannerCount === 1 &&
          loginInfo.bannerModules[0] === 'platform' &&
          loginInfo.title.includes(EXPECTED_BRAND_NAME),
        `LoginPage branding sai: ${JSON.stringify(loginInfo)}`,
      );
      await capture(page, '01-login-brand-banner-prod.png');
      log('PASS [1/6] LoginPage: Brand Hero Banner + Logo SVG + 1 banner Production cap nen tang');

      // 1b. Dang nhap -> Trang Danh sach GKSK (/)
      await page.fill('#login-username', ADMIN_USER);
      await page.fill('#login-password', ADMIN_PASS);
      await page.click('button[type="submit"]');
      await page.waitForSelector('[data-testid="brand-title"]', { timeout: 15_000 });
      const gkskInfo = await inspectChrome(page);
      assert(
        gkskInfo.brandTitle === EXPECTED_BRAND_NAME &&
          gkskInfo.logoCount >= 1 &&
          gkskInfo.bannerCount === 1 &&
          gkskInfo.bannerModules[0] === 'gksk' &&
          gkskInfo.headerBadgeText === 'PRODUCTION' &&
          gkskInfo.title.includes(EXPECTED_BRAND_NAME),
        `GKSK List branding sai: ${JSON.stringify(gkskInfo)}`,
      );
      await capture(page, '02-gksk-list-unified-brand.png');
      log('PASS [2/6] GKSK List (/): Logo SVG + ten chung + huy hieu PRODUCTION + 1 banner GKSK');

      // 1c. Chuyen sang /cslt (Both Prod) -> 1 banner CSLT + logo/ten chung + huy hieu PRODUCTION
      await page.click('[data-testid="nav-link-cslt"]');
      await page.waitForSelector('[data-testid="cslt-page"]', { timeout: 15_000 });
      await page.waitForFunction(
        () =>
          globalThis.document
            .querySelector('[data-testid="prod-env-banner"]')
            ?.getAttribute('data-env-module') === 'cslt',
        undefined,
        { timeout: 15_000 },
      );
      const csltProdInfo = await inspectChrome(page);
      assert(
        csltProdInfo.brandTitle === EXPECTED_BRAND_NAME &&
          csltProdInfo.logoCount >= 1 &&
          csltProdInfo.bannerCount === 1 &&
          csltProdInfo.bannerModules[0] === 'cslt' &&
          csltProdInfo.duplicateCsltCount === 0 &&
          csltProdInfo.headerBadgeText === 'PRODUCTION' &&
          csltProdInfo.headerBadgeModule === 'cslt',
        `CSLT Prod branding sai: ${JSON.stringify(csltProdInfo)}`,
      );
      await capture(page, '03-cslt-prod-unified-brand-banner.png');
      log('PASS [3/6] CSLT Both-Prod (/cslt): Logo SVG + ten chung + huy hieu PRODUCTION + duy nhat 1 banner CSLT');

      await ctx.close();
    }

    // -------------------------------------------------------------------------
    // 2. APP_ENV=production + CSLT_ENV=demo -> Topbar huy hieu tu dong bo sang DEMO & 0 banner do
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
      await page.waitForFunction(
        () =>
          globalThis.document
            .querySelector('[data-testid="header-env-badge"]')
            ?.textContent?.trim() === 'DEMO',
        undefined,
        { timeout: 15_000 },
      );

      const csltDemoInfo = await inspectChrome(page);
      assert(
        csltDemoInfo.brandTitle === EXPECTED_BRAND_NAME &&
          csltDemoInfo.bannerCount === 0 &&
          csltDemoInfo.headerBadgeText === 'DEMO' &&
          csltDemoInfo.headerBadgeModule === 'cslt',
        `CSLT Demo sync sai: ${JSON.stringify(csltDemoInfo)}`,
      );
      await capture(page, '04-cslt-demo-synced-badge.png');
      log('PASS [4/6] APP_ENV=prod + CSLT_ENV=demo tren /cslt: huy hieu canh logo tu dong bo DEMO & 0 banner do');

      await ctx.close();
    }

    // -------------------------------------------------------------------------
    // 3. LIVE dev:mock (APP_ENV=test + CSLT_ENV=production) — RBAC cslt_staff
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

      const rbacInfo = await inspectChrome(page);
      const gkskLinks = await page.locator('[data-testid="nav-link-gksk-list"]').count();
      const importLinks = await page.locator('[data-testid="nav-link-import"]').count();
      assert(
        gkskLinks === 0 &&
          importLinks === 0 &&
          rbacInfo.brandTitle === EXPECTED_BRAND_NAME &&
          rbacInfo.logoCount >= 1 &&
          rbacInfo.bannerCount === 1 &&
          rbacInfo.bannerModules[0] === 'cslt' &&
          rbacInfo.headerBadgeText === 'PRODUCTION',
        `Live RBAC cslt_staff sai: ${JSON.stringify(rbacInfo)}`,
      );
      await capture(page, '05-rbac-cslt-only-unified-brand.png');
      log('PASS [5/6] Live dev:mock RBAC (nv_cslt_only): Logo/ten chung + huy hieu PRODUCTION dong bo + an menu GKSK');

      await ctx.close();
    }

    // -------------------------------------------------------------------------
    // 4. LIVE dev:mock — RBAC 0 quyen (NoPermissionPage)
    // -------------------------------------------------------------------------
    {
      const ctx = await browser.newContext({ viewport: { width: 1366, height: 820 } });
      const page = await ctx.newPage();
      attachGuards(page);

      await page.goto(clientUrl, { waitUntil: 'networkidle' });
      await page.fill('#login-username', ZERO_PERM_USER);
      await page.fill('#login-password', ZERO_PERM_PASS);
      await page.click('button[type="submit"]');
      await page.waitForSelector('[data-testid="no-permission-page"]', { timeout: 15_000 });

      const zeroInfo = await inspectChrome(page);
      assert(
        zeroInfo.brandTitle === EXPECTED_BRAND_NAME &&
          zeroInfo.logoCount >= 1 &&
          zeroInfo.bannerCount === 0 &&
          zeroInfo.headerBadgeText === 'Kiểm thử',
        `Live RBAC 0 quyen sai: ${JSON.stringify(zeroInfo)}`,
      );
      await capture(page, '06-no-permission-unified-brand.png');
      log('PASS [6/6] Live dev:mock RBAC (0 quyen): Logo/ten chung + NoPermissionPage than thien');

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
        `  - docs/evidence/CR-20261230-ui-unified-brand-logo-banner/${s.name} (${s.bytes} bytes, ${s.width}x${s.height})`,
      );
    }
    log('\nAudit Console & Network: 0 console errors, 0 page errors, 0 leaked secrets/tokens.');
    log('KET QUA KIEM CHUNG CR-20261230-ui-unified-brand-logo-banner: PASS 6/6 HANG MUC.');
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
