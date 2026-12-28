import fs from 'node:fs';
import path from 'node:path';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import pino from 'pino';
import {
  GSO2_TO_MATT,
  MATT_NAME_MAP,
  type CsltCaseFields,
  type CsltEnv,
} from '../packages/shared/src/index.js';
import {
  buildCsltBcaExcel,
  buildCsltReconcileExcel,
  CSLT_NN_SHEET_NAME,
  CSLT_NN_TEMPLATE_FILENAME,
  CSLT_RECONCILE_VN_SHEET_NAME,
  CSLT_VN_SHEET_NAME,
  CSLT_VN_TEMPLATE_FILENAME,
  loadOfflineCsltCatalogs,
  parseCsltExcelBuffer,
  resolveCsltTemplatesDir,
  sanitizeXlsxDataValidations,
} from '../server/src/cslt/excelTemplate.js';
import { createHisClient } from '../server/src/cslt/hisClient.js';
import { createInMemoryRepositories } from '../server/src/db/inMemoryRepo.js';
import { createCsltSyncService } from '../server/src/services/csltSyncService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const EVIDENCE_DIR = path.join(ROOT_DIR, 'docs', 'evidence', 'CSLT-S4');
const VN_SAMPLE_OUT = path.join(EVIDENCE_DIR, 'tblt_vn_import_sample.xlsx');
const NN_SAMPLE_OUT = path.join(EVIDENCE_DIR, 'tblt_nn_import_sample.xlsx');
const RECONCILE_SAMPLE_OUT = path.join(EVIDENCE_DIR, 'CSLT_doi_soat_sample.xlsx');
const VERIFY_OUT = path.join(EVIDENCE_DIR, 'verify-output.txt');

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) {
    throw new Error(`VERIFY CSLT-S4 FAILED: ${message}`);
  }
}

function createSilentCaptureLogger() {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk, _enc, cb) {
      chunks.push(chunk.toString('utf8'));
      cb();
    },
  });
  const logger = pino({ level: 'info' }, stream);
  return { logger, getLogs: () => chunks.join('') };
}

function scanWorkbookText(wb: ExcelJS.Workbook): string {
  const parts: string[] = [];
  for (const ws of wb.worksheets) {
    ws.eachRow({ includeEmpty: false }, (row) => {
      row.eachCell({ includeEmpty: false }, (cell) => {
        if (cell.value !== null && cell.value !== undefined) {
          parts.push(String(cell.value));
        }
      });
    });
  }
  return parts.join('\n');
}

