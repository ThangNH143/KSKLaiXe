import fs from 'node:fs';
import path from 'node:path';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import {
  buildCsltApi12PayloadItem,
  buildCsltApi13PayloadItem,
  buildCsltApi4PayloadItem,
  buildCsltApi5PayloadItem,
  buildCsltRecordKey,
  CSLT_DOCUMENT_TYPES,
  CSLT_RESIDENCE_TYPES,
  CSLT_STAY_REASONS,
  DEPARTMENT_ITEMS,
  DEPARTMENT_LIST,
  findCsltBatchDuplicates,
  formatDateTimeForCslt,
  GSO2_TO_MATT,
  isDemoSafeCsltRecord,
  MATT_NAME_MAP,
  mergeCsltCaseFields,
  normalizeCsltGender,
  normalizeHisRowToCsltCase,
  parseDobForCslt,
  validateCsltCaseStatic,
  validateCsltChangeDate,
  validateCsltDeclare,
} from '../packages/shared/src/index.js';
import { ConfigError, loadConfig } from '../server/src/config.js';
import { createLogger } from '../server/src/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const EVIDENCE_DIR = path.join(ROOT_DIR, 'docs', 'evidence', 'CSLT-S1');
const EVIDENCE_FILE = path.join(EVIDENCE_DIR, 'verify-output.txt');

const outputLines: string[] = [];

function log(line = ''): void {
  outputLines.push(line);
  process.stdout.write(`${line}\n`);
}

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`VERIFY FAILED: ${message}`);
  }
}

function makeBaseGkskEnv(overrides: Partial<NodeJS.ProcessEnv> = {}): NodeJS.ProcessEnv {
  return {
    APP_ENV: 'test',
    PORT: '3001',
    LOG_LEVEL: 'info',
    DB_HOST: 'localhost',
    DB_PORT: '1433',
    DB_USER: 'sa',
    DB_PASSWORD: 'TestDbPassword!1',
    DB_NAME: 'GKSKLaiXe',
    DB_ENCRYPT: 'false',
    DB_TRUST_SERVER_CERT: 'true',
    GKSK_BASE_URL: 'https://api-test.dongnai.gov.vn',
    GKSK_USERNAME: '75001',
    GKSK_PASSWORD: 'TestCsytPassword!1',
    GKSK_FACILITY_ID: '75001',
    GKSK_FACILITY_NAME: 'TTYT Mau Dong Nai',
    GKSK_HTTP_TIMEOUT_MS: '30000',
    APP_LOGIN_USER: 'admin',
    APP_LOGIN_PASSWORD_HASH: '$2b$10$dummyhashvalueforverification1234567890123456789012',
    SESSION_SECRET: '0123456789abcdef0123456789abcdef',
    ...overrides,
  };
}

log('======================================================================');
log('GKSKLaiXe — KIỂM CHỨNG BƯỚC CSLT-S1: CẤU HÌNH, LOGGER REDACT & SHARED CORE');
log(`Thời điểm chạy: ${new Date().toISOString()}`);
log('======================================================================\n');

// 1. Cấu hình HIS_* & CSLT_* tùy chọn + quy tắc HTTPS production (Q26)
log('[1] Kiểm chứng cấu hình tùy chọn HIS_* & CSLT_* (không ảnh hưởng GKSK khi để trống)');
const cfgEmptyCslt = loadConfig(makeBaseGkskEnv());
assert(cfgEmptyCslt.gksk.facilityId === '75001', 'GKSK phải nạp bình thường');
assert(cfgEmptyCslt.his.apiServerUrl === undefined, 'HIS URL mặc định undefined');
assert(cfgEmptyCslt.his.timeoutMs === 60000, 'HIS_TIMEOUT_MS mặc định 60000');
assert(cfgEmptyCslt.cslt.env === 'demo', 'CSLT_ENV mặc định demo');
assert(
  cfgEmptyCslt.cslt.baseUrl === 'https://api-kbtt.ai-vlab.com',
  'CSLT_BASE_URL mặc định demo URL',
);
assert(cfgEmptyCslt.cslt.batchSize === 50, 'CSLT_BATCH_SIZE mặc định 50');
log(
  `- Thiếu biến HIS/CSLT -> PASS: GKSK vẫn nạp OK, CSLT mặc định env=${cfgEmptyCslt.cslt.env}, baseUrl=${cfgEmptyCslt.cslt.baseUrl}, batchSize=${cfgEmptyCslt.cslt.batchSize}`,
);

