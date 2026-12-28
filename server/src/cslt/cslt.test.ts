import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Writable } from 'node:stream';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  addCalendarDays,
  getVietnamTodayYmd,
  normalizeCsltGender,
  type CsltApi4ForeignDeclareItem,
  type CsltApi5VnDeclareItem,
} from '@gksk/shared';
import {
  createMockGkskApp,
  DEFAULT_MOCK_CSLT_BASIC_AUTH_REFRESH,
  DEFAULT_MOCK_CSLT_BASIC_AUTH_TOKEN,
} from '../../../tools/mock-gksk-api/dist/app.js';
import {
  buildDevMockEnv,
  DEV_MOCK_CSLT_BASIC_AUTH_REFRESH,
  DEV_MOCK_CSLT_BASIC_AUTH_TOKEN,
  DEV_MOCK_HIS_API_KEY,
} from '../../../scripts/dev-mock.mjs';
import { loadConfig } from '../config.js';
import { createLogger } from '../logger.js';
import {
  createCsltClient,
  normalizeBasicAuthHeader,
} from './csltClient.js';
import {
  buildCsltOwnerKey,
  createCsltSessionStore,
} from './csltSessionStore.js';
import { createHisClient } from './hisClient.js';

const MOCK_HIS_KEY = 'secret-his-api-key-for-test-999';
const RAW_TOKEN_NO_PREFIX = DEFAULT_MOCK_CSLT_BASIC_AUTH_TOKEN.replace(/^Basic\s+/i, '');
const RAW_REFRESH_NO_PREFIX = DEFAULT_MOCK_CSLT_BASIC_AUTH_REFRESH.replace(/^Basic\s+/i, '');

function createLogCollector() {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, cb) {
      chunks.push(chunk.toString('utf8'));
      cb();
    },
  });
  return {
    logger: createLogger({ level: 'debug', destination: stream }),
    getRaw: () => chunks.join(''),
  };
}

interface MockCsltState {
  activeSessionCount: number;
  tokenCallCount: number;
  refreshCallCount: number;
  revokeCallCount: number;
  hisCallCount: number;
  lastCatalogHitCount: number;
  lastHisHeaders: { hasApiKey: boolean; reportUser: string | null } | null;
  lastHisBody: Record<string, unknown> | null;
  lastApi4Keys: string[];
  lastApi13Keys: string[];
  requests: Array<{
    method: string;
    path: string;
    httpStatus?: number;
    apiCode?: string;
    batchSize?: number;
    note?: string;
  }>;
}

function makeVnItem(suffix: string, overrides: Partial<CsltApi5VnDeclareItem> = {}): CsltApi5VnDeclareItem {
  const today = getVietnamTodayYmd();
  const num = suffix.padStart(12, '0').slice(-12);
  return {
    hoTen: `TEST NGUYEN VAN ${suffix}`,
    gioiTinh: 'M',
    soDienThoai: '0900000111',
    ngayThangNamSinhStr: '1985-04-12',
    diaChi: '123 Duong Mau TEST',
    maTT: '713',
    maPX: '713926104',
    noiCuTru: 1,
    ngayDenCsltStr: `${today} 08:15:00`,
    ngayDiDuKienStr: `${today} 20:00:00`,
    soPhong: 'Khoa Noi tong hop',
    lyDoCuTru: 18,
    loaiGiayTo: 1,
    soGiayTo: num,
    ...overrides,
  };
}

function makeForeignItem(
  passport: string,
  overrides: Partial<CsltApi4ForeignDeclareItem> = {},
): CsltApi4ForeignDeclareItem {
  const today = getVietnamTodayYmd();
  const nextMonth = addCalendarDays(today, 30);
  return {
    hoTen: `TEST FOREIGN ${passport}`,
    quocTich: 'USA',
    soHoChieu: passport,
    gioiTinh: 'M',
    loaiNgayThangNamSinh: 'D',
    ngayThangNamSinhStr: '1988-03-12',
    ngayDenCsltStr: `${today} 09:00:00`,
    ngayDiDuKienStr: `${addCalendarDays(today, 2)} 12:00:00`,
    soPhong: 'Khoa Cap cuu',
    thoiHanTamTruStr: `${nextMonth} 23:59:59`,
    ...overrides,
  };
}

