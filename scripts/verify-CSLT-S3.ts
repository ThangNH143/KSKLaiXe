import fs from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import {
  addCalendarDays,
  getVietnamTodayYmd,
  normalizeCsltGender,
  type CsltApi4ForeignDeclareItem,
  type CsltApi5VnDeclareItem,
} from '../packages/shared/src/index.js';
import { loadConfig } from '../server/src/config.js';
import { createCsltClient } from '../server/src/cslt/csltClient.js';
import {
  buildCsltOwnerKey,
  createCsltSessionStore,
} from '../server/src/cslt/csltSessionStore.js';
import { createHisClient } from '../server/src/cslt/hisClient.js';
import { createLogger } from '../server/src/logger.js';
import {
  createMockGkskApp,
  DEFAULT_MOCK_CSLT_BASIC_AUTH_REFRESH,
  DEFAULT_MOCK_CSLT_BASIC_AUTH_TOKEN,
} from '../tools/mock-gksk-api/dist/app.js';
import {
  buildDevMockEnv,
  DEV_MOCK_CSLT_BASIC_AUTH_REFRESH,
  DEV_MOCK_CSLT_BASIC_AUTH_TOKEN,
  DEV_MOCK_HIS_API_KEY,
} from './dev-mock.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const EVIDENCE_DIR = path.join(ROOT_DIR, 'docs', 'evidence', 'CSLT-S3');
const VERIFY_OUT = path.join(EVIDENCE_DIR, 'verify-output.txt');

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) {
    throw new Error(`VERIFY CSLT-S3 FAILED: ${message}`);
  }
}

interface MockState {
  tokenCallCount: number;
  refreshCallCount: number;
  revokeCallCount: number;
  lastCatalogHitCount: number;
  lastApi4Keys: string[];
  lastApi13Keys: string[];
  requests: Array<{ path: string; httpStatus?: number }>;
}