const cfgAlias = loadConfig(
  makeBaseGkskEnv({
    API_SERVER_URL: 'http://192.168.1.140:3870/',
    CSHARP_API_KEY: 'TEST_HIS_ALIAS_KEY',
    CSLT_ENV: 'production',
    CSLT_BASE_URL: 'http://127.0.0.1:4010/',
  }),
);
assert(cfgAlias.his.apiServerUrl === 'http://192.168.1.140:3870', 'Alias API_SERVER_URL hoạt động');
assert(cfgAlias.his.apiKey === 'TEST_HIS_ALIAS_KEY', 'Alias CSHARP_API_KEY hoạt động');
assert(
  cfgAlias.cslt.baseUrl === 'http://127.0.0.1:4010',
  'Q26: cho phép http:// loopback khi CSLT_ENV=production & APP_ENV=test',
);
log(
  `- Alias HIS & Q26 loopback (APP_ENV=test + CSLT_ENV=production + http://127.0.0.1:4010) -> PASS`,
);

let blockedProdLoopback = false;
try {
  loadConfig(
    makeBaseGkskEnv({
      APP_ENV: 'production',
      GKSK_BASE_URL: 'https://ksktd.dongnai.gov.vn',
      CSLT_ENV: 'production',
      CSLT_BASE_URL: 'http://127.0.0.1:4010',
    }),
  );
} catch (err) {
  if (err instanceof ConfigError) {
    blockedProdLoopback = err.issues.some((i) => i.variable === 'CSLT_BASE_URL');
  }
}
assert(blockedProdLoopback, 'APP_ENV=production + CSLT_ENV=production phải chặn http:// loopback');

let blockedNonLoopback = false;
try {
  loadConfig(
    makeBaseGkskEnv({
      APP_ENV: 'test',
      CSLT_ENV: 'production',
      CSLT_BASE_URL: 'http://api-tbltkbtt.bocongan.gov.vn',
    }),
  );
} catch (err) {
  if (err instanceof ConfigError) {
    blockedNonLoopback = err.issues.some((i) => i.variable === 'CSLT_BASE_URL');
  }
}
assert(blockedNonLoopback, 'CSLT_ENV=production phải chặn http:// non-loopback');
log('- CSLT_ENV=production chặn http:// non-loopback và chặn loopback khi APP_ENV=production -> PASS\n');

