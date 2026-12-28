import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import {
  GSO2_TO_MATT,
  MATT_NAME_MAP,
  type CsltCaseFields,
} from '@gksk/shared';
import type { CsltCaseRow } from '../db/types.js';
import { AppError } from '../middleware/errorHandler.js';
import {
  buildCsltBcaExcel,
  buildCsltReconcileExcel,
  CSLT_NN_SHEET_NAME,
  CSLT_NN_TEMPLATE_FILENAME,
  CSLT_RECONCILE_NN_SHEET_NAME,
  CSLT_RECONCILE_VN_SHEET_NAME,
  CSLT_VN_SHEET_NAME,
  CSLT_VN_TEMPLATE_FILENAME,
  loadOfflineCsltCatalogs,
  MAX_CSLT_EXCEL_DATA_ROWS,
  MAX_CSLT_EXCEL_FILE_BYTES,
  parseCsltExcelBuffer,
  resolveCsltTemplatesDir,
  resolveProvinceAndWardWithCatalogs,
  sanitizeXlsxDataValidations,
} from './excelTemplate.js';

function makeVnCase(overrides: Partial<CsltCaseFields> = {}): CsltCaseFields {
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
    tenGiayToKhac: 'SHOULD_BE_HIDDEN',
    soGiayTo: '075085000111',
    soHoChieu: '',
    soDienThoai: '0900000111',
    noiCuTru: 1,
    noiCuTruDisplay: '1 - Thường trú',
    maTT: '713',
    tinhDisplay: '713 - Đồng Nai',
    maPX: '713900001',
    xaDisplay: '713900001 - Phường TEST',
    diaChi: '123 Duong Mau TEST',
    ngayDenCsltStr: '2026-12-25 08:15:30',
    ngayDiDuKienStr: '2026-12-28 16:45:10',
    ngayTraPhongStr: '2026-12-28 16:45:10',
    thoiHanTamTruStr: '',
    soPhong: 'Khoa Nội tổng hợp',
    lyDoCuTru: 18,
    lyDoCuTruDisplay: '18 - Chữa bệnh',
    lyDoChiTiet: 'SHOULD_NOT_EXPORT_WHEN_NOT_20',
    ghiChu: 'Ghi chu TEST',
    ...overrides,
  };
}

function makeNnCase(overrides: Partial<CsltCaseFields> = {}): CsltCaseFields {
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
    quocTichDisplay: 'USA - United States of America',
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
    ngayDenCsltStr: '2026-12-25 09:15:45',
    ngayDiDuKienStr: '2026-12-29 12:30:20',
    ngayTraPhongStr: '2026-12-29 12:30:20',
    thoiHanTamTruStr: '2027-01-30 23:59:59',
    soPhong: 'Khoa Cấp cứu',
    lyDoCuTru: null,
    lyDoCuTruDisplay: '',
    lyDoChiTiet: '',
    ghiChu: '',
    ...overrides,
  };
}

function toCaseRow(
  fields: CsltCaseFields,
  overrides: Partial<CsltCaseRow> = {},
): CsltCaseRow {
  return {
    id: 1,
    csltEnv: 'demo',
    recordKey: fields.soBenhAn || 'hash:00000000000000000001',
    soBenhAn: fields.soBenhAn || null,
    qt: fields.qt,
    hoTen: fields.hoTen,
    soGiayTo: fields.qt === 0 ? fields.soHoChieu : fields.soGiayTo,
    khoaId: 22,
    tenKhoa: fields.soPhong,
    ngayDenDate: fields.ngayDenCsltStr.slice(0, 10),
    ngayDiDate: fields.ngayDiDuKienStr.slice(0, 10),
    caseFields: fields,
    caseFieldsJson: JSON.stringify(fields),
    dataSha256: 'a'.repeat(64),
    status: 'unsent',
    previousStatus: null,
    manualEdited: false,
    lastAction: null,
    lastExtendedTo: null,
    lastMessage: null,
    csltId: null,
    batchId: 1,
    batchLabel: 'HIS test',
    firstSentAt: null,
    updatedBy: 'test_user',
    createdAt: '2026-12-25T02:00:00.000Z',
    updatedAt: '2026-12-25T02:00:00.000Z',
    ...overrides,
  };
}

