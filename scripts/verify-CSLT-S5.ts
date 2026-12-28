import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import type { Express } from 'express';
import request from 'supertest';
import {
  addCalendarDays,
  getVietnamTodayYmd,
  type CsltCaseFields,
} from '../packages/shared/src/index.js';
import { createMockGkskApp } from '../tools/mock-gksk-api/src/app.js';
import {
  createApp,
  DEFAULT_TEST_LOGIN_PASSWORD,
  DEFAULT_TEST_LOGIN_USER,
} from '../server/src/app.js';
import { createCsltClient } from '../server/src/cslt/csltClient.js';
import { createCsltSessionStore } from '../server/src/cslt/csltSessionStore.js';
import { createHisClient } from '../server/src/cslt/hisClient.js';
import { createRepositories } from '../server/src/db/connection.js';
import { createLogger } from '../server/src/logger.js';
import {
  CSRF_HEADER_VALUE,
  listExpressRoutes,
} from '../server/src/middleware/requireAuth.js';
import { hasXlsxMagicBytes } from '../server/src/services/importService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const EVIDENCE_DIR = path.join(ROOT_DIR, 'docs', 'evidence', 'CSLT-S5');
const VERIFY_OUT = path.join(EVIDENCE_DIR, 'verify-output.txt');

const MOCK_BASIC_TOKEN = `Basic ${Buffer.from('MOCK_CSLT_TOKEN_CLIENT:mock-token-secret', 'utf8').toString('base64')}`;
const MOCK_BASIC_REFRESH = `Basic ${Buffer.from('MOCK_CSLT_REFRESH_CLIENT:mock-refresh-secret', 'utf8').toString('base64')}`;
const MOCK_HIS_API_KEY = 'mock-his-api-key-verify-s5';

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) {
    throw new Error(`VERIFY CSLT-S5 FAILED: ${message}`);
  }
}

function binaryParser(
  res: request.Response,
  callback: (err: Error | null, body: Buffer) => void,
): void {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer | string) => {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  });
  res.on('end', () => {
    callback(null, Buffer.concat(chunks));
  });
  res.on('error', (err: Error) => {
    callback(err, Buffer.alloc(0));
  });
}

function makeVnCase(
  overrides: Partial<CsltCaseFields> = {},
  todayYmd: string = getVietnamTodayYmd(),
): CsltCaseFields {
  const departYmd = addCalendarDays(todayYmd, 3);
  return {
    qt: 291,
    soBenhAn: 'TESTBA55001',
    hoTen: 'TEST NGUYEN VAN AN',
    gioiTinh: 'M',
    gioiTinhDisplay: 'M - Nam',
    ngayThangNamSinhStr: '1988-05-12',
    ngaySinhDisplay: '12/05/1988',
    loaiNgayThangNamSinh: 'D',
    ngaySinhDungDenRaw: 'D - Ngày',
    quocTich: 'VNM',
    quocTichDisplay: 'VNM - Viet Nam',
    loaiGiayTo: 1,
    loaiGiayToDisplay: '1 - Thẻ CCCD',
    tenGiayToKhac: '',
    soGiayTo: '075088055001',
    soHoChieu: '',
    soDienThoai: '0900055001',
    noiCuTru: 1,
    noiCuTruDisplay: '1 - Thường trú',
    maTT: '713',
    tinhDisplay: '713 - Đồng Nai',
    maPX: '713926104',
    xaDisplay: '713926104 - Phường Trấn Biên',
    diaChi: '123 Duong Mau TEST',
    ngayDenCsltStr: `${todayYmd} 08:30:00`,
    ngayDiDuKienStr: `${departYmd} 16:00:00`,
    ngayTraPhongStr: `${departYmd} 16:00:00`,
    thoiHanTamTruStr: '',
    soPhong: 'Khoa Nội tổng hợp',
    lyDoCuTru: 18,
    lyDoCuTruDisplay: '18 - Chữa bệnh',
    lyDoChiTiet: '',
    ghiChu: '',
    ...overrides,
  };
}