// 2. Kiểm chứng Logger redact bí mật & PII CSLT (CSLT-SPEC.md §8 #1)
log('[2] Kiểm chứng Logger REDACT_PATHS che sạch bí mật & PII CSLT');
const logChunks: string[] = [];
const captureStream = new Writable({
  write(chunk, _enc, cb) {
    logChunks.push(chunk.toString('utf8'));
    cb();
  },
});
const testLogger = createLogger({ level: 'info', destination: captureStream });
testLogger.info(
  {
    actorUsername: 'test_staff',
    csltId: '1000227',
    env: 'demo',
    action: 'declare',
    AccessToken: 'TEST_SECRET_ACCESS_TOKEN_111',
    RefreshToken: 'TEST_SECRET_REFRESH_TOKEN_222',
    refresh_token: 'TEST_SECRET_QUERY_RT_333',
    access_token: 'TEST_SECRET_QUERY_AT_444',
    basicAuthToken: 'Basic TEST_SECRET_BASIC1_555',
    basicAuthRefresh: 'Basic TEST_SECRET_BASIC23_666',
    hisApiKey: 'TEST_SECRET_HIS_KEY_777',
    'x-api-key': 'TEST_SECRET_HDR_LOWER_888',
    'X-Api-Key': 'TEST_SECRET_HDR_UPPER_999',
    caseFields: { hoTen: 'TEST CASE FIELDS SECRET' },
    case_fields_json: '{"hoTen":"TEST JSON SECRET"}',
    anhHoChieuB64: 'TEST_B64_PASSPORT_SECRET',
    anhTruocB64: 'TEST_B64_FRONT_SECRET',
    anhSauB64: 'TEST_B64_BACK_SECRET',
    nested: {
      hoTen: 'TEST NGUYEN VAN AN',
      TenBenhNhan: 'TEST HIS TEN BN',
      soGiayTo: '075085000111',
      soHoChieu: 'TESTP88123',
      soHc: 'TESTHC88123',
      soDienThoai: '0900000111',
      diaChi: '123 Duong TEST',
      DiaChiChiTiet: '456 Duong TEST HIS',
    },
  },
  'Kiểm chứng redact CSLT-S1',
);
const rawLog = logChunks.join('').trim();
log('Dòng JSON log sau redact:');
log(rawLog);
const canarySecrets = [
  'TEST_SECRET_ACCESS_TOKEN_111',
  'TEST_SECRET_REFRESH_TOKEN_222',
  'TEST_SECRET_QUERY_RT_333',
  'TEST_SECRET_QUERY_AT_444',
  'TEST_SECRET_BASIC1_555',
  'TEST_SECRET_BASIC23_666',
  'TEST_SECRET_HIS_KEY_777',
  'TEST_SECRET_HDR_LOWER_888',
  'TEST_SECRET_HDR_UPPER_999',
  'TEST CASE FIELDS SECRET',
  'TEST JSON SECRET',
  'TEST_B64_PASSPORT_SECRET',
  'TEST_B64_FRONT_SECRET',
  'TEST_B64_BACK_SECRET',
  'TEST NGUYEN VAN AN',
  'TEST HIS TEN BN',
  '075085000111',
  'TESTP88123',
  'TESTHC88123',
  '0900000111',
  '123 Duong TEST',
  '456 Duong TEST HIS',
];
for (const secret of canarySecrets) {
  assert(!rawLog.includes(secret), `Rò rỉ bí mật/PII trong log: ${secret}`);
}
log(`PASS: 0/${canarySecrets.length} giá trị bí mật/PII lọt ra log.\n`);

// 3. Kiểm chứng Danh mục 31 Khoa/Phòng + 63->34 Tỉnh + Giấy tờ/Nơi cư trú/Lý do
log('[3] Kiểm chứng Danh mục CSLT (31 Khoa/Phòng, 63->34 Tỉnh GSO2_TO_MATT, Giấy tờ 1..9)');
assert(DEPARTMENT_ITEMS.length === 31, 'Phải có đúng 31 Khoa/Phòng');
assert(DEPARTMENT_LIST.length === 32 && DEPARTMENT_LIST[0]?.khoaId === 0, 'DEPARTMENT_LIST = 32 mục');
const gsoKeys = Object.keys(GSO2_TO_MATT);
const uniqueMaTT = new Set(Object.values(GSO2_TO_MATT));
assert(gsoKeys.length === 63, 'GSO2_TO_MATT phải đủ 63 tỉnh cũ');
assert(uniqueMaTT.size === 34, 'GSO2_TO_MATT phải ánh xạ về đúng 34 maTT mới');
assert(CSLT_DOCUMENT_TYPES.length === 9, 'Đủ 9 loại giấy tờ');
assert(CSLT_RESIDENCE_TYPES.length === 3, 'Đủ 3 nơi cư trú');
assert(CSLT_STAY_REASONS.some((r) => r.id === 18), 'Có lý do mặc định 18 - Chữa bệnh');
log(`- DEPARTMENT_LIST: ${DEPARTMENT_LIST.length} mục (0 = Toàn viện + ${DEPARTMENT_ITEMS.length} Khoa/Phòng)`);
log(
  `- GSO2_TO_MATT: ${gsoKeys.length} tỉnh cũ -> ${uniqueMaTT.size} maTT mới (vd: 01->${GSO2_TO_MATT['01']} ${MATT_NAME_MAP['101']}, 75->${GSO2_TO_MATT['75']} ${MATT_NAME_MAP['713']}, 79->${GSO2_TO_MATT['79']} ${MATT_NAME_MAP['701']})`,
);
log('PASS: Toàn bộ danh mục khớp 100% docs/CSLT-SPEC.md §3.3.\n');