function assertNoForbiddenStringsInWorkbook(wb: ExcelJS.Workbook, forbidden: string[]): void {
  const haystack: string[] = [];
  for (const ws of wb.worksheets) {
    ws.eachRow({ includeEmpty: false }, (row) => {
      row.eachCell({ includeEmpty: false }, (cell) => {
        if (cell.value !== null && cell.value !== undefined) {
          haystack.push(String(cell.value));
        }
      });
    });
  }
  const combined = haystack.join('\n').toUpperCase();
  for (const needle of forbidden) {
    expect(combined).not.toContain(needle.toUpperCase());
  }
}

describe('CSLT Excel Templates & Q25 OOM Guard', () => {
  it('resolveCsltTemplatesDir finds both original BCA templates', () => {
    const dir = resolveCsltTemplatesDir();
    expect(fs.existsSync(path.join(dir, CSLT_VN_TEMPLATE_FILENAME))).toBe(true);
    expect(fs.existsSync(path.join(dir, CSLT_NN_TEMPLATE_FILENAME))).toBe(true);
  });

  it('sanitizeXlsxDataValidations clamps 1048576 -> 2000 and loads tblt_vn_import.xlsx in < 2s (Q25)', async () => {
    const dir = resolveCsltTemplatesDir();
    const rawVn = fs.readFileSync(path.join(dir, CSLT_VN_TEMPLATE_FILENAME));
    const start = performance.now();
    const sanitized = sanitizeXlsxDataValidations(rawVn);
    expect(sanitized).not.toBe(rawVn);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(
      sanitized.buffer.slice(
        sanitized.byteOffset,
        sanitized.byteOffset + sanitized.byteLength,
      ) as ArrayBuffer,
    );
    const elapsedMs = performance.now() - start;

    expect(elapsedMs).toBeLessThan(2000);
    expect(wb.worksheets.map((s) => s.name)).toEqual([
      CSLT_VN_SHEET_NAME,
      'TINH_THANH',
      'PHUONG_XA',
      'DANH_MUC',
    ]);

    const rawNn = fs.readFileSync(path.join(dir, CSLT_NN_TEMPLATE_FILENAME));
    const sanitizedNn = sanitizeXlsxDataValidations(rawNn);
    expect(sanitizedNn).toBe(rawNn);
  });

  it('matches 100% of all 34 target maTT codes in GSO2_TO_MATT against sheet TINH_THANH of tblt_vn_import.xlsx', async () => {
    const catalogs = await loadOfflineCsltCatalogs();
    const sheetMaTTSet = new Set(catalogs.provinces.map((p) => p.maTT));
    const gsoTargetSet = new Set(Object.values(GSO2_TO_MATT));
    const mattNameKeySet = new Set(Object.keys(MATT_NAME_MAP));

    expect(Object.keys(GSO2_TO_MATT)).toHaveLength(63);
    expect(catalogs.provinces).toHaveLength(34);
    expect(gsoTargetSet.size).toBe(34);
    expect(mattNameKeySet.size).toBe(34);

    // Khớp chính xác 100% hai chiều (34/34) giữa GSO2_TO_MATT và sheet TINH_THANH gốc BCA
    const missingInSheet = [...gsoTargetSet].filter((code) => !sheetMaTTSet.has(code));
    const missingInGso = [...sheetMaTTSet].filter((code) => !gsoTargetSet.has(code));
    expect(missingInSheet).toEqual([]);
    expect(missingInGso).toEqual([]);

    // Kiểm tra MATT_NAME_MAP cũng khớp 100% 34 mã tỉnh
    for (const p of catalogs.provinces) {
      expect(MATT_NAME_MAP[p.maTT]).toBe(p.tenTT);
    }

    // Kiểm tra các danh mục phụ đọc sạch (không dính dòng (*) Lưu ý ở dòng 26)
    expect(catalogs.documentTypes).toHaveLength(9);
    expect(catalogs.residenceTypes).toHaveLength(3);
    expect(catalogs.stayReasons).toHaveLength(20);
    expect(catalogs.nationalitiesByCode.get('VNM')).toBe('VNM - Viet Nam');
    expect(catalogs.nationalitiesByCode.get('USA')).toContain('USA -');
    expect(catalogs.wards.length).toBeGreaterThan(3000);
  });

  it('prioritizes live API 7/8 catalogs over offline Excel template and GSO2_TO_MATT fallback', async () => {
    const offline = await loadOfflineCsltCatalogs();

    // Không có live -> lấy theo sheet TINH_THANH gốc BCA (01 -> 101 - TP. Hà Nội)
    const offlineResolved = resolveProvinceAndWardWithCatalogs('01', '101900565', offline);
    expect(offlineResolved.maTT).toBe('101');
    expect(offlineResolved.tinhDisplay).toBe('101 - TP. Hà Nội');
    expect(offlineResolved.maPX).toBe('101900565');
    expect(offlineResolved.xaDisplay).toBe('101900565 - Xã Gia Lâm');

    // Có live API 7/8 -> ưu tiên tên từ API 7/8
    const liveResolved = resolveProvinceAndWardWithCatalogs('75', '713900999', offline, {
      provinces: [{ maTT: '713', tenTT: 'Đồng Nai (API7)' }],
      wardsByMaTT: new Map([
        [
          '713',
          [
            {
              maPhuongXa: '713900999',
              tenPhuongXa: 'Phường Live API8',
              trucThuocTinh: '713',
            },
          ],
        ],
      ]),
    });
    expect(liveResolved.maTT).toBe('713');
    expect(liveResolved.tinhDisplay).toBe('713 - Đồng Nai (API7)');
    expect(liveResolved.maPX).toBe('713900999');
    expect(liveResolved.xaDisplay).toBe('713900999 - Phường Live API8');
  });

  it('exports & round-trips BCA VN Excel (19 cols, 4 sheets, row 4 = "1".."19", data at row 5, zero SoBenhAn/PortalStatus)', async () => {
    const c1 = makeVnCase();
    const c2 = makeVnCase({
      soBenhAn: 'TESTBA260002',
      hoTen: 'TEST TRAN THI BINH',
      gioiTinh: 'F',
      gioiTinhDisplay: 'F - Nữ',
      loaiGiayTo: 9,
      loaiGiayToDisplay: '9 - Giấy Tờ Khác',
      tenGiayToKhac: 'Giay xac nhan TEST',
      soGiayTo: '075192000222',
      lyDoCuTru: 20,
      lyDoCuTruDisplay: '20 - Mục đích khác',
      lyDoChiTiet: 'Tham kham theo yeu cau TEST',
    });

    const t0 = performance.now();
    const buf = await buildCsltBcaExcel(291, [c1, c2]);
    const exportMs = performance.now() - t0;
    expect(exportMs).toBeLessThan(2000);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(
      buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer,
    );

    expect(wb.worksheets.map((s) => s.name)).toEqual([
      CSLT_VN_SHEET_NAME,
      'TINH_THANH',
      'PHUONG_XA',
      'DANH_MUC',
    ]);

    const sheet = wb.getWorksheet(CSLT_VN_SHEET_NAME)!;
    // Dòng 4: chỉ số "1".."19" và đã xóa nền vàng [EXAMPLE]
    for (let col = 1; col <= 19; col += 1) {
      expect(sheet.getRow(4).getCell(col).value).toBe(String(col));
    }
    expect(sheet.getRow(4).getCell(1).fill).toEqual({ type: 'pattern', pattern: 'none' });

    // Dòng 5: bệnh nhân 1 (giữ số 0 đầu, ẩn tenGiayToKhac/lyDoChiTiet khi không phải 9/20)
    const r5 = sheet.getRow(5);
    expect(r5.getCell(2).value).toBe('TEST NGUYEN VAN AN');
    expect(r5.getCell(7).value).toBe('');
    expect(r5.getCell(8).value).toBe('075085000111');
    expect(r5.getCell(8).numFmt).toBe('@');
    expect(r5.getCell(8).font?.name).toBe('Times New Roman');
    expect(r5.getCell(8).font?.size).toBe(11);
    expect(r5.getCell(18).value).toBe('');

    // Dòng 6: bệnh nhân 2 (loaiGiayTo=9 có tenGiayToKhac, lyDoCuTru=20 có lyDoChiTiet)
    const r6 = sheet.getRow(6);
    expect(r6.getCell(7).value).toBe('Giay xac nhan TEST');
    expect(r6.getCell(18).value).toBe('Tham kham theo yeu cau TEST');

    // Khẳng định tuyệt đối không có SoBenhAn hay PortalStatus
    assertNoForbiddenStringsInWorkbook(wb, [
      'TESTBA260001',
      'TESTBA260002',
      'SoBenhAn',
      'SO_BENH_AN',
      'PortalStatus',
      'TRANG_THAI_CONG',
      '[EXAMPLE]',
    ]);

    // Round-trip Import tự nhận diện VN & bỏ qua dòng chỉ số 4
    const parsed = await parseCsltExcelBuffer(buf);
    expect(parsed.sourceType).toBe('excel_bca_vn');
    expect(parsed.qt).toBe(291);
    expect(parsed.skippedSampleRows).toEqual([4]);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0]!.rowNumber).toBe(5);
    expect(parsed.rows[0]!.fields.hoTen).toBe('TEST NGUYEN VAN AN');
    expect(parsed.rows[0]!.fields.soGiayTo).toBe('075085000111');
    expect(parsed.rows[0]!.fields.gioiTinh).toBe('M');
    expect(parsed.rows[1]!.fields.loaiGiayTo).toBe(9);
    expect(parsed.rows[1]!.fields.tenGiayToKhac).toBe('Giay xac nhan TEST');
    expect(parsed.rows[1]!.fields.lyDoCuTru).toBe(20);
    expect(parsed.rows[1]!.fields.lyDoChiTiet).toBe('Tham kham theo yeu cau TEST');
  });

  it('exports & round-trips BCA NNN Excel into sheet "KBTT" starting at row 4 (NOT row 654!)', async () => {
    const c1 = makeNnCase();
    const c2 = makeNnCase({
      soBenhAn: 'TESTBANN0002',
      hoTen: 'TEST MARIA EXAMPLE',
      gioiTinh: 'F',
      gioiTinhDisplay: 'F - Nữ',
      ngayThangNamSinhStr: '1985-01-01',
      ngaySinhDisplay: '05/1985',
      loaiNgayThangNamSinh: 'Y',
      ngaySinhDungDenRaw: 'M - Tháng',
      quocTich: 'D',
      quocTichDisplay: 'D - Germany',
      soHoChieu: 'TESTDE9988',
    });

    const buf = await buildCsltBcaExcel(0, [c1, c2]);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(
      buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer,
    );

    expect(wb.worksheets.map((s) => s.name)).toEqual(['Lookup', CSLT_NN_SHEET_NAME]);
    const kbtt = wb.getWorksheet(CSLT_NN_SHEET_NAME)!;

    // Dòng 3: chỉ số "1".."12" (xóa [TEST] SAMPLE)
    for (let col = 1; col <= 12; col += 1) {
      expect(kbtt.getRow(3).getCell(col).value).toBe(String(col));
    }

    // Dữ liệu ghi ở dòng 4 & dòng 5 (KHÔNG nhảy xuống dòng 654!)
    expect(kbtt.getRow(4).getCell(2).value).toBe('TEST JOHN SAMPLE');
    expect(kbtt.getRow(4).getCell(7).value).toBe('TESTP88123');
    expect(kbtt.getRow(5).getCell(2).value).toBe('TEST MARIA EXAMPLE');
    expect(kbtt.getRow(5).getCell(4).value).toBe('M - Tháng');
    expect(kbtt.getRow(654).getCell(2).value ?? '').toBe('');

    assertNoForbiddenStringsInWorkbook(wb, [
      'TESTBANN0001',
      'TESTBANN0002',
      'SoBenhAn',
      'PortalStatus',
      '[TEST] SAMPLE',
    ]);

    const parsed = await parseCsltExcelBuffer(buf);
    expect(parsed.sourceType).toBe('excel_bca_nn');
    expect(parsed.qt).toBe(0);
    expect(parsed.sheetName).toBe(CSLT_NN_SHEET_NAME);
    expect(parsed.skippedSampleRows).toEqual([3]);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0]!.rowNumber).toBe(4);
    expect(parsed.rows[0]!.fields.soHoChieu).toBe('TESTP88123');
    expect(parsed.rows[1]!.fields.ngaySinhDungDenRaw).toBe('M - Tháng');
    expect(parsed.rows[1]!.fields.loaiNgayThangNamSinh).toBe('Y');
    expect(parsed.rows[1]!.fields.ngayThangNamSinhStr).toBe('1985-01-01');
  });

  it('imports BCA templates with patient data directly on row 4 (VN) / row 3 (NNN) and skips original [EXAMPLE]/[TEST] rows (Q21)', async () => {
    const dir = resolveCsltTemplatesDir();

    // 1. Mẫu gốc có dòng [EXAMPLE] (VN) / [TEST] SAMPLE (NNN) -> tự bỏ qua ra 0 dòng
    const origVnParsed = await parseCsltExcelBuffer(
      fs.readFileSync(path.join(dir, CSLT_VN_TEMPLATE_FILENAME)),
    );
    expect(origVnParsed.rows).toHaveLength(0);
    expect(origVnParsed.skippedSampleRows).toEqual([4]);

    const origNnParsed = await parseCsltExcelBuffer(
      fs.readFileSync(path.join(dir, CSLT_NN_TEMPLATE_FILENAME)),
    );
    expect(origNnParsed.rows).toHaveLength(0);
    expect(origNnParsed.skippedSampleRows).toEqual([3]);

    // 2. Nhân viên xóa dòng mẫu và gõ bệnh nhân TEST (không ngoặc vuông) ngay dòng 4 VN
    const directVnWb = new ExcelJS.Workbook();
    const vnWs = directVnWb.addWorksheet(CSLT_VN_SHEET_NAME);
    vnWs.getRow(2).getCell(1).value = 'STT';
    const vnRow4 = vnWs.getRow(4);
    [
      '1',
      'TEST NGUYEN DONG BON',
      '01/02/1990',
      'M - Nam',
      'VNM - Viet Nam',
      '1 - Thẻ CCCD',
      '',
      '075090001234',
      '',
      '1 - Thường trú',
      '713 - Đồng Nai',
      '',
      'Dia chi TEST',
      '26/12/2026',
      '28/12/2026',
      'Khoa Nội tổng hợp',
      '18 - Chữa bệnh',
      '',
      '',
    ].forEach((val, idx) => {
      vnRow4.getCell(idx + 1).value = val;
    });
    const directVnBuf = Buffer.from(await directVnWb.xlsx.writeBuffer());
    const directVnParsed = await parseCsltExcelBuffer(directVnBuf);
    expect(directVnParsed.rows).toHaveLength(1);
    expect(directVnParsed.skippedSampleRows).toEqual([]);
    expect(directVnParsed.rows[0]!.rowNumber).toBe(4);
    expect(directVnParsed.rows[0]!.fields.hoTen).toBe('TEST NGUYEN DONG BON');

    // 3. Nhân viên xóa dòng mẫu và gõ bệnh nhân ngay dòng 3 NNN (sheet 1 là Lookup, sheet 2 là KBTT)
    const directNnWb = new ExcelJS.Workbook();
    directNnWb.addWorksheet('Lookup');
    const nnWs = directNnWb.addWorksheet(CSLT_NN_SHEET_NAME);
    nnWs.getRow(2).getCell(1).value = 'STT';
    const nnRow3 = nnWs.getRow(3);
    [
      '1',
      'TEST ALEX DONG BA',
      '15/06/1991',
      'D - Ngày',
      'M - Nam',
      'USA - United States of America',
      'TESTA3333',
      'Khoa Cấp cứu',
      '26/12/2026',
      '28/12/2026',
      '28/12/2026',
      '30/01/2027',
    ].forEach((val, idx) => {
      nnRow3.getCell(idx + 1).value = val;
    });
    const directNnBuf = Buffer.from(await directNnWb.xlsx.writeBuffer());
    const directNnParsed = await parseCsltExcelBuffer(directNnBuf);
    expect(directNnParsed.rows).toHaveLength(1);
    expect(directNnParsed.skippedSampleRows).toEqual([]);
    expect(directNnParsed.rows[0]!.rowNumber).toBe(3);
    expect(directNnParsed.rows[0]!.fields.soHoChieu).toBe('TESTA3333');
  });

  it('exports & round-trips Reconcile Excel preserving SO_BENH_AN and exact HH:mm:ss timestamps', async () => {
    const vnFields = makeVnCase();
    const vnBuf = await buildCsltReconcileExcel(291, [
      toCaseRow(vnFields, { status: 'sent', lastAction: 'declare', lastMessage: 'OK' }),
    ]);

    const vnParsed = await parseCsltExcelBuffer(vnBuf);
    expect(vnParsed.sourceType).toBe('excel_reconcile');
    expect(vnParsed.sheetName).toBe(CSLT_RECONCILE_VN_SHEET_NAME);
    expect(vnParsed.qt).toBe(291);
    expect(vnParsed.ignoredColumns).toContain('TRANG_THAI_CONG');
    expect(vnParsed.ignoredColumns).toContain('CHI_TIET_LOI_PHAN_HOI');
    expect(vnParsed.rows[0]!.fields.soBenhAn).toBe('TESTBA260001');
    expect(vnParsed.rows[0]!.fields.ngayDenCsltStr).toBe('2026-12-25 08:15:30');
    expect(vnParsed.rows[0]!.fields.ngayDiDuKienStr).toBe('2026-12-28 16:45:10');

    // NNN reconcile round-trip (giữ thoiHanTamTruStr HH:mm:ss)
    const nnFields = makeNnCase();
    const nnBuf = await buildCsltReconcileExcel(0, [
      toCaseRow(nnFields, {
        id: 2,
        qt: 0,
        status: 'extended',
        lastAction: 'extend',
        lastExtendedTo: '2026-12-30 18:00:00',
      }),
    ]);

    const nnParsed = await parseCsltExcelBuffer(nnBuf);
    expect(nnParsed.sourceType).toBe('excel_reconcile');
    expect(nnParsed.sheetName).toBe(CSLT_RECONCILE_NN_SHEET_NAME);
    expect(nnParsed.qt).toBe(0);
    expect(nnParsed.rows[0]!.fields.soBenhAn).toBe('TESTBANN0001');
    expect(nnParsed.rows[0]!.fields.ngayDenCsltStr).toBe('2026-12-25 09:15:45');
    expect(nnParsed.rows[0]!.fields.thoiHanTamTruStr).toBe('2027-01-30 23:59:59');

    // Nếu nhân viên sửa NGAY_DI_DU_KIEN sang ngày khác -> ưu tiên ngày mới sửa
    const editWb = new ExcelJS.Workbook();
    await editWb.xlsx.load(
      vnBuf.buffer.slice(vnBuf.byteOffset, vnBuf.byteOffset + vnBuf.byteLength) as ArrayBuffer,
    );
    const editSheet = editWb.getWorksheet(CSLT_RECONCILE_VN_SHEET_NAME)!;
    // Cột 15 = NGAY_DI_DU_KIEN
    editSheet.getRow(2).getCell(15).value = '30/12/2026';
    const editedBuf = Buffer.from(await editWb.xlsx.writeBuffer());
    const editedParsed = await parseCsltExcelBuffer(editedBuf);
    expect(editedParsed.rows[0]!.fields.ngayDiDuKienStr).toBe('2026-12-30 23:59:59');
    expect(editedParsed.rows[0]!.fields.ngayDenCsltStr).toBe('2026-12-25 08:15:30');
  });

  it('rejects empty files, > 5 MB, wrong magic bytes, unknown sheet, and > 2000 rows', async () => {
    await expect(parseCsltExcelBuffer(Buffer.alloc(0))).rejects.toMatchObject({
      httpStatus: 400,
      code: 'EMPTY_EXCEL_FILE',
    });

    const oversize = Buffer.alloc(MAX_CSLT_EXCEL_FILE_BYTES + 1, 0x50);
    await expect(parseCsltExcelBuffer(oversize)).rejects.toMatchObject({
      httpStatus: 413,
      code: 'EXCEL_FILE_TOO_LARGE',
    });

    const fakeXlsx = Buffer.from('not,a,zip,file', 'utf8');
    await expect(parseCsltExcelBuffer(fakeXlsx)).rejects.toMatchObject({
      httpStatus: 415,
      code: 'INVALID_EXCEL_FORMAT',
    });

    const unknownWb = new ExcelJS.Workbook();
    unknownWb.addWorksheet('SheetKhac');
    const unknownBuf = Buffer.from(await unknownWb.xlsx.writeBuffer());
    await expect(parseCsltExcelBuffer(unknownBuf)).rejects.toBeInstanceOf(AppError);
    await expect(parseCsltExcelBuffer(unknownBuf)).rejects.toMatchObject({
      httpStatus: 400,
      code: 'CSLT_EXCEL_UNKNOWN_TEMPLATE',
    });

    // Vượt quá 2.000 dòng dữ liệu
    const bigWb = new ExcelJS.Workbook();
    const ws = bigWb.addWorksheet(CSLT_NN_SHEET_NAME);
    ws.getRow(2).getCell(1).value = 'STT';
    for (let i = 0; i < MAX_CSLT_EXCEL_DATA_ROWS + 1; i += 1) {
      const r = ws.getRow(3 + i);
      r.getCell(1).value = String(i + 1);
      r.getCell(2).value = `TEST GUEST ${i + 1}`;
      r.getCell(7).value = `TESTP${i + 1}`;
    }
    const bigBuf = Buffer.from(await bigWb.xlsx.writeBuffer());
    await expect(parseCsltExcelBuffer(bigBuf)).rejects.toMatchObject({
      httpStatus: 400,
      code: 'EXCEL_TOO_MANY_ROWS',
    });
  });
});