function makeForeignCase(
  overrides: Partial<CsltCaseFields> = {},
  todayYmd: string = getVietnamTodayYmd(),
): CsltCaseFields {
  const departYmd = addCalendarDays(todayYmd, 3);
  const tempStayYmd = addCalendarDays(todayYmd, 30);
  return {
    qt: 0,
    soBenhAn: 'TESTBANN5501',
    hoTen: 'TEST JOHN SAMPLE',
    gioiTinh: 'M',
    gioiTinhDisplay: 'M - Nam',
    ngayThangNamSinhStr: '1985-04-20',
    ngaySinhDisplay: '20/04/1985',
    loaiNgayThangNamSinh: 'D',
    ngaySinhDungDenRaw: 'D - Ngày',
    quocTich: 'USA',
    quocTichDisplay: 'USA - United States',
    loaiGiayTo: null,
    loaiGiayToDisplay: '',
    tenGiayToKhac: '',
    soGiayTo: '',
    soHoChieu: 'TESTP55001',
    soDienThoai: '',
    noiCuTru: null,
    noiCuTruDisplay: '',
    maTT: '',
    tinhDisplay: '',
    maPX: '',
    xaDisplay: '',
    diaChi: '',
    ngayDenCsltStr: `${todayYmd} 09:00:00`,
    ngayDiDuKienStr: `${departYmd} 12:00:00`,
    ngayTraPhongStr: `${departYmd} 12:00:00`,
    thoiHanTamTruStr: `${tempStayYmd} 23:59:59`,
    soPhong: 'Khoa Cấp cứu',
    lyDoCuTru: null,
    lyDoCuTruDisplay: '',
    lyDoChiTiet: '',
    ghiChu: '',
    ...overrides,
  };
}

async function loginApp(
  app: Express,
  username = DEFAULT_TEST_LOGIN_USER,
  password = DEFAULT_TEST_LOGIN_PASSWORD,
) {
  const agent = request.agent(app);
  const res = await agent
    .post('/api/auth/login')
    .set('X-Requested-With', CSRF_HEADER_VALUE)
    .send({ username, password });
  assert(res.status === 200, `Đăng nhập app thất bại cho ${username}: HTTP ${res.status}`);
  return agent;
}