describe('CSLT-S3 — hisClient, csltSessionStore, csltClient (13 API), dev-mock.mjs & quét log', () => {
  let server: Server;
  let baseUrl = '';

  beforeAll(async () => {
    const app = createMockGkskApp({
      defaultTimeoutMs: 250,
      cslt: {
        hisApiKey: MOCK_HIS_KEY,
        requireHisApiKey: true,
      },
    });
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  beforeEach(async () => {
    await fetch(`${baseUrl}/__mock/reset`, { method: 'POST' });
  });

  it('Chuẩn hóa tiền tố "Basic " & kiểm chứng 2 khóa Basic Auth tách biệt (API 1 ≠ API 2/3)', async () => {
    expect(normalizeBasicAuthHeader(undefined)).toBeUndefined();
    expect(normalizeBasicAuthHeader('   ')).toBeUndefined();
    expect(normalizeBasicAuthHeader('QUJD')).toBe('Basic QUJD');
    expect(normalizeBasicAuthHeader('basic QUJD')).toBe('Basic QUJD');

    const logs = createLogCollector();
    // Truyền giá trị KHÔNG có tiền tố "Basic " để xác nhận tự chuẩn hóa
    const client = createCsltClient({
      baseUrl,
      basicAuthToken: RAW_TOKEN_NO_PREFIX,
      basicAuthRefresh: RAW_REFRESH_NO_PREFIX,
      timeoutMs: 2000,
      logger: logs.logger,
    });

    const t1 = await client.getToken('test_cslt', 'mock');
    expect(t1.ok).toBe(true);
    if (!t1.ok) return;
    expect(t1.data.Authorities).toContain('kbtt:create-3th');

    const t2 = await client.refreshToken(t1.data.RefreshToken);
    expect(t2.ok).toBe(true);
    if (!t2.ok) return;
    expect(t2.data.AccessToken).not.toBe(t1.data.AccessToken);

    const rev = await client.revokeToken(t2.data.AccessToken);
    expect(rev.ok).toBe(true);

    // Đảo nhầm 2 khóa Basic Auth -> cả API 1 và API 2/3 đều bị từ chối 401
    const swappedClient = createCsltClient({
      baseUrl,
      basicAuthToken: RAW_REFRESH_NO_PREFIX,
      basicAuthRefresh: RAW_TOKEN_NO_PREFIX,
      timeoutMs: 2000,
      logger: logs.logger,
    });
    const bad1 = await swappedClient.getToken('test_cslt', 'mock');
    expect(bad1.ok).toBe(false);
    if (!bad1.ok) expect(bad1.httpStatus).toBe(401);

    const bad2 = await swappedClient.refreshToken('fake-rt-999');
    expect(bad2.ok).toBe(false);
    if (!bad2.ok) expect(bad2.httpStatus).toBe(401);

    // Quét log không chứa secret hay URL query
    const rawLogs = logs.getRaw();
    expect(rawLogs).not.toContain(t1.data.RefreshToken);
    expect(rawLogs).not.toContain(t1.data.AccessToken);
    expect(rawLogs).not.toContain(t2.data.AccessToken);
    expect(rawLogs).not.toContain('refresh_token=');
    expect(rawLogs).not.toContain('access_token=');
    expect(rawLogs).not.toContain('Basic ');
    expect(rawLogs).not.toContain(RAW_TOKEN_NO_PREFIX);
    expect(rawLogs).not.toContain(RAW_REFRESH_NO_PREFIX);
  });

  it('Phát hiện bẫy HTTP 200 nhưng body { code: "400" } là lỗi validation PORTAL_VALIDATION', async () => {
    const logs = createLogCollector();
    const client = createCsltClient({
      baseUrl,
      basicAuthToken: DEFAULT_MOCK_CSLT_BASIC_AUTH_TOKEN,
      basicAuthRefresh: DEFAULT_MOCK_CSLT_BASIC_AUTH_REFRESH,
      logger: logs.logger,
    });
    const login = await client.getToken('test_cslt', 'mock');
    expect(login.ok).toBe(true);
    if (!login.ok) return;

    await fetch(`${baseUrl}/__mock/cslt/fail`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        target: 'declare-vn',
        mode: '400-biz-200',
        count: 1,
        message: 'Bản khai báo 1: Lỗi nghiệp vụ trả HTTP 200',
      }),
    });

    const batchRes = await client.declareVn(
      login.data.AccessToken,
      [makeVnItem('075085000111')],
      { fallbackSingleOn400: false },
    );
    expect(batchRes.totalSent).toBe(0);
    expect(batchRes.totalFailed).toBe(1);
    expect(batchRes.outcomes[0]?.httpStatus).toBe(200);
    expect(batchRes.outcomes[0]?.apiCode).toBe('400');
    expect(batchRes.outcomes[0]?.errorCode).toBe('PORTAL_VALIDATION');
    expect(batchRes.outcomes[0]?.status).toBe('failed');
  });

  it('Cache TTL cho danh mục API 6–11, tách cache API 8 theo maTT, và clearCatalogCache()', async () => {
    let fakeNow = Date.parse('2026-12-26T00:00:00Z');
    const client = createCsltClient({
      baseUrl,
      basicAuthToken: DEFAULT_MOCK_CSLT_BASIC_AUTH_TOKEN,
      basicAuthRefresh: DEFAULT_MOCK_CSLT_BASIC_AUTH_REFRESH,
      catalogTtlMs: 60_000,
      now: () => fakeNow,
      logger: createLogCollector().logger,
    });

    // API 6, 7, 9, 10, 11 lần đầu -> miss cache; lần 2 -> hit cache
    expect((await client.getNationalities()).ok).toBe(true);
    expect((await client.getProvinces()).ok).toBe(true);
    expect((await client.getStayReasons()).ok).toBe(true);
    expect((await client.getDocumentTypes()).ok).toBe(true);
    expect((await client.getResidenceTypes()).ok).toBe(true);
    const w101a = await client.getWards('101');
    const w713a = await client.getWards('713');
    expect(w101a.ok && !w101a.fromCache).toBe(true);
    expect(w713a.ok && !w713a.fromCache).toBe(true);

    const stateAfterFirst = (await (
      await fetch(`${baseUrl}/__mock/cslt/state`)
    ).json()) as MockCsltState;
    expect(stateAfterFirst.lastCatalogHitCount).toBe(7);

    // Gọi lại trong TTL -> 100% hit cache (0 thêm HTTP request tới mock)
    const r6 = await client.getNationalities();
    const r7 = await client.getProvinces();
    const r9 = await client.getStayReasons();
    const r10 = await client.getDocumentTypes();
    const r11 = await client.getResidenceTypes();
    const w101b = await client.getWards('101');
    const w713b = await client.getWards('713');
    expect(r6.ok && r6.fromCache).toBe(true);
    expect(r7.ok && r7.fromCache).toBe(true);
    expect(r9.ok && r9.fromCache).toBe(true);
    expect(r10.ok && r10.fromCache).toBe(true);
    expect(r11.ok && r11.fromCache).toBe(true);
    expect(w101b.ok && w101b.fromCache).toBe(true);
    expect(w713b.ok && w713b.fromCache).toBe(true);
    if (w101b.ok && w713b.ok) {
      expect(w101b.data[0]?.trucThuocTinh).toBe('101');
      expect(w713b.data[0]?.trucThuocTinh).toBe('713');
    }

    // maTT mới (223) chưa cache -> phải gọi API 8
    const w223 = await client.getWards('223');
    expect(w223.ok && !w223.fromCache).toBe(true);
    const stateAfter223 = (await (
      await fetch(`${baseUrl}/__mock/cslt/state`)
    ).json()) as MockCsltState;
    expect(stateAfter223.lastCatalogHitCount).toBe(8);

    // clearCatalogCache() xóa sạch cả API 6–11 lẫn từng maTT của API 8
    client.clearCatalogCache();
    const w101c = await client.getWards('101');
    expect(w101c.ok && !w101c.fromCache).toBe(true);
    const pAfterClear = await client.getProvinces();
    expect(pAfterClear.ok && !pAfterClear.fromCache).toBe(true);

    // Hết hạn TTL cũng tự fetch lại
    fakeNow += 61_000;
    const pAfterTtl = await client.getProvinces();
    expect(pAfterTtl.ok && !pAfterTtl.fromCache).toBe(true);

    // Kiểm tra connectivity probe API 10 (bỏ qua cache)
    const conn = await client.checkPublicConnectivity();
    expect(conn.ok).toBe(true);
    expect(conn.itemCount).toBe(8);
  });

  it('Chia lô batchSize=50 & fallbackSingleOn400 tách gửi lẻ cứu các ca hợp lệ khi 1 ca lỗi 400', async () => {
    const logs = createLogCollector();
    const client = createCsltClient({
      baseUrl,
      basicAuthToken: DEFAULT_MOCK_CSLT_BASIC_AUTH_TOKEN,
      basicAuthRefresh: DEFAULT_MOCK_CSLT_BASIC_AUTH_REFRESH,
      batchSize: 50,
      logger: logs.logger,
    });
    const login = await client.getToken('test_cslt', 'mock');
    expect(login.ok).toBe(true);
    if (!login.ok) return;

    // 52 bản ghi -> tự chia 2 lô (50 + 2), trong lô đầu có 1 bản ghi sai CCCD (11 số)
    const items: CsltApi5VnDeclareItem[] = [];
    for (let i = 1; i <= 52; i += 1) {
      const id = `075085${String(i).padStart(6, '0')}`;
      items.push(
        i === 5
          ? makeVnItem(String(i), { soGiayTo: '12345678901' }) // lỗi 11 số -> HTTP 400
          : makeVnItem(String(i), {
              soGiayTo: id,
              lyDoCuTru: i === 2 ? 20 : 18,
              lyDoChiTiet: i === 2 ? 'Chăm sóc người thân TEST' : 'Sẽ bị lược bỏ',
            }),
      );
    }

    const res = await client.declareVn(login.data.AccessToken, items);
    expect(res.halted).toBe(false);
    expect(res.batchesAttempted).toBe(2);
    expect(res.totalSent).toBe(51);
    expect(res.totalFailed).toBe(1);
    expect(res.totalSkipped).toBe(0);
    expect(res.totalSingleFallbacks).toBe(50);
    expect(res.outcomes[4]?.status).toBe('failed');
    expect(res.outcomes[4]?.viaSingleFallback).toBe(true);
    expect(res.outcomes[50]?.status).toBe('sent');
    expect(res.outcomes[50]?.viaSingleFallback).toBe(false);

    // Đảm bảo log không chứa PII
    const rawLogs = logs.getRaw();
    expect(rawLogs).not.toContain('TEST NGUYEN VAN');
    expect(rawLogs).not.toContain('075085000001');
  });

  it('TUYỆT ĐỐI KHÔNG retry và KHÔNG tách lẻ khi timeout hoặc 5xx; dừng lô sau và đánh dấu skipped', async () => {
    const client = createCsltClient({
      baseUrl,
      basicAuthToken: DEFAULT_MOCK_CSLT_BASIC_AUTH_TOKEN,
      basicAuthRefresh: DEFAULT_MOCK_CSLT_BASIC_AUTH_REFRESH,
      timeoutMs: 100,
      batchSize: 2,
      logger: createLogCollector().logger,
    });
    const login = await client.getToken('test_cslt', 'mock');
    expect(login.ok).toBe(true);
    if (!login.ok) return;

    // Kịch bản 1: HTTP 500 ở lô 1
    await fetch(`${baseUrl}/__mock/cslt/fail`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target: 'declare-vn', mode: '500', count: 5 }),
    });

    const items = [
      makeVnItem('1', { soGiayTo: '075085100001' }),
      makeVnItem('2', { soGiayTo: '075085100002' }),
      makeVnItem('3', { soGiayTo: '075085100003' }),
      makeVnItem('4', { soGiayTo: '075085100004' }),
    ];

    const res500 = await client.declareVn(login.data.AccessToken, items);
    expect(res500.halted).toBe(true);
    expect(res500.haltReason).toBe('server_error');
    expect(res500.batchesAttempted).toBe(1);
    expect(res500.totalSingleFallbacks).toBe(0);
    expect(res500.totalSent).toBe(0);
    expect(res500.totalFailed).toBe(2);
    expect(res500.totalSkipped).toBe(2);
    expect(res500.outcomes.map((o) => o.status)).toEqual([
      'failed',
      'failed',
      'skipped',
      'skipped',
    ]);

    const state500 = (await (
      await fetch(`${baseUrl}/__mock/cslt/state`)
    ).json()) as MockCsltState;
    expect(
      state500.requests.filter((r) => r.path === '/client-service/kbtt-vn/kbtt-3th').length,
    ).toBe(1);

    // Kịch bản 2: Timeout ở lô 1
    await fetch(`${baseUrl}/__mock/cslt/fail`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        target: 'declare-nn',
        mode: 'timeout',
        count: 5,
        timeoutMs: 400,
      }),
    });

    const nnItems = [
      makeForeignItem('TESTP101'),
      makeForeignItem('TESTP102'),
      makeForeignItem('TESTP103'),
    ];
    const resTimeout = await client.declareForeign(login.data.AccessToken, nnItems);
    expect(resTimeout.halted).toBe(true);
    expect(resTimeout.haltReason).toBe('timeout');
    expect(resTimeout.batchesAttempted).toBe(1);
    expect(resTimeout.totalSingleFallbacks).toBe(0);
    expect(resTimeout.totalFailed).toBe(2);
    expect(resTimeout.totalSkipped).toBe(1);

    const stateTimeout = (await (
      await fetch(`${baseUrl}/__mock/cslt/state`)
    ).json()) as MockCsltState;
    expect(
      stateTimeout.requests.filter((r) => r.path === '/client-service/kbtt/kbtt-3th').length,
    ).toBe(1);
  });

  it('API 4 dùng soHoChieu, API 13 dùng soHc, API 12 & 13 thực hiện TS/GH đúng luật', async () => {
    const client = createCsltClient({
      baseUrl,
      basicAuthToken: DEFAULT_MOCK_CSLT_BASIC_AUTH_TOKEN,
      basicAuthRefresh: DEFAULT_MOCK_CSLT_BASIC_AUTH_REFRESH,
      logger: createLogCollector().logger,
    });
    const login = await client.getToken('test_cslt', 'mock');
    expect(login.ok).toBe(true);
    if (!login.ok) return;

    const today = getVietnamTodayYmd();

    // API 4: gửi kèm trường cấm giả lập -> bị client lọc bỏ sạch trước khi gửi
    const dirtyForeign = {
      ...makeForeignItem('TESTP777'),
      soBenhAn: 'TESTBA_SECRET',
      portalStatus: 'sent',
      soHc: 'WRONG_KEY',
    } as unknown as CsltApi4ForeignDeclareItem;
    const decNn = await client.declareForeign(login.data.AccessToken, [dirtyForeign]);
    expect(decNn.totalSent).toBe(1);

    // API 13: GH với soHc (đẩy kèm trường soHoChieu bẩn để kiểm chứng bị xóa)
    const dirtyApi13 = {
      loai: 'GH' as const,
      soHc: 'TESTP777',
      soHoChieu: 'SHOULD_BE_REMOVED',
      quocTich: 'USA',
      thoiGianStr: `${addCalendarDays(today, 5)} 12:00:00`,
      thoiHanTamTruVnStr: `${addCalendarDays(today, 45)} 23:59:59`,
      soBenhAn: 'TESTBA_SECRET',
    };
    const extNn = await client.changeDateForeign(login.data.AccessToken, [dirtyApi13]);
    expect(extNn.totalSent).toBe(1);

    const state = (await (
      await fetch(`${baseUrl}/__mock/cslt/state`)
    ).json()) as MockCsltState;
    expect(state.lastApi4Keys).toContain('soHoChieu');
    expect(state.lastApi4Keys).not.toContain('soHc');
    expect(state.lastApi4Keys).not.toContain('soBenhAn');
    expect(state.lastApi13Keys).toContain('soHc');
    expect(state.lastApi13Keys).not.toContain('soHoChieu');
    expect(state.lastApi13Keys).not.toContain('soBenhAn');

    // API 5 + API 12 (GH trong 30 ngày OK, > 30 ngày FAIL, TS OK)
    const vnDec = await client.declareVn(login.data.AccessToken, [
      makeVnItem('1', { soGiayTo: '075085222333' }),
    ]);
    expect(vnDec.totalSent).toBe(1);

    const vnGhOk = await client.changeDateVn(login.data.AccessToken, [
      {
        loai: 'GH',
        soGiayTo: '075085222333',
        loaiGiayTo: 1,
        thoiGianStr: `${addCalendarDays(today, 10)} 23:59:59`,
      },
    ]);
    expect(vnGhOk.totalSent).toBe(1);

    const vnGhOver30 = await client.changeDateVn(login.data.AccessToken, [
      {
        loai: 'GH',
        soGiayTo: '075085222333',
        loaiGiayTo: 1,
        thoiGianStr: `${addCalendarDays(today, 31)} 23:59:59`,
      },
    ]);
    expect(vnGhOver30.totalFailed).toBe(1);

    const vnTs = await client.changeDateVn(login.data.AccessToken, [
      {
        loai: 'TS',
        soGiayTo: '075085222333',
        loaiGiayTo: 1,
      },
    ]);
    expect(vnTs.totalSent).toBe(1);
  });

  it('csltSessionStore: Refresh Mutex (2+ request đồng thời chỉ gọi API 2 đúng 1 lần), kiểm quyền & Auto Revoke', async () => {
    let fakeNowMs = Date.now();
    const logs = createLogCollector();
    const client = createCsltClient({
      baseUrl,
      basicAuthToken: DEFAULT_MOCK_CSLT_BASIC_AUTH_TOKEN,
      basicAuthRefresh: DEFAULT_MOCK_CSLT_BASIC_AUTH_REFRESH,
      logger: logs.logger,
    });
    const store = createCsltSessionStore({
      client,
      refreshBufferSec: 60,
      idleTtlMs: 300_000,
      idleSweepIntervalMs: 0,
      now: () => fakeNowMs,
      logger: logs.logger,
    });

    try {
      const ownerA = buildCsltOwnerKey('NhanVienA');
      const ownerB = buildCsltOwnerKey('NhanVienB');
      expect(ownerA).toBe('u:nhanviena');

      // 1. Login tài khoản TTL ngắn (30s <= 60s) -> không lưu mật khẩu trong summary
      const loginShort = await store.login(ownerA, 'test_cslt_short_ttl', 'mock');
      expect(loginShort.ok).toBe(true);
      const summary = store.getSummary(ownerA);
      expect(summary?.hasCreateAuthority).toBe(true);
      expect(JSON.stringify(summary)).not.toContain('mock');
      expect(JSON.stringify(summary)).not.toContain('AccessToken');
      expect(JSON.stringify(summary)).not.toContain('RefreshToken');

      // 2. Refresh Mutex: 5 lời gọi đồng thời chỉ kích hoạt API 2 đúng 1 lần
      const concurrent = await Promise.all([
        store.getValidAccessToken(ownerA),
        store.getValidAccessToken(ownerA),
        store.getValidAccessToken(ownerA),
        store.getValidAccessToken(ownerA),
        store.getValidAccessToken(ownerA),
      ]);
      expect(concurrent.every((r) => r.ok)).toBe(true);
      const distinctTokens = new Set(
        concurrent.map((r) => (r.ok ? r.accessToken : '')),
      );
      expect(distinctTokens.size).toBe(1);

      let state = (await (
        await fetch(`${baseUrl}/__mock/cslt/state`)
      ).json()) as MockCsltState;
      expect(state.refreshCallCount).toBe(1);

      // 3. Đổi tài khoản CSLT -> tự động gọi API 3 Revoke phiên cũ
      const switchLogin = await store.login(ownerA, 'test_cslt_noperm', 'mock');
      expect(switchLogin.ok).toBe(true);
      state = (await (await fetch(`${baseUrl}/__mock/cslt/state`)).json()) as MockCsltState;
      expect(state.revokeCallCount).toBe(1);

      // 4. Thiếu quyền kbtt:create-3th -> bị chặn missing_authority (403)
      const noPermToken = await store.getValidAccessToken(ownerA);
      expect(noPermToken.ok).toBe(false);
      if (!noPermToken.ok) {
        expect(noPermToken.reason).toBe('missing_authority');
        expect(noPermToken.httpStatus).toBe(403);
      }

      // 5. Logout webapp / Ngắt kết nối -> gọi API 3 Revoke
      await store.login(ownerB, 'test_cslt_2', 'mock');
      await store.revokeByOwner(ownerA, 'app_logout');
      state = (await (await fetch(`${baseUrl}/__mock/cslt/state`)).json()) as MockCsltState;
      expect(state.revokeCallCount).toBe(2);

      // 6. Idle timeout -> tự thu hồi API 3
      fakeNowMs += 301_000;
      const idleCount = await store.revokeExpiredIdleSessions();
      expect(idleCount).toBe(1);
      expect(store.getSummary(ownerB)).toBeNull();
      state = (await (await fetch(`${baseUrl}/__mock/cslt/state`)).json()) as MockCsltState;
      expect(state.revokeCallCount).toBe(3);

      // 7. clearAllWithRevoke() khi đổi nóng cấu hình / shutdown
      await store.login(ownerA, 'test_cslt', 'mock');
      await store.login(ownerB, 'test_cslt_2', 'mock');
      const cleared = await store.clearAllWithRevoke('hot_config_change');
      expect(cleared).toBe(2);
      expect(store.activeSessionCount).toBe(0);
      state = (await (await fetch(`${baseUrl}/__mock/cslt/state`)).json()) as MockCsltState;
      expect(state.revokeCallCount).toBe(5);

      // Quét log toàn phiên xác nhận 0 rò rỉ
      const rawLogs = logs.getRaw();
      expect(rawLogs).not.toContain('refresh_token=');
      expect(rawLogs).not.toContain('access_token=');
      expect(rawLogs).not.toContain('AccessToken');
      expect(rawLogs).not.toContain('RefreshToken');
      expect(rawLogs).not.toContain('Basic ');
      expect(rawLogs).not.toContain(RAW_TOKEN_NO_PREFIX);
      expect(rawLogs).not.toContain(RAW_REFRESH_NO_PREFIX);
    } finally {
      store.dispose();
    }
  });

  it('hisClient: gọi toàn viện (khoa_id=0 tự đổi thành null gửi HIS), lọc khoa, 3 shape JSON, checkConnection & bảo toàn giới tính BHXH', async () => {
    const capturedBodies: Array<Record<string, unknown>> = [];
    const spyingFetch: typeof fetch = async (input, init) => {
      if (typeof init?.body === 'string') {
        capturedBodies.push(JSON.parse(init.body) as Record<string, unknown>);
      }
      return globalThis.fetch(input, init);
    };
    const logs = createLogCollector();
    const his = createHisClient({
      apiServerUrl: baseUrl,
      apiKey: MOCK_HIS_KEY,
      timeoutMs: 200,
      fetchImpl: spyingFetch,
      logger: logs.logger,
    });

    const today = getVietnamTodayYmd();
    const resAll0 = await his.fetchSoLuuTru({
      fromDate: '2026-12-25',
      toDate: '2026-12-26',
      khoaId: 0,
      qt: 291,
      reportUser: 'thangnh',
    });
    expect(capturedBodies[0]?.khoa_id).toBeNull();
    expect(resAll0.ok).toBe(true);
    if (resAll0.ok) {
      expect(resAll0.rows).toHaveLength(3);
      expect(normalizeCsltGender(resAll0.rows[0]?.GioiTinh).code).toBe('M');
      expect(normalizeCsltGender(resAll0.rows[1]?.GioiTinh).code).toBe('F');
      expect(normalizeCsltGender(resAll0.rows[2]?.GioiTinh).code).toBe('M');
    }

    // Shape { Data: [...] } + khoa_id = null
    await fetch(`${baseUrl}/__mock/cslt/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hisResponseShape: 'Data' }),
    });
    const resNull = await his.fetchSoLuuTru({
      fromDate: '2026-12-25',
      toDate: '2026-12-26',
      khoaId: null,
      qt: 0,
    });
    expect(resNull.ok && resNull.rows.length === 2).toBe(true);

    // Shape { data: [...] } + lọc khoa 22
    await fetch(`${baseUrl}/__mock/cslt/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hisResponseShape: 'data' }),
    });
    const resKhoa22 = await his.fetchSoLuuTru({
      fromDate: '2026-12-25',
      toDate: '2026-12-26',
      khoaId: 22,
      qt: 291,
    });
    expect(resKhoa22.ok && resKhoa22.rows.length === 1).toBe(true);

    // checkConnection ok
    const checkOk = await his.checkConnection({ reportUser: 'thangnh', todayYmd: today });
    expect(checkOk.ok).toBe(true);
    expect(checkOk.configured).toBe(true);
    expect(checkOk.reachable).toBe(true);

    // timeout
    await fetch(`${baseUrl}/__mock/his/fail`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'timeout', count: 1, timeoutMs: 400 }),
    });
    const resTo = await his.fetchSoLuuTru({
      fromDate: '2026-12-25',
      toDate: '2026-12-26',
      khoaId: 0,
      qt: 291,
    });
    expect(!resTo.ok && resTo.kind === 'timeout').toBe(true);

    // 401
    await fetch(`${baseUrl}/__mock/his/fail`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: '401', count: 1 }),
    });
    const res401 = await his.fetchSoLuuTru({
      fromDate: '2026-12-25',
      toDate: '2026-12-26',
      khoaId: 0,
      qt: 291,
    });
    expect(!res401.ok && res401.kind === 'auth').toBe(true);

    // Quét log HIS không chứa apiKey hay PII
    const rawLogs = logs.getRaw();
    expect(rawLogs).not.toContain(MOCK_HIS_KEY);
    expect(rawLogs).not.toContain('TEST NGUYEN VAN AN');
    expect(rawLogs).not.toContain('075085000111');
    expect(rawLogs).not.toContain('TESTP88123');
  });

  it('scripts/dev-mock.mjs ghi đè 100% env về mock 127.0.0.1:4010 & InMemory (Q26)', () => {
    const prodLikeBaseEnv: NodeJS.ProcessEnv = {
      APP_ENV: 'production',
      GKSK_USE_IN_MEMORY_DB: '0',
      GKSK_BASE_URL: 'https://ksktd.dongnai.gov.vn',
      HIS_API_SERVER_URL: 'http://192.168.1.140:3870',
      API_SERVER_URL: 'http://192.168.1.140:3870',
      HIS_API_KEY: 'REAL_PROD_HIS_KEY',
      CSHARP_API_KEY: 'REAL_PROD_CSHARP_KEY',
      CSLT_BASE_URL: 'https://api-tbltkbtt.bocongan.gov.vn',
      CSLT_BASIC_AUTH_TOKEN: 'Basic REAL_PROD_TOKEN_1',
      CSLT_BASIC_AUTH_REFRESH: 'Basic REAL_PROD_REFRESH_2',
      DB_HOST: '192.168.1.140',
      DB_PASSWORD: 'REAL_MSSQL_PASSWORD',
      GKSK_PRIVATE_KEY_PATH: 'C:\\secrets\\real.pem',
    };

    const demoEnv = buildDevMockEnv(prodLikeBaseEnv);
    expect(demoEnv.APP_ENV).toBe('test');
    expect(demoEnv.GKSK_USE_IN_MEMORY_DB).toBe('1');
    expect(demoEnv.GKSK_BASE_URL).toBe('http://127.0.0.1:4010');
    expect(demoEnv.HIS_API_SERVER_URL).toBe('http://127.0.0.1:4010');
    expect(demoEnv.CSLT_BASE_URL).toBe('http://127.0.0.1:4010');
    expect(demoEnv.CSLT_ENV).toBe('demo');
    expect(demoEnv.HIS_API_KEY).toBe(DEV_MOCK_HIS_API_KEY);
    expect(demoEnv.CSLT_BASIC_AUTH_TOKEN).toBe(DEV_MOCK_CSLT_BASIC_AUTH_TOKEN);
    expect(demoEnv.CSLT_BASIC_AUTH_REFRESH).toBe(DEV_MOCK_CSLT_BASIC_AUTH_REFRESH);
    expect(demoEnv.CSLT_BASIC_AUTH_TOKEN).not.toBe(demoEnv.CSLT_BASIC_AUTH_REFRESH);
    expect(demoEnv.DB_HOST).toBe('127.0.0.1');
    expect(demoEnv.DB_PASSWORD).toBe('mock_unused_password');
    expect(demoEnv.GKSK_PRIVATE_KEY_PATH).toBe('');
    const loadedDemo = loadConfig(demoEnv);
    expect(loadedDemo.appEnv).toBe('test');
    expect(loadedDemo.cslt.env).toBe('demo');

    // Cho phép ghi đè CSLT_ENV=production để chụp ảnh banner S6 (vẫn trỏ loopback mock!)
    const prodBannerEnv = buildDevMockEnv({
      ...prodLikeBaseEnv,
      CSLT_ENV: 'production',
    });
    expect(prodBannerEnv.APP_ENV).toBe('test');
    expect(prodBannerEnv.CSLT_ENV).toBe('production');
    expect(prodBannerEnv.CSLT_BASE_URL).toBe('http://127.0.0.1:4010');
    const loadedProdBanner = loadConfig(prodBannerEnv);
    expect(loadedProdBanner.cslt.env).toBe('production');
    expect(loadedProdBanner.cslt.baseUrl).toBe('http://127.0.0.1:4010');
  });
});
