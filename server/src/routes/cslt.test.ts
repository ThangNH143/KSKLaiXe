import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
import bcrypt from 'bcryptjs';
import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { addCalendarDays, getVietnamTodayYmd, type CsltCaseFields } from '@gksk/shared';
import { createMockGkskApp } from '@gksk/mock-gksk-api';
import {
  createApp,
  DEFAULT_TEST_LOGIN_PASSWORD,
  DEFAULT_TEST_LOGIN_USER,
} from '../app.js';
import { createCsltClient } from '../cslt/csltClient.js';
import { createCsltSessionStore } from '../cslt/csltSessionStore.js';
import { createHisClient } from '../cslt/hisClient.js';
import { createRepositories } from '../db/connection.js';
import { createLogger } from '../logger.js';
import { CSRF_HEADER_VALUE } from '../middleware/requireAuth.js';
import { hasXlsxMagicBytes } from '../services/importService.js';

const MOCK_BASIC_TOKEN = `Basic ${Buffer.from('MOCK_CSLT_TOKEN_CLIENT:mock-token-secret', 'utf8').toString('base64')}`;
const MOCK_BASIC_REFRESH = `Basic ${Buffer.from('MOCK_CSLT_REFRESH_CLIENT:mock-refresh-secret', 'utf8').toString('base64')}`;
const MOCK_HIS_API_KEY = 'mock-his-api-key-cslt-s5-test';

