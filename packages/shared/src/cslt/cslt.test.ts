import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  addCalendarDays,
  buildCsltApi12PayloadItem,
  buildCsltApi13PayloadItem,
  buildCsltApi4PayloadItem,
  buildCsltApi5PayloadItem,
  buildCsltRecordKey,
  computeCsltCaseHash,
  CSLT_DEFAULT_STAY_REASON_ID,
  CSLT_DOCUMENT_TYPES,
  CSLT_OTHER_STAY_REASON_ID,
  CSLT_RESIDENCE_TYPES,
  CSLT_STAY_REASONS,
  DEPARTMENT_ITEMS,
  DEPARTMENT_LIST,
  diffCalendarDays,
  findCsltBatchDuplicates,
  formatDateDMY,
  formatDateTimeForCslt,
  getVietnamTodayYmd,
  getVietnamYesterdayYmd,
  GSO2_TO_MATT,
  hasCsltBlockingErrors,
  isDemoSafeCsltRecord,
  MATT_NAME_MAP,
  mergeCsltCaseFields,
  normalizeCsltDocumentType,
  normalizeCsltGender,
  normalizeCsltNationality,
  normalizeCsltProvinceAndWard,
  normalizeCsltResidenceType,
  normalizeCsltStayReason,
  normalizeHisRowToCsltCase,
  parseCsltDateTime,
  parseDobForCslt,
  parseYmd,
  sha256HexLower,
  validateCsltCaseStatic,
  validateCsltChangeDate,
  validateCsltDeclare,
  type CsltCaseFields,
  type CsltCaseStatus,
  type CsltIssueCode,
} from './index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../../../..');

function makeValidVnCase(overrides: Partial<CsltCaseFields> = {}): CsltCaseFields {
  return {
    qt: 291,
    soBenhAn: 'TESTBA260001',
    hoTen: 'TEST NGUYEN VAN AN',
    gioiTinh: 'M',
    gioiTinhDisplay: 'M - Nam',
    ngayThangNamSinhStr: '1985-04-12',
    ngaySinhDisplay: '12/04/1985',
    loaiNgayThangNamSinh: 'D',
    ngaySinhDungDenRaw: 'D - Ngày',
    quocTich: 'VNM',
    quocTichDisplay: 'VNM - Viet Nam',
    loaiGiayTo: 1,
    loaiGiayToDisplay: '1 - Thẻ CCCD',
    tenGiayToKhac: '',
    soGiayTo: '075085000111',
    soHoChieu: '',
    soDienThoai: '0900000111',
    noiCuTru: 1,
    noiCuTruDisplay: '1 - Thường trú',
    maTT: '713',
    tinhDisplay: '713 - Đồng Nai',
    maPX: '713926104',
    xaDisplay: '713926104',
    diaChi: '123 Duong Mau TEST',
    ngayDenCsltStr: '2026-12-25 08:15:00',
    ngayDiDuKienStr: '2026-12-28 16:00:00',
    ngayTraPhongStr: '2026-12-28 16:00:00',
    thoiHanTamTruStr: '',
    soPhong: 'Khoa Nội tổng hợp',
    lyDoCuTru: 18,
    lyDoCuTruDisplay: '18 - Chữa bệnh',
    lyDoChiTiet: '',
    ghiChu: '',
    ...overrides,
  };
}

function makeValidForeignCase(overrides: Partial<CsltCaseFields> = {}): CsltCaseFields {
  return {
    qt: 0,
    soBenhAn: 'TESTBANN0001',
    hoTen: 'TEST JOHN SAMPLE',
    gioiTinh: 'M',
    gioiTinhDisplay: 'M - Nam',
    ngayThangNamSinhStr: '1988-03-12',
    ngaySinhDisplay: '12/03/1988',
    loaiNgayThangNamSinh: 'D',
    ngaySinhDungDenRaw: 'D - Ngày',
    quocTich: 'USA',
    quocTichDisplay: 'USA',
    loaiGiayTo: null,
    loaiGiayToDisplay: '',
    tenGiayToKhac: '',
    soGiayTo: '',
    soHoChieu: 'TESTP88123',
    soDienThoai: '',
    noiCuTru: null,
    noiCuTruDisplay: '',
    maTT: '',
    tinhDisplay: '',
    maPX: '',
    xaDisplay: '',
    diaChi: '',
    ngayDenCsltStr: '2026-12-25 09:15:00',
    ngayDiDuKienStr: '2026-12-29 12:00:00',
    ngayTraPhongStr: '2026-12-29 12:00:00',
    thoiHanTamTruStr: '2027-01-30 23:59:59',
    soPhong: 'Khoa Cấp cứu',
    lyDoCuTru: null,
    lyDoCuTruDisplay: '',
    lyDoChiTiet: '',
    ghiChu: '',
    ...overrides,
  };
}

