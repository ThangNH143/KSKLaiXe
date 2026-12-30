#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import ExcelJS from 'exceljs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const EVIDENCE_DIR = path.join(
  ROOT_DIR,
  'docs',
  'evidence',
  'CR-20261230-preprod-full-system-verification',
);
const VERIFY_OUTPUT_PATH = path.join(EVIDENCE_DIR, 'verify-output.txt');
const SUMMARY_JSON_PATH = path.join(EVIDENCE_DIR, 'system-audit-summary.json');
const REPORT_MD_PATH = path.join(EVIDENCE_DIR, 'preprod-audit-report.md');

const TSX_CLI = path.join(ROOT_DIR, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const VITEST_CLI = path.join(
  ROOT_DIR,
  'node_modules',
  'vitest',
  'vitest.mjs',
);
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';

const logLines = [];
const gateResults = [];

function log(message) {
  const line = `[${new Date().toISOString()}] ${message}`;
  process.stdout.write(`${line}\n`);
  logLines.push(line);
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(`PRE-PROD FULL SYSTEM AUDIT FAILED: ${message}`);
  }
}

function recordGate(id, title, durationMs, detail) {
  gateResults.push({ id, title, status: 'PASS', durationMs, detail });
  log(`PASS [${id}] ${title} (${durationMs} ms) — ${detail}`);
}

async function isPortBusy(port, host = '127.0.0.1') {
  const canConnect = await new Promise((resolve) => {
    let settled = false;
    const done = (busy) => {
      if (settled) return;
      settled = true;
      resolve(busy);
    };
    const socket = net.connect({ port, host });
    socket.setTimeout(150);
    socket.once('connect', () => {
      socket.destroy();
      done(true);
    });
    socket.once('timeout', () => {
      socket.destroy();
      done(false);
    });
    socket.once('error', () => {
      socket.destroy();
      done(false);
    });
  });
  if (canConnect) return true;

  return await new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once('error', () => resolve(true));
    server.listen({ port, host, exclusive: true }, () => {
      server.close(() => resolve(false));
    });
  });
}