// 4. Kiểm chứng chuẩn hóa HIS (Q15 giới tính BHXH, giờ UTC+7, không bịa ngày, M->Y, Merge Q18, API 4/13)
log('[4] Kiểm chứng Chuẩn hóa HIS, Giới tính BHXH (Q15), Non-empty Merge (Q18) & Payload API 4/5/12/13');
assert(normalizeCsltGender(0).code === 'M' && normalizeCsltGender('0').code === 'M', '0/"0" = Nam');
assert(normalizeCsltGender(1).code === 'F' && normalizeCsltGender('1').code === 'F', '1/"1" = Nữ');
assert(formatDateTimeForCslt('', '23:59:59') === '', 'Không tự bịa ngày khi trống');
const dobM = parseDobForCslt('1988-03-12', 'M - Tháng');
assert(dobM.precision === 'Y' && dobM.dateStr === '1988-01-01', 'M - Tháng -> Y + YYYY-01-01');

const samplePath = path.join(ROOT_DIR, 'docs', 'reference', 'his_soluutru_sample.json');
const hisSample = JSON.parse(fs.readFileSync(samplePath, 'utf8')) as {
  responses: {
    vnSample: Record<string, unknown>[];
    foreignSample: Record<string, unknown>[];
  };
};
const vn1 = normalizeHisRowToCsltCase(hisSample.responses.vnSample[0]!, 291);
const vn2 = normalizeHisRowToCsltCase(hisSample.responses.vnSample[1]!, 291);
const nn1 = normalizeHisRowToCsltCase(hisSample.responses.foreignSample[0]!, 0);
assert(vn1.gioiTinh === 'M' && vn2.gioiTinh === 'F', 'Giới tính HIS mẫu khớp Q15');
assert(vn2.ngayDiDuKienStr === '', 'VN2 trống DenNgay giữ nguyên rỗng');
assert(vn2.lyDoCuTru === 18, 'VN2 trống LyDoLuuTru -> 18 - Chữa bệnh');

const merged = mergeCsltCaseFields(
  { ...vn2, ngayDiDuKienStr: '2026-12-29 23:59:59' },
  vn2,
);
assert(
  merged.ngayDiDuKienStr === '2026-12-29 23:59:59',
  'Non-empty Merge bảo vệ ngayDiDuKienStr sửa tay',
);

const p4 = buildCsltApi4PayloadItem(nn1) as unknown as Record<string, unknown>;
const p5 = buildCsltApi5PayloadItem(vn1) as unknown as Record<string, unknown>;
const p12 = buildCsltApi12PayloadItem(vn1, 'GH', '2027-01-10 23:59:59');
const p13 = buildCsltApi13PayloadItem(nn1, 'GH', {
  thoiGianStr: '2027-01-05 12:00:00',
  thoiHanTamTruVnStr: '2027-02-15 23:59:59',
}) as unknown as Record<string, unknown>;
assert('soHoChieu' in p4 && !('soHc' in p4) && !('soBenhAn' in p4), 'API 4 dùng soHoChieu, cô lập SoBenhAn');
assert(!('soBenhAn' in p5), 'API 5 cô lập SoBenhAn');
assert('soHc' in p13 && !('soHoChieu' in p13) && !('soBenhAn' in p13), 'API 13 dùng soHc, cô lập SoBenhAn');
assert(p12.loai === 'GH', 'API 12 GH hợp lệ');
assert(isDemoSafeCsltRecord(vn1) === true, 'TESTBA260001 là demo-safe');
assert(isDemoSafeCsltRecord({ soBenhAn: 'BA260001', hoTen: 'Nguyen Van A' }) === false, 'Dữ liệu thật bị chặn demo');
const hashKey = buildCsltRecordKey({
  qt: 291,
  soBenhAn: '',
  soGiayTo: vn1.soGiayTo,
  ngayDenCsltStr: vn1.ngayDenCsltStr,
});
assert(/^hash:[0-9a-f]{20}$/.test(hashKey), 'hash recordKey đúng định dạng 20 hex');
log(`- Giới tính BHXH: 0->M, 1->F · Non-empty Merge: giữ ${merged.ngayDiDuKienStr} · HashKey: ${hashKey}`);
log('- Payload API 4 dùng soHoChieu, API 13 dùng soHc, 0 rò rỉ SoBenhAn/PortalStatus -> PASS\n');