async function main(): Promise<void> {
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  const lines: string[] = [];

  lines.push('========================================================================');
  lines.push('BIÊN BẢN KIỂM CHỨNG ĐỘC LẬP — BƯỚC CSLT-S3');
  lines.push('Mock HIS/CSLT, hisClient, csltSessionStore, csltClient (13 API) & dev-mock.mjs');
  lines.push(`Thời gian chạy: ${new Date().toISOString()}`);
  lines.push('Dữ liệu sử dụng: 100% dữ liệu giả TEST* / TESTBA* trên mock loopback');
  lines.push('========================================================================');
  lines.push('');

  const logChunks: string[] = [];
  const logStream = new Writable({
    write(chunk, _enc, cb) {
      logChunks.push(chunk.toString('utf8'));
      cb();
    },
  });
  const testLogger = createLogger({ level: 'debug', destination: logStream });

  const mockHisKey = 'verify-mock-his-key-01';
  const app = createMockGkskApp({
    defaultTimeoutMs: 250,
    cslt: {
      hisApiKey: mockHisKey,
      requireHisApiKey: true,
    },
  });
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  try {
    // -------------------------------------------------------------------------
    // [1/6] HIS Client (/api/baocaobv/soluutru)
    // -------------------------------------------------------------------------
    const hisClient = createHisClient({
      apiServerUrl: baseUrl,
      apiKey: mockHisKey,
      timeoutMs: 1000,
      logger: testLogger,
    });
    const hisVn = await hisClient.fetchSoLuuTru({
      fromDate: '2026-12-25',
      toDate: '2026-12-26',
      khoaId: 0,
      qt: 291,
      reportUser: 'test_staff',
    });
    const hisNn = await hisClient.fetchSoLuuTru({
      fromDate: '2026-12-25',
      toDate: '2026-12-26',
      khoaId: null,
      qt: 0,
      reportUser: 'test_staff',
    });
    assert(hisVn.ok && hisVn.rows.length === 3, 'HIS VN khoa_id=0 phải trả 3 dòng TESTBA*');
    assert(hisNn.ok && hisNn.rows.length === 2, 'HIS NNN khoa_id=null phải trả 2 dòng TESTBANN*');
    assert(normalizeCsltGender(hisVn.rows[0]?.GioiTinh).code === 'M', 'GioiTinh="0" phải là Nam (M)');
    assert(normalizeCsltGender(hisVn.rows[1]?.GioiTinh).code === 'F', 'GioiTinh="1" phải là Nữ (F)');
    const hisConn = await hisClient.checkConnection({ reportUser: 'test_staff' });
    assert(hisConn.ok && hisConn.reachable, 'hisClient.checkConnection() phải thành công');

    lines.push('[1/6] hisClient (POST /api/baocaobv/soluutru): PASS');
    lines.push(`  - VN khoa_id=0: ${hisVn.rows.length} dòng TESTBA* (GioiTinh 0=Nam, 1=Nữ)`);
    lines.push(`  - NNN khoa_id=null: ${hisNn.rows.length} dòng TESTBANN*`);
    lines.push(`  - checkConnection(): HTTP ${hisConn.httpStatus}, reachable=${hisConn.reachable}`);
    lines.push('');

    // -------------------------------------------------------------------------
    // [2/6] 2 khóa Basic Auth tách biệt, tự gắn "Basic " & API 1–3
    // -------------------------------------------------------------------------
    const rawTok = DEFAULT_MOCK_CSLT_BASIC_AUTH_TOKEN.replace(/^Basic\s+/i, '');
    const rawRef = DEFAULT_MOCK_CSLT_BASIC_AUTH_REFRESH.replace(/^Basic\s+/i, '');
    const client = createCsltClient({
      baseUrl,
      basicAuthToken: rawTok,
      basicAuthRefresh: rawRef,
      timeoutMs: 120,
      batchSize: 2,
      catalogTtlMs: 60_000,
      logger: testLogger,
    });

    const swapped = createCsltClient({
      baseUrl,
      basicAuthToken: rawRef,
      basicAuthRefresh: rawTok,
      logger: testLogger,
    });
    const swappedFail = await swapped.getToken('test_cslt', 'mock');
    assert(!swappedFail.ok && swappedFail.httpStatus === 401, 'Đảo khóa Basic Auth API 1 phải trả 401');

    const t1 = await client.getToken('test_cslt', 'mock');
    assert(t1.ok, 'API 1 Get Token phải thành công (tự gắn tiền tố Basic )');
    const t2 = await client.refreshToken(t1.data.RefreshToken);
    assert(t2.ok, 'API 2 Refresh Token phải thành công');
    const rev1 = await client.revokeToken(t2.data.AccessToken);
    assert(rev1.ok, 'API 3 Revoke Token phải thành công');

    lines.push('[2/6] API 1–3 & 2 khóa Basic Auth tách biệt: PASS');
    lines.push('  - Tự chuẩn hóa tiền tố "Basic ": OK');
    lines.push('  - Đảo nhầm khóa API 1 / API 2-3: HTTP 401 bị từ chối');
    lines.push('  - Chu trình Get Token -> Refresh -> Revoke: HTTP 200 (code="200")');
    lines.push('');

    // -------------------------------------------------------------------------
    // [3/6] Danh mục API 6–11 + Cache TTL + API 8 tách theo maTT + clearCatalogCache
    // -------------------------------------------------------------------------
    assert((await client.getNationalities()).ok, 'API 6 fail');
    assert((await client.getProvinces()).ok, 'API 7 fail');
    const w101 = await client.getWards('101');
    const w713 = await client.getWards('713');
    const w101Hit = await client.getWards('101');
    assert(w101.ok && !w101.fromCache, 'API 8 maTT=101 lần 1 phải miss cache');
    assert(w713.ok && !w713.fromCache, 'API 8 maTT=713 lần 1 phải miss cache');
    assert(w101Hit.ok && w101Hit.fromCache, 'API 8 maTT=101 lần 2 phải hit cache');
    assert((await client.getStayReasons()).ok, 'API 9 fail');
    assert((await client.getDocumentTypes()).ok, 'API 10 fail');
    assert((await client.getResidenceTypes()).ok, 'API 11 fail');
    client.clearCatalogCache();
    const w101AfterClear = await client.getWards('101');
    assert(w101AfterClear.ok && !w101AfterClear.fromCache, 'Sau clearCatalogCache() phải miss cache');

    lines.push('[3/6] API 6–11 danh mục công khai & cache TTL: PASS');
    lines.push('  - API 6, 7, 9, 10, 11: HTTP 200 OK');
    lines.push('  - API 8 tách cache theo maTT (101 vs 713): hit/miss chính xác');
    lines.push('  - clearCatalogCache(): xóa sạch toàn bộ cache');
    lines.push('');

    // -------------------------------------------------------------------------
    // [4/6] API 4, 5, 12, 13 + HTTP 200 code="400" + fallbackSingleOn400 + dừng timeout/5xx
    // -------------------------------------------------------------------------
    const sessionStore = createCsltSessionStore({
      client,
      refreshBufferSec: 60,
      idleSweepIntervalMs: 0,
      logger: testLogger,
    });
    const owner = buildCsltOwnerKey('verify_staff');
    const loginShort = await sessionStore.login(owner, 'test_cslt_short_ttl', 'mock');
    assert(loginShort.ok, 'Login test_cslt_short_ttl thất bại');

    const beforeState = (await (await fetch(`${baseUrl}/__mock/cslt/state`)).json()) as MockState;
    const mutexResults = await Promise.all([
      sessionStore.getValidAccessToken(owner),
      sessionStore.getValidAccessToken(owner),
      sessionStore.getValidAccessToken(owner),
      sessionStore.getValidAccessToken(owner),
    ]);
    assert(mutexResults.every((r) => r.ok), 'Mutex concurrent calls phải đều ok');
    const afterMutexState = (await (await fetch(`${baseUrl}/__mock/cslt/state`)).json()) as MockState;
    assert(
      afterMutexState.refreshCallCount - beforeState.refreshCallCount === 1,
      'Refresh Mutex phải chỉ gọi API 2 đúng 1 lần',
    );
    const activeToken = mutexResults[0]!.ok ? mutexResults[0]!.accessToken : '';
    const today = getVietnamTodayYmd();

    // Bẫy HTTP 200 kèm body code="400"
    await fetch(`${baseUrl}/__mock/cslt/fail`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target: 'declare-vn', mode: '400-biz-200', count: 1 }),
    });
    const vnItems: CsltApi5VnDeclareItem[] = [
      {
        hoTen: 'TEST AN 01',
        gioiTinh: 'M',
        ngayThangNamSinhStr: '1985-04-12',
        ngayDenCsltStr: `${today} 08:00:00`,
        ngayDiDuKienStr: `${today} 20:00:00`,
        soPhong: 'P101',
        lyDoCuTru: 18,
        loaiGiayTo: 1,
        soGiayTo: '075085000111',
      },
    ];
    const biz200 = await client.declareVn(activeToken, vnItems, { fallbackSingleOn400: false });
    assert(
      biz200.totalFailed === 1 && biz200.outcomes[0]?.httpStatus === 200 && biz200.outcomes[0]?.errorCode === 'PORTAL_VALIDATION',
      'HTTP 200 + code="400" phải bị nhận diện là PORTAL_VALIDATION',
    );

    // fallbackSingleOn400 tách gửi lẻ (1 ca lỗi 11 số, 2 ca hợp lệ)
    const mixedBatch: CsltApi5VnDeclareItem[] = [
      vnItems[0]!,
      { ...vnItems[0]!, hoTen: 'TEST BAD 02', soGiayTo: '12345678901' },
      { ...vnItems[0]!, hoTen: 'TEST OK 03', soGiayTo: '075085000333' },
    ];
    const fallbackRes = await client.declareVn(activeToken, mixedBatch);
    assert(
      fallbackRes.totalSent === 2 && fallbackRes.totalFailed === 1 && fallbackRes.totalSingleFallbacks === 2,
      'fallbackSingleOn400 phải tách gửi lẻ cứu được 2 ca hợp lệ',
    );

    // API 4 (soHoChieu) + API 13 (soHc) + API 12 (GH/TS)
    const nnItem: CsltApi4ForeignDeclareItem = {
      hoTen: 'TEST JOHN SAMPLE',
      quocTich: 'USA',
      soHoChieu: 'TESTP88123',
      gioiTinh: 'M',
      loaiNgayThangNamSinh: 'D',
      ngayThangNamSinhStr: '1988-03-12',
      ngayDenCsltStr: `${today} 09:00:00`,
      ngayDiDuKienStr: `${addCalendarDays(today, 2)} 12:00:00`,
      soPhong: 'P202',
      thoiHanTamTruStr: `${addCalendarDays(today, 30)} 23:59:59`,
    };
    const nnDec = await client.declareForeign(activeToken, [nnItem]);
    assert(nnDec.totalSent === 1, 'API 4 phải thành công');
    const nnGh = await client.changeDateForeign(activeToken, [
      {
        loai: 'GH',
        soHc: 'TESTP88123',
        quocTich: 'USA',
        thoiGianStr: `${addCalendarDays(today, 5)} 12:00:00`,
        thoiHanTamTruVnStr: `${addCalendarDays(today, 45)} 23:59:59`,
      },
    ]);
    assert(nnGh.totalSent === 1, 'API 13 (soHc) GH phải thành công');
    const vnTs = await client.changeDateVn(activeToken, [
      { loai: 'TS', soGiayTo: '075085000111', loaiGiayTo: 1 },
    ]);
    assert(vnTs.totalSent === 1, 'API 12 TS phải thành công');

    // Dừng ngay không retry khi timeout / 5xx
    await fetch(`${baseUrl}/__mock/cslt/fail`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target: 'declare-vn', mode: '500', count: 5 }),
    });
    const res500 = await client.declareVn(activeToken, mixedBatch);
    assert(
      res500.halted && res500.haltReason === 'server_error' && res500.batchesAttempted === 1 && res500.totalSkipped === 1 && res500.totalSingleFallbacks === 0,
      'Lỗi 5xx phải dừng ngay không retry/tách lẻ',
    );

    const apiState = (await (await fetch(`${baseUrl}/__mock/cslt/state`)).json()) as MockState;
    assert(apiState.lastApi4Keys.includes('soHoChieu') && !apiState.lastApi4Keys.includes('soHc'), 'API 4 phải dùng soHoChieu');
    assert(apiState.lastApi13Keys.includes('soHc') && !apiState.lastApi13Keys.includes('soHoChieu'), 'API 13 phải dùng soHc');

    await sessionStore.clearAllWithRevoke('verify_done');
    sessionStore.dispose();

    lines.push('[4/6] csltSessionStore (Refresh Mutex + Auto Revoke) & API 4, 5, 12, 13: PASS');
    lines.push('  - Refresh Mutex (4 request đồng thời): API 2 gọi đúng 1 lần');
    lines.push('  - HTTP 200 kèm body.code="400": phát hiện đúng PORTAL_VALIDATION');
    lines.push(`  - fallbackSingleOn400: sent=${fallbackRes.totalSent}, failed=${fallbackRes.totalFailed}, singleFallbacks=${fallbackRes.totalSingleFallbacks}`);
    lines.push('  - API 4 dùng soHoChieu / API 13 dùng soHc: OK');
    lines.push('  - Lỗi 500: halted=true, batchesAttempted=1, singleFallbacks=0, skipped=1 (KHÔNG retry/tách lẻ)');
    lines.push('');

    // -------------------------------------------------------------------------
    // [5/6] Cô lập scripts/dev-mock.mjs (Q26)
    // -------------------------------------------------------------------------
    const mockedEnv = buildDevMockEnv({
      APP_ENV: 'production',
      GKSK_USE_IN_MEMORY_DB: '0',
      GKSK_BASE_URL: 'https://ksktd.dongnai.gov.vn',
      HIS_API_SERVER_URL: 'http://192.168.1.140:3870',
      CSLT_BASE_URL: 'https://api-tbltkbtt.bocongan.gov.vn',
      CSLT_BASIC_AUTH_TOKEN: 'Basic REAL_1',
      CSLT_BASIC_AUTH_REFRESH: 'Basic REAL_2',
      DB_PASSWORD: 'REAL_DB_PASSWORD',
    });
    const loadedDemo = loadConfig(mockedEnv);
    assert(
      loadedDemo.appEnv === 'test' &&
        mockedEnv.GKSK_USE_IN_MEMORY_DB === '1' &&
        loadedDemo.gksk.baseUrl === 'http://127.0.0.1:4010' &&
        loadedDemo.his.apiServerUrl === 'http://127.0.0.1:4010' &&
        loadedDemo.cslt.env === 'demo' &&
        loadedDemo.cslt.baseUrl === 'http://127.0.0.1:4010' &&
        mockedEnv.CSLT_BASIC_AUTH_TOKEN === DEV_MOCK_CSLT_BASIC_AUTH_TOKEN &&
        mockedEnv.CSLT_BASIC_AUTH_REFRESH === DEV_MOCK_CSLT_BASIC_AUTH_REFRESH &&
        mockedEnv.HIS_API_KEY === DEV_MOCK_HIS_API_KEY,
      'buildDevMockEnv phải ghi đè 100% env về mock loopback & InMemory',
    );
    const prodBannerEnv = buildDevMockEnv({
      CSLT_ENV: 'production',
      CSLT_BASE_URL: 'https://api-tbltkbtt.bocongan.gov.vn',
    });
    const loadedProdBanner = loadConfig(prodBannerEnv);
    assert(
      loadedProdBanner.appEnv === 'test' &&
        loadedProdBanner.cslt.env === 'production' &&
        loadedProdBanner.cslt.baseUrl === 'http://127.0.0.1:4010',
      'dev-mock.mjs phải cho phép ghi đè CSLT_ENV=production nhưng vẫn trỏ loopback mock',
    );

    // Kiểm tra thêm với file .env giả lập chứa URL thật: dotenv.config() KHÔNG được ghi đè buildDevMockEnv
    const tempEnvDir = fs.mkdtempSync(path.join(EVIDENCE_DIR, '.tmp-dotenv-'));
    try {
      const fakeDotEnvPath = path.join(tempEnvDir, '.env');
      fs.writeFileSync(
        fakeDotEnvPath,
        [
          'APP_ENV=production',
          'GKSK_USE_IN_MEMORY_DB=0',
          'GKSK_BASE_URL=https://ksktd.dongnai.gov.vn',
          'HIS_API_SERVER_URL=http://192.168.1.140:3870',
          'CSLT_BASE_URL=https://api-tbltkbtt.bocongan.gov.vn',
          'CSLT_BASIC_AUTH_TOKEN=Basic REAL_DOTENV_TOKEN_MUST_NOT_WIN',
          'CSLT_BASIC_AUTH_REFRESH=Basic REAL_DOTENV_REFRESH_MUST_NOT_WIN',
          'HIS_API_KEY=REAL_DOTENV_HIS_KEY_MUST_NOT_WIN',
          'DB_HOST=192.168.1.140',
          'DB_PASSWORD=REAL_DOTENV_DB_PASS_MUST_NOT_WIN',
        ].join('\n'),
        'utf8',
      );
      const { default: dotenv } = await import('dotenv');
      const simProcessEnv: NodeJS.ProcessEnv = { ...mockedEnv };
      dotenv.config({ path: fakeDotEnvPath, processEnv: simProcessEnv });
      const loadedOverDotEnv = loadConfig(simProcessEnv);
      assert(
        loadedOverDotEnv.appEnv === 'test' &&
          simProcessEnv.GKSK_USE_IN_MEMORY_DB === '1' &&
          loadedOverDotEnv.gksk.baseUrl === 'http://127.0.0.1:4010' &&
          loadedOverDotEnv.his.apiServerUrl === 'http://127.0.0.1:4010' &&
          loadedOverDotEnv.cslt.baseUrl === 'http://127.0.0.1:4010' &&
          simProcessEnv.CSLT_BASIC_AUTH_TOKEN === DEV_MOCK_CSLT_BASIC_AUTH_TOKEN &&
          simProcessEnv.CSLT_BASIC_AUTH_REFRESH === DEV_MOCK_CSLT_BASIC_AUTH_REFRESH &&
          simProcessEnv.HIS_API_KEY === DEV_MOCK_HIS_API_KEY &&
          simProcessEnv.DB_PASSWORD === 'mock_unused_password',
        'dotenv.config() không được ghi đè các biến cô lập của dev-mock.mjs',
      );
    } finally {
      fs.rmSync(tempEnvDir, { recursive: true, force: true });
    }

    lines.push('[5/6] Cô lập scripts/dev-mock.mjs (Q26): PASS');
    lines.push(`  - Mặc định: APP_ENV=${loadedDemo.appEnv}, CSLT_ENV=${loadedDemo.cslt.env}, GKSK_USE_IN_MEMORY_DB=${mockedEnv.GKSK_USE_IN_MEMORY_DB}`);
    lines.push(`  - Cả 3 URL bị cưỡng bức về: ${loadedDemo.cslt.baseUrl} (kể cả khi ghi đè CSLT_ENV=production)`);
    lines.push('  - Kiểm chứng nạp thử .env trỏ máy chủ thật: dotenv KHÔNG ghi đè được biến dev-mock.mjs');
    lines.push('  - 2 khóa Basic Auth giả tách biệt & HIS_API_KEY giả: OK');
    lines.push('');

    // -------------------------------------------------------------------------
    // [6/6] Quét log xác nhận 0 rò rỉ token / query string / Basic Auth / API key / PII
    // -------------------------------------------------------------------------
    const rawLogs = logChunks.join('');
    const forbiddenPatterns = [
      'refresh_token=',
      'access_token=',
      'AccessToken',
      'RefreshToken',
      'Basic ',
      rawTok,
      rawRef,
      mockHisKey,
      t1.data.AccessToken,
      t1.data.RefreshToken,
      t2.data.AccessToken,
      activeToken,
      'TEST AN 01',
      'TEST JOHN SAMPLE',
      '075085000111',
      'TESTP88123',
    ];
    for (const pattern of forbiddenPatterns) {
      assert(!rawLogs.includes(pattern), `PHÁT HIỆN RÒ RỈ TRONG LOG: "${pattern}"`);
    }

    lines.push('[6/6] QUÉT BẢO MẬT LOG (0 RÒ RỈ): PASS');
    lines.push(`  - Số mẫu cấm đã quét: ${forbiddenPatterns.length} (0 khớp)`);
    lines.push('  - Xác nhận 0 refresh_token=, 0 access_token=, 0 AccessToken, 0 RefreshToken, 0 "Basic ", 0 HIS_API_KEY, 0 PII');
    lines.push('');
    lines.push('KẾT LUẬN: CSLT-S3 ĐẠT 100% CỔNG KIỂM CHỨNG.');

    const report = `${lines.join('\n')}\n`;
    fs.writeFileSync(VERIFY_OUT, report, 'utf8');
    process.stdout.write(report);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

main().catch((err: unknown) => {
  const msg = err instanceof Error ? err.stack ?? err.message : String(err);
  process.stderr.write(`[verify-CSLT-S3] ERROR: ${msg}\n`);
  process.exit(1);
});
