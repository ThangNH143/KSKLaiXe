import { Writable } from 'node:stream';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import type { CsltCaseFields, CsltEnv } from '@gksk/shared';
import {
  buildCsltBcaExcel,
  buildCsltReconcileExcel,
} from '../cslt/excelTemplate.js';
import { createHisClient } from '../cslt/hisClient.js';
import { createInMemoryRepositories } from '../db/inMemoryRepo.js';
import { AppError } from '../middleware/errorHandler.js';
import { createCsltSyncService } from './csltSyncService.js';

function createCaptureLogger() {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk, _enc, cb) {
      chunks.push(chunk.toString('utf8'));
      cb();
    },
  });
  const logger = pino({ level: 'debug' }, stream);
  return { logger, getLogs: () => chunks.join('') };
}

function makeFakeHisFetch(rows: Record<string, unknown>[], capturedBodies: unknown[] = []) {
  return (async (_url: string | URL | Request, init?: RequestInit) => {
    if (init?.body) {
      capturedBodies.push(JSON.parse(String(init.body)));
    }
    return new Response(JSON.stringify(rows), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;
}

const SAMPLE_HIS_VN_ROWS: Record<string, unknown>[] = [
  {
    SoBenhAn: 'TESTBA260001',
    TenBenhNhan: 'TEST NGUYEN VAN AN',
    NamSinh: '1985-04-12',
    GioiTinh: '0',
    QuocTich: 'VN',
    LoaiGT: 'CCCD',
    SoGiayTo: '075085000111',
    SoDienThoai: '0900000111',
    LoaiCuTru: 'Thường trú',
    Tinh: '75',
    Xa: '26104',
    DiaChiChiTiet: '123 Duong Mau TEST',
    TuNgay: '2026-12-25 08:15:00',
    DenNgay: '2026-12-28 16:00:00',
    Khoa: 'Khoa Nội tổng hợp',
    LyDoLuuTru: 'Chữa bệnh',
  },
  {
    SoBenhAn: 'TESTBA260002',
    TenBenhNhan: 'TEST TRAN THI BINH',
    NamSinh: '1992-10-20',
    GioiTinh: '1',
    QuocTich: 'VN',
    LoaiGT: 'CCCD',
    SoGiayTo: '075192000222',
    SoDienThoai: '0900000222',
    LoaiCuTru: 'Tạm trú',
    Tinh: '75',
    Xa: '',
    DiaChiChiTiet: '456 Duong Mau TEST',
    TuNgay: '2026-12-25 10:30:00',
    DenNgay: '',
    Khoa: 'Khoa Ngoại tổng hợp',
    LyDoLuuTru: '',
  },
];

describe('csltSyncService', () => {
  it('previewFromHis supports khoaId=0|null, maps BHXH gender (0=Nam/1=Nữ), does not fabricate DenNgay, and classifies 4 conflict modes', async () => {
    const repos = createInMemoryRepositories();
    const { logger, getLogs } = createCaptureLogger();
    const capturedBodies: unknown[] = [];
    const hisClient = createHisClient({
      apiServerUrl: 'http://127.0.0.1:4010',
      fetchImpl: makeFakeHisFetch(SAMPLE_HIS_VN_ROWS, capturedBodies),
      logger,
    });

    const csltEnv: CsltEnv = 'demo';
    const service = createCsltSyncService({
      repos,
      hisClient,
      getCsltEnv: () => csltEnv,
      now: () => Date.parse('2026-12-25T03:00:00.000Z'),
      logger,
    });

    // 1. Lần đầu: khoaId = null -> 2 bản ghi mới, mặc định chọn cả 2
    const firstPreview = await service.previewFromHis({
      fromDate: '2026-12-25',
      toDate: '2026-12-25',
      khoaId: null,
      qt: 291,
      reportUser: 'nhanvien1',
    });

    expect((capturedBodies[0] as { khoa_id: unknown }).khoa_id).toBeNull();
    expect(firstPreview.summary).toEqual({
      totalRows: 2,
      validCount: 1,
      invalidCount: 1, // TESTBA260002 thiếu DenNgay
      newCount: 2,
      existingPendingUnchangedCount: 0,
      existingPendingModifiedCount: 0,
      alreadySentCount: 0,
      defaultSelectedCount: 2,
    });
    expect(firstPreview.rows[0]!.caseFields.gioiTinh).toBe('M');
    expect(firstPreview.rows[0]!.caseFields.maTT).toBe('713');
    expect(firstPreview.rows[1]!.caseFields.gioiTinh).toBe('F');
    expect(firstPreview.rows[1]!.caseFields.ngayDiDuKienStr).toBe(''); // KHÔNG tự bịa DenNgay
    expect(firstPreview.rows[1]!.caseFields.lyDoCuTru).toBe(18);
    expect(firstPreview.rows[1]!.conflictMode).toBe('new');
    expect(firstPreview.rows[1]!.defaultSelected).toBe(true);

    // Lưu vào DB
    const committed = await service.commitSync({
      sourceType: firstPreview.sourceType,
      sourceLabel: firstPreview.sourceLabel,
      qt: 291,
      items: firstPreview.rows.map((r) => ({
        recordKey: r.recordKey,
        khoaId: r.khoaId,
        selected: r.defaultSelected,
        caseFields: r.caseFields,
      })),
      actorUsername: 'nhanvien1',
    });
    expect(committed.insertedCount).toBe(2);
    expect(committed.validCount).toBe(1);
    expect(committed.invalidCount).toBe(1);

    // 2. Kéo lại với khoaId = 0:
    // - TESTBA260001 giữ nguyên -> existing_pending_unchanged (defaultSelected=false)
    // - TESTBA260002 nguồn có cập nhật DiaChiChiTiet -> existing_pending_modified (defaultSelected=false)
    const modifiedHisRows = [
      SAMPLE_HIS_VN_ROWS[0]!,
      { ...SAMPLE_HIS_VN_ROWS[1]!, DiaChiChiTiet: '789 Duong Cap Nhat TEST' },
    ];
    const hisClient2 = createHisClient({
      apiServerUrl: 'http://127.0.0.1:4010',
      fetchImpl: makeFakeHisFetch(modifiedHisRows, capturedBodies),
      logger,
    });
    const service2 = createCsltSyncService({
      repos,
      hisClient: hisClient2,
      getCsltEnv: () => csltEnv,
      logger,
    });

    const secondPreview = await service2.previewFromHis({
      fromDate: '2026-12-25',
      toDate: '2026-12-25',
      khoaId: 0,
      qt: 291,
    });
    // API HIS/C# thật chỉ hiểu khoa_id=null là toàn viện (truyền 0 trả 0 dòng)
    expect((capturedBodies[1] as { khoa_id: unknown }).khoa_id).toBeNull();
    expect(secondPreview.rows[0]!.conflictMode).toBe('existing_pending_unchanged');
    expect(secondPreview.rows[0]!.defaultSelected).toBe(false);
    expect(secondPreview.rows[1]!.conflictMode).toBe('existing_pending_modified');
    expect(secondPreview.rows[1]!.defaultSelected).toBe(false);

    // 3. Chuyển TESTBA260001 -> sent, TESTBA260002 -> sending
    const c1 = (await repos.csltCases.findByEnvAndRecordKey('demo', 'TESTBA260001'))!;
    const c2 = (await repos.csltCases.findByEnvAndRecordKey('demo', 'TESTBA260002'))!;
    await repos.csltCases.updateById(c1.id, {
      status: 'sent',
      firstSentAt: '2026-12-25T04:00:00.000Z',
    });
    await repos.csltCases.markSending([c2.id], 'nhanvien1');

    const thirdPreview = await service2.previewFromHis({
      fromDate: '2026-12-25',
      toDate: '2026-12-25',
      khoaId: 0,
      qt: 291,
    });
    expect(thirdPreview.rows[0]!.conflictMode).toBe('already_sent');
    expect(thirdPreview.rows[0]!.canCommit).toBe(true);
    expect(thirdPreview.rows[0]!.defaultSelected).toBe(false);
    expect(thirdPreview.rows[1]!.conflictMode).toBe('already_sent');
    expect(thirdPreview.rows[1]!.canCommit).toBe(false);
    expect(thirdPreview.rows[1]!.defaultSelected).toBe(false);

    // Khẳng định không log PII bệnh nhân
    const logs = getLogs();
    expect(logs).not.toContain('TEST NGUYEN VAN AN');
    expect(logs).not.toContain('075085000111');
    expect(logs).not.toContain('0900000111');
    expect(logs).not.toContain('123 Duong Mau TEST');
  });

  it('enforces Non-empty Merge on manual_edited pending cases unless overwriteEmpty=true (Q18)', async () => {
    const repos = createInMemoryRepositories();
    const hisClient = createHisClient({
      apiServerUrl: 'http://127.0.0.1:4010',
      fetchImpl: makeFakeHisFetch([SAMPLE_HIS_VN_ROWS[1]!]),
    });
    const service = createCsltSyncService({
      repos,
      hisClient,
      getCsltEnv: () => 'demo',
    });

    const p1 = await service.previewFromHis({
      fromDate: '2026-12-25',
      toDate: '2026-12-25',
      khoaId: 0,
      qt: 291,
    });
    const saved = await service.commitSync({
      sourceType: 'his',
      sourceLabel: 'HIS 1',
      qt: 291,
      items: p1.rows.map((r) => ({ recordKey: r.recordKey, caseFields: r.caseFields })),
      actorUsername: 'nv1',
    });
    const caseId = saved.rows[0]!.id;
    expect(saved.rows[0]!.status).toBe('invalid');
    expect(saved.rows[0]!.manualEdited).toBe(false);

    // Nhân viên sửa nhanh Drawer bổ sung ngayDiDuKienStr & maPX -> manualEdited=true, status=unsent
    const edited = await service.updateCase(
      caseId,
      {
        ngayDiDuKienStr: '2026-12-29 17:00:00',
        maPX: '101900565',
      },
      'nv_sua',
    );
    expect(edited.row.manualEdited).toBe(true);
    expect(edited.row.status).toBe('unsent');
    expect(edited.row.caseFields.ngayDiDuKienStr).toBe('2026-12-29 17:00:00');

    // Kéo lại HIS có DenNgay="" và Xa="" với mặc định overwriteEmpty=false -> BẢO TOÀN giá trị sửa tay!
    const mergedRes = await service.commitSync({
      sourceType: 'his',
      sourceLabel: 'HIS 2 (merge)',
      qt: 291,
      overwriteEmpty: false,
      items: [
        {
          recordKey: 'TESTBA260002',
          selected: true,
          caseFields: {
            ...p1.rows[0]!.caseFields,
            diaChi: '999 Duong Moi TEST',
          },
        },
      ],
      actorUsername: 'nv2',
    });
    expect(mergedRes.rows[0]!.manualEdited).toBe(true);
    expect(mergedRes.rows[0]!.status).toBe('unsent');
    expect(mergedRes.rows[0]!.caseFields.ngayDiDuKienStr).toBe('2026-12-29 17:00:00');
    expect(mergedRes.rows[0]!.caseFields.maPX).toBe('101900565');
    expect(mergedRes.rows[0]!.caseFields.diaChi).toBe('999 Duong Moi TEST');

    // Nếu chủ động bật overwriteEmpty=true -> xóa trắng theo nguồn & reset manualEdited=false
    const wipedRes = await service.commitSync({
      sourceType: 'his',
      sourceLabel: 'HIS 3 (wipe)',
      qt: 291,
      overwriteEmpty: true,
      items: [
        {
          recordKey: 'TESTBA260002',
          selected: true,
          caseFields: p1.rows[0]!.caseFields,
        },
      ],
      actorUsername: 'nv2',
    });
    expect(wipedRes.rows[0]!.manualEdited).toBe(false);
    expect(wipedRes.rows[0]!.status).toBe('invalid');
    expect(wipedRes.rows[0]!.caseFields.ngayDiDuKienStr).toBe('');
    expect(wipedRes.rows[0]!.caseFields.maPX).toBe('');
  });

  it('blocks commitSync overwrite on sending status (409) and preserves sent status/firstSentAt', async () => {
    const repos = createInMemoryRepositories();
    const service = createCsltSyncService({
      repos,
      hisClient: createHisClient({
        apiServerUrl: 'http://127.0.0.1:4010',
        fetchImpl: makeFakeHisFetch(SAMPLE_HIS_VN_ROWS),
      }),
      getCsltEnv: () => 'demo',
    });

    const p = await service.previewFromHis({
      fromDate: '2026-12-25',
      toDate: '2026-12-25',
      khoaId: 0,
      qt: 291,
    });
    const saved = await service.commitSync({
      sourceType: 'his',
      sourceLabel: 'HIS init',
      qt: 291,
      items: p.rows.map((r) => ({ recordKey: r.recordKey, caseFields: r.caseFields })),
      actorUsername: 'nv1',
    });

    const c1 = saved.rows.find((r) => r.recordKey === 'TESTBA260001')!;
    const c2 = saved.rows.find((r) => r.recordKey === 'TESTBA260002')!;

    await repos.csltCases.updateById(c1.id, {
      status: 'sent',
      firstSentAt: '2026-12-25T05:00:00.000Z',
      csltId: 'CSLT_75001',
      lastAction: 'declare',
    });
    await repos.csltCases.markSending([c2.id], 'nv1');

    // Chặn tuyệt đối commit ghi đè dòng đang 'sending'
    await expect(
      service.commitSync({
        sourceType: 'his',
        sourceLabel: 'HIS block sending',
        qt: 291,
        items: [{ recordKey: c2.recordKey, selected: true, caseFields: c2.caseFields }],
        actorUsername: 'nv2',
      }),
    ).rejects.toMatchObject({ httpStatus: 409, code: 'CSLT_CASE_LOCKED' });

    // Cập nhật dòng 'sent' -> bảo toàn status, firstSentAt, csltId, lastAction, chỉ gộp trường khác rỗng
    const updatedSent = await service.commitSync({
      sourceType: 'his',
      sourceLabel: 'HIS merge sent',
      qt: 291,
      overwriteEmpty: true, // kể cả truyền overwriteEmpty=true vẫn bảo vệ hồ sơ đã gửi!
      items: [
        {
          recordKey: c1.recordKey,
          selected: true,
          caseFields: {
            ...c1.caseFields,
            ngayDiDuKienStr: '2026-12-30 10:00:00',
            soDienThoai: '', // rỗng -> không xóa số ĐT đã gửi
          },
        },
      ],
      actorUsername: 'nv2',
    });
    expect(updatedSent.rows[0]!.status).toBe('sent');
    expect(updatedSent.rows[0]!.firstSentAt).toBe('2026-12-25T05:00:00.000Z');
    expect(updatedSent.rows[0]!.csltId).toBe('CSLT_75001');
    expect(updatedSent.rows[0]!.lastAction).toBe('declare');
    expect(updatedSent.rows[0]!.caseFields.ngayDiDuKienStr).toBe('2026-12-30 10:00:00');
    expect(updatedSent.rows[0]!.caseFields.soDienThoai).toBe('0900000111');
  });

  it('locks updateCase & deleteCase with 409 CSLT_CASE_LOCKED for sending/sent/checked_out/extended (Q24)', async () => {
    const repos = createInMemoryRepositories();
    const service = createCsltSyncService({
      repos,
      hisClient: createHisClient({
        apiServerUrl: 'http://127.0.0.1:4010',
        fetchImpl: makeFakeHisFetch([SAMPLE_HIS_VN_ROWS[0]!]),
      }),
      getCsltEnv: () => 'demo',
    });

    const p = await service.previewFromHis({
      fromDate: '2026-12-25',
      toDate: '2026-12-25',
      khoaId: 0,
      qt: 291,
    });
    const saved = await service.commitSync({
      sourceType: 'his',
      sourceLabel: 'HIS lock test',
      qt: 291,
      items: p.rows.map((r) => ({ recordKey: r.recordKey, caseFields: r.caseFields })),
      actorUsername: 'nv1',
    });
    const id = saved.rows[0]!.id;

    // 4 trạng thái bị khóa phải trả 409 cả updateCase lẫn deleteCase
    for (const lockedStatus of ['sending', 'sent', 'checked_out', 'extended'] as const) {
      await repos.csltCases.updateById(id, { status: lockedStatus });
      await expect(
        service.updateCase(id, { ghiChu: 'Blocked' }, 'nv1'),
      ).rejects.toMatchObject({ httpStatus: 409, code: 'CSLT_CASE_LOCKED' });
      await expect(service.deleteCase(id)).rejects.toMatchObject({
        httpStatus: 409,
        code: 'CSLT_CASE_LOCKED',
      });
    }

    // 3 trạng thái mở (invalid, unsent, failed) cho phép updateCase; deleteCase xóa sạch
    for (const openStatus of ['invalid', 'failed', 'unsent'] as const) {
      await repos.csltCases.updateById(id, { status: openStatus });
      const res = await service.updateCase(id, { ghiChu: `Edit ${openStatus}` }, 'nv1');
      expect(res.row.manualEdited).toBe(true);
      expect(res.row.caseFields.ghiChu).toBe(`Edit ${openStatus}`);
    }

    await service.deleteCase(id);
    expect(await repos.csltCases.findById(id)).toBeNull();
    await expect(service.deleteCase(id)).rejects.toBeInstanceOf(AppError);
    await expect(service.deleteCase(id)).rejects.toMatchObject({
      httpStatus: 404,
      code: 'CSLT_CASE_NOT_FOUND',
    });
  });

  it('bulkSetExpectedDeparture fills only empty cases by default, respects overwriteExisting & locked statuses (Q17)', async () => {
    const repos = createInMemoryRepositories();
    const service = createCsltSyncService({
      repos,
      hisClient: createHisClient({
        apiServerUrl: 'http://127.0.0.1:4010',
        fetchImpl: makeFakeHisFetch([
          SAMPLE_HIS_VN_ROWS[0]!, // đã có DenNgay
          SAMPLE_HIS_VN_ROWS[1]!, // trống DenNgay
          { ...SAMPLE_HIS_VN_ROWS[1]!, SoBenhAn: 'TESTBA260003', SoGiayTo: '075192000333' }, // trống DenNgay -> set sent (locked)
        ]),
      }),
      getCsltEnv: () => 'demo',
    });

    const p = await service.previewFromHis({
      fromDate: '2026-12-25',
      toDate: '2026-12-25',
      khoaId: 0,
      qt: 291,
    });
    const saved = await service.commitSync({
      sourceType: 'his',
      sourceLabel: 'HIS bulk',
      qt: 291,
      items: p.rows.map((r) => ({ recordKey: r.recordKey, caseFields: r.caseFields })),
      actorUsername: 'nv1',
    });
    const [r1, r2, r3] = saved.rows;
    await repos.csltCases.updateById(r3!.id, { status: 'sent' });

    // Mặc định overwriteExisting=false, add_days=3
    const addRes = await service.bulkSetExpectedDeparture({
      ids: [r1!.id, r2!.id, r3!.id, 9999],
      mode: 'add_days',
      days: 3,
      actorUsername: 'nv_bulk',
    });
    expect(addRes.updatedCount).toBe(1);
    expect(addRes.updatedIds).toEqual([r2!.id]);
    expect(addRes.skippedExistingCount).toBe(1);
    expect(addRes.skippedLockedCount).toBe(1);
    expect(addRes.notFoundCount).toBe(1);

    const updatedR2 = (await repos.csltCases.findById(r2!.id))!;
    expect(updatedR2.caseFields.ngayDiDuKienStr).toBe('2026-12-28 23:59:59');
    expect(updatedR2.manualEdited).toBe(true);
    expect(updatedR2.status).toBe('unsent');

    // fixed_date với overwriteExisting=true -> cập nhật cả r1 & r2, vẫn bỏ qua r3 (sent)
    const fixedRes = await service.bulkSetExpectedDeparture({
      ids: [r1!.id, r2!.id, r3!.id],
      mode: 'fixed_date',
      fixedDateTime: '2026-12-30',
      overwriteExisting: true,
      actorUsername: 'nv_bulk',
    });
    expect(fixedRes.updatedCount).toBe(2);
    expect(fixedRes.skippedLockedCount).toBe(1);
    const updatedR1 = (await repos.csltCases.findById(r1!.id))!;
    expect(updatedR1.caseFields.ngayDiDuKienStr).toBe('2026-12-30 23:59:59');
    expect(updatedR1.manualEdited).toBe(true);

    // Kiểm tra tham số sai -> 400
    await expect(
      service.bulkSetExpectedDeparture({
        ids: [r1!.id],
        mode: 'add_days',
        days: 31,
        actorUsername: 'nv_bulk',
      }),
    ).rejects.toMatchObject({ httpStatus: 400, code: 'CSLT_INVALID_BULK_DEPARTURE' });
  });

  it('previewFromExcel matches existing DB record by (env, qt, doc, arrival) when BCA template lacks SoBenhAn, and isolates environments', async () => {
    const repos = createInMemoryRepositories();
    const serviceDemo = createCsltSyncService({
      repos,
      hisClient: createHisClient({
        apiServerUrl: 'http://127.0.0.1:4010',
        fetchImpl: makeFakeHisFetch([SAMPLE_HIS_VN_ROWS[0]!]),
      }),
      getCsltEnv: () => 'demo',
    });
    const serviceProd = createCsltSyncService({
      repos,
      hisClient: createHisClient({
        apiServerUrl: 'http://127.0.0.1:4010',
        fetchImpl: makeFakeHisFetch([SAMPLE_HIS_VN_ROWS[0]!]),
      }),
      getCsltEnv: () => 'production',
    });

    const hisPreview = await serviceDemo.previewFromHis({
      fromDate: '2026-12-25',
      toDate: '2026-12-25',
      khoaId: 0,
      qt: 291,
    });
    const savedDemo = await serviceDemo.commitSync({
      sourceType: 'his',
      sourceLabel: 'HIS demo',
      qt: 291,
      items: hisPreview.rows.map((r) => ({
        recordKey: r.recordKey,
        caseFields: r.caseFields,
      })),
      actorUsername: 'nv1',
    });

    // Xuất Excel mẫu BCA VN (không có SoBenhAn) rồi Import lại vào demo -> khớp đúng recordKey TESTBA260001!
    const modifiedFields: CsltCaseFields = {
      ...savedDemo.rows[0]!.caseFields,
      diaChi: 'Dia chi sua trong mau BCA TEST',
    };
    const bcaBuf = await buildCsltBcaExcel(291, [modifiedFields]);
    const bcaPreviewDemo = await serviceDemo.previewFromExcel({
      buffer: bcaBuf,
      filename: 'tblt_vn_import.xlsx',
    });
    expect(bcaPreviewDemo.rows[0]!.recordKey).toBe('TESTBA260001');
    expect(bcaPreviewDemo.rows[0]!.conflictMode).toBe('existing_pending_modified');

    // Cùng file Excel trên production -> chưa có bản ghi nào nên là 'new'!
    const bcaPreviewProd = await serviceProd.previewFromExcel({
      buffer: bcaBuf,
      filename: 'tblt_vn_import.xlsx',
    });
    expect(bcaPreviewProd.rows[0]!.conflictMode).toBe('new');
    expect(bcaPreviewProd.rows[0]!.recordKey.startsWith('hash:')).toBe(true);

    // Round-trip file Excel Đối soát -> giữ nguyên SO_BENH_AN & giờ gốc -> existing_pending_unchanged!
    const recBuf = await buildCsltReconcileExcel(291, savedDemo.rows);
    const recPreview = await serviceDemo.previewFromExcel({
      buffer: recBuf,
      filename: 'CSLT_doi_soat.xlsx',
    });
    expect(recPreview.rows[0]!.recordKey).toBe('TESTBA260001');
    expect(recPreview.rows[0]!.conflictMode).toBe('existing_pending_unchanged');
    expect(recPreview.rows[0]!.defaultSelected).toBe(false);
    expect(recPreview.rows[0]!.caseFields.ngayDenCsltStr).toBe('2026-12-25 08:15:00');
  });
});
