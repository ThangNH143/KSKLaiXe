#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const EVIDENCE_DIR = path.join(
  ROOT_DIR,
  'docs',
  'evidence',
  'CR-20261228-full-system-audit',
);
const VERIFY_OUTPUT_PATH = path.join(EVIDENCE_DIR, 'verify-output.txt');
const SUMMARY_JSON_PATH = path.join(EVIDENCE_DIR, 'system-audit-summary.json');
const TSX_CLI = path.join(ROOT_DIR, 'node_modules', 'tsx', 'dist', 'cli.mjs');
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
    throw new Error(`FULL SYSTEM AUDIT FAILED: ${message}`);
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
    maxBuffer: 20 * 1024 * 1024,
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
    maxBuffer: 20 * 1024 * 1024,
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

async function main() {
  const overallStartMs = Date.now();
  await fsp.mkdir(EVIDENCE_DIR, { recursive: true });

  const devPortsBefore = {
    port3001: await isPortBusy(3001),
    port5173: await isPortBusy(5173),
    port3019: await isPortBusy(3019),
  };

  log('=== BẮT ĐẦU KIỂM TOÁN & KIỂM CHỨNG TOÀN HỆ THỐNG GKSKLaiXe v1.3 ===');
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
    auditOmitDev: {},
    screenshots: {},
    gates: gateResults,
  };

  // ---------------------------------------------------------------------------
  // CỔNG 1: Kiểm toán tĩnh mã nguồn, Git & Phụ thuộc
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
    if (info.severity === 'high' || info.severity === 'critical' || advisories.length > 0) {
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
      `WARN [NPM-AUDIT] Phát hiện ${vuln.high} mục high (0 critical, ${vuln.moderate} moderate) do phụ thuộc bắc cầu cần breaking upgrade/downgrade (${highPkgs}). KHÔNG tự chạy npm audit fix --force.`,
    );
    for (const item of auditDetails) {
      if (item.advisories.length > 0) {
        log(
          `WARN [NPM-AUDIT]   - ${item.package} [${item.severity}]: ${item.advisories.join('; ')}`,
        );
      }
    }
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
    browserAlertOrConfirm: 0,
    migrationsVerified: expectedMigrations,
    dropOrTruncateSql: 0,
  };
  recordGate(
    'GATE-1',
    'Kiểm toán tĩnh mã nguồn, Git & Phụ thuộc',
    Date.now() - gate1Start,
    `${scannedCodeFiles} file, 0 vi phạm bảo mật/hardcode/skip/only, 4 migration sạch, npm audit: critical=${vuln.critical}, high=${vuln.high} (WARN phụ thuộc bắc cầu), moderate=${vuln.moderate}`,
  );

  // ---------------------------------------------------------------------------
  // CỔNG 2: Monorepo lint, typecheck, test, build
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
    testSummary.totalFiles >= 33 && testSummary.totalTests >= 473,
    `Số lượng test thấp hơn kỳ vọng: ${JSON.stringify(testSummary)}`,
  );
  summary.testSummary = testSummary;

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
  recordGate(
    'GATE-2',
    'Monorepo lint / typecheck / test / build',
    Date.now() - gate2Start,
    `lint PASS, typecheck 4/4 PASS, test ${testSummary.totalFiles} files / ${testSummary.totalTests} tests PASS, build PASS (server/dist/index.js đúng gốc)`,
  );

  // ---------------------------------------------------------------------------
  // CỔNG 3: MssqlRepositories & 12 bảng gksk_* trên Stateful T-SQL Emulator
  // ---------------------------------------------------------------------------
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
  const mssqlPassLine =
    mssqlRes.combined
      .split(/\r?\n/)
      .find((line) => line.includes('PASS 100%: 12/12'))
      ?.trim() ?? 'PASS 100%: 12/12';
  recordGate(
    'GATE-3',
    'MssqlRepositories & 12 bảng gksk_* (Stateful T-SQL Emulator)',
    mssqlRes.durationMs,
    mssqlPassLine,
  );

  // ---------------------------------------------------------------------------
  // CỔNG 4: Phân hệ 1 (GKSK Lái xe) Playwright E2E + Đóng gói Production S19
  // ---------------------------------------------------------------------------
  const gate4Start = Date.now();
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
    'Phân hệ 1 GKSK E2E (3/3 luồng) & Đóng gói Production 1 cổng S19',
    Date.now() - gate4Start,
    `test:e2e 3 passed (${e2eRes.durationMs} ms, 0 PII log leak, Excel 29 cột), verify-S19 PASS (${s19Res.durationMs} ms)`,
  );

  // ---------------------------------------------------------------------------
  // CỔNG 5: Phân hệ 2 Lưu trú & Tạm trú CSLT v1.5 (CSLT-S7)
  // ---------------------------------------------------------------------------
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
    'Phân hệ 2 Lưu trú CSLT v1.5 toàn trình (CSLT-S7)',
    csltRes.durationMs,
    `12/12 hạng mục CSLT-S7 PASS, đủ 8 ảnh PNG, 2 mẫu Excel BCA + 1 đối soát, quét bảo mật log 0 rò rỉ`,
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
  // CỔNG 7: Bảo toàn phiên dev của người dùng
  // ---------------------------------------------------------------------------
  const gate7Start = Date.now();
  const devPortsAfter = {
    port3001: await isPortBusy(3001),
    port5173: await isPortBusy(5173),
  };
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
    'GATE-7',
    'Bảo toàn phiên dev đang mở của người dùng',
    Date.now() - gate7Start,
    `3001=${devPortsAfter.port3001 ? 'BUSY (nguyên vẹn)' : 'FREE'}, 5173=${devPortsAfter.port5173 ? 'BUSY (nguyên vẹn)' : 'FREE'}`,
  );

  const totalDurationMs = Date.now() - overallStartMs;
  summary.totalDurationMs = totalDurationMs;
  summary.status = 'PASS';

  log(
    `=== HOÀN TẤT KIỂM TOÁN TOÀN HỆ THỐNG: 7/7 CỔNG PASS (${totalDurationMs} ms) ===`,
  );
  await fsp.writeFile(VERIFY_OUTPUT_PATH, `${logLines.join('\n')}\n`, 'utf8');
  await fsp.writeFile(
    SUMMARY_JSON_PATH,
    `${JSON.stringify(summary, null, 2)}\n`,
    'utf8',
  );
}

main().catch(async (err) => {
  const errMsg = err instanceof Error ? err.stack ?? err.message : String(err);
  log(`ERROR: ${errMsg}`);
  await fsp.mkdir(EVIDENCE_DIR, { recursive: true });
  await fsp.writeFile(VERIFY_OUTPUT_PATH, `${logLines.join('\n')}\n`, 'utf8');
  process.stderr.write(`${errMsg}\n`);
  process.exit(1);
});