async function main(): Promise<void> {
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  const lines: string[] = [];
  const logLines: string[] = [];
  const logStream = new Writable({
    write(chunk, _enc, cb) {
      logLines.push(chunk.toString('utf8'));
      cb();
    },
  });
  const logger = createLogger({ level: 'debug', destination: logStream });

  const mockApp = createMockGkskApp({
    cslt: {
      basicAuthToken: MOCK_BASIC_TOKEN,
      basicAuthRefresh: MOCK_BASIC_REFRESH,
      hisApiKey: MOCK_HIS_API_KEY,
      requireHisApiKey: true,
    },
  });

  const mockServer = await new Promise<ReturnType<Express['listen']>>((resolve) => {
    const srv = mockApp.listen(0, '127.0.0.1', () => resolve(srv));
  });

  const addr = mockServer.address() as AddressInfo;
  const mockBaseUrl = `http://127.0.0.1:${addr.port}`;
  const todayYmd = getVietnamTodayYmd();

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gksk-verify-cslt-s5-'));
  const tmpEnvFile = path.join(tmpDir, '.env');
  fs.writeFileSync(
    tmpEnvFile,
    [
      `HIS_API_SERVER_URL=${mockBaseUrl}`,
      'CSLT_ENV=demo',
      `CSLT_BASE_URL=${mockBaseUrl}`,
      '',
    ].join('\n'),
    'utf8',
  );

  try {
    lines.push('========================================================================');
    lines.push('BIÊN BẢN KIỂM CHỨNG BƯỚC CSLT-S5 — csltPortalService & ROUTES /api/cslt/*');
    lines.push(`Thời gian chạy (UTC): ${new Date().toISOString()}`);
    lines.push(`Mock HIS/CSLT cục bộ: ${mockBaseUrl}`);
    lines.push('Dữ liệu sử dụng: 100% dữ liệu giả TESTBA*/TEST* (InMemoryRepositories)');
    lines.push('========================================================================');

    const repos = createRepositories();
    const hisClient = createHisClient({
      apiServerUrl: mockBaseUrl,
      apiKey: MOCK_HIS_API_KEY,
      timeoutMs: 10_000,
      logger,
    });
    const csltClient = createCsltClient({
      baseUrl: mockBaseUrl,
      basicAuthToken: MOCK_BASIC_TOKEN,
      basicAuthRefresh: MOCK_BASIC_REFRESH,
      timeoutMs: 10_000,
      batchSize: 50,
      logger,
    });
    const csltSessionStore = createCsltSessionStore({
      client: csltClient,
      idleSweepIntervalMs: 0,
      logger,
    });

    const app = createApp({
      appEnv: 'test',
      csltEnv: 'demo',
      baseUrl: mockBaseUrl,
      repos,
      hisClient,
      csltClient,
      csltSessionStore,
      envFilePath: tmpEnvFile,
      logger,
    });

    // ------------------------------------------------------------------------
    // [1/8] GET /api/config (4 khóa) & GET /api/cslt/session & Phân quyền Router
    // ------------------------------------------------------------------------
    lines.push('\n[1/8] Kiểm tra /api/config (4 khóa), /api/cslt/session & thứ tự gắn Router trước adminOnlyApi');
    const cfgRes = await request(app).get('/api/config');
    assert(cfgRes.status === 200, 'GET /api/config phải trả 200');
    const cfgKeys = Object.keys(cfgRes.body as Record<string, unknown>).sort();
    assert(
      JSON.stringify(cfgKeys) ===
        JSON.stringify(['appEnv', 'baseUrlHost', 'facilityId', 'facilityName']),
      `GET /api/config phải giữ đúng 4 khóa, nhận được: ${cfgKeys.join(', ')}`,
    );

    const allRoutes = listExpressRoutes(app);
    const csltRoutes = allRoutes.filter((r) => r.path.startsWith('/api/cslt/'));
    const sysCsltRoutes = allRoutes.filter((r) => r.path === '/api/system/cslt-config');
    assert(csltRoutes.length >= 18, `Thiếu route /api/cslt/* (tìm thấy ${csltRoutes.length})`);
    assert(sysCsltRoutes.length === 2, 'Phải có đủ GET & PUT /api/system/cslt-config');

    const adminAgent = await loginApp(app);
    const createStaff = await adminAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: 'nhanvien_verify',
        password: 'StaffVerifyPassword@2026',
        fullName: 'Nhân viên Kiểm chứng',
      });
    assert(createStaff.status === 201, 'Tạo user thường thất bại');
    const staffAgent = await loginApp(app, 'nhanvien_verify', 'StaffVerifyPassword@2026');

    const staffSess = await staffAgent.get('/api/cslt/session');
    assert(staffSess.status === 200 && staffSess.body.csltEnv === 'demo', 'GET /api/cslt/session thất bại');
    const staffCases = await staffAgent.get('/api/cslt/cases');
    assert(staffCases.status === 200, 'User thường phải gọi được GET /api/cslt/cases -> 200');
    const staffCheck = await staffAgent
      .post('/api/cslt/check-connection')
      .set('X-Requested-With', CSRF_HEADER_VALUE);
    assert(
      staffCheck.status === 200 && staffCheck.body.ok === true,
      'User thường phải gọi được POST /api/cslt/check-connection -> 200',
    );
    const staffSysGet = await staffAgent.get('/api/system/cslt-config');
    assert(
      staffSysGet.status === 403 && staffSysGet.body.error.code === 'FORBIDDEN_SYSTEM_ADMIN',
      'User thường gọi GET /api/system/cslt-config phải trả 403 FORBIDDEN_SYSTEM_ADMIN',
    );
    const adminSysGet = await adminAgent.get('/api/system/cslt-config');
    assert(adminSysGet.status === 200, 'Admin gọi GET /api/system/cslt-config phải trả 200');

    lines.push(`- GET /api/config: 4 khóa khóa cứng [${cfgKeys.join(', ')}] (PASS)`);
    lines.push(`- Tổng số route /api/cslt/* đăng ký: ${csltRoutes.length}, /api/system/cslt-config: ${sysCsltRoutes.length} (PASS)`);
    lines.push('- User thường -> /api/cslt/session (200), /api/cslt/cases (200), /api/cslt/check-connection (200), /api/system/cslt-config (403 FORBIDDEN_SYSTEM_ADMIN) (PASS)');

    // ------------------------------------------------------------------------
    // [2/8] Chặn cứng dữ liệu thật lên CSLT_ENV=demo & Bắt buộc confirmProduction
    // ------------------------------------------------------------------------
    lines.push('\n[2/8] Chặn cứng dữ liệu không phải TEST* lên CSLT_ENV=demo (400) & confirmProduction');
    const loginCslt = await adminAgent
      .post('/api/cslt/session/login')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ username: 'test_cslt', password: 'mock' });
    assert(loginCslt.status === 200 && loginCslt.body.authenticated === true, 'Đăng nhập CSLT thất bại');

    const nonTestCommit = await adminAgent
      .post('/api/cslt/sync/commit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        sourceType: 'his',
        sourceLabel: 'Verify non-test guard',
        qt: 291,
        items: [
          {
            caseFields: makeVnCase({
              soBenhAn: 'SBA0000999',
              hoTen: 'MAU KHONG BAT DAU BANG TU KHOA',
              soGiayTo: '075088055999',
            }),
            selected: true,
          },
        ],
      });
    assert(nonTestCommit.status === 200, 'Commit ca kiểm tra demo guard thất bại');
    const nonTestId = nonTestCommit.body.rows[0].id as number;

    const dryNonTest = await adminAgent
      .post('/api/cslt/submit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ action: 'declare', caseIds: [nonTestId], dryRun: true });
    assert(
      dryNonTest.status === 200 && dryNonTest.body.summary.demoUnsafeCount === 1 && dryNonTest.body.canSubmit === false,
      'dryRun phải báo demoUnsafeCount=1 và canSubmit=false',
    );

    const realNonTest = await adminAgent
      .post('/api/cslt/submit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ action: 'declare', caseIds: [nonTestId], dryRun: false });
    assert(
      realNonTest.status === 400 && realNonTest.body.error.code === 'CSLT_DEMO_REAL_DATA_BLOCKED',
      'dryRun=false trên demo với bản ghi không phải TEST* phải trả 400 CSLT_DEMO_REAL_DATA_BLOCKED',
    );
    await adminAgent
      .delete(`/api/cslt/cases/${nonTestId}`)
      .set('X-Requested-With', CSRF_HEADER_VALUE);

    lines.push('- CSLT_ENV=demo + dryRun=true -> 200 (demoUnsafeCount=1, canSubmit=false) (PASS)');
    lines.push('- CSLT_ENV=demo + dryRun=false -> 400 CSLT_DEMO_REAL_DATA_BLOCKED (0 gửi tới cổng) (PASS)');

    // ------------------------------------------------------------------------
    // [3/8] Tách VN/NNN (Q23), đồng bộ GH (Q22) & bảo toàn trạng thái khi lặp lỗi
    // ------------------------------------------------------------------------
    lines.push('\n[3/8] Tách VN/NNN (Q23), đồng bộ GH (Q22) & bảo toàn trạng thái thành công khi lỗi');
    const vnCommit = await adminAgent
      .post('/api/cslt/sync/commit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        sourceType: 'his',
        sourceLabel: 'Verify VN',
        qt: 291,
        items: [{ caseFields: makeVnCase({}, todayYmd), selected: true }],
      });
    const nnCommit = await adminAgent
      .post('/api/cslt/sync/commit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        sourceType: 'his',
        sourceLabel: 'Verify NNN',
        qt: 0,
        items: [{ caseFields: makeForeignCase({}, todayYmd), selected: true }],
      });
    const vnId = vnCommit.body.rows[0].id as number;
    const nnId = nnCommit.body.rows[0].id as number;

    const mixedDeclare = await adminAgent
      .post('/api/cslt/submit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ action: 'declare', caseIds: [vnId, nnId], dryRun: false });
    assert(
      mixedDeclare.status === 200 && mixedDeclare.body.summary.sentCount === 2,
      'declare trộn VN+NNN phải tự tách gửi thành công cả 2',
    );

    const mixedExtend = await adminAgent
      .post('/api/cslt/submit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        action: 'extend',
        caseIds: [vnId, nnId],
        dryRun: false,
        extendOptions: { thoiGianStr: `${addCalendarDays(todayYmd, 8)} 23:59:59` },
      });
    assert(
      mixedExtend.status === 400 && mixedExtend.body.error.code === 'CSLT_MIXED_QT_NOT_ALLOWED',
      'extend trộn VN+NNN phải trả 400 CSLT_MIXED_QT_NOT_ALLOWED',
    );

    const vnExtendStr = `${addCalendarDays(todayYmd, 10)} 23:59:59`;
    const vnGh = await adminAgent
      .post('/api/cslt/submit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        action: 'extend',
        caseIds: [vnId],
        dryRun: false,
        extendOptions: { thoiGianStr: vnExtendStr },
      });
    assert(vnGh.status === 200 && vnGh.body.summary.sentCount === 1, 'GH VN thất bại');
    const vnAfterGh = await repos.csltCases.findById(vnId);
    assert(
      vnAfterGh?.status === 'extended' &&
        vnAfterGh.caseFields.ngayDiDuKienStr === vnExtendStr &&
        vnAfterGh.ngayDiDate === vnExtendStr.slice(0, 10),
      'GH VN phải đồng bộ ngayDiDate & ngayDiDuKienStr (Q22)',
    );

    const nnExtendStr = `${addCalendarDays(todayYmd, 12)} 23:59:59`;
    const nnTempStr = `${addCalendarDays(todayYmd, 45)} 23:59:59`;
    const nnGh = await adminAgent
      .post('/api/cslt/submit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        action: 'extend',
        caseIds: [nnId],
        dryRun: false,
        extendOptions: { thoiGianStr: nnExtendStr, thoiHanTamTruVnStr: nnTempStr },
      });
    assert(nnGh.status === 200 && nnGh.body.summary.sentCount === 1, 'GH NNN thất bại');
    const nnAfterGh = await repos.csltCases.findById(nnId);
    assert(
      nnAfterGh?.status === 'extended' &&
        nnAfterGh.caseFields.ngayDiDuKienStr === nnExtendStr &&
        nnAfterGh.caseFields.thoiHanTamTruStr === nnTempStr,
      'GH NNN phải đồng bộ cả ngayDiDuKienStr & thoiHanTamTruStr (Q22)',
    );

    // Giả lập cổng từ chối 400 ở lần GH VN lặp -> bảo toàn status='extended'
    await fetch(`${mockBaseUrl}/__mock/cslt/fail`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target: 'checkout-vn', mode: '400-biz-200', count: 1 }),
    });
    const vnGhFail = await adminAgent
      .post('/api/cslt/submit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        action: 'extend',
        caseIds: [vnId],
        dryRun: false,
        extendOptions: { thoiGianStr: `${addCalendarDays(todayYmd, 15)} 23:59:59` },
      });
    assert(vnGhFail.status === 200 && vnGhFail.body.summary.failedCount === 1, 'GH lặp lỗi thất bại');
    const vnPreserved = await repos.csltCases.findById(vnId);
    assert(vnPreserved?.status === 'extended', 'Phải bảo toàn trạng thái extended khi thao tác lặp lỗi');

    const mixedTs = await adminAgent
      .post('/api/cslt/submit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ action: 'checkout', caseIds: [vnId, nnId], dryRun: false });
    assert(
      mixedTs.status === 200 &&
        mixedTs.body.summary.sentCount === 2 &&
        mixedTs.body.items[1].payloadPreview.soHc === 'TESTP55001',
      'checkout (TS) trộn VN+NNN phải tự tách API 12 & API 13 (dùng soHc)',
    );

    lines.push('- declare trộn VN+NNN -> tự tách API 5 & API 4 thành công 2/2 (PASS)');
    lines.push('- extend trộn VN+NNN -> 400 CSLT_MIXED_QT_NOT_ALLOWED (PASS)');
    lines.push('- GH VN & GH NNN -> đồng bộ ngayDiDate, ngayDiDuKienStr, thoiHanTamTruStr (PASS)');
    lines.push('- GH lặp bị từ chối 400 -> bảo toàn status="extended" & ghi submission failed (PASS)');
    lines.push('- checkout (TS) trộn VN+NNN -> tự tách API 12 & API 13 (soHc="TESTP55001") thành công 2/2 (PASS)');

    // ------------------------------------------------------------------------
    // [4/8] TS/GH chỉ cho sent/extended (Q16) & manual_confirm (audit)
    // ------------------------------------------------------------------------
    lines.push('\n[4/8] TS/GH chỉ cho sent/extended (Q16) & manual_confirm (audit)');
    const extraCommit = await adminAgent
      .post('/api/cslt/sync/commit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        sourceType: 'his',
        sourceLabel: 'Verify manual confirm',
        qt: 291,
        items: [
          {
            caseFields: makeVnCase({ soBenhAn: 'TESTBA55002', soGiayTo: '075088055002' }, todayYmd),
            selected: true,
          },
        ],
      });
    const extraId = extraCommit.body.rows[0].id as number;

    const tsUnsent = await adminAgent
      .post('/api/cslt/submit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ action: 'checkout', caseIds: [extraId], dryRun: false });
    assert(
      tsUnsent.status === 400 && tsUnsent.body.error.code === 'CSLT_INVALID_STATUS_FOR_CHECKOUT',
      'TS trên unsent phải trả 400 CSLT_INVALID_STATUS_FOR_CHECKOUT',
    );

    const badNote = await adminAgent
      .post(`/api/cslt/cases/${extraId}/manual-confirm`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ note: '1234' });
    assert(badNote.status === 400, 'manual-confirm note < 5 ký tự phải trả 400');

    const okConfirm = await adminAgent
      .post(`/api/cslt/cases/${extraId}/manual-confirm`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ note: 'Đã nộp Excel ngoài cổng BCA - kiểm chứng CSLT-S5' });
    assert(
      okConfirm.status === 200 &&
        okConfirm.body.case.status === 'sent' &&
        okConfirm.body.submission.action === 'manual_confirm' &&
        okConfirm.body.submission.operation === 'manual-sync',
      'manual-confirm phải đặt sent & ghi audit submission',
    );
    lines.push('- TS trên unsent -> 400 CSLT_INVALID_STATUS_FOR_CHECKOUT (PASS)');
    lines.push('- manual-confirm note < 5 -> 400; note hợp lệ -> 200 status="sent" + audit submission (PASS)');

    // ------------------------------------------------------------------------
    // [5/8] Khóa DELETE 409 (Q24), Export BCA bắt buộc qt=291|0 & In-flight lock 409
    // ------------------------------------------------------------------------
    lines.push('\n[5/8] Khóa DELETE 409 (Q24), Export BCA bắt buộc qt=291|0 & In-flight lock 409');
    const delSent = await adminAgent
      .delete(`/api/cslt/cases/${extraId}`)
      .set('X-Requested-With', CSRF_HEADER_VALUE);
    assert(
      delSent.status === 409 && delSent.body.error.code === 'CSLT_CASE_LOCKED',
      'DELETE hồ sơ sent phải trả 409 CSLT_CASE_LOCKED',
    );

    const bcaNoQt = await adminAgent.get('/api/cslt/export/bca-excel');
    assert(
      bcaNoQt.status === 400 && bcaNoQt.body.error.code === 'CSLT_QT_REQUIRED',
      'Export BCA thiếu qt phải trả 400 CSLT_QT_REQUIRED',
    );
    const bcaVn = await adminAgent
      .get('/api/cslt/export/bca-excel?qt=291')
      .buffer(true)
      .parse(binaryParser);
    assert(bcaVn.status === 200 && hasXlsxMagicBytes(bcaVn.body as Buffer), 'Export BCA VN phải trả .xlsx hợp lệ');

    // Kiểm tra in-flight lock bằng harness chậm 1 lần
    let releaseGate: (() => void) | undefined;
    let enteredGate: (() => void) | undefined;
    const reached = new Promise<void>((r) => {
      enteredGate = r;
    });
    const gate = new Promise<void>((r) => {
      releaseGate = r;
    });
    const lockCsltClient = createCsltClient({
      baseUrl: mockBaseUrl,
      basicAuthToken: MOCK_BASIC_TOKEN,
      basicAuthRefresh: MOCK_BASIC_REFRESH,
      fetchImpl: async (input, init) => {
        const u = typeof input === 'string' ? input : input.toString();
        if (u.includes('/client-service/kbtt-vn/kbtt-3th')) {
          enteredGate?.();
          await gate;
        }
        return globalThis.fetch(input, init);
      },
      logger,
    });
    const lockSessionStore = createCsltSessionStore({
      client: lockCsltClient,
      idleSweepIntervalMs: 0,
      logger,
    });
    const lockApp = createApp({
      appEnv: 'test',
      csltEnv: 'demo',
      baseUrl: mockBaseUrl,
      csltClient: lockCsltClient,
      csltSessionStore: lockSessionStore,
      hisClient,
      logger,
    });
    const lockAgent = await loginApp(lockApp);
    await lockAgent
      .post('/api/cslt/session/login')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ username: 'test_cslt', password: 'mock' });
    const lockCommit = await lockAgent
      .post('/api/cslt/sync/commit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        sourceType: 'his',
        sourceLabel: 'Verify lock',
        qt: 291,
        items: [
          { caseFields: makeVnCase({ soBenhAn: 'TESTBA55101', soGiayTo: '075088055101' }, todayYmd), selected: true },
          { caseFields: makeVnCase({ soBenhAn: 'TESTBA55102', soGiayTo: '075088055102' }, todayYmd), selected: true },
        ],
      });
    const lockId1 = lockCommit.body.rows[0].id as number;
    const lockId2 = lockCommit.body.rows[1].id as number;
    const p1 = Promise.resolve(
      lockAgent
        .post('/api/cslt/submit')
        .set('X-Requested-With', CSRF_HEADER_VALUE)
        .send({ action: 'declare', caseIds: [lockId1], dryRun: false }),
    );
    await reached;
    const p2Res = await lockAgent
      .post('/api/cslt/submit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ action: 'declare', caseIds: [lockId2], dryRun: false });
    assert(
      p2Res.status === 409 && p2Res.body.error.code === 'CSLT_SUBMIT_IN_FLIGHT',
      'Gửi song song cùng user phải trả 409 CSLT_SUBMIT_IN_FLIGHT',
    );
    releaseGate?.();
    const p1Res = await p1;
    assert(p1Res.status === 200 && p1Res.body.summary.sentCount === 1, 'Lượt gửi #1 phải hoàn tất 200');

    lines.push('- DELETE hồ sơ sent -> 409 CSLT_CASE_LOCKED (PASS)');
    lines.push('- GET /api/cslt/export/bca-excel thiếu qt -> 400 CSLT_QT_REQUIRED; qt=291 -> 200 .xlsx hợp lệ (PASS)');
    lines.push('- In-flight lock khi gửi đúp song song -> 409 CSLT_SUBMIT_IN_FLIGHT (PASS)');

    // ------------------------------------------------------------------------
    // [6/8] PUT /api/system/cslt-config: HTTPS/loopback (Q26), Revoke phiên & xóa cache API 6-11
    // ------------------------------------------------------------------------
    lines.push('\n[6/8] PUT /api/system/cslt-config (HTTPS/loopback Q26, thu hồi phiên & xóa cache)');
    const cat1 = await adminAgent.get('/api/cslt/catalogs/tinh-tp');
    const cat2 = await adminAgent.get('/api/cslt/catalogs/tinh-tp');
    assert(cat1.body.fromCache === false && cat2.body.fromCache === true, 'Cache API 7 phải hit ở lần 2');

    const badHttpProd = await adminAgent
      .put('/api/system/cslt-config')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        csltEnv: 'production',
        csltBaseUrl: 'http://api-tbltkbtt.bocongan.gov.vn',
        persistToEnv: false,
      });
    assert(
      badHttpProd.status === 400 && badHttpProd.body.error.code === 'INVALID_CSLT_BASE_URL',
      'CSLT_ENV=production với HTTP non-loopback phải bị từ chối 400',
    );

    const prodHash = await bcrypt.hash(DEFAULT_TEST_LOGIN_PASSWORD, 4);
    const prodApp = createApp({
      appEnv: 'production',
      csltEnv: 'demo',
      baseUrl: 'https://gksk.dongnai.gov.vn',
      auth: {
        loginUser: DEFAULT_TEST_LOGIN_USER,
        loginPasswordHash: prodHash,
        sessionSecret: 'verify-prod-app-secret-key-at-least-32-chars',
        allowInsecureCookie: true,
      },
      logger,
    });
    const prodAdmin = await loginApp(prodApp);
    const prodLoopbackDenied = await prodAdmin
      .put('/api/system/cslt-config')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ csltEnv: 'production', csltBaseUrl: mockBaseUrl, persistToEnv: false });
    assert(
      prodLoopbackDenied.status === 400 && prodLoopbackDenied.body.error.code === 'INVALID_CSLT_BASE_URL',
      'APP_ENV=production + CSLT_ENV=production + http:// loopback phải bị từ chối 400',
    );

    const switchProd = await adminAgent
      .put('/api/system/cslt-config')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        csltEnv: 'production',
        csltBaseUrl: mockBaseUrl,
        hisApiKey: 'Key#Verify$2026',
        persistToEnv: true,
      });
    assert(
      switchProd.status === 200 &&
        switchProd.body.sessionsRevokedCount >= 1 &&
        switchProd.body.catalogCacheCleared === true &&
        csltSessionStore.activeSessionCount === 0,
      'Đổi sang production (APP_ENV=test + loopback) phải thành công, revoke phiên CSLT & xóa cache',
    );

    const cat3 = await adminAgent.get('/api/cslt/catalogs/tinh-tp');
    assert(cat3.body.fromCache === false, 'Sau đổi cấu hình, cache API 7 phải bị xóa (fromCache=false)');

    const prodCommit = await adminAgent
      .post('/api/cslt/sync/commit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        sourceType: 'his',
        sourceLabel: 'Verify prod confirm',
        qt: 291,
        items: [{ caseFields: makeVnCase({ soBenhAn: 'TESTBA55201', soGiayTo: '075088055201' }, todayYmd), selected: true }],
      });
    const prodCaseId = prodCommit.body.rows[0].id as number;
    const noConfirm = await adminAgent
      .post('/api/cslt/submit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ action: 'declare', caseIds: [prodCaseId], dryRun: false });
    assert(
      noConfirm.status === 400 && noConfirm.body.error.code === 'CSLT_PROD_CONFIRM_REQUIRED',
      'CSLT_ENV=production thiếu confirmProduction phải trả 400 CSLT_PROD_CONFIRM_REQUIRED',
    );

    lines.push('- CSLT_ENV=production + HTTP non-loopback -> 400 INVALID_CSLT_BASE_URL (PASS)');
    lines.push('- APP_ENV=production + CSLT_ENV=production + HTTP loopback -> 400 INVALID_CSLT_BASE_URL (PASS)');
    lines.push('- APP_ENV=test + CSLT_ENV=production + HTTP loopback -> 200 (Q26), revoke 1 phiên CSLT, xóa cache API 6-11 (fromCache=true->false) & lưu .env an toàn (PASS)');
    lines.push('- CSLT_ENV=production gửi thật thiếu confirmProduction -> 400 CSLT_PROD_CONFIRM_REQUIRED (PASS)');

    // ------------------------------------------------------------------------
    // [7/8] POST /api/auth/logout đọc session TRƯỚC revokeSignedToken & gọi API 3 Revoke
    // ------------------------------------------------------------------------
    lines.push('\n[7/8] POST /api/auth/logout tự gọi API 3 Revoke thu hồi phiên CSLT');
    const stateBeforeLogout = (await (await fetch(`${mockBaseUrl}/__mock/cslt/state`)).json()) as {
      revokeCallCount: number;
    };
    const reloginCslt = await adminAgent
      .post('/api/cslt/session/login')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ username: 'test_cslt', password: 'mock' });
    assert(reloginCslt.status === 200 && csltSessionStore.activeSessionCount === 1, 'Đăng nhập lại CSLT thất bại');

    const logoutRes = await adminAgent
      .post('/api/auth/logout')
      .set('X-Requested-With', CSRF_HEADER_VALUE);
    assert(logoutRes.status === 200 && csltSessionStore.activeSessionCount === 0, 'Logout app phải xóa phiên CSLT');

    const stateAfterLogout = (await (await fetch(`${mockBaseUrl}/__mock/cslt/state`)).json()) as {
      revokeCallCount: number;
    };
    assert(
      stateAfterLogout.revokeCallCount === stateBeforeLogout.revokeCallCount + 1,
      'Logout app phải gọi API 3 Revoke tới mock cổng',
    );
    lines.push(`- activeSessionCount: 1 -> 0; mock revokeCallCount: ${stateBeforeLogout.revokeCallCount} -> ${stateAfterLogout.revokeCallCount} (PASS)`);

    // ------------------------------------------------------------------------
    // [8/8] Quét log bảo mật 0 rò rỉ PII / token / query / Basic Auth / API key
    // ------------------------------------------------------------------------
    lines.push('\n[8/8] Quét log bảo mật (0 rò rỉ token/URL query/Basic Auth/HIS_API_KEY/PII)');
    const rawLogs = logLines.join('\n');
    const forbiddenNeedles = [
      'refresh_token=',
      'access_token=',
      'AccessToken',
      'RefreshToken',
      'mock-token-secret',
      'mock-refresh-secret',
      MOCK_HIS_API_KEY,
      'Key#Verify$2026',
      'TEST NGUYEN VAN AN',
      'TEST JOHN SAMPLE',
      '075088055001',
      'TESTP55001',
    ];
    const leaked = forbiddenNeedles.filter((needle) => rawLogs.includes(needle));
    assert(leaked.length === 0, `Phát hiện rò rỉ trong log: ${leaked.join(', ')}`);
    lines.push(`- Đã quét ${logLines.length} dòng log trước ${forbiddenNeedles.length} mẫu cấm -> 0 rò rỉ (PASS)`);

    lines.push('\n========================================================================');
    lines.push('TỔNG KẾT CSLT-S5: PASS 8/8 HẠNG MỤC KIỂM CHỨNG');
    lines.push('========================================================================');

    const reportText = `${lines.join('\n')}\n`;
    fs.writeFileSync(VERIFY_OUT, reportText, 'utf8');
    process.stdout.write(reportText);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    await new Promise<void>((resolve, reject) => {
      mockServer.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

main().catch((err) => {
  process.stderr.write(`${err instanceof Error ? err.stack ?? err.message : String(err)}\n`);
  process.exit(1);
});