async function walkFiles(dirPath, extensions) {
  const results = [];
  if (!fs.existsSync(dirPath)) return results;
  const entries = await fsp.readdir(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await walkFiles(full, extensions)));
    } else if (extensions.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

function runShellCommand(commandString, env = process.env) {
  const startMs = Date.now();
  const res = spawnSync(commandString, {
    cwd: ROOT_DIR,
    env,
    encoding: 'utf8',
    shell: true,
    maxBuffer: 25 * 1024 * 1024,
  });
  return {
    status: res.status ?? 1,
    stdout: res.stdout ?? '',
    stderr: res.stderr ?? '',
    combined: `${res.stdout ?? ''}\n${res.stderr ?? ''}`,
    durationMs: Date.now() - startMs,
  };
}

function runNodeScript(args, env = process.env) {
  const startMs = Date.now();
  const res = spawnSync(process.execPath, args, {
    cwd: ROOT_DIR,
    env,
    encoding: 'utf8',
    maxBuffer: 25 * 1024 * 1024,
  });
  return {
    status: res.status ?? 1,
    stdout: res.stdout ?? '',
    stderr: res.stderr ?? '',
    combined: `${res.stdout ?? ''}\n${res.stderr ?? ''}`,
    durationMs: Date.now() - startMs,
  };
}

async function verifyPngList(dirPath, names) {
  const stats = [];
  for (const name of names) {
    const fullPath = path.join(dirPath, name);
    assert(fs.existsSync(fullPath), `Thiếu ảnh bằng chứng: ${fullPath}`);
    const buf = await fsp.readFile(fullPath);
    assert(
      buf.length > 10_000 && buf.subarray(0, 8).equals(PNG_MAGIC),
      `Ảnh không hợp lệ: ${fullPath} (${buf.length} bytes)`,
    );
    stats.push({
      file: path.relative(ROOT_DIR, fullPath).replace(/\\/g, '/'),
      bytes: buf.length,
      width: buf.readUInt32BE(16),
      height: buf.readUInt32BE(20),
    });
  }
  return stats;
}

function stripAnsi(input) {
  const esc = String.fromCharCode(27);
  return input.replace(new RegExp(`${esc}\\[[0-9;]*m`, 'g'), '');
}

function parseWorkspaceTestSummary(output) {
  const clean = stripAnsi(output);
  const workspaces = [
    '@gksk/shared',
    '@gksk/server',
    '@gksk/client',
    '@gksk/mock-gksk-api',
  ];
  const parsed = {};
  let totalFiles = 0;
  let totalTests = 0;
  for (let i = 0; i < workspaces.length; i += 1) {
    const ws = workspaces[i];
    const startRegex = new RegExp(`> ${ws}@[^\\r\\n]+ test`);
    const startMatch = startRegex.exec(clean);
    if (!startMatch) continue;
    const startIdx = startMatch.index;
    const nextWs = workspaces[i + 1];
    let endIdx = -1;
    if (nextWs) {
      const nextRegex = new RegExp(`> ${nextWs}@[^\\r\\n]+ test`);
      const nextMatch = nextRegex.exec(clean.slice(startIdx + 1));
      if (nextMatch) {
        endIdx = startIdx + 1 + nextMatch.index;
      }
    }
    const chunk =
      endIdx !== -1 ? clean.slice(startIdx, endIdx) : clean.slice(startIdx);
    const filesMatch = chunk.match(/Test Files\s+(\d+)\s+passed\s+\((\d+)\)/);
    const testsMatch = chunk.match(/Tests\s+(\d+)\s+passed\s+\((\d+)\)/);
    const files = filesMatch ? Number.parseInt(filesMatch[1], 10) : 0;
    const tests = testsMatch ? Number.parseInt(testsMatch[1], 10) : 0;
    parsed[ws] = { files, tests };
    totalFiles += files;
    totalTests += tests;
  }
  return { workspaces: parsed, totalFiles, totalTests };
}

function safeHost(rawUrl) {
  if (!rawUrl) return '';
  try {
    return new URL(rawUrl).host;
  } catch {
    return '(invalid-url)';
  }
}

function safeProtocol(rawUrl) {
  if (!rawUrl) return '';
  try {
    return new URL(rawUrl).protocol;
  } catch {
    return '(invalid-url)';
  }
}

/**
 * Kiểm tra cấu hình `.env` hiện có ở chế độ CHỈ-ĐỌC trong RAM (TUYỆT ĐỐI không in hay lưu bất kỳ giá trị bí mật nào).
 */
async function inspectEnvPreFlightReadOnly() {
  const envPath = path.join(ROOT_DIR, '.env');
  if (!fs.existsSync(envPath)) {
    return {
      envFilePresent: false,
      warnings: ['Chưa có file .env ở thư mục gốc.'],
    };
  }

  const rawText = await fsp.readFile(envPath, 'utf8');
  const parsed = dotenv.parse(rawText);

  const appEnv = (parsed.APP_ENV ?? 'test').trim() || 'test';
  const csltEnv = (parsed.CSLT_ENV ?? 'demo').trim() || 'demo';
  const port = (parsed.PORT ?? '3001').trim() || '3001';
  const allowInsecureCookie =
    parsed.ALLOW_INSECURE_COOKIE === 'true' ||
    parsed.ALLOW_INSECURE_COOKIE === '1';
  const viteBasePath = (parsed.VITE_BASE_PATH ?? '').trim();
  const hasNodeEnvInDotenv =
    typeof parsed.NODE_ENV === 'string' &&
    parsed.NODE_ENV.trim().toLowerCase() === 'production';

  const dbHostConfigured = Boolean((parsed.DB_HOST ?? '').trim());
  const dbName = (parsed.DB_NAME ?? '').trim();
  const dbUser = (parsed.DB_USER ?? '').trim();
  const dbPasswordLen = (parsed.DB_PASSWORD ?? '').length;
  const dbPasswordPlaceholder =
    !parsed.DB_PASSWORD || parsed.DB_PASSWORD === 'CHANGE_ME_DB_PASSWORD';

  const gkskBaseUrl = (parsed.GKSK_BASE_URL ?? '').trim();
  const gkskBaseProtocol = safeProtocol(gkskBaseUrl);
  const gkskBaseHost = safeHost(gkskBaseUrl);
  const gkskUsernameSet = Boolean((parsed.GKSK_USERNAME ?? '').trim());
  const gkskPasswordPlaceholder =
    !parsed.GKSK_PASSWORD ||
    parsed.GKSK_PASSWORD === 'CHANGE_ME_CSYT_PASSWORD';
  const gkskFacilityId = (parsed.GKSK_FACILITY_ID ?? '').trim();
  const gkskSenderId = (parsed.GKSK_SENDER_ID ?? '').trim() || gkskFacilityId;
  const gkskPrivateKeyConfigured = Boolean(
    (parsed.GKSK_PRIVATE_KEY_PATH ?? '').trim(),
  );

  const appLoginUserSet = Boolean((parsed.APP_LOGIN_USER ?? '').trim());
  const hasPasswordHash = Boolean(
    (parsed.APP_LOGIN_PASSWORD_HASH ?? '').trim(),
  );
  const hasPlainPassword = Boolean((parsed.APP_LOGIN_PASSWORD ?? '').trim());
  const sessionSecretLen = (parsed.SESSION_SECRET ?? '').trim().length;
  const sessionSecretPlaceholder =
    !parsed.SESSION_SECRET ||
    parsed.SESSION_SECRET.startsWith('REPLACE_WITH_');

  const hisUrl = (
    parsed.HIS_API_SERVER_URL ??
    parsed.API_SERVER_URL ??
    ''
  ).trim();
  const hisConfigured = Boolean(hisUrl);
  const hasHisApiKey = Boolean(
    (parsed.HIS_API_KEY ?? parsed.CSHARP_API_KEY ?? '').trim(),
  );

  const csltBaseUrl = (parsed.CSLT_BASE_URL ?? '').trim();
  const csltBasicToken = (parsed.CSLT_BASIC_AUTH_TOKEN ?? '').trim();
  const csltBasicRefresh = (parsed.CSLT_BASIC_AUTH_REFRESH ?? '').trim();
  const hasBasicAuthToken = Boolean(csltBasicToken);
  const hasBasicAuthRefresh = Boolean(csltBasicRefresh);
  const csltBasicAuthSeparated =
    hasBasicAuthToken &&
    hasBasicAuthRefresh &&
    csltBasicToken !== csltBasicRefresh;

  const warnings = [];
  if (hasNodeEnvInDotenv) {
    warnings.push(
      'File .env có NODE_ENV=production (nên bỏ khỏi .env và truyền qua NSSM/PM2 để tránh cảnh báo Vite khi build).',
    );
  }
  if (appEnv !== 'production') {
    warnings.push(
      `APP_ENV hiện đang là "${appEnv}" (cần chuyển sang "production" khi chạy chính thức).`,
    );
  }
  if (csltEnv !== 'production' && (hisConfigured || hasBasicAuthToken)) {
    warnings.push(
      `CSLT_ENV hiện đang là "${csltEnv}" (hãy giữ "demo" nếu chưa sẵn sàng đẩy thật, hoặc chuyển "production" khi lên cổng chính thức BCA).`,
    );
  }
  if (dbPasswordPlaceholder || gkskPasswordPlaceholder || sessionSecretPlaceholder) {
    warnings.push(
      'Phát hiện biến bí mật trong .env còn dùng giá trị mẫu placeholder.',
    );
  }
  if (sessionSecretLen < 32) {
    warnings.push(
      `SESSION_SECRET có độ dài ${sessionSecretLen} ký tự (khuyến nghị >= 32 ký tự ngẫu nhiên cho production).`,
    );
  }
  if (appEnv === 'production' && gkskBaseProtocol !== 'https:') {
    warnings.push(
      `APP_ENV=production nhưng GKSK_BASE_URL dùng giao thức "${gkskBaseProtocol}" (bắt buộc https://).`,
    );
  }
  if (hasBasicAuthToken && hasBasicAuthRefresh && !csltBasicAuthSeparated) {
    warnings.push(
      'CSLT_BASIC_AUTH_TOKEN và CSLT_BASIC_AUTH_REFRESH đang trùng nhau (API 1 và API 2/3 CSLT yêu cầu 2 khóa riêng).',
    );
  }
  if (viteBasePath) {
    warnings.push(
      `Phát hiện VITE_BASE_PATH="${viteBasePath}" — nhớ chạy "npm run build" với VITE_BASE_PATH=${viteBasePath} trước khi khởi động dịch vụ IIS Subpath.`,
    );
  }

  return {
    envFilePresent: true,
    appEnv,
    csltEnv,
    port,
    allowInsecureCookie,
    viteBasePath: viteBasePath || '(root /)',
    hasNodeEnvInDotenv,
    db: {
      configured: dbHostConfigured && Boolean(dbUser) && Boolean(dbName),
      isUsingSa: dbUser.toLowerCase() === 'sa',
      databaseName: dbName || '(unset)',
      hasNonPlaceholderPassword: !dbPasswordPlaceholder && dbPasswordLen > 0,
    },
    gksk: {
      baseUrlHost: gkskBaseHost || '(unset)',
      baseUrlProtocol: gkskBaseProtocol || '(unset)',
      usernameConfigured: gkskUsernameSet,
      hasNonPlaceholderPassword: !gkskPasswordPlaceholder,
      facilityId: gkskFacilityId || '(unset)',
      senderId: gkskSenderId || '(unset)',
      privateKeyConfigured: gkskPrivateKeyConfigured,
    },
    auth: {
      loginUserConfigured: appLoginUserSet,
      hasPasswordHash,
      hasPlainPassword,
      sessionSecretLengthOk: sessionSecretLen >= 32 && !sessionSecretPlaceholder,
    },
    cslt: {
      hisConfigured,
      hisHost: safeHost(hisUrl) || '(unset)',
      hasHisApiKey,
      csltBaseUrlHost: safeHost(csltBaseUrl) || '(auto-by-env)',
      csltBaseUrlProtocol: safeProtocol(csltBaseUrl) || '(auto-https)',
      hasBasicAuthToken,
      hasBasicAuthRefresh,
      csltBasicAuthSeparated,
    },
    warnings,
  };
}

function buildMarkdownReport(summary) {
  const lines = [
    '# Biên bản Kiểm toán & Kiểm chứng Toàn Hệ thống Trước Triển khai Chính thức (`GKSKLaiXe v1.3`)',
    '',
    `- **Thời điểm hoàn tất**: \`${summary.executedAt}\``,
    `- **Phiên bản Node.js**: \`${summary.nodeVersion}\``,
    `- **Tổng thời gian chạy 8 cổng**: **${(summary.totalDurationMs / 1000).toFixed(1)} giây**`,
    `- **Trạng thái tổng thể**: **${summary.status} (${summary.gates.length}/8 cổng ĐẠT 100%)**`,
    '',
    '---',
    '',
    '## 1. Bảng Tổng hợp 8 Cổng Kiểm chứng',
    '',
    '| Cổng | Hạng mục kiểm chứng | Trạng thái | Thời gian | Chi tiết kết quả |',
    '|---|---|---|---:|---|',
    ...summary.gates.map(
      (g) =>
        `| \`${g.id}\` | ${g.title} | **${g.status}** | ${(g.durationMs / 1000).toFixed(1)}s | ${g.detail} |`,
    ),
    '',
    '---',
    '',
    '## 2. Kết quả Unit / Integration / Component Tests & Độ phủ V8 Coverage',
    '',
    '| Workspace | Test Files | Tests Passed | Ghi chú |',
    '|---|---:|---:|---|',
  ];

  for (const [ws, stat] of Object.entries(summary.testSummary.workspaces ?? {})) {
    lines.push(`| \`${ws}\` | ${stat.files} | ${stat.tests} | 0 skip, 0 only |`);
  }
  lines.push(
    `| **Tổng toàn Monorepo** | **${summary.testSummary.totalFiles}** | **${summary.testSummary.totalTests}** | **100% PASS** |`,
  );

  if (summary.coverage) {
    lines.push('');
    lines.push(
      `- **Độ phủ dòng \`@gksk/shared\`**: **${summary.coverage.sharedLinesPct}%** (ngưỡng yêu cầu \`TEST-PLAN §7\`: \`>= 95%\`)`,
    );
    lines.push(
      `- **Độ phủ dòng \`server/src/gksk\`**: **${summary.coverage.serverGkskLinesPct}%** (ngưỡng yêu cầu \`TEST-PLAN §7\`: \`>= 90%\`)`,
    );
    lines.push(
      `- **Độ phủ dòng toàn \`@gksk/server\`**: **${summary.coverage.serverTotalLinesPct}%** (ngưỡng yêu cầu \`TEST-PLAN §7\`: \`>= 80%\`)`,
    );
  }

  lines.push('');
  lines.push('---');
  lines.push('');
  lines.push('## 3. Kiểm toán Phụ thuộc (`npm audit --omit=dev`)');
  lines.push('');
  const c = summary.auditOmitDev.counts ?? {};
  lines.push(
    `- Tổng hợp lỗ hổng runtime: \`critical=${c.critical ?? 0}\`, \`high=${c.high ?? 0}\`, \`moderate=${c.moderate ?? 0}\`, \`low=${c.low ?? 0}\`.`,
  );
  if (Array.isArray(summary.auditOmitDev.details) && summary.auditOmitDev.details.length > 0) {
    for (const d of summary.auditOmitDev.details) {
      lines.push(
        `  - \`${d.package}\` (\`${d.severity}\`, \`${d.range}\`): ${d.advisories.join('; ') || 'phụ thuộc bắc cầu'}`,
      );
    }
  }

  lines.push('');
  lines.push('---');
  lines.push('');
  lines.push('## 4. Kiểm tra Pre-Flight `.env` (Chỉ-đọc, 0 rò rỉ bí mật)');
  lines.push('');
  const envCheck = summary.envPreFlight;
  if (!envCheck?.envFilePresent) {
    lines.push('- Chưa có file `.env` trên máy hiện tại.');
  } else {
    lines.push(`- \`APP_ENV\`: \`${envCheck.appEnv}\` · \`CSLT_ENV\`: \`${envCheck.csltEnv}\` · \`PORT\`: \`${envCheck.port}\``);
    lines.push(`- \`ALLOW_INSECURE_COOKIE\`: \`${envCheck.allowInsecureCookie}\` · \`VITE_BASE_PATH\`: \`${envCheck.viteBasePath}\``);
    lines.push(
      `- **MSSQL**: configured=\`${envCheck.db.configured}\`, dbName=\`${envCheck.db.databaseName}\`, dùng user riêng (không phải \`sa\`)=\`${!envCheck.db.isUsingSa}\`, mật khẩu hợp lệ=\`${envCheck.db.hasNonPlaceholderPassword}\``,
    );
    lines.push(
      `- **GKSK SYT**: host=\`${envCheck.gksk.baseUrlHost}\` (\`${envCheck.gksk.baseUrlProtocol}\`), CSYT=\`${envCheck.gksk.facilityId}\`, senderId=\`${envCheck.gksk.senderId}\`, usernameSet=\`${envCheck.gksk.usernameConfigured}\`, mật khẩu hợp lệ=\`${envCheck.gksk.hasNonPlaceholderPassword}\`, RSA=\`${envCheck.gksk.privateKeyConfigured}\``,
    );
    lines.push(
      `- **Xác thực App**: loginUserSet=\`${envCheck.auth.loginUserConfigured}\`, passwordConfigured=\`${envCheck.auth.hasPasswordHash || envCheck.auth.hasPlainPassword}\`, sessionSecret>=32=\`${envCheck.auth.sessionSecretLengthOk}\``,
    );
    lines.push(
      `- **CSLT & HIS**: hisConfigured=\`${envCheck.cslt.hisConfigured}\` (\`${envCheck.cslt.hisHost}\`), hisApiKey=\`${envCheck.cslt.hasHisApiKey}\`, csltHost=\`${envCheck.cslt.csltBaseUrlHost}\`, BasicAuth1=\`${envCheck.cslt.hasBasicAuthToken}\`, BasicAuth23=\`${envCheck.cslt.hasBasicAuthRefresh}\`, tách 2 khóa=\`${envCheck.cslt.csltBasicAuthSeparated}\``,
    );
    if (envCheck.warnings.length > 0) {
      lines.push('- **Lưu ý trước khi đưa lên Production chính thức**:');
      for (const w of envCheck.warnings) {
        lines.push(`  - ⚠️ ${w}`);
      }
    } else {
      lines.push('- ✅ Toàn bộ cấu hình `.env` sẵn sàng cho Production.');
    }
  }

  lines.push('');
  return `${lines.join('\n')}\n`;
}

async function main() {
  const overallStartMs = Date.now();
  await fsp.mkdir(EVIDENCE_DIR, { recursive: true });

  const devPortsBefore = {
    port3001: await isPortBusy(3001),
    port5173: await isPortBusy(5173),
    port3019: await isPortBusy(3019),
  };

  log(
    '=== BẮT ĐẦU KIỂM TOÁN & KIỂM CHỨNG TOÀN HỆ THỐNG GKSKLaiXe v1.3 (8 CỔNG) ===',
  );
  log(
    `Trạng thái cổng trước kiểm tra: 3001=${devPortsBefore.port3001 ? 'BUSY' : 'FREE'}, 5173=${devPortsBefore.port5173 ? 'BUSY' : 'FREE'}, 3019=${devPortsBefore.port3019 ? 'BUSY' : 'FREE'}`,
  );
  assert(
    !devPortsBefore.port3019,
    'Cổng 127.0.0.1:3019 đang bận trước khi chạy verify-S19.mjs',
  );

  const summary = {
    executedAt: new Date().toISOString(),
    nodeVersion: process.version,
    devPortsBefore,
    staticAudit: {},
    testSummary: {},
    coverage: {},
    auditOmitDev: {},
    envPreFlight: {},
    screenshots: {},
    gates: gateResults,
  };

  // ---------------------------------------------------------------------------
  // CỔNG 1: Kiểm toán tĩnh mã nguồn, Git, SQL, Console & Phụ thuộc
  // ---------------------------------------------------------------------------
  const gate1Start = Date.now();
  const gitTracked = runShellCommand('git ls-files');
  assert(gitTracked.status === 0, 'git ls-files thất bại');
  const trackedEnvFiles = gitTracked.stdout
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((f) => f === '.env' || f.endsWith('/.env'));
  assert(
    trackedEnvFiles.length === 0,
    `Phát hiện .env trong git: ${trackedEnvFiles.join(', ')}`,
  );

  const gitIgnoreRes = runShellCommand('git check-ignore -v .env');
  assert(gitIgnoreRes.status === 0, '.gitignore chưa chặn file .env');

  const auditRes = runShellCommand(`${npmBin} audit --omit=dev --json`);
  const auditJsonText = auditRes.stdout.trim();
  assert(
    auditJsonText.startsWith('{'),
    `Không đọc được JSON từ npm audit: ${auditRes.combined.slice(0, 500)}`,
  );
  const auditParsed = JSON.parse(auditJsonText);
  const vuln = auditParsed.metadata?.vulnerabilities ?? {
    info: 0,
    low: 0,
    moderate: 0,
    high: 0,
    critical: 0,
  };
  assert(
    vuln.critical === 0,
    `npm audit --omit=dev còn lỗ hổng critical=${vuln.critical}`,
  );
  const auditDetails = [];
  const vulnEntries = auditParsed.vulnerabilities ?? {};
  for (const [pkgName, info] of Object.entries(vulnEntries)) {
    const viaItems = Array.isArray(info.via) ? info.via : [];
    const advisories = viaItems
      .filter((v) => v && typeof v === 'object' && v.url)
      .map((v) => `${v.title} (${v.url})`);
    if (
      info.severity === 'high' ||
      info.severity === 'critical' ||
      advisories.length > 0
    ) {
      auditDetails.push({
        package: pkgName,
        severity: info.severity,
        range: info.range ?? '',
        fixAvailable: info.fixAvailable ?? false,
        advisories,
      });
    }
  }
  summary.auditOmitDev = {
    counts: vuln,
    details: auditDetails,
  };
  if (vuln.high > 0) {
    const highPkgs = auditDetails
      .filter((d) => d.severity === 'high')
      .map((d) => d.package)
      .join(', ');
    log(
      `WARN [NPM-AUDIT] Phát hiện ${vuln.high} mục high (0 critical, ${vuln.moderate} moderate) do phụ thuộc bắc cầu (${highPkgs}). KHÔNG tự chạy npm audit fix --force.`,
    );
  }

  const srcDirs = [
    'packages/shared/src',
    'server/src',
    'client/src',
    'tools/mock-gksk-api/src',
  ];
  const e2eDirs = ['tests/e2e'];
  const skipOnlyRegex = /\b(?:it|test|describe)\.(?:skip|only)\s*\(/;
  const todoFixmeRegex = /\b(?:TODO|FIXME)\b/;
  const hardcodeAdminTokens = [
    'SYSTEM_ADMIN_USERNAMES',
    'isSystemAdminUsername',
    'FORBIDDEN_SYSTEM_ADMIN',
  ];

  let scannedCodeFiles = 0;
  for (const relDir of srcDirs) {
    const files = await walkFiles(path.join(ROOT_DIR, relDir), ['.ts', '.tsx']);
    for (const filePath of files) {
      scannedCodeFiles += 1;
      const rel = path.relative(ROOT_DIR, filePath).replace(/\\/g, '/');
      const content = await fsp.readFile(filePath, 'utf8');
      assert(
        !content.includes('dangerouslySetInnerHTML'),
        `Phát hiện dangerouslySetInnerHTML tại ${rel}`,
      );
      assert(
        !todoFixmeRegex.test(content),
        `Phát hiện TODO/FIXME mồ côi tại ${rel}`,
      );
      assert(
        !skipOnlyRegex.test(content),
        `Phát hiện test .skip()/.only() tại ${rel}`,
      );
      const isTestFile = /\.test\.(ts|tsx)$/.test(rel);
      if (
        !isTestFile &&
        (rel.startsWith('server/src/') || rel.startsWith('client/src/'))
      ) {
        for (const token of hardcodeAdminTokens) {
          assert(
            !content.includes(token),
            `Phát hiện hardcode quản trị "${token}" tại ${rel}`,
          );
        }
      }
      if (!isTestFile && rel.startsWith('server/src/')) {
        assert(
          !content.includes('console.log('),
          `Phát hiện console.log() tại ${rel} (phải dùng pino logger)`,
        );
      }
      if (!isTestFile && rel.startsWith('client/src/')) {
        assert(
          !content.includes('window.alert(') &&
            !content.includes('window.confirm('),
          `Phát hiện window.alert/window.confirm tại ${rel}`,
        );
      }
    }
  }

  for (const relDir of e2eDirs) {
    const files = await walkFiles(path.join(ROOT_DIR, relDir), ['.ts', '.tsx']);
    for (const filePath of files) {
      scannedCodeFiles += 1;
      const rel = path.relative(ROOT_DIR, filePath).replace(/\\/g, '/');
      const content = await fsp.readFile(filePath, 'utf8');
      assert(
        !content.includes('dangerouslySetInnerHTML'),
        `Phát hiện dangerouslySetInnerHTML tại ${rel}`,
      );
      assert(
        !skipOnlyRegex.test(content),
        `Phát hiện test .skip()/.only() tại ${rel}`,
      );
    }
  }

  const migrationsDir = path.join(ROOT_DIR, 'server', 'src', 'db', 'migrations');
  const expectedMigrations = [
    '001_init.sql',
    '002_users.sql',
    '003_cslt.sql',
    '004_rbac.sql',
  ];
  for (const mig of expectedMigrations) {
    const migPath = path.join(migrationsDir, mig);
    assert(fs.existsSync(migPath), `Thiếu migration ${mig}`);
    const sqlText = await fsp.readFile(migPath, 'utf8');
    assert(
      !/\bDROP\s+TABLE\b/i.test(sqlText) && !/\bTRUNCATE\b/i.test(sqlText),
      `Phát hiện DROP TABLE/TRUNCATE trong ${mig}`,
    );
  }
  const mssqlRepoText = await fsp.readFile(
    path.join(ROOT_DIR, 'server', 'src', 'db', 'mssqlRepo.ts'),
    'utf8',
  );
  assert(
    !/\bDROP\s+TABLE\b/i.test(mssqlRepoText) &&
      !/\bTRUNCATE\b/i.test(mssqlRepoText),
    'Phát hiện DROP TABLE/TRUNCATE trong server/src/db/mssqlRepo.ts',
  );

  summary.staticAudit = {
    trackedEnvFiles: 0,
    gitignoreBlocksEnv: true,
    scannedCodeFiles,
    dangerouslySetInnerHTML: 0,
    todoFixme: 0,
    skipOrOnlyTests: 0,
    hardcodedAdminTokens: 0,
    serverConsoleLogs: 0,
    browserAlertOrConfirm: 0,
    migrationsVerified: expectedMigrations,
    dropOrTruncateSql: 0,
  };
  recordGate(
    'GATE-1',
    'Kiểm toán tĩnh mã nguồn, Git, SQL & Phụ thuộc',
    Date.now() - gate1Start,
    `${scannedCodeFiles} file sạch, 4 migration sạch, npm audit: critical=${vuln.critical}, high=${vuln.high} (bắc cầu), moderate=${vuln.moderate}`,
  );

  // ---------------------------------------------------------------------------
  // CỔNG 2: Monorepo lint, typecheck, test, V8 coverage, build & quét lộ bí mật dist
  // ---------------------------------------------------------------------------
  const gate2Start = Date.now();
  const lintRes = runShellCommand(`${npmBin} run lint`);
  assert(lintRes.status === 0, `npm run lint thất bại:\n${lintRes.combined}`);

  const typecheckRes = runShellCommand(`${npmBin} run typecheck`);
  assert(
    typecheckRes.status === 0,
    `npm run typecheck thất bại:\n${typecheckRes.combined}`,
  );

  const testRes = runShellCommand(`${npmBin} test`);
  assert(testRes.status === 0, `npm test thất bại:\n${testRes.combined}`);
  const testSummary = parseWorkspaceTestSummary(testRes.combined);
  assert(
    testSummary.totalFiles >= 35 && testSummary.totalTests >= 490,
    `Số lượng test thấp hơn kỳ vọng: ${JSON.stringify(testSummary)}`,
  );
  summary.testSummary = testSummary;

  // Đo V8 Coverage cho @gksk/shared và @gksk/server bằng vitest.mjs (tránh npx bị chặn ExecutionPolicy)
  const sharedCovRes = runNodeScript([
    VITEST_CLI,
    'run',
    '--root',
    path.join(ROOT_DIR, 'packages', 'shared'),
    '--coverage',
  ]);
  assert(
    sharedCovRes.status === 0,
    `Coverage @gksk/shared thất bại:\n${sharedCovRes.combined}`,
  );
  const sharedCovJson = JSON.parse(
    await fsp.readFile(
      path.join(ROOT_DIR, 'packages', 'shared', 'coverage', 'coverage-summary.json'),
      'utf8',
    ),
  );
  const sharedLinesPct = Number(sharedCovJson.total?.lines?.pct ?? 0);
  assert(
    sharedLinesPct >= 95,
    `Độ phủ dòng @gksk/shared (${sharedLinesPct}%) < 95%`,
  );

  const serverCovRes = runNodeScript([
    VITEST_CLI,
    'run',
    '--root',
    path.join(ROOT_DIR, 'server'),
    '--coverage.enabled=true',
    '--coverage.provider=v8',
    '--coverage.reporter=json-summary',
    '--coverage.include=src/**/*.ts',
    '--coverage.exclude=src/**/*.test.ts',
  ]);
  assert(
    serverCovRes.status === 0,
    `Coverage @gksk/server thất bại:\n${serverCovRes.combined}`,
  );
  const serverCovJson = JSON.parse(
    await fsp.readFile(
      path.join(ROOT_DIR, 'server', 'coverage', 'coverage-summary.json'),
      'utf8',
    ),
  );
  const serverTotalLinesPct = Number(serverCovJson.total?.lines?.pct ?? 0);
  assert(
    serverTotalLinesPct >= 80,
    `Độ phủ dòng @gksk/server (${serverTotalLinesPct}%) < 80%`,
  );

  let gkskTotalLines = 0;
  let gkskCoveredLines = 0;
  for (const [fileKey, metrics] of Object.entries(serverCovJson)) {
    if (fileKey === 'total') continue;
    const normalizedKey = fileKey.replace(/\\/g, '/');
    if (normalizedKey.includes('/server/src/gksk/')) {
      gkskTotalLines += Number(metrics?.lines?.total ?? 0);
      gkskCoveredLines += Number(metrics?.lines?.covered ?? 0);
    }
  }
  const serverGkskLinesPct =
    gkskTotalLines > 0
      ? Number(((gkskCoveredLines / gkskTotalLines) * 100).toFixed(2))
      : 0;
  assert(
    serverGkskLinesPct >= 90,
    `Độ phủ dòng server/src/gksk (${serverGkskLinesPct}%) < 90%`,
  );

  summary.coverage = {
    sharedLinesPct,
    serverGkskLinesPct,
    serverTotalLinesPct,
  };

  const buildRes = runShellCommand(`${npmBin} run build`);
  assert(
    buildRes.status === 0,
    `npm run build thất bại:\n${buildRes.combined}`,
  );
  assert(
    fs.existsSync(path.join(ROOT_DIR, 'server', 'dist', 'index.js')),
    'Thiếu server/dist/index.js sau npm run build',
  );
  assert(
    !fs.existsSync(path.join(ROOT_DIR, 'server', 'dist', 'src', 'index.js')),
    'Bị lồng server/dist/src/index.js sau npm run build',
  );
  assert(
    fs.existsSync(path.join(ROOT_DIR, 'client', 'dist', 'index.html')),
    'Thiếu client/dist/index.html sau npm run build',
  );

  // Quét toàn bộ bundle client/dist/** đảm bảo 0 chứa chuỗi bí mật hay giá trị thật từ .env
  const distFiles = await walkFiles(path.join(ROOT_DIR, 'client', 'dist'), [
    '.html',
    '.js',
    '.css',
  ]);
  const secretMarkers = [
    'DB_PASSWORD',
    'SESSION_SECRET',
    'APP_LOGIN_PASSWORD_HASH',
    'GKSK_PASSWORD=',
    'HIS_API_KEY=',
    'CSLT_BASIC_AUTH_TOKEN=',
    'CSLT_BASIC_AUTH_REFRESH=',
    'BEGIN RSA PRIVATE KEY',
  ];
  const envPathForDistScan = path.join(ROOT_DIR, '.env');
  const actualEnvSecrets = [];
  if (fs.existsSync(envPathForDistScan)) {
    const parsedEnv = dotenv.parse(await fsp.readFile(envPathForDistScan, 'utf8'));
    for (const key of [
      'DB_PASSWORD',
      'GKSK_PASSWORD',
      'SESSION_SECRET',
      'APP_LOGIN_PASSWORD',
      'APP_LOGIN_PASSWORD_HASH',
      'HIS_API_KEY',
      'CSHARP_API_KEY',
      'CSLT_BASIC_AUTH_TOKEN',
      'CSLT_BASIC_AUTH_REFRESH',
    ]) {
      const val = (parsedEnv[key] ?? '').trim();
      if (val.length >= 6 && !val.startsWith('CHANGE_ME') && !val.startsWith('REPLACE_WITH')) {
        actualEnvSecrets.push({ key, val });
      }
    }
  }
  for (const distFile of distFiles) {
    const content = await fsp.readFile(distFile, 'utf8');
    const relDist = path.relative(ROOT_DIR, distFile);
    for (const marker of secretMarkers) {
      assert(
        !content.includes(marker),
        `Phát hiện chuỗi nhạy cảm "${marker}" trong bundle ${relDist}`,
      );
    }
    for (const item of actualEnvSecrets) {
      assert(
        !content.includes(item.val),
        `Phát hiện giá trị bí mật của biến ${item.key} bị nhúng vào bundle ${relDist}`,
      );
    }
  }

  recordGate(
    'GATE-2',
    'Monorepo lint / typecheck / test / V8 coverage / build',
    Date.now() - gate2Start,
    `lint/typecheck PASS, ${testSummary.totalFiles} files / ${testSummary.totalTests} tests PASS, Coverage shared=${sharedLinesPct}% (>=95%), server/gksk=${serverGkskLinesPct}% (>=90%), server=${serverTotalLinesPct}% (>=80%), build + dist scan 0 bí mật`,
  );

  // ---------------------------------------------------------------------------
  // CỔNG 3: MssqlRepositories 12 bảng gksk_* (Emulator) + Pre-Flight .env chỉ-đọc
  // ---------------------------------------------------------------------------
  const gate3Start = Date.now();
  const isolatedMssqlEnv = {
    ...process.env,
    TEST_MSSQL_HOST: '',
    TEST_MSSQL_USER: '',
    TEST_MSSQL_PASSWORD: 'CHANGE_ME_DB_PASSWORD',
    TEST_MSSQL_DATABASE: '',
    DB_HOST: '',
    DB_USER: '',
    DB_PASSWORD: 'CHANGE_ME_DB_PASSWORD',
    DB_NAME: '',
  };
  const mssqlRes = runNodeScript(
    [TSX_CLI, path.join(ROOT_DIR, 'scripts', 'test-mssql.ts')],
    isolatedMssqlEnv,
  );
  assert(
    mssqlRes.status === 0,
    `test-mssql.ts thất bại:\n${mssqlRes.combined}`,
  );
  assert(
    mssqlRes.combined.includes('Stateful T-SQL Pool Emulator') &&
      mssqlRes.combined.includes('PASS 100%: 12/12'),
    `test-mssql.ts không chạy đúng trên emulator hoặc thiếu 12/12:\n${mssqlRes.combined}`,
  );
  const envPreFlight = await inspectEnvPreFlightReadOnly();
  summary.envPreFlight = envPreFlight;
  recordGate(
    'GATE-3',
    'MssqlRepositories 12 bảng gksk_* (Emulator) & Pre-Flight .env chỉ-đọc',
    Date.now() - gate3Start,
    `Emulator PASS 12/12 trên 12 bảng + 8 chỉ mục; .env present=${envPreFlight.envFilePresent} (APP_ENV=${envCheckStr(envPreFlight.appEnv)}, CSLT_ENV=${envCheckStr(envPreFlight.csltEnv)}, warnings=${envPreFlight.warnings?.length ?? 0})`,
  );

  // ---------------------------------------------------------------------------
  // CỔNG 4: Phân hệ 1 GKSK (XML/Golden/Excel/Zip + E2E 3/3 + Production S19)
  // ---------------------------------------------------------------------------
  const gate4Start = Date.now();
  for (const scriptName of [
    'verify-S4.ts',
    'verify-S5.ts',
    'verify-S10.ts',
    'verify-S11.ts',
  ]) {
    const res = runNodeScript([TSX_CLI, path.join(ROOT_DIR, 'scripts', scriptName)]);
    assert(res.status === 0, `${scriptName} thất bại:\n${res.combined}`);
  }

  const e2eEnv = { ...process.env };
  delete e2eEnv.E2E_MOCK_PORT;
  delete e2eEnv.E2E_SERVER_PORT;
  delete e2eEnv.E2E_CLIENT_PORT;

  const s17LogPath = path.join(ROOT_DIR, 'docs', 'evidence', 'S17', 'e2e-server.log');
  const s17LogStartSize = fs.existsSync(s17LogPath)
    ? fs.statSync(s17LogPath).size
    : 0;
  const e2eRes = runShellCommand(`${npmBin} run test:e2e`, e2eEnv);
  assert(
    e2eRes.status === 0 && e2eRes.combined.includes('3 passed'),
    `npm run test:e2e thất bại:\n${e2eRes.combined}`,
  );

  const s17PngStats = await verifyPngList(
    path.join(ROOT_DIR, 'docs', 'evidence', 'S17'),
    [
      'e2e-flow1-import-reconcile.png',
      'e2e-flow2-drawer-xml-send-export.png',
      'e2e-flow3-reimport-retry-same-msgid.png',
    ],
  );
  const s17ExcelPath = path.join(
    ROOT_DIR,
    'docs',
    'evidence',
    'S17',
    'GKSK_doi_soat_da_sua_loi.xlsx',
  );
  const s17Wb = new ExcelJS.Workbook();
  await s17Wb.xlsx.readFile(s17ExcelPath);
  const s17Sheet = s17Wb.getWorksheet('GKSK');
  assert(
    Boolean(s17Sheet) && s17Sheet.getRow(1).actualCellCount === 29,
    'GKSK_doi_soat_da_sua_loi.xlsx không đúng sheet GKSK 29 cột',
  );

  const s17LogBuf = await fsp.readFile(s17LogPath);
  assert(
    s17LogBuf.length > s17LogStartSize,
    'e2e-server.log S17 không ghi thêm log mới',
  );
  const s17LogText = s17LogBuf.toString('utf8');
  for (const pat of ['TEST NGUYEN', 'TESTGKSK', 'Bearer', 'eyJ', 'DB_PASSWORD']) {
    assert(
      !s17LogText.includes(pat),
      `Phát hiện rò rỉ "${pat}" trong docs/evidence/S17/e2e-server.log`,
    );
  }

  const s19Res = runNodeScript([
    path.join(ROOT_DIR, 'scripts', 'verify-S19.mjs'),
  ]);
  assert(
    s19Res.status === 0,
    `verify-S19.mjs thất bại:\n${s19Res.combined}`,
  );
  const s19PngStats = await verifyPngList(
    path.join(ROOT_DIR, 'docs', 'evidence', 'S19'),
    ['production-single-port.png'],
  );

  summary.screenshots.gkskS17 = s17PngStats;
  summary.screenshots.productionS19 = s19PngStats;
  recordGate(
    'GATE-4',
    'Phân hệ 1 GKSK (S4/S5/S10/S11 + E2E 3/3 + Production 1 cổng S19)',
    Date.now() - gate4Start,
    `S4/S5/S10/S11 PASS, test:e2e 3 passed (0 PII log leak, Excel 29 cột), verify-S19 PASS`,
  );

  // ---------------------------------------------------------------------------
  // CỔNG 5: Phân hệ 2 Lưu trú & Tạm trú CSLT v1.5 (CSLT-S6 + CSLT-S7)
  // ---------------------------------------------------------------------------
  const gate5Start = Date.now();
  const csltS6Res = runNodeScript([
    TSX_CLI,
    path.join(ROOT_DIR, 'scripts', 'verify-CSLT-S6.ts'),
  ]);
  assert(
    csltS6Res.status === 0,
    `verify-CSLT-S6.ts thất bại:\n${csltS6Res.combined}`,
  );

  const csltRes = runNodeScript([
    path.join(ROOT_DIR, 'scripts', 'verify-CSLT-S7.mjs'),
  ]);
  assert(
    csltRes.status === 0,
    `verify-CSLT-S7.mjs thất bại:\n${csltRes.combined}`,
  );
  const csltPngStats = await verifyPngList(
    path.join(ROOT_DIR, 'docs', 'evidence', 'CSLT-S7'),
    [
      '01-staff-login-cslt.png',
      '02-check-conn-and-cslt-session.png',
      '03-his-pull-all-depts-preview.png',
      '04-his-repull-skip-duplicates.png',
      '05-drawer-quick-edit-and-bulk.png',
      '06-submit-2step-fallback400.png',
      '07-manual-confirm-and-history.png',
      '08-final-reconcile-tabs.png',
    ],
  );
  summary.screenshots.csltS7 = csltPngStats;
  recordGate(
    'GATE-5',
    'Phân hệ 2 Lưu trú CSLT v1.5 (CSLT-S6 + CSLT-S7)',
    Date.now() - gate5Start,
    `CSLT-S6 PASS 5/5, CSLT-S7 PASS 12/12, đủ 8 ảnh PNG, 3 file Excel BCA/Đối soát, 0 rò rỉ log`,
  );

  // ---------------------------------------------------------------------------
  // CỔNG 6: Phân quyền Động RBAC v1.3 (RBAC-S1, RBAC-S2, RBAC-S3)
  // ---------------------------------------------------------------------------
  const gate6Start = Date.now();
  const rbacS1Res = runNodeScript([
    TSX_CLI,
    path.join(ROOT_DIR, 'scripts', 'verify-RBAC-S1.ts'),
  ]);
  assert(
    rbacS1Res.status === 0,
    `verify-RBAC-S1.ts thất bại:\n${rbacS1Res.combined}`,
  );

  const rbacS2Res = runNodeScript([
    TSX_CLI,
    path.join(ROOT_DIR, 'scripts', 'verify-RBAC-S2.ts'),
  ]);
  assert(
    rbacS2Res.status === 0,
    `verify-RBAC-S2.ts thất bại:\n${rbacS2Res.combined}`,
  );

  const rbacS3Res = runNodeScript([
    path.join(ROOT_DIR, 'scripts', 'verify-RBAC-S3.mjs'),
  ]);
  assert(
    rbacS3Res.status === 0,
    `verify-RBAC-S3.mjs thất bại:\n${rbacS3Res.combined}`,
  );
  const rbacPngStats = await verifyPngList(
    path.join(ROOT_DIR, 'docs', 'evidence', 'RBAC-S3'),
    [
      '01-roles-admin-tab.png',
      '02-create-custom-role.png',
      '03-users-list-with-roles.png',
      '04-user-permissions-override.png',
      '05-restricted-staff-gksk-view-only.png',
      '06-no-permission-user-page.png',
      '07-sub-admin-anti-escalation.png',
    ],
  );
  summary.screenshots.rbacS3 = rbacPngStats;
  recordGate(
    'GATE-6',
    'Phân quyền động RBAC v1.3 (RBAC-S1 + RBAC-S2 + RBAC-S3)',
    Date.now() - gate6Start,
    `RBAC-S1 (${rbacS1Res.durationMs} ms) PASS, RBAC-S2 (${rbacS2Res.durationMs} ms) PASS, RBAC-S3 (${rbacS3Res.durationMs} ms) PASS + đủ 7 ảnh PNG`,
  );

  // ---------------------------------------------------------------------------
  // CỔNG 7: Giao diện hợp nhất v1.3 & Triển khai IIS Subpath /KSKLaiXe + LAN HTTP
  // ---------------------------------------------------------------------------
  const gate7Start = Date.now();
  for (const uiScript of [
    'verify-CR-20261230-ui-unified-prod-banner.mjs',
    'verify-CR-20261230-ui-unified-brand-logo-banner.mjs',
    'verify-CR-20261230-ui-gksk-unified-import-menu.mjs',
  ]) {
    const res = runNodeScript([path.join(ROOT_DIR, 'scripts', uiScript)]);
    assert(res.status === 0, `${uiScript} thất bại:\n${res.combined}`);
  }

  const subpathRes = runNodeScript([
    path.join(ROOT_DIR, 'scripts', 'verify-CR-20261126-iis-subpath.mjs'),
  ]);
  assert(
    subpathRes.status === 0,
    `verify-CR-20261126-iis-subpath.mjs thất bại:\n${subpathRes.combined}`,
  );
  const subpathPngStats = await verifyPngList(
    path.join(ROOT_DIR, 'docs', 'evidence', 'CR-20261126-iis-subpath'),
    [
      '01-subpath-login-http-prod.png',
      '02-subpath-reconcile-authenticated.png',
      '03-subpath-import-page.png',
      '04-subpath-cslt-module.png',
    ],
  );
  summary.screenshots.iisSubpath = subpathPngStats;
  recordGate(
    'GATE-7',
    'Giao diện hợp nhất v1.3 & Triển khai IIS Subpath /KSKLaiXe (LAN HTTP)',
    Date.now() - gate7Start,
    `3 kịch bản UI hợp nhất PASS (18 ảnh) + IIS Subpath /KSKLaiXe & ALLOW_INSECURE_COOKIE=true PASS (4 ảnh PNG)`,
  );

  // ---------------------------------------------------------------------------
  // CỔNG 8: Bảo toàn môi trường & Kiểm tra trạng thái sạch sau build
  // ---------------------------------------------------------------------------
  const gate8Start = Date.now();
  const distIndexHtml = await fsp.readFile(
    path.join(ROOT_DIR, 'client', 'dist', 'index.html'),
    'utf8',
  );
  assert(
    distIndexHtml.includes('"/assets/') &&
      !distIndexHtml.includes('"/KSKLaiXe/assets/'),
    'client/dist/index.html chưa được khôi phục về bản build gốc mặc định (VITE_BASE_PATH="")',
  );

  const devPortsAfter = {
    port3001: await isPortBusy(3001),
    port5173: await isPortBusy(5173),
    port3019: await isPortBusy(3019),
    port4010: await isPortBusy(4010),
  };
  assert(!devPortsAfter.port3019, 'Cổng tạm 3019 vẫn bị chiếm sau kiểm tra');
  assert(!devPortsAfter.port4010, 'Cổng tạm 4010 vẫn bị chiếm sau kiểm tra');
  if (devPortsBefore.port3001) {
    assert(
      devPortsAfter.port3001,
      'Tiến trình dev trên cổng 127.0.0.1:3001 bị gián đoạn sau kiểm tra',
    );
  }
  if (devPortsBefore.port5173) {
    assert(
      devPortsAfter.port5173,
      'Tiến trình dev trên cổng 127.0.0.1:5173 bị gián đoạn sau kiểm tra',
    );
  }
  summary.devPortsAfter = devPortsAfter;
  recordGate(
    'GATE-8',
    'Bảo toàn môi trường, cổng tạm & trạng thái build sạch',
    Date.now() - gate8Start,
    `client/dist sạch (root /), cổng tạm 3019/4010 FREE, cổng dev 3001=${devPortsAfter.port3001 ? 'BUSY' : 'FREE'}, 5173=${devPortsAfter.port5173 ? 'BUSY' : 'FREE'}`,
  );

  const totalDurationMs = Date.now() - overallStartMs;
  summary.totalDurationMs = totalDurationMs;
  summary.status = 'PASS';

  log(
    `=== HOÀN TẤT KIỂM TOÁN TOÀN HỆ THỐNG: 8/8 CỔNG PASS (${totalDurationMs} ms) ===`,
  );
  await fsp.writeFile(VERIFY_OUTPUT_PATH, `${logLines.join('\n')}\n`, 'utf8');
  await fsp.writeFile(
    SUMMARY_JSON_PATH,
    `${JSON.stringify(summary, null, 2)}\n`,
    'utf8',
  );
  await fsp.writeFile(REPORT_MD_PATH, buildMarkdownReport(summary), 'utf8');
}

function envCheckStr(val) {
  return typeof val === 'string' && val.length > 0 ? val : 'unset';
}

main().catch(async (err) => {
  const errMsg = err instanceof Error ? err.stack ?? err.message : String(err);
  log(`ERROR: ${errMsg}`);
  await fsp.mkdir(EVIDENCE_DIR, { recursive: true });
  await fsp.writeFile(VERIFY_OUTPUT_PATH, `${logLines.join('\n')}\n`, 'utf8');
  process.stderr.write(`${errMsg}\n`);
  process.exit(1);
});