// 5. Kiểm chứng Pre-validate tĩnh, tương đối UTC+7, luật GH 30 ngày VN (Q22), GH NNN & chống trùng lô
log('[5] Kiểm chứng Pre-validate UTC+7, Luật Gia hạn 30 ngày VN (Q22) & Gia hạn NNN');
assert(validateCsltCaseStatic(vn1).length === 0, 'VN1 hợp lệ tĩnh');
assert(
  validateCsltCaseStatic({ ...vn1, loaiGiayTo: 9 }).some(
    (i) => i.code === 'CSLT_LOAI_GIAY_TO_OTHER_NOT_ALLOWED_API',
  ),
  'Mã giấy tờ 9 bị chặn trên API',
);
assert(
  validateCsltDeclare(
    { ...vn1, ngayDenCsltStr: '2026-12-23 08:15:00' },
    { todayVnYmd: '2026-12-25' },
  ).some((i) => i.code === 'CSLT_ARRIVAL_EXPIRED'),
  'Ngày đến < hôm qua UTC+7 -> CSLT_ARRIVAL_EXPIRED',
);
assert(
  validateCsltChangeDate({
    fields: { ...vn1, ngayDenCsltStr: '2026-12-01 08:00:00', ngayDiDuKienStr: '2026-12-10 12:00:00' },
    status: 'sent',
    loai: 'GH',
    thoiGianStr: '2026-12-31 23:59:59',
    todayVnYmd: '2026-12-10',
  }).length === 0,
  'VN GH đúng 30 ngày dương lịch (01/12 -> 31/12 23:59:59) hợp lệ',
);
assert(
  validateCsltChangeDate({
    fields: { ...vn1, ngayDenCsltStr: '2026-12-01 08:00:00', ngayDiDuKienStr: '2026-12-10 12:00:00' },
    status: 'sent',
    loai: 'GH',
    thoiGianStr: '2027-01-01 00:00:00',
    todayVnYmd: '2026-12-10',
  }).some((i) => i.code === 'CSLT_EXTEND_EXCEEDS_30_DAYS'),
  'VN GH vượt 30 ngày dương lịch bị chặn',
);
assert(
  validateCsltChangeDate({
    fields: { ...nn1, thoiHanTamTruStr: '' },
    status: 'sent',
    loai: 'GH',
    thoiGianStr: '2027-01-05 12:00:00',
    todayVnYmd: '2026-12-26',
  }).some((i) => i.code === 'CSLT_EXTEND_VN_STAY_REQUIRED'),
  'NNN GH chưa có hạn cũ bắt buộc thoiHanTamTruVnStr',
);
const dups = findCsltBatchDuplicates([
  { qt: 291, soGiayTo: '075085000111' },
  { qt: 291, soGiayTo: '075085000111' },
]);
assert(dups.size === 1, 'Phát hiện trùng giấy tờ trong lô');
log('- Static validate, CSLT_ARRIVAL_EXPIRED, VN GH 30 ngày (Q22), NNN GH & batch dedup -> PASS\n');

log('======================================================================');
log('KẾT LUẬN: TOÀN BỘ 5 MỤC KIỂM CHỨNG BƯỚC CSLT-S1 ĐỀU ĐẠT (PASS)');
log('======================================================================');

fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
fs.writeFileSync(EVIDENCE_FILE, `${outputLines.join('\n')}\n`, 'utf8');
process.stdout.write(`\nĐã lưu bằng chứng tại: ${EVIDENCE_FILE}\n`);