describe('CSLT catalogs', () => {
  it('có đúng 31 Khoa/Phòng và tổng 32 mục trong DEPARTMENT_LIST (0 = Toàn viện ở đầu)', () => {
    expect(DEPARTMENT_ITEMS).toHaveLength(31);
    expect(DEPARTMENT_LIST).toHaveLength(32);
    expect(DEPARTMENT_LIST[0]?.khoaId).toBe(0);
    const ids = DEPARTMENT_LIST.map((d) => d.khoaId);
    expect(new Set(ids).size).toBe(32);
    expect(ids).toContain(15);
    expect(ids).toContain(22);
    expect(ids).toContain(286);
    expect(ids).toContain(840);
  });

  it('có đúng 63 mã tỉnh GSO2 cũ ánh xạ sang đúng 34 mã maTT mới', () => {
    const keys = Object.keys(GSO2_TO_MATT);
    const uniqueMaTT = new Set(Object.values(GSO2_TO_MATT));
    expect(keys).toHaveLength(63);
    expect(uniqueMaTT.size).toBe(34);
    expect(Object.keys(MATT_NAME_MAP)).toHaveLength(34);
    for (const maTT of uniqueMaTT) {
      expect(maTT).toMatch(/^\d{3}$/);
      expect(MATT_NAME_MAP[maTT]).toBeTruthy();
    }
    expect(GSO2_TO_MATT['01']).toBe('101');
    expect(GSO2_TO_MATT['75']).toBe('713');
    expect(GSO2_TO_MATT['70']).toBe('713');
    expect(GSO2_TO_MATT['74']).toBe('701');
    expect(GSO2_TO_MATT['77']).toBe('701');
    expect(GSO2_TO_MATT['79']).toBe('701');
    expect(GSO2_TO_MATT['96']).toBe('823');
  });

  it('đủ danh mục loại giấy tờ 1..9 (chặn API cho 9), nơi cư trú 1..3 và lý do cư trú mặc định 18', () => {
    expect(CSLT_DOCUMENT_TYPES.map((d) => d.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(CSLT_DOCUMENT_TYPES.filter((d) => d.apiAllowed).map((d) => d.id)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8,
    ]);
    expect(CSLT_DOCUMENT_TYPES.find((d) => d.id === 9)?.apiAllowed).toBe(false);
    expect(CSLT_RESIDENCE_TYPES.map((r) => r.id)).toEqual([1, 2, 3]);
    expect(CSLT_DEFAULT_STAY_REASON_ID).toBe(18);
    expect(CSLT_OTHER_STAY_REASON_ID).toBe(20);
    expect(CSLT_STAY_REASONS.some((r) => r.id === 18 && r.display === '18 - Chữa bệnh')).toBe(true);
  });
});

describe('CSLT normalize — Giới tính chuẩn BHXH (Q15)', () => {
  it.each<[unknown, string, string]>([
    [0, 'M', 'M - Nam'],
    ['0', 'M', 'M - Nam'],
    [1, 'F', 'F - Nữ'],
    ['1', 'F', 'F - Nữ'],
    ['Nam', 'M', 'M - Nam'],
    ['M', 'M', 'M - Nam'],
    ['Male', 'M', 'M - Nam'],
    ['Nữ', 'F', 'F - Nữ'],
    ['F', 'F', 'F - Nữ'],
    ['Female', 'F', 'F - Nữ'],
    ['X', '', 'X'],
    [2, '', '2'],
  ])('chuẩn hóa giới tính %j -> code="%s", display="%s"', (input, expectedCode, expectedDisplay) => {
    expect(normalizeCsltGender(input)).toEqual({
      code: expectedCode,
      display: expectedDisplay,
    });
  });
});

describe('CSLT normalize — SHA-256, Ngày/Giờ UTC+7, DOB, recordKey, Demo-safe, Merge (Q18)', () => {
  it('sha256HexLower khớp 100% với node:crypto cho ASCII và UTF-8 tiếng Việt', () => {
    for (const sample of ['', '291|075085000111|2026-12-25', 'Khám chữa bệnh Đồng Nai 123']) {
      const expected = crypto.createHash('sha256').update(sample, 'utf8').digest('hex');
      expect(sha256HexLower(sample)).toBe(expected);
    }
  });

  it('formatDateTimeForCslt giữ nguyên HH:mm:ss và chuẩn hóa HH:mm', () => {
    expect(formatDateTimeForCslt('2026-12-25 08:15:00', '00:00:00')).toBe('2026-12-25 08:15:00');
    expect(formatDateTimeForCslt('2026-12-25 08:15', '00:00:00')).toBe('2026-12-25 08:15:00');
    expect(formatDateTimeForCslt('25/12/2026 16:45:30', '23:59:59')).toBe('2026-12-25 16:45:30');
  });

  it('formatDateTimeForCslt gắn giờ mặc định khi chỉ có ngày và đổi ISO Z sang UTC+7', () => {
    expect(formatDateTimeForCslt('2026-12-25', '00:00:00')).toBe('2026-12-25 00:00:00');
    expect(formatDateTimeForCslt('25/12/2026', '23:59:59')).toBe('2026-12-25 23:59:59');
    expect(formatDateTimeForCslt('20261225', '00:00:00')).toBe('2026-12-25 00:00:00');
    expect(formatDateTimeForCslt('2026-12-25T17:30:00Z', '00:00:00')).toBe('2026-12-26 00:30:00');
  });

  it('formatDateTimeForCslt trả rỗng khi nguồn trống (tuyệt đối không tự bịa ngày)', () => {
    expect(formatDateTimeForCslt('', '23:59:59')).toBe('');
    expect(formatDateTimeForCslt('   ', '00:00:00')).toBe('');
    expect(formatDateTimeForCslt(null, '23:59:59')).toBe('');
    expect(formatDateTimeForCslt(undefined, '23:59:59')).toBe('');
  });

  it('formatDateTimeForCslt và formatDateDMY xử lý Date/serial Excel theo UTC không phụ thuộc TZ', () => {
    const dateUtc = new Date(Date.UTC(2026, 11, 25, 0, 0, 0));
    expect(formatDateTimeForCslt(dateUtc, '23:59:59')).toBe('2026-12-25 23:59:59');
    expect(formatDateDMY(dateUtc)).toBe('25/12/2026');
    expect(formatDateDMY(33014)).toBe('21/05/1990');
    expect(formatDateDMY('2026-12-25 08:15:00')).toBe('25/12/2026');
    expect(formatDateDMY('04/1985')).toBe('04/1985');
    expect(formatDateDMY('1985')).toBe('1985');
  });

  it('getVietnamTodayYmd / getVietnamYesterdayYmd chính xác qua ranh giới nửa đêm UTC+7', () => {
    const beforeMidnight = Date.parse('2026-12-25T16:59:59Z');
    expect(getVietnamTodayYmd(beforeMidnight)).toBe('2026-12-25');
    expect(getVietnamYesterdayYmd(beforeMidnight)).toBe('2026-12-24');

    const afterMidnight = Date.parse('2026-12-25T17:00:00Z');
    expect(getVietnamTodayYmd(afterMidnight)).toBe('2026-12-26');
    expect(getVietnamYesterdayYmd(afterMidnight)).toBe('2026-12-25');
  });

  it('parseDobForCslt map NgaySinhDungDen = "M - Tháng" và MM/yyyy sang "Y" + "<YYYY>-01-01" cho API 4', () => {
    expect(parseDobForCslt('1988-03-12', 'D')).toEqual({
      dateStr: '1988-03-12',
      precision: 'D',
      display: '12/03/1988',
      rawPrecisionDisplay: 'D - Ngày',
    });
    expect(parseDobForCslt('1988-03-12', 'M - Tháng')).toEqual({
      dateStr: '1988-01-01',
      precision: 'Y',
      display: '03/1988',
      rawPrecisionDisplay: 'M - Tháng',
    });
    expect(parseDobForCslt('05/1991')).toEqual({
      dateStr: '1991-01-01',
      precision: 'Y',
      display: '05/1991',
      rawPrecisionDisplay: 'M - Tháng',
    });
    expect(parseDobForCslt('1985')).toEqual({
      dateStr: '1985-01-01',
      precision: 'Y',
      display: '1985',
      rawPrecisionDisplay: 'Y - Năm',
    });
  });

  it('chuẩn hóa loại giấy tờ, nơi cư trú, lý do cư trú mặc định 18, quốc tịch và tỉnh/xã', () => {
    expect(normalizeCsltDocumentType('CCCD').id).toBe(1);
    expect(normalizeCsltDocumentType('Thẻ Căn Cước').id).toBe(8);
    expect(normalizeCsltDocumentType('9 - Giấy Tờ Khác').id).toBe(9);
    expect(normalizeCsltResidenceType('Thường trú').id).toBe(1);
    expect(normalizeCsltResidenceType('Tạm trú').id).toBe(2);
    expect(normalizeCsltStayReason('').id).toBe(18);
    expect(normalizeCsltStayReason('').display).toBe('18 - Chữa bệnh');
    expect(normalizeCsltStayReason('Mục đích khác').id).toBe(20);
    expect(normalizeCsltNationality('VN', 291).code).toBe('VNM');
    expect(normalizeCsltNationality('', 291).display).toBe('VNM - Viet Nam');
    expect(normalizeCsltNationality('', 0).code).toBe('');
    expect(normalizeCsltNationality('DEU', 0).code).toBe('D');
    expect(normalizeCsltNationality('UK', 0).code).toBe('GBR');
    expect(normalizeCsltProvinceAndWard('75', '26104')).toMatchObject({
      maTT: '713',
      maPX: '26104',
    });
    expect(normalizeCsltProvinceAndWard('', '713926104')).toMatchObject({
      maTT: '713',
      maPX: '713926104',
    });
  });

  it('sinh recordKey từ SoBenhAn hoặc hash:<20hex> xác định không chứa PII', () => {
    expect(buildCsltRecordKey({ qt: 291, soBenhAn: '  TESTBA260001  ' })).toBe('TESTBA260001');

    const key = buildCsltRecordKey({
      qt: 291,
      soBenhAn: '',
      soGiayTo: '075085000111',
      ngayDenCsltStr: '2026-12-25 08:15:00',
    });
    expect(key).toMatch(/^hash:[0-9a-f]{20}$/);
    expect(key).not.toContain('075085000111');
    const expectedDigest = sha256HexLower('291|075085000111|2026-12-25').slice(0, 20);
    expect(key).toBe(`hash:${expectedDigest}`);
  });

  it.each<[string, string, boolean]>([
    ['TESTBA01', 'Nguyen Van A', true],
    ['  testba999 ', 'Nguyen Van A', true],
    ['BA260001', 'TEST A', true],
    ['BA260001', 'test nguyen', true],
    ['BA260001', '[TEST] NGUYEN', true],
    ['BA260001', '  [test] sample', true],
    ['BA260001', 'Nguyen Van A', false],
    ['', '', false],
  ])('isDemoSafeCsltRecord(soBenhAn="%s", hoTen="%s") -> %s', (soBenhAn, hoTen, expected) => {
    expect(isDemoSafeCsltRecord({ soBenhAn, hoTen })).toBe(expected);
  });

  it('mergeCsltCaseFields (Non-empty Merge Q18) bảo vệ dữ liệu sửa tay khi nguồn rỗng', () => {
    const existing = makeValidVnCase({
      ngayDiDuKienStr: '2026-12-30 23:59:59',
      soGiayTo: '075085000111',
      soPhong: 'Khoa Nội tổng hợp - P201',
      maPX: '713926104',
    });
    const incoming = makeValidVnCase({
      ngayDiDuKienStr: '',
      ngayTraPhongStr: '',
      soGiayTo: '',
      soPhong: '',
      maPX: '',
      diaChi: '999 Dia Chi Moi Cap Nhat',
    });

    const preserved = mergeCsltCaseFields(existing, incoming);
    expect(preserved.ngayDiDuKienStr).toBe('2026-12-30 23:59:59');
    expect(preserved.soGiayTo).toBe('075085000111');
    expect(preserved.soPhong).toBe('Khoa Nội tổng hợp - P201');
    expect(preserved.maPX).toBe('713926104');
    expect(preserved.diaChi).toBe('999 Dia Chi Moi Cap Nhat');
  });

  it('mergeCsltCaseFields với overwriteEmpty=true cho phép reset toàn bộ theo nguồn', () => {
    const existing = makeValidVnCase({ ngayDiDuKienStr: '2026-12-30 23:59:59' });
    const incoming = makeValidVnCase({ ngayDiDuKienStr: '', soPhong: '' });
    const overwritten = mergeCsltCaseFields(existing, incoming, { overwriteEmpty: true });
    expect(overwritten.ngayDiDuKienStr).toBe('');
    expect(overwritten.soPhong).toBe('');
  });

  it('normalizeHisRowToCsltCase chuẩn hóa đúng toàn bộ 4 mẫu trong docs/reference/his_soluutru_sample.json', () => {
    const samplePath = path.join(ROOT_DIR, 'docs', 'reference', 'his_soluutru_sample.json');
    const sampleJson = JSON.parse(fs.readFileSync(samplePath, 'utf8')) as {
      responses: {
        vnSample: Record<string, unknown>[];
        foreignSample: Record<string, unknown>[];
      };
    };

    const vn1 = normalizeHisRowToCsltCase(sampleJson.responses.vnSample[0]!, 291);
    expect(vn1.soBenhAn).toBe('TESTBA260001');
    expect(vn1.gioiTinh).toBe('M');
    expect(vn1.ngayDenCsltStr).toBe('2026-12-25 08:15:00');
    expect(vn1.ngayDiDuKienStr).toBe('2026-12-28 16:00:00');
    expect(vn1.maTT).toBe('713');
    expect(vn1.soGiayTo).toBe('075085000111');
    expect(computeCsltCaseHash(vn1)).toMatch(/^[0-9a-f]{64}$/);

    const vn2 = normalizeHisRowToCsltCase(sampleJson.responses.vnSample[1]!, 291);
    expect(vn2.gioiTinh).toBe('F');
    expect(vn2.ngayDiDuKienStr).toBe('');
    expect(vn2.lyDoCuTru).toBe(18);
    expect(vn2.lyDoCuTruDisplay).toBe('18 - Chữa bệnh');

    const nn1 = normalizeHisRowToCsltCase(sampleJson.responses.foreignSample[0]!, 0);
    expect(nn1.soHoChieu).toBe('TESTP88123');
    expect(nn1.quocTich).toBe('USA');
    expect(nn1.thoiHanTamTruStr).toBe('2027-01-30 23:59:59');

    const nn2 = normalizeHisRowToCsltCase(sampleJson.responses.foreignSample[1]!, 0);
    expect(nn2.loaiNgayThangNamSinh).toBe('Y');
    expect(nn2.ngayThangNamSinhStr).toBe('1985-01-01');
    expect(nn2.quocTich).toBe('D');
    expect(nn2.soHoChieu).toBe('TESTC12345');
    expect(nn2.thoiHanTamTruStr).toBe('');
  });
});

describe('CSLT API payload builders — Cô lập SoBenhAn & soHoChieu (API 4) vs soHc (API 13)', () => {
  it('API 4 dùng soHoChieu (không dùng soHc, không chứa soBenhAn) và map "M - Tháng" -> "Y" + YYYY-01-01', () => {
    const nnCase = makeValidForeignCase({
      ngayThangNamSinhStr: '1988-03-12',
      ngaySinhDungDenRaw: 'M - Tháng',
    });
    const payload = buildCsltApi4PayloadItem(nnCase) as unknown as Record<string, unknown>;
    expect(payload.soHoChieu).toBe('TESTP88123');
    expect(payload.loaiNgayThangNamSinh).toBe('Y');
    expect(payload.ngayThangNamSinhStr).toBe('1988-01-01');
    expect('soHc' in payload).toBe(false);
    expect('soBenhAn' in payload).toBe(false);
    expect('SoBenhAn' in payload).toBe(false);
    expect('portalStatus' in payload).toBe(false);
  });

  it('API 5 bỏ trống lyDoChiTiet khi lyDoCuTru !== 20 và giữ khi lyDoCuTru === 20', () => {
    const p18 = buildCsltApi5PayloadItem(
      makeValidVnCase({ lyDoCuTru: 18, lyDoChiTiet: 'Du thua' }),
    ) as unknown as Record<string, unknown>;
    expect(p18.lyDoCuTru).toBe(18);
    expect('lyDoChiTiet' in p18).toBe(false);
    expect('soBenhAn' in p18).toBe(false);

    const p20 = buildCsltApi5PayloadItem(
      makeValidVnCase({ lyDoCuTru: 20, lyDoChiTiet: 'Chăm sóc người nhà điều trị' }),
    );
    expect(p20.lyDoCuTru).toBe(20);
    expect(p20.lyDoChiTiet).toBe('Chăm sóc người nhà điều trị');
  });

  it('API 12 (VN) và API 13 (NNN): API 13 bắt buộc dùng soHc (KHÔNG có soHoChieu)', () => {
    const vn = makeValidVnCase();
    expect(buildCsltApi12PayloadItem(vn, 'TS')).toEqual({
      loai: 'TS',
      soGiayTo: '075085000111',
      loaiGiayTo: 1,
    });
    expect(buildCsltApi12PayloadItem(vn, 'GH', '2027-01-10 23:59:59')).toEqual({
      loai: 'GH',
      soGiayTo: '075085000111',
      loaiGiayTo: 1,
      thoiGianStr: '2027-01-10 23:59:59',
    });

    const nn = makeValidForeignCase();
    const api13Ts = buildCsltApi13PayloadItem(nn, 'TS') as unknown as Record<string, unknown>;
    expect(api13Ts).toEqual({ loai: 'TS', soHc: 'TESTP88123', quocTich: 'USA' });
    expect('soHoChieu' in api13Ts).toBe(false);
    expect('soBenhAn' in api13Ts).toBe(false);

    const api13Gh = buildCsltApi13PayloadItem(nn, 'GH', {
      thoiGianStr: '2027-01-05 12:00:00',
      thoiHanTamTruVnStr: '2027-02-15 23:59:59',
    }) as unknown as Record<string, unknown>;
    expect(api13Gh).toEqual({
      loai: 'GH',
      soHc: 'TESTP88123',
      quocTich: 'USA',
      thoiGianStr: '2027-01-05 12:00:00',
      thoiHanTamTruVnStr: '2027-02-15 23:59:59',
    });
    expect('soHoChieu' in api13Gh).toBe(false);
  });
});

describe('CSLT validate — Kiểm tra tĩnh & Loại giấy tờ VN (TEST-PLAN.md §8.2)', () => {
  it('hồ sơ VN và NNN hợp lệ đi qua kiểm tra tĩnh không có lỗi', () => {
    expect(validateCsltCaseStatic(makeValidVnCase())).toEqual([]);
    expect(validateCsltCaseStatic(makeValidForeignCase())).toEqual([]);
  });

  it.each<[string, number, string, CsltIssueCode | null]>([
    ['Mã 9 Giấy tờ khác bị chặn API', 9, 'ABC12345', 'CSLT_LOAI_GIAY_TO_OTHER_NOT_ALLOWED_API'],
    ['CCCD (1) thiếu 1 số (11 số)', 1, '07508500011', 'CSLT_SO_GIAY_TO_FORMAT_INVALID'],
    ['CCCD (1) thừa 1 số (13 số)', 1, '0750850001119', 'CSLT_SO_GIAY_TO_FORMAT_INVALID'],
    ['CCCD (1) đủ 12 số hợp lệ', 1, '075085000111', null],
    ['Thẻ Căn Cước (8) đủ 12 số hợp lệ', 8, '075085000111', null],
    ['CMND (2) 9 số hợp lệ', 2, '271234567', null],
    ['CMND (2) 12 số hợp lệ', 2, '075085000111', null],
    ['CMND (2) 10 số không hợp lệ', 2, '2712345678', 'CSLT_SO_GIAY_TO_FORMAT_INVALID'],
    ['GPLX (3) 20 ký tự hợp lệ', 3, 'A'.repeat(20), null],
    ['GPLX (3) 21 ký tự bị chặn', 3, 'A'.repeat(21), 'CSLT_SO_GIAY_TO_FORMAT_INVALID'],
    ['BHYT (6) 20 ký tự hợp lệ', 6, 'DN475752100123456789', null],
    ['Hộ chiếu VN (4) 10 ký tự hợp lệ', 4, 'C123456789', null],
    ['Hộ chiếu VN (4) 11 ký tự bị chặn', 4, 'C1234567890', 'CSLT_SO_GIAY_TO_FORMAT_INVALID'],
    ['Số giấy tờ có khoảng trắng/dấu gạch bị chặn', 3, 'ABC-123 456', 'CSLT_SO_GIAY_TO_FORMAT_INVALID'],
  ])('kiểm tra giấy tờ VN: %s', (_label, loaiGiayTo, soGiayTo, expectedCode) => {
    const issues = validateCsltCaseStatic(makeValidVnCase({ loaiGiayTo, soGiayTo }));
    if (expectedCode === null) {
      expect(issues).toEqual([]);
    } else {
      expect(issues.some((i) => i.code === expectedCode)).toBe(true);
    }
  });

  it('lyDoCuTru = 20 bắt buộc lyDoChiTiet; có lyDoChiTiet thì hợp lệ', () => {
    expect(
      validateCsltCaseStatic(makeValidVnCase({ lyDoCuTru: 20, lyDoChiTiet: '' })).some(
        (i) => i.code === 'CSLT_LY_DO_CHI_TIET_REQUIRED',
      ),
    ).toBe(true);
    expect(
      validateCsltCaseStatic(
        makeValidVnCase({ lyDoCuTru: 20, lyDoChiTiet: 'Lưu trú thăm thân kết hợp điều trị' }),
      ),
    ).toEqual([]);
  });

  it('trống soPhong, trống ngayDiDuKienStr, hoặc ngayDi < ngayDen đều bị chặn', () => {
    expect(
      validateCsltCaseStatic(makeValidVnCase({ soPhong: '' })).some(
        (i) => i.code === 'CSLT_SO_PHONG_MISSING',
      ),
    ).toBe(true);
    expect(
      validateCsltCaseStatic(makeValidVnCase({ ngayDiDuKienStr: '' })).some(
        (i) => i.code === 'CSLT_NGAY_DI_MISSING',
      ),
    ).toBe(true);
    expect(
      validateCsltCaseStatic(
        makeValidVnCase({
          ngayDenCsltStr: '2026-12-25 10:00:00',
          ngayDiDuKienStr: '2026-12-25 09:59:59',
        }),
      ).some((i) => i.code === 'CSLT_NGAY_DI_BEFORE_NGAY_DEN'),
    ).toBe(true);
  });

  it('kiểm tra tĩnh NNN: chặn thiếu quocTich, soHoChieu có khoảng trắng và thiếu thoiHanTamTruStr', () => {
    const issues = validateCsltCaseStatic(
      makeValidForeignCase({
        quocTich: '',
        soHoChieu: 'TEST 123',
        thoiHanTamTruStr: '',
      }),
    );
    const codes = issues.map((i) => i.code);
    expect(codes).toContain('CSLT_QUOC_TICH_MISSING');
    expect(codes).toContain('CSLT_SO_HO_CHIEU_FORMAT_INVALID');
    expect(codes).toContain('CSLT_THOI_HAN_TAM_TRU_MISSING');
    expect(hasCsltBlockingErrors(issues)).toBe(true);
  });
});

describe('CSLT validate — Tương đối UTC+7, TS/GH (Q16/Q22) & Chống trùng lô', () => {
  it('khai báo VN: ngày đến là hôm qua hoặc hôm nay (UTC+7) hợp lệ', () => {
    // 2026-12-25T17:05:00Z = 2026-12-26 00:05:00 giờ VN
    const nowMs = Date.parse('2026-12-25T17:05:00Z');
    expect(
      validateCsltDeclare(
        makeValidVnCase({
          ngayDenCsltStr: '2026-12-25 08:15:00',
          ngayDiDuKienStr: '2026-12-28 16:00:00',
        }),
        { now: nowMs },
      ),
    ).toEqual([]);
    expect(
      validateCsltDeclare(
        makeValidVnCase({
          ngayDenCsltStr: '2026-12-26 00:01:00',
          ngayDiDuKienStr: '2026-12-28 16:00:00',
        }),
        { now: nowMs },
      ),
    ).toEqual([]);
  });

  it('khai báo VN: ngày đến < hôm qua (UTC+7) -> lỗi chặn CSLT_ARRIVAL_EXPIRED; > hôm nay -> CSLT_ARRIVAL_IN_FUTURE', () => {
    const nowMs = Date.parse('2026-12-25T17:05:00Z');
    expect(
      validateCsltDeclare(
        makeValidVnCase({
          ngayDenCsltStr: '2026-12-24 23:59:59',
          ngayDiDuKienStr: '2026-12-28 16:00:00',
        }),
        { now: nowMs },
      ).some((i) => i.code === 'CSLT_ARRIVAL_EXPIRED'),
    ).toBe(true);

    expect(
      validateCsltDeclare(
        makeValidVnCase({
          ngayDenCsltStr: '2026-12-27 08:00:00',
          ngayDiDuKienStr: '2026-12-28 16:00:00',
        }),
        { now: nowMs },
      ).some((i) => i.code === 'CSLT_ARRIVAL_IN_FUTURE'),
    ).toBe(true);
  });

  it('khai báo NNN (API 4): thoiHanTamTruStr < hôm nay (UTC+7) bị chặn, === hôm nay hợp lệ', () => {
    const todayCtx = { todayVnYmd: '2026-12-25' };
    expect(
      validateCsltDeclare(
        makeValidForeignCase({
          ngayDenCsltStr: '2026-12-25 09:00:00',
          ngayDiDuKienStr: '2026-12-27 12:00:00',
          thoiHanTamTruStr: '2026-12-24 23:59:59',
        }),
        todayCtx,
      ).some((i) => i.code === 'CSLT_TEMP_STAY_EXPIRED'),
    ).toBe(true);

    expect(
      validateCsltDeclare(
        makeValidForeignCase({
          ngayDenCsltStr: '2026-12-25 09:00:00',
          ngayDiDuKienStr: '2026-12-25 18:00:00',
          thoiHanTamTruStr: '2026-12-25 23:59:59',
        }),
        todayCtx,
      ),
    ).toEqual([]);
  });

  it.each<[CsltCaseStatus, boolean]>([
    ['invalid', false],
    ['unsent', false],
    ['failed', false],
    ['checked_out', false],
    ['sending', false],
    ['sent', true],
    ['extended', true],
  ])('quyền TS/GH (Q16) với status="%s" -> allowed=%s', (status, allowed) => {
    const issues = validateCsltChangeDate({
      fields: makeValidVnCase(),
      status,
      loai: 'TS',
      todayVnYmd: '2026-12-26',
    });
    expect(issues.length === 0).toBe(allowed);
    if (!allowed) {
      expect(issues.some((i) => i.code === 'CSLT_INVALID_STATUS_FOR_CHECKOUT')).toBe(true);
    }
  });

  it('gia hạn VN (API 12 GH — Q22): sát biên đúng 30 ngày dương lịch (01/12 08:00 -> 31/12 23:59:59) hợp lệ', () => {
    const vn = makeValidVnCase({
      ngayDenCsltStr: '2026-12-01 08:00:00',
      ngayDiDuKienStr: '2026-12-10 12:00:00',
    });
    expect(addCalendarDays('2026-12-01', 30)).toBe('2026-12-31');
    expect(diffCalendarDays('2026-12-01', '2026-12-31')).toBe(30);
    expect(
      validateCsltChangeDate({
        fields: vn,
        status: 'sent',
        loai: 'GH',
        thoiGianStr: '2026-12-31 23:59:59',
        todayVnYmd: '2026-12-10',
      }),
    ).toEqual([]);
  });

  it('gia hạn VN (API 12 GH — Q22): vượt 30 ngày dương lịch (01/01/2027) hoặc <= ngày đi hiện tại bị chặn', () => {
    const vn = makeValidVnCase({
      ngayDenCsltStr: '2026-12-01 08:00:00',
      ngayDiDuKienStr: '2026-12-10 12:00:00',
    });
    expect(
      validateCsltChangeDate({
        fields: vn,
        status: 'sent',
        loai: 'GH',
        thoiGianStr: '2027-01-01 00:00:00',
        todayVnYmd: '2026-12-10',
      }).some((i) => i.code === 'CSLT_EXTEND_EXCEEDS_30_DAYS'),
    ).toBe(true);

    expect(
      validateCsltChangeDate({
        fields: vn,
        status: 'extended',
        loai: 'GH',
        thoiGianStr: '2026-12-10 12:00:00',
        todayVnYmd: '2026-12-10',
      }).some((i) => i.code === 'CSLT_EXTEND_NOT_AFTER_CURRENT'),
    ).toBe(true);
  });

  it('gia hạn NNN (API 13 GH): hồ sơ chưa có thoiHanTamTruStr bắt buộc nhập thoiHanTamTruVnStr >= hôm nay', () => {
    const nnNoVisa = makeValidForeignCase({
      ngayDenCsltStr: '2026-12-25 09:00:00',
      ngayDiDuKienStr: '2026-12-28 12:00:00',
      thoiHanTamTruStr: '',
    });

    expect(
      validateCsltChangeDate({
        fields: nnNoVisa,
        status: 'sent',
        loai: 'GH',
        thoiGianStr: '2026-12-30 12:00:00',
        todayVnYmd: '2026-12-26',
      }).some((i) => i.code === 'CSLT_EXTEND_VN_STAY_REQUIRED'),
    ).toBe(true);

    expect(
      validateCsltChangeDate({
        fields: nnNoVisa,
        status: 'sent',
        loai: 'GH',
        thoiGianStr: '2026-12-30 12:00:00',
        thoiHanTamTruVnStr: '2026-12-25 23:59:59',
        todayVnYmd: '2026-12-26',
      }).some((i) => i.code === 'CSLT_EXTEND_VN_STAY_BEFORE_TODAY'),
    ).toBe(true);
  });

  it('gia hạn NNN (API 13 GH): thoiHanTamTruVnStr mới phải >= hạn đã khai trước đó; giữ nguyên khi đã có hạn cũ hợp lệ', () => {
    const nnWithVisa = makeValidForeignCase({
      ngayDenCsltStr: '2026-12-25 09:00:00',
      ngayDiDuKienStr: '2026-12-28 12:00:00',
      thoiHanTamTruStr: '2027-01-30 23:59:59',
    });

    expect(
      validateCsltChangeDate({
        fields: nnWithVisa,
        status: 'sent',
        loai: 'GH',
        thoiGianStr: '2027-01-05 12:00:00',
        thoiHanTamTruVnStr: '2027-01-15 23:59:59',
        todayVnYmd: '2026-12-26',
      }).some((i) => i.code === 'CSLT_EXTEND_VN_STAY_BEFORE_PREVIOUS'),
    ).toBe(true);

    expect(
      validateCsltChangeDate({
        fields: nnWithVisa,
        status: 'sent',
        loai: 'GH',
        thoiGianStr: '2027-01-05 12:00:00',
        todayVnYmd: '2026-12-26',
      }),
    ).toEqual([]);

    expect(
      validateCsltChangeDate({
        fields: nnWithVisa,
        status: 'extended',
        loai: 'GH',
        thoiGianStr: '2027-01-05 12:00:00',
        thoiHanTamTruVnStr: '2027-02-28 23:59:59',
        todayVnYmd: '2026-12-26',
      }),
    ).toEqual([]);
  });

  it('findCsltBatchDuplicates chống trùng lô cho VN (soGiayTo) và NNN (soHoChieu|quocTich, soHc|quocTich)', () => {
    const vnDup = findCsltBatchDuplicates([
      { qt: 291, soGiayTo: '075085000111' },
      { qt: 291, soGiayTo: '075085000222' },
      { qt: 291, soGiayTo: '075085000111' },
    ]);
    expect(vnDup.size).toBe(1);
    expect(vnDup.get(2)?.code).toBe('CSLT_DUPLICATE_IN_BATCH');

    const nnDup = findCsltBatchDuplicates([
      { qt: 0, soHoChieu: 'TESTP88123', quocTich: 'USA' },
      { qt: 0, soHoChieu: 'TESTP88123', quocTich: 'GBR' },
      { qt: 0, soHc: 'testp88123', quocTich: 'usa' },
    ]);
    expect(nnDup.size).toBe(1);
    expect(nnDup.get(2)?.code).toBe('CSLT_DUPLICATE_IN_BATCH');
    expect(nnDup.get(2)?.field).toBe('soHc');

    // Dòng trống giấy tờ bỏ qua không đánh dấu trùng
    const emptyDup = findCsltBatchDuplicates([
      { qt: 291, soGiayTo: '' },
      { qt: 291, soGiayTo: '   ' },
      { qt: 0, soHoChieu: '' },
      { qt: 0, soHoChieu: 'TESTP1', quocTich: 'USA' },
      { qt: 0, soHoChieu: 'TESTP1', quocTich: 'USA' },
    ]);
    expect(emptyDup.size).toBe(1);
    expect(emptyDup.get(4)?.field).toBe('soHoChieu');
  });

  it('26. Phủ đầy đủ nhánh validateCsltCaseStatic, validateCsltDeclare và validateCsltChangeDate (VN & NNN)', () => {
    const baseVn = normalizeHisRowToCsltCase(
      {
        SoBenhAn: 'TESTBA_V1',
        TenBenhNhan: 'TEST NGUYEN VAN A',
        GioiTinh: '0',
        NgaySinh: '1990-05-15',
        LoaiGT: 1,
        SoGiayTo: '075090001234',
        TuNgay: '2026-12-28 08:00:00',
        DenNgay: '2026-12-29 17:00:00',
        Khoa: 'Khoa Noi',
      },
      291,
    );

    // Các lỗi chung (thiếu hoTen, gioiTinh, ngaySinh, soPhong, ngayDen, ngayDi, ngayDi < ngayDen)
    const missingAllCommon = validateCsltCaseStatic({
      ...baseVn,
      hoTen: ' ',
      gioiTinh: 'X',
      ngayThangNamSinhStr: '1990-02-30',
      soPhong: '',
      ngayDenCsltStr: '',
      ngayDiDuKienStr: '',
      noiCuTru: 0,
      lyDoCuTru: 0,
      loaiGiayTo: 99,
      soGiayTo: '',
    }).map((i) => i.code);
    expect(missingAllCommon).toEqual(
      expect.arrayContaining([
        'CSLT_HOTEN_MISSING',
        'CSLT_GIOITINH_INVALID',
        'CSLT_NGAYSINH_INVALID',
        'CSLT_SO_PHONG_MISSING',
        'CSLT_NGAY_DEN_MISSING',
        'CSLT_NGAY_DI_MISSING',
        'CSLT_LOAI_GIAY_TO_INVALID',
        'CSLT_SO_GIAY_TO_MISSING',
        'CSLT_LY_DO_CU_TRU_INVALID',
        'CSLT_NOI_CU_TRU_INVALID',
      ]),
    );

    // Sai định dạng ngày đến/đi & ngày đi trước ngày đến & ký tự đặc biệt khi loaiGiayTo không hợp lệ
    const invalidDatesAndOrder = validateCsltCaseStatic({
      ...baseVn,
      ngayDenCsltStr: '2026-12-29 12:00:00',
      ngayDiDuKienStr: '2026-12-28 12:00:00',
      loaiGiayTo: 99,
      soGiayTo: 'ABC-123!',
    }).map((i) => i.code);
    expect(invalidDatesAndOrder).toContain('CSLT_NGAY_DI_BEFORE_NGAY_DEN');
    expect(invalidDatesAndOrder).toContain('CSLT_SO_GIAY_TO_FORMAT_INVALID');

    const badDateStrings = validateCsltCaseStatic({
      ...baseVn,
      ngayDenCsltStr: 'invalid-dt',
      ngayDiDuKienStr: '2026/12/29',
    }).map((i) => i.code);
    expect(badDateStrings).toContain('CSLT_NGAY_DEN_INVALID');
    expect(badDateStrings).toContain('CSLT_NGAY_DI_INVALID');

    // Kiểm tra từng loại giấy tờ VN 1..8
    const docCases: Array<[number, string, boolean]> = [
      [1, '075090001234', true],
      [1, '07509000123', false],
      [2, '271234567', true],
      [2, '1234567890', false],
      [3, 'GPLX750012345678', true],
      [3, 'A'.repeat(21), false],
      [4, 'P12345678', true],
      [4, 'P1234567890', false],
      [5, 'KS123456', true],
      [6, 'DN4750123456789', true],
      [6, 'B'.repeat(21), false],
      [7, 'DD075090001234', true],
      [8, '075090001234', true],
      [8, '12345', false],
    ];
    for (const [docType, docVal, shouldBeValid] of docCases) {
      const codes = validateCsltCaseStatic({
        ...baseVn,
        loaiGiayTo: docType,
        soGiayTo: docVal,
      }).map((i) => i.code);
      if (shouldBeValid) {
        expect(codes).not.toContain('CSLT_SO_GIAY_TO_FORMAT_INVALID');
      } else {
        expect(codes).toContain('CSLT_SO_GIAY_TO_FORMAT_INVALID');
      }
    }

    // Nhánh NNN thiếu/sai toàn bộ trường bắt buộc
    const baseNn = normalizeHisRowToCsltCase(
      {
        SoBenhAn: 'TESTBANN_V1',
        TenBenhNhan: 'TEST JOHN DOE',
        GioiTinh: '0',
        NgaySinh: '1988-03-04',
        QuocTich: 'USA',
        SoHoChieu: 'TESTP123',
        TuNgay: '2026-12-28 08:00:00',
        DenNgay: '2026-12-29 17:00:00',
        TamTruDen: '2027-01-10',
        Khoa: 'Khoa Ngoai',
      },
      0,
    );
    const badNn = validateCsltCaseStatic({
      ...baseNn,
      quocTich: '',
      soHoChieu: '',
      loaiNgayThangNamSinh: 'M' as unknown as 'D',
      thoiHanTamTruStr: '',
    }).map((i) => i.code);
    expect(badNn).toEqual(
      expect.arrayContaining([
        'CSLT_QUOC_TICH_MISSING',
        'CSLT_SO_HO_CHIEU_MISSING',
        'CSLT_LOAI_NGAY_SINH_INVALID',
        'CSLT_THOI_HAN_TAM_TRU_MISSING',
      ]),
    );

    const badNnFormats = validateCsltCaseStatic({
      ...baseNn,
      soHoChieu: 'PASS 123!',
      thoiHanTamTruStr: '2027-01-10',
    }).map((i) => i.code);
    expect(badNnFormats).toContain('CSLT_SO_HO_CHIEU_FORMAT_INVALID');
    expect(badNnFormats).toContain('CSLT_THOI_HAN_TAM_TRU_INVALID');

    // validateCsltDeclare: quá hạn ngày đi, ngày đến tương lai, hết hạn tạm trú NNN, resolve now
    const declareIssues = validateCsltDeclare(
      {
        ...baseNn,
        ngayDenCsltStr: '2026-12-29 08:00:00',
        ngayDiDuKienStr: '2026-12-26 23:59:59',
        thoiHanTamTruStr: '2026-12-27 23:59:59',
      },
      { now: Date.parse('2026-12-28T03:00:00.000Z') }, // 10:00 VN ngày 2026-12-28
    ).map((i) => i.code);
    expect(declareIssues).toEqual(
      expect.arrayContaining([
        'CSLT_ARRIVAL_IN_FUTURE',
        'CSLT_DEPARTURE_EXPIRED',
        'CSLT_TEMP_STAY_EXPIRED',
      ]),
    );

    // validateCsltChangeDate: các lỗi loại, giấy tờ VN/NNN, thiếu/sai thoiGianStr, <= ngayDi, tamTruVn
    const badChangeVn = validateCsltChangeDate({
      fields: { ...baseVn, loaiGiayTo: 9, soGiayTo: '' },
      status: 'sent',
      loai: 'INVALID',
      todayVnYmd: '2026-12-28',
    }).map((i) => i.code);
    expect(badChangeVn).toEqual(
      expect.arrayContaining([
        'CSLT_DOI_NGAY_LOAI_INVALID',
        'CSLT_LOAI_GIAY_TO_OTHER_NOT_ALLOWED_API',
        'CSLT_SO_GIAY_TO_MISSING',
      ]),
    );

    const badChangeVn2 = validateCsltChangeDate({
      fields: { ...baseVn, loaiGiayTo: 0, soGiayTo: '123' },
      status: 'extended',
      loai: 'GH',
      thoiGianStr: '',
      todayVnYmd: '2026-12-28',
    }).map((i) => i.code);
    expect(badChangeVn2).toContain('CSLT_LOAI_GIAY_TO_INVALID');
    expect(badChangeVn2).toContain('CSLT_EXTEND_TIME_MISSING');

    const badChangeVn3 = validateCsltChangeDate({
      fields: { ...baseVn, loaiGiayTo: 1, soGiayTo: '123' },
      status: 'sent',
      loai: 'GH',
      thoiGianStr: 'bad-time',
      todayVnYmd: '2026-12-28',
    }).map((i) => i.code);
    expect(badChangeVn3).toContain('CSLT_SO_GIAY_TO_FORMAT_INVALID');
    expect(badChangeVn3).toContain('CSLT_EXTEND_TIME_INVALID');

    const badChangeNotAfter = validateCsltChangeDate({
      fields: baseVn,
      status: 'sent',
      loai: 'GH',
      thoiGianStr: '2026-12-29 17:00:00', // bằng ngayDiDuKienStr hiện tại
      todayVnYmd: '2026-12-28',
    }).map((i) => i.code);
    expect(badChangeNotAfter).toContain('CSLT_EXTEND_NOT_AFTER_CURRENT');

    const badChangeNn = validateCsltChangeDate({
      fields: { ...baseNn, soHoChieu: '', quocTich: '' },
      status: 'sent',
      loai: 'GH',
      thoiGianStr: '2026-12-30 23:59:59',
      thoiHanTamTruVnStr: 'not-a-dt',
      todayVnYmd: '2026-12-28',
    }).map((i) => i.code);
    expect(badChangeNn).toEqual(
      expect.arrayContaining([
        'CSLT_SO_HO_CHIEU_MISSING',
        'CSLT_QUOC_TICH_MISSING',
        'CSLT_EXTEND_VN_STAY_INVALID',
      ]),
    );

    const badChangeNnFormat = validateCsltChangeDate({
      fields: { ...baseNn, soHoChieu: 'AB-12!' },
      status: 'sent',
      loai: 'TS',
      todayVnYmd: '2026-12-28',
    }).map((i) => i.code);
    expect(badChangeNnFormat).toContain('CSLT_SO_HO_CHIEU_FORMAT_INVALID');
  });

  it('27. Phủ đầy đủ nhánh ngày giờ, parseDob, danh mục, gộp Non-empty Merge & payload builders', () => {
    const fixedMs = Date.parse('2026-12-28T03:00:00.000Z');
    expect(getVietnamTodayYmd(fixedMs)).toBe('2026-12-28');
    expect(getVietnamYesterdayYmd(fixedMs)).toBe('2026-12-27');
    expect(addCalendarDays('2026-12-28', 4)).toBe('2027-01-01');
    expect(diffCalendarDays('2026-12-28', '2027-01-02')).toBe(5);
    expect(() => addCalendarDays('bad-ymd', 1)).toThrow();
    expect(() => diffCalendarDays('bad-ymd', '2026-12-28')).toThrow();
    expect(parseYmd('2026-02-29')).toBeNull();
    expect(parseCsltDateTime('2026-12-28 25:00:00')).toBeNull();

    // formatDateTimeForCslt & formatDateDMY trên Date, Excel serial, ISO, dd/MM/yyyy, YYYYMMDD, MM/yyyy
    expect(formatDateTimeForCslt(null)).toBe('');
    expect(formatDateTimeForCslt(new Date('invalid'))).toBe('Invalid Date');
    expect(
      formatDateTimeForCslt(new Date(Date.UTC(2026, 11, 28, 0, 0, 0)), '23:59:59'),
    ).toBe('2026-12-28 23:59:59');
    expect(
      formatDateTimeForCslt(new Date(Date.UTC(2026, 11, 28, 9, 15, 30)), '00:00:00'),
    ).toBe('2026-12-28 09:15:30');
    expect(formatDateTimeForCslt(46384, '00:00:00')).toBe('2026-12-28 00:00:00');
    expect(formatDateTimeForCslt(46384.5, '00:00:00')).toBe('2026-12-28 12:00:00');
    expect(formatDateTimeForCslt(0)).toBe('0');
    expect(formatDateTimeForCslt('2026-12-28T01:30:00Z')).toBe('2026-12-28 08:30:00');
    expect(formatDateTimeForCslt('2026-02-30')).toBe('2026-02-30');
    expect(formatDateTimeForCslt('2026-12-28 25:10')).toBe('2026-12-28 25:10');
    expect(formatDateTimeForCslt('28/12/2026 14:20:05')).toBe('2026-12-28 14:20:05');
    expect(formatDateTimeForCslt('31/02/2026')).toBe('31/02/2026');
    expect(formatDateTimeForCslt('28/12/2026 25:00')).toBe('28/12/2026 25:00');
    expect(formatDateTimeForCslt('20261228', '23:59:59')).toBe('2026-12-28 23:59:59');
    expect(formatDateTimeForCslt('20260230')).toBe('20260230');
    expect(formatDateTimeForCslt('khong-hop-le')).toBe('khong-hop-le');

    expect(formatDateDMY(null)).toBe('');
    expect(formatDateDMY(new Date('invalid'))).toBe('Invalid Date');
    expect(formatDateDMY(new Date(Date.UTC(1990, 4, 21)))).toBe('21/05/1990');
    expect(formatDateDMY(1990)).toBe('1990');
    expect(formatDateDMY(33014)).toBe('21/05/1990');
    expect(formatDateDMY('')).toBe('');
    expect(formatDateDMY('1990')).toBe('1990');
    expect(formatDateDMY('5/1990')).toBe('05/1990');
    expect(formatDateDMY('13/1990')).toBe('13/1990');
    expect(formatDateDMY('1990-05-21')).toBe('21/05/1990');
    expect(formatDateDMY('bad-date')).toBe('bad-date');

    // parseDobForCslt
    expect(parseDobForCslt(null)).toEqual({
      dateStr: '',
      precision: 'D',
      display: '',
      rawPrecisionDisplay: '',
    });
    expect(parseDobForCslt(1988).dateStr).toBe('1988-01-01');
    expect(parseDobForCslt(33014, 'Y')).toMatchObject({
      dateStr: '1990-01-01',
      precision: 'Y',
      display: '1990',
    });
    expect(parseDobForCslt(33014, 'M')).toMatchObject({
      dateStr: '1990-01-01',
      precision: 'Y',
      display: '05/1990',
      rawPrecisionDisplay: 'M - Tháng',
    });
    expect(parseDobForCslt(33014, 'D')).toMatchObject({
      dateStr: '1990-05-21',
      precision: 'D',
      display: '21/05/1990',
    });
    expect(parseDobForCslt(new Date('invalid')).dateStr).toBe('Invalid Date');
    expect(parseDobForCslt(new Date(Date.UTC(1990, 4, 21)), 'Y').display).toBe('1990');
    expect(parseDobForCslt(new Date(Date.UTC(1990, 4, 21)), 'M').display).toBe('05/1990');
    expect(parseDobForCslt(new Date(Date.UTC(1990, 4, 21)), 'D').display).toBe('21/05/1990');
    expect(parseDobForCslt('').dateStr).toBe('');
    expect(parseDobForCslt('1800').dateStr).toBe('1800');
    expect(parseDobForCslt('05/1990').rawPrecisionDisplay).toBe('M - Tháng');
    expect(parseDobForCslt('13/1990').dateStr).toBe('13/1990');
    expect(parseDobForCslt('1990-05').display).toBe('05/1990');
    expect(parseDobForCslt('1990-13').dateStr).toBe('1990-13');
    expect(parseDobForCslt('21/05/1990', 'Y').dateStr).toBe('1990-01-01');
    expect(parseDobForCslt('21/05/1990', 'M').display).toBe('05/1990');
    expect(parseDobForCslt('abc', 'M').precision).toBe('Y');

    // normalizeCsltGender, DocType, ResidenceType, StayReason, Nationality, ProvinceAndWard
    expect(normalizeCsltGender(null).code).toBe('');
    expect(normalizeCsltGender(0).code).toBe('M');
    expect(normalizeCsltGender(1).code).toBe('F');
    expect(normalizeCsltGender(9).code).toBe('');
    expect(normalizeCsltGender('').code).toBe('');
    expect(normalizeCsltGender('Male').code).toBe('M');
    expect(normalizeCsltGender('F - nu').code).toBe('F');

    expect(normalizeCsltDocumentType(null).id).toBeNull();
    expect(normalizeCsltDocumentType(1).id).toBe(1);
    expect(normalizeCsltDocumentType(99).id).toBe(99);
    expect(normalizeCsltDocumentType('').id).toBeNull();
    expect(normalizeCsltDocumentType('2 - CMND').id).toBe(2);
    expect(normalizeCsltDocumentType('99 - La').id).toBe(99);
    expect(normalizeCsltDocumentType('Can cuoc cong dan').id).toBe(1);
    expect(normalizeCsltDocumentType('Chung minh nhan dan').id).toBe(2);
    expect(normalizeCsltDocumentType('Giay phep lai xe').id).toBe(3);
    expect(normalizeCsltDocumentType('Ho chieu').id).toBe(4);
    expect(normalizeCsltDocumentType('Giay khai sinh').id).toBe(5);
    expect(normalizeCsltDocumentType('The bao hiem y te').id).toBe(6);
    expect(normalizeCsltDocumentType('So dinh danh').id).toBe(7);
    expect(normalizeCsltDocumentType('The can cuoc').id).toBe(8);
    expect(normalizeCsltDocumentType('Giay to khac').id).toBe(9);
    expect(normalizeCsltDocumentType('Unknown doc').id).toBeNull();

    expect(normalizeCsltResidenceType(null).id).toBeNull();
    expect(normalizeCsltResidenceType(1).id).toBe(1);
    expect(normalizeCsltResidenceType(9).id).toBe(9);
    expect(normalizeCsltResidenceType('').id).toBeNull();
    expect(normalizeCsltResidenceType('2 - Tam tru').id).toBe(2);
    expect(normalizeCsltResidenceType('9 - Khong ro').id).toBe(9);
    expect(normalizeCsltResidenceType('Thuong tru').id).toBe(1);
    expect(normalizeCsltResidenceType('Tam tru').id).toBe(2);
    expect(normalizeCsltResidenceType('Noi o khac').id).toBe(3);
    expect(normalizeCsltResidenceType('La').id).toBeNull();

    expect(normalizeCsltStayReason(null).id).toBe(18);
    expect(normalizeCsltStayReason(19).id).toBe(19);
    expect(normalizeCsltStayReason(99).id).toBe(99);
    expect(normalizeCsltStayReason('').id).toBe(18);
    expect(normalizeCsltStayReason('2 - Cong tac').id).toBe(2);
    expect(normalizeCsltStayReason('99 - La').id).toBe(99);
    expect(normalizeCsltStayReason('Kham benh').id).toBe(18);
    expect(normalizeCsltStayReason('Du lich').id).toBe(1);
    expect(normalizeCsltStayReason('Cong tac').id).toBe(2);
    expect(normalizeCsltStayReason('Hoc tap').id).toBe(3);
    expect(normalizeCsltStayReason('Tham vieng').id).toBe(4);
    expect(normalizeCsltStayReason('Hoi nghi').id).toBe(5);
    expect(normalizeCsltStayReason('Tham than').id).toBe(6);
    expect(normalizeCsltStayReason('Tu thien').id).toBe(7);
    expect(normalizeCsltStayReason('Lao dong').id).toBe(19);
    expect(normalizeCsltStayReason('Khac').id).toBe(20);
    expect(normalizeCsltStayReason('Khong ro').id).toBeNull();

    expect(normalizeCsltNationality('', 291).code).toBe('VNM');
    expect(normalizeCsltNationality('', 0).code).toBe('');
    expect(normalizeCsltNationality('VN - Vietnam', 0)).toEqual({
      code: 'VNM',
      display: 'VNM - Vietnam',
    });
    expect(normalizeCsltNationality('DEU', 0)).toEqual({
      code: 'D',
      display: 'D',
    });
    expect(normalizeCsltNationality('DEU - Germany', 0)).toEqual({
      code: 'D',
      display: 'D - Germany',
    });
    expect(normalizeCsltNationality('VNM', 0).display).toBe('VNM - Viet Nam');
    expect(normalizeCsltNationality('KOR', 0)).toEqual({
      code: 'KOR',
      display: 'KOR',
    });

    expect(normalizeCsltProvinceAndWard('713', '713926041 - Phường Tân Phong')).toMatchObject({
      maTT: '713',
      maPX: '713926041',
    });
    expect(normalizeCsltProvinceAndWard('75', '713926041').maTT).toBe('713');
    expect(normalizeCsltProvinceAndWard('', '713926041').maTT).toBe('713');

    // mergeCsltCaseFields & Payload Builders kèm ảnh Base64 + lyDoChiTiet=20
    const existing = normalizeHisRowToCsltCase(
      {
        SoBenhAn: 'TESTBA_M1',
        TenBenhNhan: 'TEST MERGE',
        GioiTinh: '0',
        NgaySinh: '1990-01-01',
        LoaiGT: 1,
        SoGiayTo: '075090001234',
        NoiCuTru: 1,
        Tinh: '713',
        Xa: '713926041',
        DiaChiChiTiet: '123 Duong A',
        SoDienThoai: '0901234567',
        GhiChu: 'Ghi chu cu',
        TuNgay: '2026-12-28 08:00:00',
        DenNgay: '2026-12-30 23:59:59',
        LyDoLuuTru: 20,
        NhapLyDo: 'Cham soc dac biet',
        Khoa: 'Khoa Noi',
      },
      291,
    );
    existing.anhTruocB64 = 'BASE64_FRONT';
    existing.anhSauB64 = 'BASE64_BACK';
    existing.anhHoChieuB64 = 'BASE64_PP';

    const emptyIncoming = normalizeHisRowToCsltCase(
      { SoBenhAn: 'TESTBA_M1', TenBenhNhan: 'TEST MERGE', Khoa: 'Khoa Noi' },
      291,
    );
    emptyIncoming.lyDoCuTru = null;
    emptyIncoming.lyDoCuTruDisplay = '';
    const mergedKeep = mergeCsltCaseFields(existing, emptyIncoming, {
      overwriteEmpty: false,
    });
    expect(mergedKeep.ngayDiDuKienStr).toBe('2026-12-30 23:59:59');
    expect(mergedKeep.anhTruocB64).toBe('BASE64_FRONT');
    expect(mergedKeep.anhSauB64).toBe('BASE64_BACK');
    expect(mergedKeep.anhHoChieuB64).toBe('BASE64_PP');

    const mergedOverwrite = mergeCsltCaseFields(existing, emptyIncoming, {
      overwriteEmpty: true,
    });
    expect(mergedOverwrite.ngayDiDuKienStr).toBe('');

    const api5 = buildCsltApi5PayloadItem(existing);
    expect(api5.soDienThoai).toBe('0901234567');
    expect(api5.ghiChu).toBe('Ghi chu cu');
    expect(api5.noiCuTru).toBe(1);
    expect(api5.maTT).toBe('713');
    expect(api5.maPX).toBe('713926041');
    expect(api5.diaChi).toBe('123 Duong A');
    expect(api5.lyDoChiTiet).toBe('Cham soc dac biet');
    expect(api5.anhTruocB64).toBe('BASE64_FRONT');
    expect(api5.anhSauB64).toBe('BASE64_BACK');

    const nnWithImg: CsltCaseFields = {
      ...normalizeHisRowToCsltCase(
        {
          SoBenhAn: 'TESTBANN_IMG',
          TenBenhNhan: 'TEST NN IMG',
          GioiTinh: '1',
          NgaySinh: '1992-04-05',
          QuocTich: 'USA',
          SoHoChieu: 'TESTP999',
          TuNgay: '2026-12-28 08:00:00',
          DenNgay: '2026-12-30 23:59:59',
          TamTruDen: '2027-01-15 23:59:59',
          Khoa: 'Khoa Ngoai',
        },
        0,
      ),
      anhHoChieuB64: 'BASE64_PASSPORT',
    };
    const api4 = buildCsltApi4PayloadItem(nnWithImg);
    expect(api4.anhHoChieuB64).toBe('BASE64_PASSPORT');
  });
});
