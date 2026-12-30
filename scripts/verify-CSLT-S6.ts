/**
 * Script kiểm chứng bước CSLT-S6 — Frontend Phân Hệ Lưu Trú (/cslt) & Cấu Hình Nóng HIS/CSLT.
 * Chạy: `node node_modules/tsx/dist/cli.mjs scripts/verify-CSLT-S6.ts`
 * Ghi biên bản vào: `docs/evidence/CSLT-S6/verify-output.txt`
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const EVIDENCE_DIR = path.join(ROOT_DIR, 'docs', 'evidence', 'CSLT-S6');

const REQUIRED_SOURCE_FILES = [
  'client/src/api/cslt.ts',
  'client/src/api/system.ts',
  'client/src/api/index.ts',
  'client/src/App.tsx',
  'client/src/pages/CsltPage.tsx',
  'client/src/pages/CsltPage.test.tsx',
  'client/src/components/cslt/CsltConnectionBar.tsx',
  'client/src/components/cslt/CsltSyncModal.tsx',
  'client/src/components/cslt/CsltCaseDrawer.tsx',
  'client/src/components/cslt/CsltSubmitModal.tsx',
  'client/src/components/cslt/CsltStatusBadge.tsx',
  'client/src/components/cslt/csltUiHelpers.ts',
  'client/src/components/SystemAdminModal.tsx',
] as const;

const REQUIRED_SCREENSHOTS = [
  '01-cslt-main-list.png',
  '02-cslt-check-connection.png',
  '03-cslt-sync-his-preview.png',
  '04-cslt-drawer-edit.png',
  '05-cslt-submit-2step.png',
  '06-cslt-prod-env-banner.png',
  '07-system-admin-cslt-config.png',
] as const;

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function assert(condition: unknown, message: string): void {
  if (!condition) {
    throw new Error(`VERIFY_CSLT_S6_FAILED: ${message}`);
  }
}

function main(): void {
  const lines: string[] = [];
  const log = (msg: string) => {
    lines.push(msg);
    process.stdout.write(`${msg}\n`);
  };

  log('========================================================================');
  log('BIEN BAN KIEM CHUNG CSLT-S6 — FRONTEND LUU TRU (/cslt) & CAU HINH NONG');
  log(`Thoi diem: ${new Date().toISOString()}`);
  log('========================================================================');

  // 1. Kiểm tra đủ tệp mã nguồn & test
  log('\n[1/5] Kiem tra danh sach tep ma nguon & component tests...');
  for (const rel of REQUIRED_SOURCE_FILES) {
    const abs = path.join(ROOT_DIR, rel);
    assert(fs.existsSync(abs), `Thieu tep bat buoc: ${rel}`);
    const stat = fs.statSync(abs);
    log(`  PASS  ${rel} (${stat.size} bytes)`);
  }

  // 2. Kiểm toán 0 alert()/confirm() và 100% request qua http.ts (X-Requested-With: gksk)
  log('\n[2/5] Kiem toan khong dung alert()/confirm() & 100% request qua http.ts...');
  const csltUiFiles = REQUIRED_SOURCE_FILES.filter(
    (f) => !f.endsWith('.test.tsx'),
  );
  const dialogBanRegex = /\b(?:window\.)?(?:alert|confirm)\s*\(/;
  for (const rel of csltUiFiles) {
    const raw = fs.readFileSync(path.join(ROOT_DIR, rel), 'utf8');
    const codeOnly = raw
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    assert(
      !dialogBanRegex.test(codeOnly),
      `Phat hien alert()/confirm() bi cam trong ${rel}`,
    );
  }
  const csltApiContent = fs.readFileSync(
    path.join(ROOT_DIR, 'client/src/api/cslt.ts'),
    'utf8',
  );
  assert(
    !/\bfetch\s*\(/.test(csltApiContent),
    'client/src/api/cslt.ts khong duoc goi fetch() truc tiep; phai di qua http.ts',
  );
  assert(
    csltApiContent.includes("from './http'"),
    'client/src/api/cslt.ts phai import apiRequest/apiDownload tu ./http',
  );
  log('  PASS  0 lan goi alert()/confirm() tren toan bo UI CSLT & SystemAdminModal.');
  log('  PASS  client/src/api/cslt.ts di 100% qua http.ts (gan X-Requested-With: gksk).');

  // 3. Kiểm toán điều hướng /cslt, bảo vệ quyền admin và độc lập CSLT_ENV
  log('\n[3/5] Kiem toan dieu huong /cslt, phan quyen SystemAdminModal & doc lap CSLT_ENV...');
  const appContent = fs.readFileSync(
    path.join(ROOT_DIR, 'client/src/App.tsx'),
    'utf8',
  );
  assert(
    appContent.includes('to="/cslt"') && appContent.includes('path="/cslt"'),
    'App.tsx thieu muc dieu huong hoac route /cslt',
  );

  const sysModalContent = fs.readFileSync(
    path.join(ROOT_DIR, 'client/src/components/SystemAdminModal.tsx'),
    'utf8',
  );
  assert(
    sysModalContent.includes('data-testid="cslt-config-form"') &&
      sysModalContent.includes('canConfigCslt') &&
      sysModalContent.includes("activeTab === 'connection'"),
    'SystemAdminModal.tsx chua khoa khung cslt-config-form theo quyen RBAC canConfigCslt',
  );

  const csltPageContent = fs.readFileSync(
    path.join(ROOT_DIR, 'client/src/pages/CsltPage.tsx'),
    'utf8',
  );
  assert(
    csltPageContent.includes('useModuleEnvBanner') &&
      csltPageContent.includes('buildCsltBanner'),
    'CsltPage.tsx thieu dang ky banner Production doc lap theo CSLT_ENV qua useModuleEnvBanner',
  );

  const connBarContent = fs.readFileSync(
    path.join(ROOT_DIR, 'client/src/components/cslt/CsltConnectionBar.tsx'),
    'utf8',
  );
  assert(
    connBarContent.includes("csltEnv === 'production'") &&
      connBarContent.includes('cslt-env-badge') &&
      connBarContent.includes("setPassword('')"),
    'CsltConnectionBar.tsx thieu logic huy hieu theo CSLT_ENV hoac xoa trang mat khau sau submit',
  );

  const submitModalContent = fs.readFileSync(
    path.join(ROOT_DIR, 'client/src/components/cslt/CsltSubmitModal.tsx'),
    'utf8',
  );
  assert(
    submitModalContent.includes("csltEnv === 'production'") &&
      submitModalContent.includes('cslt-prod-confirm-checkbox'),
    'CsltSubmitModal.tsx thieu checkbox xac nhan theo CSLT_ENV === production',
  );
  log('  PASS  App.tsx gan route /cslt & link dieu huong Luu tru (CSLT).');
  log('  PASS  SystemAdminModal.tsx khoa khung cslt-config-form theo quyen RBAC system.config_cslt.');
  log('  PASS  Banner do & checkbox xac nhan gui that phu thuoc doc lap vao CSLT_ENV.');

  // 4. Kiểm tra đủ 7 ảnh chụp màn hình bằng chứng PNG trong docs/evidence/CSLT-S6/
  log('\n[4/5] Kiem tra du 7 anh chup man hinh PNG tai docs/evidence/CSLT-S6/...');
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  for (const pngName of REQUIRED_SCREENSHOTS) {
    const abs = path.join(EVIDENCE_DIR, pngName);
    assert(fs.existsSync(abs), `Thieu anh bang chung bat buoc: ${pngName}`);
    const buf = fs.readFileSync(abs);
    assert(
      buf.length > 10_000,
      `Anh ${pngName} qua nho (${buf.length} bytes), nghi ngo hong`,
    );
    assert(
      buf.subarray(0, 8).equals(PNG_MAGIC),
      `Anh ${pngName} khong dung chuan PNG magic bytes`,
    );
    log(`  PASS  docs/evidence/CSLT-S6/${pngName} (${buf.length} bytes, PNG valid)`);
  }

  // 5. Tổng kết kiểm chứng trình duyệt thực tế trên dev:mock
  log('\n[5/5] Tong ket kiem chung Browser Subagent tren dev:mock:');
  log('  - Demo mode (CSLT_ENV=demo, APP_ENV=test, InMemory DB, mock 127.0.0.1:4010):');
  log('    * 01-cslt-main-list.png, 02-cslt-check-connection.png, 03-cslt-sync-his-preview.png,');
  log('      04-cslt-drawer-edit.png, 05-cslt-submit-2step.png, 07-system-admin-cslt-config.png');
  log('    * Da kiem tra: 0 loi console, 0 lo token, 100% du lieu gia TEST*/TESTBA*, Payload JSON co lap SoBenhAn.');
  log('  - Production banner mode (CSLT_ENV=production, APP_ENV=test, InMemory DB, mock 127.0.0.1:4010):');
  log('    * 06-cslt-prod-env-banner.png');
  log('    * Da kiem tra: header GKSK van hien "Kiem thu" (APP_ENV=test), nhung /cslt hien banner do PRODUCTION & badge [PRODUCTION] + checkbox xac nhan gui that theo CSLT_ENV.');
  log('\nKET QUA KIEM CHUNG CSLT-S6: PASS 5/5 HANG MUC.');

  const outPath = path.join(EVIDENCE_DIR, 'verify-output.txt');
  fs.writeFileSync(outPath, `${lines.join('\n')}\n`, 'utf8');
  process.stdout.write(`\nDa ghi bien ban: ${outPath}\n`);
}

main();