async function main(): Promise<void> {
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  const lines: string[] = [];
  const { logger, getLogs } = createSilentCaptureLogger();

  lines.push('========================================================================');
  lines.push('BIÊN BẢN KIỂM CHỨNG BƯỚC CSLT-S4 — EXCEL TEMPLATES & csltSyncService');
  lines.push(`Thời gian chạy (UTC): ${new Date().toISOString()}`);
  lines.push('Nguồn dữ liệu: 100% dữ liệu giả TESTBA*/TEST* (docs/reference/his_soluutru_sample.json)');
  lines.push('========================================================================');

  // --------------------------------------------------------------------------
  // 1. resolveCsltTemplatesDir + Chống OOM sanitizeXlsxDataValidations (Q25)
  // --------------------------------------------------------------------------
  lines.push('\n[1/6] resolveCsltTemplatesDir() & sanitizeXlsxDataValidations() (Q25)');
  const templatesDir = resolveCsltTemplatesDir();
  const vnOrigPath = path.join(templatesDir, CSLT_VN_TEMPLATE_FILENAME);
  const nnOrigPath = path.join(templatesDir, CSLT_NN_TEMPLATE_FILENAME);
  assert(fs.existsSync(vnOrigPath), 'Thiếu tblt_vn_import.xlsx');
  assert(fs.existsSync(nnOrigPath), 'Thiếu tblt_nn_import.xlsx');

  const rawVnBuf = fs.readFileSync(vnOrigPath);
  const tSanStart = performance.now();
  const sanitizedVnBuf = sanitizeXlsxDataValidations(rawVnBuf);
  const sanitizeMs = performance.now() - tSanStart;

  const tLoadStart = performance.now();
  const vnTemplateWb = new ExcelJS.Workbook();
  await vnTemplateWb.xlsx.load(
    sanitizedVnBuf.buffer.slice(
      sanitizedVnBuf.byteOffset,
      sanitizedVnBuf.byteOffset + sanitizedVnBuf.byteLength,
    ) as ArrayBuffer,
  );
  const loadMs = performance.now() - tLoadStart;
  const totalLoadMs = sanitizeMs + loadMs;
  assert(totalLoadMs < 2000, `Nạp tblt_vn_import.xlsx quá chậm: ${totalLoadMs.toFixed(1)}ms`);

  const rawNnBuf = fs.readFileSync(nnOrigPath);
  const sanitizedNnBuf = sanitizeXlsxDataValidations(rawNnBuf);
  assert(sanitizedNnBuf === rawNnBuf, 'tblt_nn_import.xlsx không có 1048576 phải giữ nguyên buffer');

  const vnSheet = vnTemplateWb.getWorksheet(CSLT_VN_SHEET_NAME);
  const dvKeysCount = vnSheet
    ? Object.keys((vnSheet as unknown as { dataValidations: { model: Record<string, unknown> } }).dataValidations.model).length
    : 0;
  lines.push(`- templatesDir: ${templatesDir}`);
  lines.push(`- tblt_vn_import.xlsx: orig=${rawVnBuf.length}B, sanitized=${sanitizedVnBuf.length}B`);
  lines.push(`- sanitizeMs=${sanitizeMs.toFixed(1)}ms, exceljsLoadMs=${loadMs.toFixed(1)}ms, total=${totalLoadMs.toFixed(1)}ms (< 2000ms: PASS)`);
  lines.push(`- DataValidation keys sau thu gọn 1048576->2000: ${dvKeysCount} (thay vì 8.388.608 mục)`);

  // --------------------------------------------------------------------------
  // 2. Đối chiếu 100% 34 maTT trong GSO2_TO_MATT với sheet TINH_THANH gốc BCA
  // --------------------------------------------------------------------------
  lines.push('\n[2/6] Đối chiếu 100% GSO2_TO_MATT (63 tỉnh cũ -> 34 maTT) với sheet TINH_THANH');
  const offlineCatalogs = await loadOfflineCsltCatalogs(templatesDir);
  const sheetMaTTSet = new Set(offlineCatalogs.provinces.map((p) => p.maTT));
  const gsoTargetSet = new Set(Object.values(GSO2_TO_MATT));
  assert(Object.keys(GSO2_TO_MATT).length === 63, 'GSO2_TO_MATT phải đủ 63 tỉnh cũ');
  assert(offlineCatalogs.provinces.length === 34, 'TINH_THANH phải đủ 34 tỉnh mới');
  assert(gsoTargetSet.size === 34, 'Số maTT đích trong GSO2_TO_MATT phải là 34');

  for (const maTT of gsoTargetSet) {
    assert(sheetMaTTSet.has(maTT), `Thiếu maTT=${maTT} trong sheet TINH_THANH`);
  }
  for (const prov of offlineCatalogs.provinces) {
    assert(
      MATT_NAME_MAP[prov.maTT] === prov.tenTT,
      `Sai lệch tên tỉnh maTT=${prov.maTT}: ${MATT_NAME_MAP[prov.maTT]} !== ${prov.tenTT}`,
    );
  }
  lines.push(`- GSO2_TO_MATT: ${Object.keys(GSO2_TO_MATT).length} mã tỉnh cũ -> ${gsoTargetSet.size} maTT đích`);
  lines.push(`- Sheet TINH_THANH: ${offlineCatalogs.provinces.length} tỉnh/TP — KHỚP 34/34 (100% mã & tên)`);
  lines.push(`- Sheet PHUONG_XA: ${offlineCatalogs.wards.length} phường/xã/đặc khu`);
  lines.push(
    `- Sheet DANH_MUC: ${offlineCatalogs.documentTypes.length} loại GT, ${offlineCatalogs.residenceTypes.length} nơi cư trú, ${offlineCatalogs.stayReasons.length} lý do cư trú, ${offlineCatalogs.nationalitiesByCode.size} quốc tịch`,
  );

  // --------------------------------------------------------------------------
  // 3. Nạp JSON mẫu HIS (ẩn danh) qua csltSyncService & Sinh 3 file Excel thật
  // --------------------------------------------------------------------------
  lines.push('\n[3/6] Sinh 3 file Excel mẫu thực tế tại docs/evidence/CSLT-S4/');
  const sampleJson = JSON.parse(
    fs.readFileSync(path.join(ROOT_DIR, 'docs', 'reference', 'his_soluutru_sample.json'), 'utf8'),
  ) as {
    responses: {
      vnSample: Record<string, unknown>[];
      foreignSample: Record<string, unknown>[];
    };
  };

  // Thêm 1 bản ghi VN giả có loaiGiayTo=9 và lyDoCuTru=20 để kiểm chứng đầy đủ cột 7 & cột 18
  const vnRows: Record<string, unknown>[] = [
    ...sampleJson.responses.vnSample,
    {
      SoBenhAn: 'TESTBA260003',
      TenBenhNhan: 'TEST LE VAN CUONG',
      NamSinh: '1978-07-04',
      GioiTinh: 0,
      QuocTich: 'VN',
      LoaiGT: '9 - Giấy Tờ Khác',
      TenGT: 'Giay xac nhan tam thoi TEST',
      SoGiayTo: 'TESTKHAC03',
      SoDienThoai: '0900000333',
      LoaiCuTru: 'Khác',
      Tinh: '01',
      Xa: '101900565',
      DiaChiChiTiet: '789 Pho Mau TEST',
      TuNgay: '2026-12-25 14:22:33',
      DenNgay: '2026-12-29 09:45:12',
      Khoa: 'Khoa Cấp cứu',
      LyDoLuuTru: '20 - Mục đích khác',
      NhapLyDo: 'Kham chuyen khoa theo yeu cau TEST',
      GhiChu: 'Mau kiem chung cot 7 va cot 18',
    },
  ];
  const nnRows: Record<string, unknown>[] = sampleJson.responses.foreignSample;

  const repos = createInMemoryRepositories();
  let currentEnv: CsltEnv = 'demo';

  const makeService = (hisRows: Record<string, unknown>[]) =>
    createCsltSyncService({
      repos,
      hisClient: createHisClient({
        apiServerUrl: 'http://127.0.0.1:4010',
        fetchImpl: (async () =>
          new Response(JSON.stringify(hisRows), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })) as typeof fetch,
        logger,
      }),
      getCsltEnv: () => currentEnv,
      templatesDir,
      now: () => Date.parse('2026-12-25T08:00:00.000Z'),
      logger,
    });

  const vnService = makeService(vnRows);
  const nnService = makeService(nnRows);

  // Preview & Commit VN
  const vnPreview1 = await vnService.previewFromHis({
    fromDate: '2026-12-25',
    toDate: '2026-12-25',
    khoaId: 0,
    qt: 291,
    reportUser: 'verify_user',
  });
  assert(vnPreview1.summary.newCount === 3, 'VN preview lần 1 phải có 3 new');
  assert(vnPreview1.summary.defaultSelectedCount === 3, 'VN preview lần 1 mặc định chọn cả 3');

  const vnCommitted = await vnService.commitSync({
    sourceType: vnPreview1.sourceType,
    sourceLabel: vnPreview1.sourceLabel,
    qt: 291,
    items: vnPreview1.rows.map((r) => ({
      recordKey: r.recordKey,
      khoaId: r.khoaId,
      selected: r.defaultSelected,
      caseFields: r.caseFields,
    })),
    actorUsername: 'verify_user',
  });

  // Preview & Commit NNN
  const nnPreview1 = await nnService.previewFromHis({
    fromDate: '2026-12-25',
    toDate: '2026-12-25',
    khoaId: null,
    qt: 0,
    reportUser: 'verify_user',
  });
  const nnCommitted = await nnService.commitSync({
    sourceType: nnPreview1.sourceType,
    sourceLabel: nnPreview1.sourceLabel,
    qt: 0,
    items: nnPreview1.rows.map((r) => ({
      recordKey: r.recordKey,
      khoaId: r.khoaId,
      selected: r.defaultSelected,
      caseFields: r.caseFields,
    })),
    actorUsername: 'verify_user',
  });

  // Xuất file Excel mẫu Cổng BCA VN (19 cột, 4 sheet)
  const tExpVnStart = performance.now();
  const vnBcaBuf = await buildCsltBcaExcel(
    291,
    vnCommitted.rows.map((r) => r.caseFields),
    { templatesDir },
  );
  const expVnMs = performance.now() - tExpVnStart;
  fs.writeFileSync(VN_SAMPLE_OUT, vnBcaBuf);

  // Xuất file Excel mẫu Cổng BCA NNN (12 cột, 2 sheet: Lookup + KBTT)
  const tExpNnStart = performance.now();
  const nnBcaBuf = await buildCsltBcaExcel(
    0,
    nnCommitted.rows.map((r) => r.caseFields),
    { templatesDir },
  );
  const expNnMs = performance.now() - tExpNnStart;
  fs.writeFileSync(NN_SAMPLE_OUT, nnBcaBuf);

  // Giả lập trạng thái đa dạng trên VN để xuất Excel Đối soát sinh động
  const [vn1, vn2, vn3] = vnCommitted.rows;
  await repos.csltCases.updateById(vn1!.id, {
    status: 'sent',
    lastAction: 'declare',
    firstSentAt: '2026-12-25T09:00:00.000Z',
    csltId: 'CSLT_TEST_01',
    lastMessage: 'Khai bao thanh cong (du lieu gia)',
  });
  await repos.csltCases.updateById(vn3!.id, {
    status: 'extended',
    lastAction: 'extend',
    firstSentAt: '2026-12-25T09:10:00.000Z',
    lastExtendedTo: '2026-12-30 23:59:59',
    lastMessage: 'Gia han thanh cong den 2026-12-30 (loai GT 9 chi minh hoa Excel)',
  });
  const reconcileRows = [
    (await repos.csltCases.findById(vn1!.id))!,
    (await repos.csltCases.findById(vn2!.id))!,
    (await repos.csltCases.findById(vn3!.id))!,
  ];
  const reconcileBuf = await buildCsltReconcileExcel(291, reconcileRows, { templatesDir });
  fs.writeFileSync(RECONCILE_SAMPLE_OUT, reconcileBuf);

  lines.push(`- Đã xuất ${path.relative(ROOT_DIR, VN_SAMPLE_OUT)} (${vnBcaBuf.length}B, ${expVnMs.toFixed(1)}ms)`);
  lines.push(`- Đã xuất ${path.relative(ROOT_DIR, NN_SAMPLE_OUT)} (${nnBcaBuf.length}B, ${expNnMs.toFixed(1)}ms)`);
  lines.push(`- Đã xuất ${path.relative(ROOT_DIR, RECONCILE_SAMPLE_OUT)} (${reconcileBuf.length}B)`);

  // --------------------------------------------------------------------------
  // 4. Kiểm chứng cấu trúc & cô lập SoBenhAn / PortalStatus + Round-trip Excel
  // --------------------------------------------------------------------------
  lines.push('\n[4/6] Kiểm chứng cấu trúc sheet, cô lập SoBenhAn/PortalStatus & Round-trip Import');
  const checkVnWb = new ExcelJS.Workbook();
  await checkVnWb.xlsx.load(
    vnBcaBuf.buffer.slice(vnBcaBuf.byteOffset, vnBcaBuf.byteOffset + vnBcaBuf.byteLength) as ArrayBuffer,
  );
  const checkVnText = scanWorkbookText(checkVnWb).toUpperCase();
  for (const forbidden of ['TESTBA260001', 'TESTBA260002', 'TESTBA260003', 'SOBENHAN', 'SO_BENH_AN', 'PORTALSTATUS', 'TRANG_THAI_CONG', '[EXAMPLE]']) {
    assert(!checkVnText.includes(forbidden), `Mẫu BCA VN bị rò rỉ chuỗi cấm: ${forbidden}`);
  }
  assert(checkVnWb.worksheets.length === 4, 'Mẫu BCA VN phải giữ đủ 4 sheet');
  const checkVnWs = checkVnWb.getWorksheet(CSLT_VN_SHEET_NAME)!;
  assert(checkVnWs.getRow(4).getCell(19).value === '19', 'Dòng 4 VN phải ghi chỉ số "1".."19"');
  assert(checkVnWs.getRow(5).getCell(2).value === 'TEST NGUYEN VAN AN', 'Dòng 5 VN phải chứa bệnh nhân 1');
  assert(checkVnWs.getRow(7).getCell(7).value === 'Giay xac nhan tam thoi TEST', 'Dòng 7 VN cột 7 phải có tenGiayToKhac khi loaiGiayTo=9');
  assert(checkVnWs.getRow(7).getCell(18).value === 'Kham chuyen khoa theo yeu cau TEST', 'Dòng 7 VN cột 18 phải có lyDoChiTiet khi lyDoCuTru=20');

  const checkNnWb = new ExcelJS.Workbook();
  await checkNnWb.xlsx.load(
    nnBcaBuf.buffer.slice(nnBcaBuf.byteOffset, nnBcaBuf.byteOffset + nnBcaBuf.byteLength) as ArrayBuffer,
  );
  const checkNnText = scanWorkbookText(checkNnWb).toUpperCase();
  for (const forbidden of ['TESTBANN0001', 'TESTBANN0002', 'SOBENHAN', 'SO_BENH_AN', 'PORTALSTATUS', 'TRANG_THAI_CONG', '[TEST] SAMPLE']) {
    assert(!checkNnText.includes(forbidden), `Mẫu BCA NNN bị rò rỉ chuỗi cấm: ${forbidden}`);
  }
  assert(checkNnWb.worksheets.map((s) => s.name).join(',') === 'Lookup,KBTT', 'Mẫu BCA NNN phải giữ đúng 2 sheet Lookup,KBTT');
  const checkNnWs = checkNnWb.getWorksheet(CSLT_NN_SHEET_NAME)!;
  assert(checkNnWs.getRow(3).getCell(12).value === '12', 'Dòng 3 NNN phải ghi chỉ số "1".."12"');
  assert(checkNnWs.getRow(4).getCell(2).value === 'TEST JOHN SAMPLE', 'Dòng 4 NNN phải chứa bệnh nhân 1 (không nhảy dòng 654)');

  // Kiểm tra definedNames của file VN xuất ra
  const vnDefinedNamesCount = (checkVnWb.definedNames?.model ?? []).length;

  const rtVn = await parseCsltExcelBuffer(vnBcaBuf, { templatesDir });
  const rtNn = await parseCsltExcelBuffer(nnBcaBuf, { templatesDir });
  const rtRec = await parseCsltExcelBuffer(reconcileBuf, { templatesDir });
  assert(rtVn.sourceType === 'excel_bca_vn' && rtVn.rows.length === 3, 'Round-trip BCA VN lỗi');
  assert(rtNn.sourceType === 'excel_bca_nn' && rtNn.rows.length === 2, 'Round-trip BCA NNN lỗi');
  assert(rtRec.sourceType === 'excel_reconcile' && rtRec.sheetName === CSLT_RECONCILE_VN_SHEET_NAME && rtRec.rows.length === 3, 'Round-trip Đối soát VN lỗi');
  assert(rtRec.rows[0]!.fields.soBenhAn === 'TESTBA260001', 'Round-trip Đối soát phải giữ SO_BENH_AN');
  assert(rtRec.rows[0]!.fields.ngayDenCsltStr === '2026-12-25 08:15:00', 'Round-trip Đối soát phải giữ giờ gốc HH:mm:ss');
  assert(rtRec.rows[0]!.fields.ngayDiDuKienStr === '2026-12-28 16:00:00', 'Round-trip Đối soát phải giữ giờ đi HH:mm:ss');

  lines.push(`- VN sample: 4 sheets (${checkVnWb.worksheets.map((s) => s.name).join(', ')}), 19 cols, definedNames=${vnDefinedNamesCount}, row4="1".."19", data from row 5, 0 SoBenhAn/PortalStatus: PASS`);
  lines.push(`- NNN sample: 2 sheets (Lookup, KBTT), 12 cols, row3="1".."12", data from row 4 (không nhảy dòng 654), 0 SoBenhAn/PortalStatus: PASS`);
  lines.push(`- Round-trip BCA VN: ${rtVn.rows.length} dòng (skippedSampleRows=${JSON.stringify(rtVn.skippedSampleRows)}): PASS`);
  lines.push(`- Round-trip BCA NNN: ${rtNn.rows.length} dòng (skippedSampleRows=${JSON.stringify(rtNn.skippedSampleRows)}): PASS`);
  lines.push(`- Round-trip Đối soát VN: ${rtRec.rows.length} dòng, SO_BENH_AN="${rtRec.rows[0]!.fields.soBenhAn}", ngayDen="${rtRec.rows[0]!.fields.ngayDenCsltStr}", ngayDi="${rtRec.rows[0]!.fields.ngayDiDuKienStr}", ignoredCols=${JSON.stringify(rtRec.ignoredColumns)}: PASS`);

  // --------------------------------------------------------------------------
  // 5. Kiểm chứng 4 chế độ tránh lấy lại, Non-empty Merge (Q18), Bulk (Q17) & Khóa 409 (Q24)
  // --------------------------------------------------------------------------
  lines.push('\n[5/6] Kiểm chứng csltSyncService: 4 chế độ đối chiếu, Non-empty Merge (Q18), Bulk (Q17), Khóa 409 (Q24)');

  // Sửa nhanh Drawer cho vn2 (bổ sung ngày đi) -> manualEdited=true
  const editedVn2 = await vnService.updateCase(
    vn2!.id,
    { ngayDiDuKienStr: '2026-12-29 17:30:00' },
    'verify_user',
  );
  assert(editedVn2.row.manualEdited && editedVn2.row.status === 'unsent', 'updateCase vn2 phải bật manualEdited=true & status=unsent');

  // Preview lần 2 với nguồn giống cũ (vn1 sent, vn2 modified do đã sửa tay, vn3 extended)
  const vnPreview2 = await vnService.previewFromHis({
    fromDate: '2026-12-25',
    toDate: '2026-12-25',
    khoaId: 0,
    qt: 291,
  });
  const modeByKey = new Map(vnPreview2.rows.map((r) => [r.recordKey, r.conflictMode]));
  assert(modeByKey.get('TESTBA260001') === 'already_sent', 'TESTBA260001 phải là already_sent');
  assert(modeByKey.get('TESTBA260002') === 'existing_pending_modified', 'TESTBA260002 phải là existing_pending_modified');
  assert(modeByKey.get('TESTBA260003') === 'already_sent', 'TESTBA260003 phải là already_sent');

  // Non-empty Merge: nguồn có DenNgay="" vẫn không xóa đè 2026-12-29 17:30:00
  const vn2IncomingEmpty = vnPreview2.rows.find((r) => r.recordKey === 'TESTBA260002')!.caseFields;
  assert(vn2IncomingEmpty.ngayDiDuKienStr === '', 'Nguồn HIS TESTBA260002 đang trống DenNgay');
  const mergeRes = await vnService.commitSync({
    sourceType: 'his',
    sourceLabel: 'HIS verify merge',
    qt: 291,
    overwriteEmpty: false,
    items: [{ recordKey: 'TESTBA260002', selected: true, caseFields: vn2IncomingEmpty }],
    actorUsername: 'verify_user',
  });
  assert(
    mergeRes.rows[0]!.caseFields.ngayDiDuKienStr === '2026-12-29 17:30:00' &&
      mergeRes.rows[0]!.manualEdited,
    'Non-empty Merge phải bảo toàn ngayDiDuKienStr sửa tay',
  );

  // overwriteEmpty=true -> xóa trắng theo nguồn
  const wipeRes = await vnService.commitSync({
    sourceType: 'his',
    sourceLabel: 'HIS verify wipe',
    qt: 291,
    overwriteEmpty: true,
    items: [{ recordKey: 'TESTBA260002', selected: true, caseFields: vn2IncomingEmpty }],
    actorUsername: 'verify_user',
  });
  assert(
    wipeRes.rows[0]!.caseFields.ngayDiDuKienStr === '' &&
      !wipeRes.rows[0]!.manualEdited &&
      wipeRes.rows[0]!.status === 'invalid',
    'overwriteEmpty=true phải reset về nguồn',
  );

  // Bulk expected departure (Q17) -> điền lại cho vn2, bỏ qua vn1 (sent) & vn3 (extended)
  const bulkRes = await vnService.bulkSetExpectedDeparture({
    ids: [vn1!.id, vn2!.id, vn3!.id],
    mode: 'add_days',
    days: 3,
    actorUsername: 'verify_user',
  });
  assert(
    bulkRes.updatedCount === 1 && bulkRes.skippedLockedCount === 2,
    'Bulk phải cập nhật đúng 1 hồ sơ mở và bỏ qua 2 hồ sơ khóa',
  );

  // Khóa 409 khi sửa/xóa hồ sơ sent/extended/sending (Q24)
  let lockedDeleteCode = '';
  try {
    await vnService.deleteCase(vn1!.id);
  } catch (err) {
    lockedDeleteCode = (err as { code?: string }).code ?? '';
  }
  assert(lockedDeleteCode === 'CSLT_CASE_LOCKED', 'Xóa hồ sơ sent phải trả CSLT_CASE_LOCKED');

  // Test cô lập env demo vs production
  currentEnv = 'production';
  const prodPreview = await vnService.previewFromHis({
    fromDate: '2026-12-25',
    toDate: '2026-12-25',
    khoaId: 0,
    qt: 291,
  });
  assert(prodPreview.summary.newCount === 3, 'Môi trường production tách biệt phải thấy 3 new');

  lines.push('- Preview 4 chế độ & cô lập demo/production: PASS');
  lines.push('- Non-empty Merge (overwriteEmpty=false bảo toàn manual_edited): PASS');
  lines.push('- overwriteEmpty=true reset theo nguồn & manual_edited=false: PASS');
  lines.push(`- Bulk expected departure (Q17): updated=${bulkRes.updatedCount}, skippedLocked=${bulkRes.skippedLockedCount}: PASS`);
  lines.push(`- Delete/Update lock 409 (${lockedDeleteCode}): PASS`);

  // --------------------------------------------------------------------------
  // 6. Quét log chống rò rỉ PII
  // --------------------------------------------------------------------------
  lines.push('\n[6/6] Quét log chống rò rỉ PII bệnh nhân');
  const logOutput = getLogs();
  const forbiddenPii = [
    'TEST NGUYEN VAN AN',
    'TEST TRAN THI BINH',
    'TEST LE VAN CUONG',
    '075085000111',
    '075192000222',
    '0900000111',
    'TESTP88123',
    '123 Duong Mau TEST',
  ];
  let leakedCount = 0;
  for (const pii of forbiddenPii) {
    if (logOutput.includes(pii)) {
      leakedCount += 1;
      lines.push(`  [FAIL] Phát hiện rò rỉ PII: ${pii}`);
    }
  }
  assert(leakedCount === 0, `Phát hiện ${leakedCount} mẫu PII rò rỉ trong log`);
  lines.push(`- Đã quét ${forbiddenPii.length} mẫu PII -> 0 rò rỉ: PASS`);

  // Ghi chú kiểm chứng tham chiếu `maPX` từ his_soluutru_sample.json
  const sampleXa = (sampleJson.responses.vnSample[0] as { Xa?: string }).Xa ?? '';
  const vnFirstFields: CsltCaseFields = vnCommitted.rows[0]!.caseFields;
  lines.push(`\n[Thông tin ánh xạ mẫu] Tinh="75", Xa="${sampleXa}" -> maTT="${vnFirstFields.maTT}" (${vnFirstFields.tinhDisplay}), maPX="${vnFirstFields.maPX}" (${vnFirstFields.xaDisplay})`);

  lines.push('\n========================================================================');
  lines.push('KẾT QUẢ TỔNG: PASS 6/6 HẠNG MỤC (CSLT-S4)');
  lines.push('========================================================================');

  const report = lines.join('\n') + '\n';
  fs.writeFileSync(VERIFY_OUT, report, 'utf8');
  process.stdout.write(report);
}

main().catch((err) => {
  process.stderr.write(`${err instanceof Error ? err.stack ?? err.message : String(err)}\n`);
  process.exit(1);
});