function makeVnCaseFields(
  overrides: Partial<CsltCaseFields> = {},
  todayYmd: string = getVietnamTodayYmd(),
): CsltCaseFields {
  const departYmd = addCalendarDays(todayYmd, 3);
  return {
    qt: 291,
    soBenhAn: 'TESTBA50001',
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
    soGiayTo: '075088005001',
    soHoChieu: '',
    soDienThoai: '0900005001',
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

function makeForeignCaseFields(
  overrides: Partial<CsltCaseFields> = {},
  todayYmd: string = getVietnamTodayYmd(),
): CsltCaseFields {
  const departYmd = addCalendarDays(todayYmd, 3);
  const tempStayYmd = addCalendarDays(todayYmd, 30);
  return {
    qt: 0,
    soBenhAn: 'TESTBANN5001',
    hoTen: 'TEST JOHN DOE',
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
    soHoChieu: 'TESTP85001',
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
  expect(res.status).toBe(200);
  return agent;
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

describe('CSLT-S5 — csltPortalService, Routes /api/cslt/* (trước adminOnlyApi), /api/system/cslt-config & logout revoke', () => {
  let mockServer: ReturnType<Express['listen']>;
  let mockBaseUrl = '';

  beforeAll(async () => {
    const mockApp = createMockGkskApp({
      cslt: {
        basicAuthToken: MOCK_BASIC_TOKEN,
        basicAuthRefresh: MOCK_BASIC_REFRESH,
        hisApiKey: MOCK_HIS_API_KEY,
        requireHisApiKey: true,
      },
    });
    await new Promise<void>((resolve) => {
      mockServer = mockApp.listen(0, '127.0.0.1', () => {
        const addr = mockServer.address() as AddressInfo;
        mockBaseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      mockServer.close((err) => (err ? reject(err) : resolve()));
    });
  });

  beforeEach(async () => {
    await fetch(`${mockBaseUrl}/__mock/reset`, { method: 'POST' });
  });

  function buildTestHarness(options?: {
    appEnv?: 'test' | 'production';
    csltEnv?: 'demo' | 'production';
    envFilePath?: string;
    fetchImpl?: typeof fetch;
  }) {
    const logLines: string[] = [];
    const logStream = new Writable({
      write(chunk, _enc, cb) {
        logLines.push(chunk.toString('utf8'));
        cb();
      },
    });
    const logger = createLogger({ level: 'debug', destination: logStream });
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
      ...(options?.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
      logger,
    });
    const csltSessionStore = createCsltSessionStore({
      client: csltClient,
      idleSweepIntervalMs: 0,
      logger,
    });

    const app = createApp({
      appEnv: options?.appEnv ?? 'test',
      csltEnv: options?.csltEnv ?? 'demo',
      baseUrl: mockBaseUrl,
      auth:
        options?.appEnv === 'production'
          ? {
              loginUser: DEFAULT_TEST_LOGIN_USER,
              loginPasswordHash:
                '$2a$04$invalid-placeholder-overridden-below',
              sessionSecret: 'prod-test-secret-key-at-least-32-characters',
              allowInsecureCookie: true,
            }
          : undefined,
      repos,
      hisClient,
      csltClient,
      csltSessionStore,
      ...(options?.envFilePath ? { envFilePath: options.envFilePath } : {}),
      logger,
    });

    return { app, repos, hisClient, csltClient, csltSessionStore, logLines };
  }

  it('1. GET /api/config giữ đúng 4 khóa, GET /api/cslt/session trả csltEnv; user thường gọi /api/cslt/* (200) nhưng /api/system/cslt-config trả 403', async () => {
    const { app, logLines } = buildTestHarness({ csltEnv: 'demo' });

    // GET /api/config giữ nguyên chính xác 4 khóa (không thêm csltEnv vào /api/config)
    const cfgRes = await request(app).get('/api/config');
    expect(cfgRes.status).toBe(200);
    expect(Object.keys(cfgRes.body).sort()).toEqual([
      'appEnv',
      'baseUrlHost',
      'facilityId',
      'facilityName',
    ]);

    const adminAgent = await loginApp(app);

    // Tra cứu nhóm cslt_staff từ danh sách nhóm quyền RBAC mặc định
    const rolesRes = await adminAgent.get('/api/roles');
    expect(rolesRes.status).toBe(200);
    const csltStaffRole = (
      rolesRes.body.items as Array<{ id: number; code: string }>
    ).find((r) => r.code === 'cslt_staff');
    expect(csltStaffRole).toBeDefined();

    // Tạo nhân viên Lưu trú `staff_cslt` được gán nhóm `cslt_staff`
    const createStaff = await adminAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: 'staff_cslt',
        password: 'StaffCsltPassword@2026',
        fullName: 'Nhân viên Lưu trú',
        roleIds: [csltStaffRole!.id],
      });
    expect(createStaff.status).toBe(201);

    const staffAgent = await loginApp(
      app,
      'staff_cslt',
      'StaffCsltPassword@2026',
    );

    // GET /api/cslt/session trả đủ metadata môi trường kể cả khi chưa đăng nhập CSLT
    const sessBefore = await staffAgent.get('/api/cslt/session');
    expect(sessBefore.status).toBe(200);
    expect(sessBefore.body.csltEnv).toBe('demo');
    expect(sessBefore.body.hisConfigured).toBe(true);
    expect(sessBefore.body.csltConfigured).toBe(true);
    expect(sessBefore.body.authenticated).toBe(false);
    expect(sessBefore.body.session).toBeNull();
    expect(sessBefore.body.csltBaseUrlHost).toContain('127.0.0.1:');

    // User thường gọi được toàn bộ /api/cslt/* (chứng minh gắn trước adminOnlyApi)
    const casesRes = await staffAgent.get('/api/cslt/cases');
    expect(casesRes.status).toBe(200);
    expect(casesRes.body.csltEnv).toBe('demo');

    const deptRes = await staffAgent.get('/api/cslt/catalogs/departments');
    expect(deptRes.status).toBe(200);
    expect(deptRes.body.items).toHaveLength(32);
    expect(deptRes.body.items[0].khoaId).toBe(0);

    const checkRes = await staffAgent
      .post('/api/cslt/check-connection')
      .set('X-Requested-With', CSRF_HEADER_VALUE);
    expect(checkRes.status).toBe(200);
    expect(checkRes.body.ok).toBe(true);
    expect(checkRes.body.database.ok).toBe(true);
    expect(checkRes.body.database.tables).toEqual([
      'gksk_cslt_batches',
      'gksk_cslt_cases',
      'gksk_cslt_submissions',
    ]);
    expect(checkRes.body.his.ok).toBe(true);
    expect(checkRes.body.csltPublic.ok).toBe(true);
    expect(checkRes.body.csltSession.authenticated).toBe(false);

    // Không rò rỉ khóa bí mật trong response kiểm tra kết nối
    const checkRaw = JSON.stringify(checkRes.body);
    expect(checkRaw).not.toContain(MOCK_HIS_API_KEY);
    expect(checkRaw).not.toContain('mock-token-secret');
    expect(checkRaw).not.toContain('mock-refresh-secret');

    // Nhân viên nhóm cslt_staff gọi /api/system/cslt-config -> bị chặn 403 FORBIDDEN_PERMISSION (system.config_cslt)
    const staffGetCfg = await staffAgent.get('/api/system/cslt-config');
    expect(staffGetCfg.status).toBe(403);
    expect(staffGetCfg.body.error.code).toBe('FORBIDDEN_PERMISSION');
    expect(staffGetCfg.body.error.requiredPermission).toBe('system.config_cslt');

    const staffPutCfg = await staffAgent
      .put('/api/system/cslt-config')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ csltEnv: 'production' });
    expect(staffPutCfg.status).toBe(403);
    expect(staffPutCfg.body.error.code).toBe('FORBIDDEN_PERMISSION');
    expect(staffPutCfg.body.error.requiredPermission).toBe('system.config_cslt');

    // Admin gọi GET /api/system/cslt-config -> 200 (không lộ bí mật)
    const adminGetCfg = await adminAgent.get('/api/system/cslt-config');
    expect(adminGetCfg.status).toBe(200);
    expect(adminGetCfg.body.config.csltEnv).toBe('demo');
    expect(adminGetCfg.body.config.hasHisApiKey).toBe(true);
    expect(adminGetCfg.body.config.hasBasicAuthToken).toBe(true);
    expect(adminGetCfg.body.config.hasBasicAuthRefresh).toBe(true);
    expect(JSON.stringify(adminGetCfg.body)).not.toContain(MOCK_HIS_API_KEY);
    expect(JSON.stringify(adminGetCfg.body)).not.toContain('mock-token-secret');

    const rawLogs = logLines.join('\n');
    expect(rawLogs).not.toContain(MOCK_HIS_API_KEY);
    expect(rawLogs).not.toContain('mock-token-secret');
  });

  it('2. Chặn cứng dữ liệu thật lên CSLT_ENV=demo (400 CSLT_DEMO_REAL_DATA_BLOCKED) và bắt buộc confirmProduction khi CSLT_ENV=production', async () => {
    const { app } = buildTestHarness({ csltEnv: 'demo' });
    const agent = await loginApp(app);

    // Đăng nhập CSLT
    const csltLogin = await agent
      .post('/api/cslt/session/login')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ username: 'test_cslt', password: 'mock' });
    expect(csltLogin.status).toBe(200);
    expect(csltLogin.body.authenticated).toBe(true);
    expect(csltLogin.body.session.hasCreateAuthority).toBe(true);

    // Lưu 1 HSBA mang dữ liệu thật (không bắt đầu bằng TESTBA* hoặc TEST*)
    const realFields = makeVnCaseFields({
      soBenhAn: 'BA260999',
      hoTen: 'NGUYEN VAN THAT',
      soGiayTo: '075088009999',
    });
    const commitRes = await agent
      .post('/api/cslt/sync/commit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        sourceType: 'his',
        sourceLabel: 'HIS test',
        qt: 291,
        items: [{ caseFields: realFields, selected: true }],
      });
    expect(commitRes.status).toBe(200);
    const realCaseId = commitRes.body.rows[0].id as number;

    // dryRun=true vẫn chạy được cục bộ để kiểm tra & cảnh báo demoUnsafeCount=1
    const dryRes = await agent
      .post('/api/cslt/submit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ action: 'declare', caseIds: [realCaseId], dryRun: true });
    expect(dryRes.status).toBe(200);
    expect(dryRes.body.dryRun).toBe(true);
    expect(dryRes.body.summary.demoUnsafeCount).toBe(1);
    expect(dryRes.body.canSubmit).toBe(false);

    // dryRun=false bị CHẶN CỨNG 400 CSLT_DEMO_REAL_DATA_BLOCKED và không gọi mock portal
    const realSendRes = await agent
      .post('/api/cslt/submit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ action: 'declare', caseIds: [realCaseId], dryRun: false });
    expect(realSendRes.status).toBe(400);
    expect(realSendRes.body.error.code).toBe('CSLT_DEMO_REAL_DATA_BLOCKED');

    const mockState = (await (await fetch(`${mockBaseUrl}/__mock/cslt/state`)).json()) as {
      vnRecords: unknown[];
      foreignRecords: unknown[];
    };
    expect(mockState.vnRecords).toHaveLength(0);
    expect(mockState.foreignRecords).toHaveLength(0);

    // Kiểm tra CSLT_ENV=production bắt buộc confirmProduction === true
    const prodHarness = buildTestHarness({ appEnv: 'test', csltEnv: 'production' });
    const prodAgent = await loginApp(prodHarness.app);
    await prodAgent
      .post('/api/cslt/session/login')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ username: 'test_cslt', password: 'mock' });

    const prodCommit = await prodAgent
      .post('/api/cslt/sync/commit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        sourceType: 'his',
        sourceLabel: 'HIS prod test',
        qt: 291,
        items: [{ caseFields: makeVnCaseFields(), selected: true }],
      });
    const prodCaseId = prodCommit.body.rows[0].id as number;

    const noConfirmRes = await prodAgent
      .post('/api/cslt/submit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ action: 'declare', caseIds: [prodCaseId], dryRun: false });
    expect(noConfirmRes.status).toBe(400);
    expect(noConfirmRes.body.error.code).toBe('CSLT_PROD_CONFIRM_REQUIRED');

    const withConfirmRes = await prodAgent
      .post('/api/cslt/submit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        action: 'declare',
        caseIds: [prodCaseId],
        dryRun: false,
        confirmProduction: true,
      });
    expect(withConfirmRes.status).toBe(200);
    expect(withConfirmRes.body.summary.sentCount).toBe(1);
  });

  it('3. TS/GH chỉ cho sent/extended (400 CSLT_INVALID_STATUS_FOR_CHECKOUT); manual_confirm (note >= 5 + audit) mở khóa TS/GH', async () => {
    const { app, repos } = buildTestHarness({ csltEnv: 'demo' });
    const agent = await loginApp(app);

    await agent
      .post('/api/cslt/session/login')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ username: 'test_cslt', password: 'mock' });

    // Commit 1 HSBA unsent & 1 HSBA invalid
    const vnFields = makeVnCaseFields({ soBenhAn: 'TESTBA50101', soGiayTo: '075088050101' });
    const invalidFields = makeVnCaseFields({
      soBenhAn: 'TESTBA50102',
      soGiayTo: '075088050102',
      ngayDiDuKienStr: '',
    });
    const commitRes = await agent
      .post('/api/cslt/sync/commit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        sourceType: 'his',
        sourceLabel: 'HIS test',
        qt: 291,
        items: [
          { caseFields: vnFields, selected: true },
          { caseFields: invalidFields, selected: true },
        ],
      });
    const unsentId = commitRes.body.rows[0].id as number;
    const invalidId = commitRes.body.rows[1].id as number;

    // Bấm TS trên unsent -> 400 CSLT_INVALID_STATUS_FOR_CHECKOUT
    const tsUnsent = await agent
      .post('/api/cslt/submit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ action: 'checkout', caseIds: [unsentId], dryRun: false });
    expect(tsUnsent.status).toBe(400);
    expect(tsUnsent.body.error.code).toBe('CSLT_INVALID_STATUS_FOR_CHECKOUT');

    // Bấm GH trên invalid -> 400 CSLT_INVALID_STATUS_FOR_CHECKOUT
    const ghInvalid = await agent
      .post('/api/cslt/submit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        action: 'extend',
        caseIds: [invalidId],
        dryRun: false,
        extendOptions: {
          thoiGianStr: `${addCalendarDays(getVietnamTodayYmd(), 6)} 23:59:59`,
        },
      });
    expect(ghInvalid.status).toBe(400);
    expect(ghInvalid.body.error.code).toBe('CSLT_INVALID_STATUS_FOR_CHECKOUT');

    // Chuyển thử sang failed -> vẫn bị chặn 400 CSLT_INVALID_STATUS_FOR_CHECKOUT
    await repos.csltCases.updateById(unsentId, { status: 'failed' });
    const tsFailed = await agent
      .post('/api/cslt/submit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ action: 'checkout', caseIds: [unsentId], dryRun: false });
    expect(tsFailed.status).toBe(400);
    expect(tsFailed.body.error.code).toBe('CSLT_INVALID_STATUS_FOR_CHECKOUT');

    // manual-confirm note < 5 ký tự -> 400
    const shortNoteRes = await agent
      .post(`/api/cslt/cases/${unsentId}/manual-confirm`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ note: 'abc' });
    expect(shortNoteRes.status).toBe(400);
    expect(shortNoteRes.body.error.code).toBe('CSLT_MANUAL_CONFIRM_NOTE_TOO_SHORT');

    // manual-confirm hợp lệ -> 200, status='sent', lastAction='manual_confirm', có bản ghi audit trong gksk_cslt_submissions
    const confirmRes = await agent
      .post(`/api/cslt/cases/${unsentId}/manual-confirm`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ note: 'Đã nộp qua file Excel mẫu BCA ngoài cổng lúc 09:00' });
    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.case.status).toBe('sent');
    expect(confirmRes.body.case.lastAction).toBe('manual_confirm');
    expect(confirmRes.body.submission.action).toBe('manual_confirm');
    expect(confirmRes.body.submission.operation).toBe('manual-sync');
    expect(confirmRes.body.submission.actorUsername).toBe(DEFAULT_TEST_LOGIN_USER);

    // Gọi lại manual-confirm trên hồ sơ đã sent -> 409 CSLT_CASE_LOCKED
    const confirmAgain = await agent
      .post(`/api/cslt/cases/${unsentId}/manual-confirm`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ note: 'Xác nhận lần 2 phải bị khóa' });
    expect(confirmAgain.status).toBe(409);
    expect(confirmAgain.body.error.code).toBe('CSLT_CASE_LOCKED');

    // Seed hồ sơ vào mock cổng (giả lập đã có trên cổng BCA từ Excel) -> bấm TS thành công!
    const seedRes = await fetch(`${mockBaseUrl}/__mock/cslt/seed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        qt: 291,
        docNumber: vnFields.soGiayTo,
        loaiGiayTo: 1,
        ngayDenCsltStr: vnFields.ngayDenCsltStr,
        ngayDiDuKienStr: vnFields.ngayDiDuKienStr,
      }),
    });
    expect(seedRes.status).toBe(200);

    const tsAfterConfirm = await agent
      .post('/api/cslt/submit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ action: 'checkout', caseIds: [unsentId], dryRun: false });
    expect(tsAfterConfirm.status).toBe(200);
    expect(tsAfterConfirm.body.summary.sentCount).toBe(1);
    expect(tsAfterConfirm.body.items[0].status).toBe('checked_out');

    // Sau khi checked_out -> gọi TS lại bị chặn 400 CSLT_INVALID_STATUS_FOR_CHECKOUT
    const tsCheckedOut = await agent
      .post('/api/cslt/submit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ action: 'checkout', caseIds: [unsentId], dryRun: false });
    expect(tsCheckedOut.status).toBe(400);
    expect(tsCheckedOut.body.error.code).toBe('CSLT_INVALID_STATUS_FOR_CHECKOUT');
  });

  it('4. Tách nhóm VN/NNN khi declare & checkout (TS), chặn trộn khi extend (400 CSLT_MIXED_QT_NOT_ALLOWED — Q23)', async () => {
    const { app, repos } = buildTestHarness({ csltEnv: 'demo' });
    const agent = await loginApp(app);

    await agent
      .post('/api/cslt/session/login')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ username: 'test_cslt', password: 'mock' });

    const vnCommit = await agent
      .post('/api/cslt/sync/commit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        sourceType: 'his',
        sourceLabel: 'HIS VN',
        qt: 291,
        items: [{ caseFields: makeVnCaseFields({ soBenhAn: 'TESTBA50201', soGiayTo: '075088050201' }), selected: true }],
      });
    const nnCommit = await agent
      .post('/api/cslt/sync/commit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        sourceType: 'his',
        sourceLabel: 'HIS NNN',
        qt: 0,
        items: [{ caseFields: makeForeignCaseFields({ soBenhAn: 'TESTBANN5201', soHoChieu: 'TESTP5201' }), selected: true }],
      });
    const vnId = vnCommit.body.rows[0].id as number;
    const nnId = nnCommit.body.rows[0].id as number;

    // Theo dõi previous_status -> sending trước HTTP
    const markSendingSpy = vi.spyOn(repos.csltCases, 'markSending');

    // 1. declare trộn VN + NNN -> tự tách gọi API 5 & API 4 thành công cả 2
    const declareRes = await agent
      .post('/api/cslt/submit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ action: 'declare', caseIds: [vnId, nnId], dryRun: false });
    expect(declareRes.status).toBe(200);
    expect(markSendingSpy).toHaveBeenCalledTimes(1);
    expect(declareRes.body.summary.sentCount).toBe(2);
    expect(declareRes.body.summary.vnCount).toBe(1);
    expect(declareRes.body.summary.foreignCount).toBe(1);
    expect(declareRes.body.items[0].status).toBe('sent');
    expect(declareRes.body.items[1].status).toBe('sent');
    // Kiểm tra payloadPreview cô lập SoBenhAn & PortalStatus
    expect(JSON.stringify(declareRes.body.items[0].payloadPreview)).not.toContain('soBenhAn');
    expect(JSON.stringify(declareRes.body.items[1].payloadPreview)).not.toContain('soBenhAn');
    expect(declareRes.body.items[1].payloadPreview.soHoChieu).toBe('TESTP5201');

    // 2. extend trộn VN + NNN -> CHẶN 400 CSLT_MIXED_QT_NOT_ALLOWED (cả dryRun lẫn gửi thật)
    const mixedExtendDry = await agent
      .post('/api/cslt/submit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        action: 'extend',
        caseIds: [vnId, nnId],
        dryRun: true,
        extendOptions: {
          thoiGianStr: `${addCalendarDays(getVietnamTodayYmd(), 8)} 23:59:59`,
        },
      });
    expect(mixedExtendDry.status).toBe(400);
    expect(mixedExtendDry.body.error.code).toBe('CSLT_MIXED_QT_NOT_ALLOWED');

    const mixedExtendReal = await agent
      .post('/api/cslt/submit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        action: 'extend',
        caseIds: [vnId, nnId],
        dryRun: false,
        extendOptions: {
          thoiGianStr: `${addCalendarDays(getVietnamTodayYmd(), 8)} 23:59:59`,
        },
      });
    expect(mixedExtendReal.status).toBe(400);
    expect(mixedExtendReal.body.error.code).toBe('CSLT_MIXED_QT_NOT_ALLOWED');

    // 3. checkout (TS) trộn VN + NNN -> tự tách gọi API 12 & API 13 (dùng soHc!)
    const checkoutRes = await agent
      .post('/api/cslt/submit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ action: 'checkout', caseIds: [vnId, nnId], dryRun: false });
    expect(checkoutRes.status).toBe(200);
    expect(checkoutRes.body.summary.sentCount).toBe(2);
    expect(checkoutRes.body.items[0].status).toBe('checked_out');
    expect(checkoutRes.body.items[1].status).toBe('checked_out');
    expect(checkoutRes.body.items[1].payloadPreview.soHc).toBe('TESTP5201');
    expect(checkoutRes.body.items[1].payloadPreview.soHoChieu).toBeUndefined();
  });

  it('5. GH thành công cập nhật đồng bộ ngayDiDuKienStr (+ thoiHanTamTruStr NNN — Q22) và bảo toàn trạng thái thành công khi thao tác lặp bị lỗi', async () => {
    const { app, repos } = buildTestHarness({ csltEnv: 'demo' });
    const agent = await loginApp(app);
    const todayYmd = getVietnamTodayYmd();

    await agent
      .post('/api/cslt/session/login')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ username: 'test_cslt', password: 'mock' });

    const vnCommit = await agent
      .post('/api/cslt/sync/commit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        sourceType: 'his',
        sourceLabel: 'HIS VN',
        qt: 291,
        items: [{ caseFields: makeVnCaseFields({ soBenhAn: 'TESTBA50301', soGiayTo: '075088050301' }, todayYmd), selected: true }],
      });
    const nnCommit = await agent
      .post('/api/cslt/sync/commit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        sourceType: 'his',
        sourceLabel: 'HIS NNN',
        qt: 0,
        items: [{ caseFields: makeForeignCaseFields({ soBenhAn: 'TESTBANN5301', soHoChieu: 'TESTP5301' }, todayYmd), selected: true }],
      });
    const vnId = vnCommit.body.rows[0].id as number;
    const nnId = nnCommit.body.rows[0].id as number;

    // Khai báo thành công cả 2
    const decl = await agent
      .post('/api/cslt/submit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ action: 'declare', caseIds: [vnId, nnId], dryRun: false });
    expect(decl.status).toBe(200);
    expect(decl.body.summary.sentCount).toBe(2);

    // Gia hạn VN lần 1 -> +10 ngày
    const vnExtendYmd = addCalendarDays(todayYmd, 10);
    const vnExtendStr = `${vnExtendYmd} 23:59:59`;
    const vnGhRes = await agent
      .post('/api/cslt/submit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        action: 'extend',
        caseIds: [vnId],
        dryRun: false,
        extendOptions: { thoiGianStr: vnExtendStr },
      });
    expect(vnGhRes.status).toBe(200);
    expect(vnGhRes.body.summary.sentCount).toBe(1);

    const updatedVn = await repos.csltCases.findById(vnId);
    expect(updatedVn?.status).toBe('extended');
    expect(updatedVn?.lastExtendedTo).toBe(vnExtendStr);
    expect(updatedVn?.ngayDiDate).toBe(vnExtendYmd);
    expect(updatedVn?.caseFields.ngayDiDuKienStr).toBe(vnExtendStr);
    const savedFirstSentAt = updatedVn?.firstSentAt;
    expect(savedFirstSentAt).not.toBeNull();

    // Lần GH tiếp theo dùng ngày <= vnExtendStr phải bị pre-validate phát hiện theo mốc MỚI
    const vnGhRepeatDry = await agent
      .post('/api/cslt/submit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        action: 'extend',
        caseIds: [vnId],
        dryRun: true,
        extendOptions: { thoiGianStr: vnExtendStr },
      });
    expect(vnGhRepeatDry.status).toBe(200);
    expect(vnGhRepeatDry.body.items[0].valid).toBe(false);
    expect(vnGhRepeatDry.body.items[0].issues[0].code).toBe(
      'CSLT_EXTEND_NOT_AFTER_CURRENT',
    );

    // Gia hạn NNN kèm thoiHanTamTruVnStr mới -> đồng bộ cả ngayDiDuKienStr lẫn thoiHanTamTruStr
    const nnExtendYmd = addCalendarDays(todayYmd, 12);
    const nnExtendStr = `${nnExtendYmd} 23:59:59`;
    const nnTempStayYmd = addCalendarDays(todayYmd, 45);
    const nnTempStayStr = `${nnTempStayYmd} 23:59:59`;
    const nnGhRes = await agent
      .post('/api/cslt/submit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        action: 'extend',
        caseIds: [nnId],
        dryRun: false,
        extendOptions: {
          thoiGianStr: nnExtendStr,
          thoiHanTamTruVnStr: nnTempStayStr,
        },
      });
    expect(nnGhRes.status).toBe(200);
    expect(nnGhRes.body.summary.sentCount).toBe(1);

    const updatedNn = await repos.csltCases.findById(nnId);
    expect(updatedNn?.status).toBe('extended');
    expect(updatedNn?.ngayDiDate).toBe(nnExtendYmd);
    expect(updatedNn?.caseFields.ngayDiDuKienStr).toBe(nnExtendStr);
    expect(updatedNn?.caseFields.thoiHanTamTruStr).toBe(nnTempStayStr);

    // Giả lập cổng từ chối 400 ở lần gia hạn VN thứ 2 -> bảo toàn status='extended' & firstSentAt, vẫn ghi submission failed
    await fetch(`${mockBaseUrl}/__mock/cslt/fail`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        target: 'checkout-vn',
        mode: '400-biz-200',
        count: 1,
        message: 'Cổng từ chối gia hạn lặp thử nghiệm',
      }),
    });

    const vnGhFail = await agent
      .post('/api/cslt/submit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        action: 'extend',
        caseIds: [vnId],
        dryRun: false,
        extendOptions: {
          thoiGianStr: `${addCalendarDays(todayYmd, 15)} 23:59:59`,
        },
      });
    expect(vnGhFail.status).toBe(200);
    expect(vnGhFail.body.summary.failedCount).toBe(1);
    expect(vnGhFail.body.items[0].status).toBe('extended');

    const preservedVn = await repos.csltCases.findById(vnId);
    expect(preservedVn?.status).toBe('extended');
    expect(preservedVn?.firstSentAt).toBe(savedFirstSentAt);

    const detailRes = await agent.get(`/api/cslt/cases/${vnId}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.submissions).toHaveLength(3);
    expect(detailRes.body.submissions[0].resultStatus).toBe('failed');
    expect(JSON.stringify(detailRes.body.payloadPreview)).not.toContain('soBenhAn');
  });

  it('6. Khóa DELETE 409 trên sending/sent/checked_out/extended (Q24), mở xóa trên unsent/invalid/failed, và Export BCA bắt buộc qt=291|0', async () => {
    const { app, repos } = buildTestHarness({ csltEnv: 'demo' });
    const agent = await loginApp(app);

    const commitRes = await agent
      .post('/api/cslt/sync/commit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        sourceType: 'his',
        sourceLabel: 'HIS lock test',
        qt: 291,
        items: [
          { caseFields: makeVnCaseFields({ soBenhAn: 'TESTBA50401', soGiayTo: '075088050401' }), selected: true },
          { caseFields: makeVnCaseFields({ soBenhAn: 'TESTBA50402', soGiayTo: '075088050402' }), selected: true },
        ],
      });
    const lockedId = commitRes.body.rows[0].id as number;
    const deletableId = commitRes.body.rows[1].id as number;

    for (const lockedStatus of ['sending', 'sent', 'checked_out', 'extended'] as const) {
      await repos.csltCases.updateById(lockedId, { status: lockedStatus });
      const delLocked = await agent
        .delete(`/api/cslt/cases/${lockedId}`)
        .set('X-Requested-With', CSRF_HEADER_VALUE);
      expect(delLocked.status, `DELETE phải trả 409 khi status=${lockedStatus}`).toBe(409);
      expect(delLocked.body.error.code).toBe('CSLT_CASE_LOCKED');
    }

    // Export BCA thiếu qt hoặc sai qt -> 400 CSLT_QT_REQUIRED
    const bcaMissingQt = await agent.get('/api/cslt/export/bca-excel');
    expect(bcaMissingQt.status).toBe(400);
    expect(bcaMissingQt.body.error.code).toBe('CSLT_QT_REQUIRED');

    const bcaBadQt = await agent.get('/api/cslt/export/bca-excel?qt=123');
    expect(bcaBadQt.status).toBe(400);
    expect(bcaBadQt.body.error.code).toBe('CSLT_QT_REQUIRED');

    // Export BCA hợp lệ với qt=291 & qt=0 + Export đối soát
    const bcaVnRes = await agent
      .get('/api/cslt/export/bca-excel?qt=291')
      .buffer(true)
      .parse(binaryParser);
    expect(bcaVnRes.status).toBe(200);
    expect(hasXlsxMagicBytes(bcaVnRes.body as Buffer)).toBe(true);
    expect(bcaVnRes.headers['content-disposition']).toContain('tblt_vn_import_');

    const bcaNnRes = await agent
      .get('/api/cslt/export/bca-excel?qt=0')
      .buffer(true)
      .parse(binaryParser);
    expect(bcaNnRes.status).toBe(200);
    expect(hasXlsxMagicBytes(bcaNnRes.body as Buffer)).toBe(true);
    expect(bcaNnRes.headers['content-disposition']).toContain('tblt_nn_import_');

    const reconcileRes = await agent
      .get('/api/cslt/export/reconcile-excel?qt=291')
      .buffer(true)
      .parse(binaryParser);
    expect(reconcileRes.status).toBe(200);
    expect(hasXlsxMagicBytes(reconcileRes.body as Buffer)).toBe(true);
    expect(reconcileRes.headers['content-disposition']).toContain('CSLT_doi_soat_VN_');

    // Xóa cục bộ hồ sơ unsent -> 200
    const delOk = await agent
      .delete(`/api/cslt/cases/${deletableId}`)
      .set('X-Requested-With', CSRF_HEADER_VALUE);
    expect(delOk.status).toBe(200);
    expect(delOk.body).toEqual({ ok: true, id: deletableId });
    expect(await repos.csltCases.findById(deletableId)).toBeNull();
  });

  it('7. In-flight lock trả 409 CSLT_SUBMIT_IN_FLIGHT khi cùng 1 user bấm gửi đúp song song', async () => {
    let releaseFirstCall: (() => void) | undefined;
    let enteredDeclareCall: (() => void) | undefined;
    const declareReached = new Promise<void>((resolve) => {
      enteredDeclareCall = resolve;
    });
    const firstCallGate = new Promise<void>((resolve) => {
      releaseFirstCall = resolve;
    });

    const delayedFetch: typeof fetch = async (input, init) => {
      const urlStr = typeof input === 'string' ? input : input.toString();
      if (urlStr.includes('/client-service/kbtt-vn/kbtt-3th')) {
        enteredDeclareCall?.();
        await firstCallGate;
      }
      return globalThis.fetch(input, init);
    };

    const { app } = buildTestHarness({ csltEnv: 'demo', fetchImpl: delayedFetch });
    const agent = await loginApp(app);

    await agent
      .post('/api/cslt/session/login')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ username: 'test_cslt', password: 'mock' });

    const commitRes = await agent
      .post('/api/cslt/sync/commit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        sourceType: 'his',
        sourceLabel: 'HIS lock',
        qt: 291,
        items: [
          { caseFields: makeVnCaseFields({ soBenhAn: 'TESTBA50501', soGiayTo: '075088050501' }), selected: true },
          { caseFields: makeVnCaseFields({ soBenhAn: 'TESTBA50502', soGiayTo: '075088050502' }), selected: true },
        ],
      });
    const id1 = commitRes.body.rows[0].id as number;
    const id2 = commitRes.body.rows[1].id as number;

    // Bắn đợt gửi #1 (kích hoạt ngay bằng .then(...) vì superagent chỉ gửi khi được await/then)
    const firstPromise = Promise.resolve(
      agent
        .post('/api/cslt/submit')
        .set('X-Requested-With', CSRF_HEADER_VALUE)
        .send({ action: 'declare', caseIds: [id1], dryRun: false }),
    );

    await declareReached;

    // Bắn đợt gửi #2 cùng user trong lúc #1 chưa xong -> 409 CSLT_SUBMIT_IN_FLIGHT
    const secondRes = await agent
      .post('/api/cslt/submit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ action: 'declare', caseIds: [id2], dryRun: false });
    expect(secondRes.status).toBe(409);
    expect(secondRes.body.error.code).toBe('CSLT_SUBMIT_IN_FLIGHT');

    // Mở gate cho đợt #1 hoàn tất
    if (releaseFirstCall) {
      releaseFirstCall();
    }
    const firstRes = await firstPromise;
    expect(firstRes.status).toBe(200);
    expect(firstRes.body.summary.sentCount).toBe(1);
  });

  it('8. PUT /api/system/cslt-config ép HTTPS production (cho loopback khi APP_ENV=test), ghi .env an toàn, thu hồi sạch phiên CSLT & xóa cache API 6-11', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gksk-cslt-s5-'));
    const envFilePath = path.join(tmpDir, '.env');
    fs.writeFileSync(
      envFilePath,
      [
        `HIS_API_SERVER_URL=${mockBaseUrl}`,
        'CSLT_ENV=demo',
        `CSLT_BASE_URL=${mockBaseUrl}`,
        '',
      ].join('\n'),
      'utf8',
    );

    try {
      const { app, csltSessionStore } = buildTestHarness({
        appEnv: 'test',
        csltEnv: 'demo',
        envFilePath,
      });
      const adminAgent = await loginApp(app);

      // Đăng nhập CSLT + nạp cache API 7 (tinh-tp)
      await adminAgent
        .post('/api/cslt/session/login')
        .set('X-Requested-With', CSRF_HEADER_VALUE)
        .send({ username: 'test_cslt', password: 'mock' });
      expect(csltSessionStore.activeSessionCount).toBe(1);

      const cat1 = await adminAgent.get('/api/cslt/catalogs/tinh-tp');
      expect(cat1.status).toBe(200);
      expect(cat1.body.source).toBe('live');
      expect(cat1.body.fromCache).toBe(false);

      const cat2 = await adminAgent.get('/api/cslt/catalogs/tinh-tp');
      expect(cat2.status).toBe(200);
      expect(cat2.body.fromCache).toBe(true);

      // Khi CSLT_ENV=production với HTTP non-loopback -> bị chặn 400 INVALID_CSLT_BASE_URL
      const badProdUrl = await adminAgent
        .put('/api/system/cslt-config')
        .set('X-Requested-With', CSRF_HEADER_VALUE)
        .send({
          csltEnv: 'production',
          csltBaseUrl: 'http://api-tbltkbtt.bocongan.gov.vn',
          persistToEnv: false,
        });
      expect(badProdUrl.status).toBe(400);
      expect(badProdUrl.body.error.code).toBe('INVALID_CSLT_BASE_URL');

      // Khi APP_ENV=test + CSLT_ENV=production + http://127.0.0.1 -> hợp lệ (Q26),
      // tự thu hồi phiên CSLT cũ qua API 3, xóa sạch cache danh mục, và ghi .env bọc ngoặc kép an toàn
      const switchRes = await adminAgent
        .put('/api/system/cslt-config')
        .set('X-Requested-With', CSRF_HEADER_VALUE)
        .send({
          csltEnv: 'production',
          csltBaseUrl: mockBaseUrl,
          hisApiKey: 'Key#With$SpecialChars',
          persistToEnv: true,
        });
      expect(switchRes.status).toBe(200);
      expect(switchRes.body.ok).toBe(true);
      expect(switchRes.body.envPersisted).toBe(true);
      expect(switchRes.body.sessionsRevokedCount).toBe(1);
      expect(switchRes.body.catalogCacheCleared).toBe(true);
      expect(switchRes.body.config.csltEnv).toBe('production');
      expect(csltSessionStore.activeSessionCount).toBe(0);

      // GET /api/cslt/session phản ánh ngay csltEnv='production' và authenticated=false
      const sessAfter = await adminAgent.get('/api/cslt/session');
      expect(sessAfter.status).toBe(200);
      expect(sessAfter.body.csltEnv).toBe('production');
      expect(sessAfter.body.authenticated).toBe(false);

      // Cache API 7 đã bị xóa -> gọi lại trả fromCache=false
      const cat3 = await adminAgent.get('/api/cslt/catalogs/tinh-tp');
      expect(cat3.status).toBe(200);
      expect(cat3.body.fromCache).toBe(false);

      // Mock nhận được API 3 Revoke khi đổi cấu hình
      const mockState = (await (await fetch(`${mockBaseUrl}/__mock/cslt/state`)).json()) as {
        revokeCallCount: number;
        requests: Array<{ method: string; path: string }>;
      };
      expect(mockState.revokeCallCount).toBeGreaterThanOrEqual(1);
      const revokeLogs = mockState.requests.filter(
        (l) => l.path === '/authorization-service/oauth/revoke',
      );
      expect(revokeLogs.length).toBeGreaterThanOrEqual(1);

      // File .env được ghi an toàn với dấu ngoặc kép cho '#' và '$'
      const savedEnvText = fs.readFileSync(envFilePath, 'utf8');
      expect(savedEnvText).toContain('CSLT_ENV=production');
      expect(savedEnvText).toContain('HIS_API_KEY="Key#With$SpecialChars"');

      // Kiểm tra khi APP_ENV=production thì http://127.0.0.1 cũng bị từ chối khi CSLT_ENV=production
      const prodPassHash = await bcrypt.hash(DEFAULT_TEST_LOGIN_PASSWORD, 4);
      const prodApp = createApp({
        appEnv: 'production',
        csltEnv: 'demo',
        baseUrl: 'https://gksk.dongnai.gov.vn',
        auth: {
          loginUser: DEFAULT_TEST_LOGIN_USER,
          loginPasswordHash: prodPassHash,
          sessionSecret: 'prod-app-secret-key-at-least-32-chars',
          allowInsecureCookie: true,
        },
      });
      const prodAdminAgent = await loginApp(prodApp);
      const prodLoopbackRejected = await prodAdminAgent
        .put('/api/system/cslt-config')
        .set('X-Requested-With', CSRF_HEADER_VALUE)
        .send({
          csltEnv: 'production',
          csltBaseUrl: mockBaseUrl,
          persistToEnv: false,
        });
      expect(prodLoopbackRejected.status).toBe(400);
      expect(prodLoopbackRejected.body.error.code).toBe('INVALID_CSLT_BASE_URL');

      // Kiểm tra reload_env đọc lại cấu hình từ file .env
      const reloadRes = await adminAgent
        .put('/api/system/cslt-config')
        .set('X-Requested-With', CSRF_HEADER_VALUE)
        .send({ action: 'reload_env' });
      expect(reloadRes.status).toBe(200);
      expect(reloadRes.body.reloadedFromEnv).toBe(true);
      expect(reloadRes.body.config.csltEnv).toBe('production');
      expect(reloadRes.body.config.hasHisApiKey).toBe(true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('9. POST /api/auth/logout đọc session TRƯỚC khi revokeSignedToken và gọi API 3 Revoke thu hồi phiên CSLT', async () => {
    const { app, csltSessionStore, logLines } = buildTestHarness({ csltEnv: 'demo' });
    const agent = await loginApp(app);

    // Đăng nhập phiên CSLT
    const csltLogin = await agent
      .post('/api/cslt/session/login')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ username: 'test_cslt', password: 'mock' });
    expect(csltLogin.status).toBe(200);
    expect(csltSessionStore.activeSessionCount).toBe(1);

    // Đăng xuất ứng dụng -> phải tự thu hồi phiên CSLT qua API 3 Revoke
    const logoutRes = await agent
      .post('/api/auth/logout')
      .set('X-Requested-With', CSRF_HEADER_VALUE);
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.body).toEqual({ ok: true });
    expect(csltSessionStore.activeSessionCount).toBe(0);

    // Xác minh Mock đã nhận yêu cầu DELETE /authorization-service/oauth/revoke
    const mockState = (await (await fetch(`${mockBaseUrl}/__mock/cslt/state`)).json()) as {
      revokeCallCount: number;
      requests: Array<{ method: string; path: string }>;
    };
    expect(mockState.revokeCallCount).toBe(1);
    const revokeLogs = mockState.requests.filter(
      (l) => l.method === 'DELETE' && l.path === '/authorization-service/oauth/revoke',
    );
    expect(revokeLogs).toHaveLength(1);

    // Quét log bảo mật: 0 rò rỉ token / query string / Basic Auth / HIS_API_KEY
    const rawLogs = logLines.join('\n');
    for (const forbidden of [
      'refresh_token=',
      'access_token=',
      'mock-token-secret',
      'mock-refresh-secret',
      MOCK_HIS_API_KEY,
      'AccessToken',
      'RefreshToken',
    ]) {
      expect(rawLogs).not.toContain(forbidden);
    }
  });

  it('10. Luồng HTTP HIS preview -> commit -> bulk-expected-departure -> PATCH Drawer -> fallbackSingleOn400 -> dừng ngay lỗi 500 & trả previous_status cho lô chưa gửi', async () => {
    const { app, repos } = buildTestHarness({ csltEnv: 'demo' });
    const agent = await loginApp(app);
    const todayYmd = getVietnamTodayYmd();

    // 1. Kéo HIS toàn viện (khoaId = 0)
    const previewRes = await agent
      .post('/api/cslt/sync/his-preview')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        fromDate: todayYmd,
        toDate: todayYmd,
        khoaId: 0,
        qt: 291,
      });
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.summary.totalRows).toBeGreaterThanOrEqual(2);
    expect(previewRes.body.summary.newCount).toBe(previewRes.body.summary.totalRows);

    // 2. Commit HIS preview vào DB
    const commitRes = await agent
      .post('/api/cslt/sync/commit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        sourceType: 'his',
        sourceLabel: previewRes.body.sourceLabel,
        qt: 291,
        items: (previewRes.body.rows as Array<{ recordKey: string; khoaId: number | null; caseFields: CsltCaseFields }>).map((r) => ({
          recordKey: r.recordKey,
          khoaId: r.khoaId,
          caseFields: r.caseFields,
          selected: true,
        })),
      });
    expect(commitRes.status).toBe(200);
    const ids = (commitRes.body.rows as Array<{ id: number }>).map((r) => r.id);

    // 3. Đặt ngày đi dự kiến hàng loạt (add_days=3) cho các hồ sơ đang thiếu DenNgay
    const bulkRes = await agent
      .post('/api/cslt/cases/bulk-expected-departure')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ ids, mode: 'add_days', days: 3, overwriteExisting: false });
    expect(bulkRes.status).toBe(200);
    expect(bulkRes.body.updatedCount).toBeGreaterThanOrEqual(1);

    // 4. Sửa nhanh Drawer: cập nhật ngày đến/đi sang hôm nay (UTC+7) + ghi chú để hợp lệ đẩy cổng
    const departYmd = addCalendarDays(todayYmd, 3);
    const patchRes = await agent
      .patch(`/api/cslt/cases/${ids[0]}`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        ngayDenCsltStr: `${todayYmd} 08:15:00`,
        ngayDiDuKienStr: `${departYmd} 16:00:00`,
        ghiChu: 'Cập nhật ghi chú CSLT-S5',
      });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.case.manualEdited).toBe(true);

    const patchRes2 = await agent
      .patch(`/api/cslt/cases/${ids[1]}`)
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        ngayDenCsltStr: `${todayYmd} 09:00:00`,
        ngayDiDuKienStr: `${departYmd} 23:59:59`,
      });
    expect(patchRes2.status).toBe(200);

    // 5. GET /api/cslt/batches trả đợt vừa lưu
    const batchesRes = await agent.get('/api/cslt/batches?qt=291');
    expect(batchesRes.status).toBe(200);
    expect(batchesRes.body.items).toHaveLength(1);

    // 6. Đăng nhập CSLT bằng tài khoản thiếu quyền kbtt:create-3th -> bị chặn 403 CSLT_MISSING_AUTHORITY
    const noPermLogin = await agent
      .post('/api/cslt/session/login')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ username: 'test_cslt_noperm', password: 'mock' });
    expect(noPermLogin.status).toBe(200);
    expect(noPermLogin.body.session.hasCreateAuthority).toBe(false);

    const noPermSubmit = await agent
      .post('/api/cslt/submit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ action: 'declare', caseIds: [ids[0]], dryRun: false });
    expect(noPermSubmit.status).toBe(403);
    expect(noPermSubmit.body.error.code).toBe('CSLT_MISSING_AUTHORITY');

    // 7. Đổi sang tài khoản có quyền -> kiểm tra fallbackSingleOn400 khi 1 ca trong lô lỗi
    await agent
      .post('/api/cslt/session/login')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ username: 'test_cslt', password: 'mock' });

    const caseRows = await repos.csltCases.findByIds(ids);
    const badDoc = caseRows[1]!.soGiayTo;
    await fetch(`${mockBaseUrl}/__mock/cslt/fail`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        target: 'declare-vn',
        mode: 'bad-item-in-batch',
        count: 10,
        badMatchValue: badDoc,
        message: 'Số giấy tờ không khớp dữ liệu kiểm thử',
      }),
    });

    const fallbackRes = await agent
      .post('/api/cslt/submit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ action: 'declare', caseIds: [ids[0], ids[1]], dryRun: false });
    expect(fallbackRes.status).toBe(200);
    expect(fallbackRes.body.summary.sentCount).toBe(1);
    expect(fallbackRes.body.summary.failedCount).toBe(1);
    expect(fallbackRes.body.summary.singleFallbacks).toBe(2);
    expect(fallbackRes.body.items[0].status).toBe('sent');
    expect(fallbackRes.body.items[1].status).toBe('failed');

    // 8. Xuất file Excel đối soát rồi nạp ngược qua POST /api/cslt/sync/excel-preview
    const exportedReconcile = await agent
      .get('/api/cslt/export/reconcile-excel?qt=291')
      .buffer(true)
      .parse(binaryParser);
    expect(exportedReconcile.status).toBe(200);

    const excelPreviewRes = await agent
      .post('/api/cslt/sync/excel-preview')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .attach('file', exportedReconcile.body as Buffer, 'CSLT_doi_soat_VN.xlsx');
    expect(excelPreviewRes.status).toBe(200);
    expect(excelPreviewRes.body.sourceType).toBe('excel_reconcile');
    expect(excelPreviewRes.body.summary.totalRows).toBeGreaterThanOrEqual(2);

    // 8b. Kiểm tra dừng ngay lỗi 500 & trả previous_status cho lô chưa gửi (nhóm NNN bị bỏ qua sau khi VN dính 500)
    const vn500Commit = await agent
      .post('/api/cslt/sync/commit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        sourceType: 'his',
        sourceLabel: 'HIS 500 test VN',
        qt: 291,
        items: [{ caseFields: makeVnCaseFields({ soBenhAn: 'TESTBA50901', soGiayTo: '075088050901' }, todayYmd), selected: true }],
      });
    const nn500Commit = await agent
      .post('/api/cslt/sync/commit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        sourceType: 'his',
        sourceLabel: 'HIS 500 test NNN',
        qt: 0,
        items: [{ caseFields: makeForeignCaseFields({ soBenhAn: 'TESTBANN5901', soHoChieu: 'TESTP5901' }, todayYmd), selected: true }],
      });
    const vn500Id = vn500Commit.body.rows[0].id as number;
    const nn500Id = nn500Commit.body.rows[0].id as number;

    await fetch(`${mockBaseUrl}/__mock/cslt/fail`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target: 'declare-vn', mode: '500', count: 1 }),
    });

    const halt500Res = await agent
      .post('/api/cslt/submit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ action: 'declare', caseIds: [vn500Id, nn500Id], dryRun: false });
    expect(halt500Res.status).toBe(200);
    expect(halt500Res.body.halted).toBe(true);
    expect(halt500Res.body.haltReason).toBe('server_error');
    expect(halt500Res.body.summary.failedCount).toBe(1);
    expect(halt500Res.body.summary.skippedCount).toBe(1);
    // Hồ sơ VN bị 500 -> failed; hồ sơ NNN chưa gửi -> trả về unsent (không kẹt sending!)
    expect((await repos.csltCases.findById(vn500Id))?.status).toBe('failed');
    expect((await repos.csltCases.findById(nn500Id))?.status).toBe('unsent');

    // 9. Cắt ngắn an toàn thông báo dài > 500 ký tự từ cổng BCA để tránh lỗi MSSQL NVARCHAR(500)
    const longMsgCommit = await agent
      .post('/api/cslt/sync/commit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        sourceType: 'his',
        sourceLabel: 'HIS long message test VN',
        qt: 291,
        items: [{ caseFields: makeVnCaseFields({ soBenhAn: 'TESTBA50999', soGiayTo: '075088050999' }, todayYmd), selected: true }],
      });
    const longMsgId = longMsgCommit.body.rows[0].id as number;
    const veryLongError = 'LỖI_BCA_CHI_TIẾT_'.repeat(60);
    await fetch(`${mockBaseUrl}/__mock/cslt/fail`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        target: 'declare-vn',
        mode: '400-http',
        count: 2,
        message: veryLongError,
      }),
    });
    const longMsgRes = await agent
      .post('/api/cslt/submit')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ action: 'declare', caseIds: [longMsgId], dryRun: false });
    expect(longMsgRes.status).toBe(200);
    const savedLongCase = await repos.csltCases.findById(longMsgId);
    expect(savedLongCase?.lastMessage?.length).toBeLessThanOrEqual(500);
    const savedLongSubs = await repos.csltSubmissions.listByCaseId(longMsgId);
    expect(savedLongSubs[0]?.responseMessage?.length).toBeLessThanOrEqual(500);

    // 10. Ngắt kết nối phiên CSLT qua POST /api/cslt/session/logout
    const csltLogoutRes = await agent
      .post('/api/cslt/session/logout')
      .set('X-Requested-With', CSRF_HEADER_VALUE);
    expect(csltLogoutRes.status).toBe(200);
    expect(csltLogoutRes.body.ok).toBe(true);
    expect(csltLogoutRes.body.revoked).toBe(true);
    expect(csltLogoutRes.body.authenticated).toBe(false);
  });
});
