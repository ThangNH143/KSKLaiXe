import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type sql from 'mssql';
import { describe, expect, it } from 'vitest';
import {
  ALL_PERMISSIONS,
  createEmptyRecord,
  DEFAULT_ROLE_SEEDS,
  normalizeHisRowToCsltCase,
  resolveEffectivePermissions,
  SUPER_ADMIN_ROLE_CODE,
  type CsltCaseFields,
  type GkskRecord,
} from '@gksk/shared';
import {
  applySetUserToRepos,
  ensureSuperAdminRoleAndGrantUser,
  parseSetUserCliArgs,
} from '../../../scripts/set-user.js';
import { createStatefulMssqlPoolEmulator } from '../../../scripts/test-mssql.js';
import {
  buildMssqlPoolConfig,
  createRepositories,
  resolveDefaultMigrationsDir,
  runMigrations,
} from './connection.js';
import { InMemoryRepositories } from './inMemoryRepo.js';
import { escapeSqlLikePattern, MssqlRepositories } from './mssqlRepo.js';
import {
  CSLT_RECOVER_DECLARE_MESSAGE,
  CSLT_RECOVER_TS_GH_MESSAGE,
  GKSK_TABLE_NAMES,
  type DbRepositories,
} from './types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function makeRecord(overrides: Partial<GkskRecord> = {}): GkskRecord {
  const base = createEmptyRecord();
  return {
    ...base,
    SO: 'TEST.75001.0001',
    NGAYKHAM: '05/11/2026',
    HOTEN: 'TEST NGUYEN VAN A',
    GIOITINHVAL: '0',
    NGAYSINH: '21/05/1990',
    DIACHITHUONGTRU: 'Bien Hoa, Dong Nai',
    MATINH_THUONGTRU: '75',
    MAHUYEN_THUONGTRU: '75731',
    MAXA_THUONGTRU: '7573126041',
    SOCMND_PASSPORT: 'TESTGKSK01',
    NGAYTHANGNAMCAP: '01/02/2021',
    NOICAP: 'Cuc CS QLHC',
    HANGBANGLAI: 'B2',
    IDBENHVIEN: '75001',
    BENHVIEN: 'Benh vien Thu',
    NGAYKETLUAN: '06/11/2026',
    NONGDOCON: '0',
    DVINONGDOCON: '0',
    MATUY: '0',
    BACSYKETLUAN: 'TEST BAC SI',
    KETLUAN: 'A0-1',
    STATE: 'ADD',
    ...overrides,
  };
}

function sha(tag: string): string {
  return tag.padEnd(64, '0').slice(0, 64).toUpperCase();
}

function makeCsltFields(
  overrides: Partial<CsltCaseFields> = {},
): CsltCaseFields {
  const base = normalizeHisRowToCsltCase(
    {
      SoBenhAn: 'TESTBA260001',
      TenBenhNhan: 'TEST NGUYEN VAN AN',
      NamSinh: '1985-04-12',
      GioiTinh: '0',
      QuocTich: 'VN',
      LoaiGT: 'CCCD',
      SoGiayTo: '075085000111',
      Tinh: '75',
      Xa: '26104',
      DiaChiChiTiet: '123 Duong TEST',
      TuNgay: '2026-12-25 08:15:00',
      DenNgay: '2026-12-28 16:00:00',
      Khoa: 'Khoa Nội tổng hợp',
      LyDoLuuTru: 'Chữa bệnh',
    },
    overrides.qt ?? 291,
  );
  return {
    ...base,
    ...overrides,
  };
}

describe('server/src/db — S8 Repository Contract Tests & MSSQL gksk_* Safety Verification', () => {
  it('1. createRepositories() mặc định trả về InMemoryRepositories để bảo vệ tuyệt đối MSSQL đang vận hành', () => {
    const repo = createRepositories();
    expect(repo.kind).toBe('in-memory');
  });

  it('2. Quản lý đợt import (batches) và upsert giấy theo SO (lưu cả bản ghi ready và invalid, ghi đè giữ nguyên id & lịch sử)', async () => {
    const repo = createRepositories();

    const batch1 = await repo.batches.create({
      filename: 'dot_1_ksk.xlsx',
      rowCount: 3,
      createdAt: '2026-11-20T08:00:00.000Z',
    });
    const batch2 = await repo.batches.create({
      filename: 'dot_2_sua_loi.xlsx',
      rowCount: 2,
      createdAt: '2026-11-21T09:00:00.000Z',
    });

    expect(batch1.id).toBe(1);
    expect(batch2.id).toBe(2);
    expect(await repo.batches.findById(1)).toEqual(batch1);
    expect(await repo.batches.findById(999)).toBeNull();

    const batchesList = await repo.batches.list();
    expect(batchesList.map((b) => b.id)).toEqual([2, 1]);

    // Lưu bản ghi hợp lệ (ready)
    const up1 = await repo.certificates.upsertBySo({
      so: 'TEST.75001.0001',
      fields: makeRecord({ SO: 'TEST.75001.0001', HOTEN: 'TEST NGUYEN VAN A' }),
      dataSha256: sha('SHA1'),
      status: 'ready',
      batchId: batch1.id,
      excelRowNumber: 2,
      now: '2026-11-20T08:01:00.000Z',
    });
    expect(up1.created).toBe(true);
    expect(up1.row.id).toBe(1);
    expect(up1.row.status).toBe('ready');
    expect(up1.row.batchFilename).toBe('dot_1_ksk.xlsx');

    // Lưu bản ghi có lỗi dữ liệu chặn (invalid) nhưng có SO hợp lệ để khớp 100% quân số đối soát
    const up2 = await repo.certificates.upsertBySo({
      so: 'TEST.75001.0002',
      fields: makeRecord({
        SO: 'TEST.75001.0002',
        HOTEN: 'TEST TRAN THI B',
        NGAYSINH: '31/02/1990',
      }),
      dataSha256: sha('SHA2_BAD'),
      status: 'invalid',
      batchId: batch1.id,
      excelRowNumber: 3,
      now: '2026-11-20T08:01:00.000Z',
    });
    expect(up2.created).toBe(true);
    expect(up2.row.id).toBe(2);
    expect(up2.row.status).toBe('invalid');

    // Ghi đè (upsert) bản ghi TEST.75001.0002 ở đợt import 2 sau khi đã sửa ngày sinh đúng
    const up2Overwrite = await repo.certificates.upsertBySo({
      so: 'TEST.75001.0002',
      fields: makeRecord({
        SO: 'TEST.75001.0002',
        HOTEN: 'TEST TRAN THI B (DA SUA)',
        NGAYSINH: '28/02/1990',
      }),
      dataSha256: sha('SHA2_FIXED'),
      status: 'ready',
      batchId: batch2.id,
      excelRowNumber: 2,
      now: '2026-11-21T09:05:00.000Z',
    });

    expect(up2Overwrite.created).toBe(false);
    expect(up2Overwrite.row.id).toBe(2); // Giữ nguyên ID cũ
    expect(up2Overwrite.row.status).toBe('ready');
    expect(up2Overwrite.row.fields.HOTEN).toBe('TEST TRAN THI B (DA SUA)');
    expect(up2Overwrite.row.dataSha256).toBe(sha('SHA2_FIXED'));
    expect(up2Overwrite.row.batchId).toBe(batch2.id);
    expect(up2Overwrite.row.batchFilename).toBe('dot_2_sua_loi.xlsx');

    // Kiểm tra upsertManyBySo
    const batchUpsert = await repo.certificates.upsertManyBySo([
      {
        so: 'TEST.75001.0001',
        fields: makeRecord({ SO: 'TEST.75001.0001', HOTEN: 'TEST NGUYEN VAN A V2' }),
        dataSha256: sha('SHA1_V2'),
        status: 'ready',
        batchId: batch2.id,
        excelRowNumber: 3,
      },
      {
        so: 'TEST.75001.0003',
        fields: makeRecord({ SO: 'TEST.75001.0003', HOTEN: 'TEST LE VAN C' }),
        dataSha256: sha('SHA3'),
        status: 'ready',
        batchId: batch2.id,
        excelRowNumber: 4,
      },
    ]);
    expect(batchUpsert.inserted).toBe(1);
    expect(batchUpsert.updated).toBe(1);
  });

  it('3. Tra cứu hàng loạt findBySoList và findByIds phục vụ xem trước Import Excel và xuất ZIP', async () => {
    const repo = createRepositories();

    await repo.certificates.upsertManyBySo([
      {
        so: 'TEST.75001.A1',
        fields: makeRecord({ SO: 'TEST.75001.A1' }),
        dataSha256: sha('A1'),
        status: 'accepted',
        serverCertificateId: 'srv-cert-a1',
      },
      {
        so: 'TEST.75001.A2',
        fields: makeRecord({ SO: 'TEST.75001.A2' }),
        dataSha256: sha('A2'),
        status: 'rejected',
      },
      {
        so: 'TEST.75001.A3',
        fields: makeRecord({ SO: 'TEST.75001.A3' }),
        dataSha256: sha('A3'),
        status: 'invalid',
      },
    ]);

    const foundBySoList = await repo.certificates.findBySoList([
      'TEST.75001.A1',
      'TEST.75001.KHONG_TON_TAI',
      '  TEST.75001.A3  ',
      'TEST.75001.A1', // trùng lặp trong input
    ]);

    expect(foundBySoList.map((r) => r.so)).toEqual(['TEST.75001.A1', 'TEST.75001.A3']);
    expect(foundBySoList[0]?.serverCertificateId).toBe('srv-cert-a1');

    const foundByIds = await repo.certificates.findByIds([1, 3, 999]);
    expect(foundByIds.map((r) => r.so)).toEqual(['TEST.75001.A1', 'TEST.75001.A3']);
  });

  it('4. Đếm thống kê counts và lọc theo 4 tab đối soát (all | unsent | accepted | attention), batchId, khoảng ngày và phân trang', async () => {
    const repo = createRepositories();
    const b1 = await repo.batches.create({ filename: 'b1.xlsx', rowCount: 4 });
    const b2 = await repo.batches.create({ filename: 'b2.xlsx', rowCount: 3 });

    const fixtures = [
      { so: 'TEST.75001.1', status: 'ready' as const, batchId: b1.id, date: '2026-11-10T10:00:00.000Z' },
      { so: 'TEST.75001.2', status: 'ready' as const, batchId: b1.id, date: '2026-11-11T10:00:00.000Z' },
      { so: 'TEST.75001.3', status: 'accepted' as const, batchId: b1.id, date: '2026-11-12T10:00:00.000Z' },
      { so: 'TEST.75001.4', status: 'invalid' as const, batchId: b1.id, date: '2026-11-13T10:00:00.000Z' },
      { so: 'TEST.75001.5', status: 'rejected' as const, batchId: b2.id, date: '2026-11-14T10:00:00.000Z' },
      { so: 'TEST.75001.6', status: 'error' as const, batchId: b2.id, date: '2026-11-15T10:00:00.000Z' },
      { so: 'TEST.75001.7', status: 'sending' as const, batchId: b2.id, date: '2026-11-16T10:00:00.000Z' },
    ];

    for (const f of fixtures) {
      await repo.certificates.upsertBySo({
        so: f.so,
        fields: makeRecord({ SO: f.so }),
        dataSha256: sha(f.so),
        status: f.status,
        batchId: f.batchId,
        now: f.date,
      });
    }

    // Kiểm tra counts tổng
    const allCounts = await repo.certificates.countByStatus();
    expect(allCounts).toEqual({
      all: 7,
      unsent: 2,
      accepted: 1,
      attention: 3, // invalid (1) + rejected (1) + error (1)
      ready: 2,
      invalid: 1,
      rejected: 1,
      error: 1,
      sending: 1,
    });

    // Tab unsent -> chỉ gồm ready (2 bản ghi)
    const unsentList = await repo.certificates.list({ tab: 'unsent' });
    expect(unsentList.total).toBe(2);
    expect(unsentList.items.map((r) => r.so)).toEqual(['TEST.75001.2', 'TEST.75001.1']);

    // Tab accepted -> chỉ gồm accepted (1 bản ghi)
    const acceptedList = await repo.certificates.list({ tab: 'accepted' });
    expect(acceptedList.total).toBe(1);
    expect(acceptedList.items[0]?.so).toBe('TEST.75001.3');

    // Tab attention -> gồm invalid, rejected, error (3 bản ghi)
    const attentionList = await repo.certificates.list({ tab: 'attention' });
    expect(attentionList.total).toBe(3);
    expect(attentionList.items.map((r) => r.so)).toEqual([
      'TEST.75001.6',
      'TEST.75001.5',
      'TEST.75001.4',
    ]);

    // Bộ lọc con trong tab attention: chỉ lấy status='rejected'
    const rejectedOnly = await repo.certificates.list({
      tab: 'attention',
      status: 'rejected',
    });
    expect(rejectedOnly.total).toBe(1);
    expect(rejectedOnly.items[0]?.so).toBe('TEST.75001.5');
    // counts vẫn phản ánh đầy đủ 7 bản ghi để hiển thị trên huy hiệu 4 tab
    expect(rejectedOnly.counts.all).toBe(7);

    // Lọc theo batchId = b2.id
    const b2List = await repo.certificates.list({ batchId: b2.id });
    expect(b2List.total).toBe(3);
    expect(b2List.counts).toMatchObject({
      all: 3,
      attention: 2,
      rejected: 1,
      error: 1,
      sending: 1,
    });

    // Lọc theo khoảng ngày fromDate / toDate
    const dateRangeList = await repo.certificates.list({
      fromDate: '2026-11-12',
      toDate: '2026-11-14',
    });
    expect(dateRangeList.total).toBe(3);
    expect(dateRangeList.items.map((r) => r.so)).toEqual([
      'TEST.75001.5',
      'TEST.75001.4',
      'TEST.75001.3',
    ]);

    // Phân trang page=2, pageSize=2
    const paged = await repo.certificates.list({ page: 2, pageSize: 2 });
    expect(paged.total).toBe(7);
    expect(paged.items.map((r) => r.so)).toEqual(['TEST.75001.5', 'TEST.75001.4']);
  });

  it('5. Tìm kiếm q theo so/hoten/socmnd an toàn tuyệt đối với các ký tự đặc biệt %, _, \', [', async () => {
    const repo = createRepositories();

    await repo.certificates.upsertManyBySo([
      {
        so: 'TEST.75001.100%',
        fields: makeRecord({
          SO: 'TEST.75001.100%',
          HOTEN: 'TEST NGUYEN VAN_A',
          SOCMND_PASSPORT: 'TESTGKSK01',
        }),
        dataSha256: sha('S1'),
        status: 'ready',
      },
      {
        so: 'TEST.75001.1001',
        fields: makeRecord({
          SO: 'TEST.75001.1001',
          HOTEN: 'TEST NGUYEN VANXA',
          SOCMND_PASSPORT: 'TESTGKSK02',
        }),
        dataSha256: sha('S2'),
        status: 'ready',
      },
      {
        so: 'TEST.75001.QUOTE',
        fields: makeRecord({
          SO: 'TEST.75001.QUOTE',
          HOTEN: "TEST O'CONNOR",
          SOCMND_PASSPORT: 'TEST_ID_99',
        }),
        dataSha256: sha('S3'),
        status: 'ready',
      },
    ]);

    // Tìm theo ký tự '%' -> chỉ khớp đúng bản ghi có dấu '%', không coi '%' là wildcard
    const searchPercent = await repo.certificates.list({ q: '100%' });
    expect(searchPercent.total).toBe(1);
    expect(searchPercent.items[0]?.so).toBe('TEST.75001.100%');

    // Tìm theo ký tự '_' -> chỉ khớp đúng 'VAN_A', không khớp 'VANXA'
    const searchUnderscore = await repo.certificates.list({ q: 'VAN_A' });
    expect(searchUnderscore.total).toBe(1);
    expect(searchUnderscore.items[0]?.fields.HOTEN).toBe('TEST NGUYEN VAN_A');

    // Tìm theo dấu nháy đơn "'" -> khớp đúng "O'CONNOR"
    const searchSingleQuote = await repo.certificates.list({ q: "O'CONNOR" });
    expect(searchSingleQuote.total).toBe(1);
    expect(searchSingleQuote.items[0]?.so).toBe('TEST.75001.QUOTE');

    // Thử chuỗi SQL injection kinh điển -> 0 kết quả, an toàn tuyệt đối
    const searchSqlInjection = await repo.certificates.list({
      q: "' OR '1'='1' --",
    });
    expect(searchSqlInjection.total).toBe(0);

    // Kiểm tra hàm escapeSqlLikePattern cho T-SQL LIKE ... ESCAPE N'\'
    expect(escapeSqlLikePattern("100%_test[a]\\b'c")).toBe("100\\%\\_test\\[a]\\\\b'c");
  });

  it('6. Xóa giấy (deleteById) tự động xóa dây chuyền (CASCADE) toàn bộ submissions của giấy đó', async () => {
    const repo = createRepositories();

    const c1 = await repo.certificates.upsertBySo({
      so: 'TEST.75001.DEL1',
      fields: makeRecord({ SO: 'TEST.75001.DEL1' }),
      dataSha256: sha('DEL1'),
      status: 'error',
    });
    const c2 = await repo.certificates.upsertBySo({
      so: 'TEST.75001.DEL2',
      fields: makeRecord({ SO: 'TEST.75001.DEL2' }),
      dataSha256: sha('DEL2'),
      status: 'accepted',
    });

    const sub1 = await repo.submissions.create({
      certificateId: c1.row.id,
      msgId: '7500126112300000000000004000800000000000001',
      sendDatetime: 1781084650001,
      dataSha256: sha('DEL1'),
      attempts: 1,
      lastError: 'Timeout',
    });
    const sub2 = await repo.submissions.create({
      certificateId: c1.row.id,
      msgId: '7500126112300000000000004000800000000000002',
      sendDatetime: 1781084650002,
      dataSha256: sha('DEL1'),
      attempts: 2,
      lastError: 'HTTP 500',
    });
    const subOther = await repo.submissions.create({
      certificateId: c2.row.id,
      msgId: '7500126112300000000000004000800000000000003',
      sendDatetime: 1781084650003,
      dataSha256: sha('DEL2'),
      attempts: 1,
      httpStatus: 200,
      resCode: 'PS_SYNC_SUCCESS',
      resultStatus: 'accepted',
    });

    expect(await repo.submissions.listByCertificateId(c1.row.id)).toHaveLength(2);

    const deleted = await repo.certificates.deleteById(c1.row.id);
    expect(deleted).toBe(true);
    expect(await repo.certificates.deleteById(c1.row.id)).toBe(false);
    expect(await repo.certificates.findById(c1.row.id)).toBeNull();
    expect(await repo.certificates.findBySo('TEST.75001.DEL1')).toBeNull();

    // Toàn bộ submissions của c1 đã bị xóa theo
    expect(await repo.submissions.listByCertificateId(c1.row.id)).toEqual([]);
    expect(await repo.submissions.findById(sub1.id)).toBeNull();
    expect(await repo.submissions.findByMsgId(sub2.msgId)).toBeNull();

    // Submission của c2 vẫn còn nguyên
    expect(await repo.submissions.findById(subOther.id)).not.toBeNull();
  });

  it('7. Khởi động lại (recoverOnStartup): chuyển toàn bộ giấy đang kẹt ở sending -> error', async () => {
    const repo = createRepositories();

    await repo.certificates.upsertManyBySo([
      {
        so: 'TEST.75001.REC1',
        fields: makeRecord({ SO: 'TEST.75001.REC1' }),
        dataSha256: sha('R1'),
        status: 'sending',
      },
      {
        so: 'TEST.75001.REC2',
        fields: makeRecord({ SO: 'TEST.75001.REC2' }),
        dataSha256: sha('R2'),
        status: 'sending',
      },
      {
        so: 'TEST.75001.REC3',
        fields: makeRecord({ SO: 'TEST.75001.REC3' }),
        dataSha256: sha('R3'),
        status: 'ready',
      },
      {
        so: 'TEST.75001.REC4',
        fields: makeRecord({ SO: 'TEST.75001.REC4' }),
        dataSha256: sha('R4'),
        status: 'accepted',
      },
    ]);

    const recoveredCount = await repo.certificates.recoverOnStartup(
      '2026-11-23T12:00:00.000Z',
    );
    expect(recoveredCount).toBe(2);

    const counts = await repo.certificates.countByStatus();
    expect(counts.sending).toBe(0);
    expect(counts.error).toBe(2);
    expect(counts.ready).toBe(1);
    expect(counts.accepted).toBe(1);
  });

  it('8. Submissions repository: create, update, findPendingByCertificateAndSha và findLatestByCertificateIds', async () => {
    const repo = createRepositories();
    const cert = await repo.certificates.upsertBySo({
      so: 'TEST.75001.SUB1',
      fields: makeRecord({ SO: 'TEST.75001.SUB1' }),
      dataSha256: sha('SUB_SHA_1'),
      status: 'ready',
    });

    const sub1 = await repo.submissions.create({
      certificateId: cert.row.id,
      msgId: '7500126112300000000000004000800000000000101',
      sendDatetime: 1781084651000,
      dataSha256: sha('SUB_SHA_1'),
      attempts: 1,
    });

    // Tìm submission đang chờ kết quả (resultStatus === null) và cùng dataSha256
    const pending = await repo.submissions.findPendingByCertificateAndSha(
      cert.row.id,
      sha('SUB_SHA_1'),
    );
    expect(pending?.id).toBe(sub1.id);
    expect(pending?.msgId).toBe(sub1.msgId);

    // Cập nhật kết quả sau khi đẩy thành công
    const updated = await repo.submissions.update(sub1.id, {
      attempts: 2,
      httpStatus: 200,
      resCode: 'PS_SYNC_SUCCESS',
      resultStatus: 'accepted',
      serverSubmissionId: 'srv-sub-101',
      warnings: [{ code: 'GKSK_UNSIGNED', field: null }],
      errors: [],
      finishedAt: '2026-11-23T12:05:00.000Z',
    });

    expect(updated?.resultStatus).toBe('accepted');
    expect(updated?.warnings).toEqual([{ code: 'GKSK_UNSIGNED', field: null }]);
    expect(updated?.serverSubmissionId).toBe('srv-sub-101');

    // Khi đã có resultStatus='accepted', findPendingByCertificateAndSha trả về null
    expect(
      await repo.submissions.findPendingByCertificateAndSha(
        cert.row.id,
        sha('SUB_SHA_1'),
      ),
    ).toBeNull();

    // Tạo thêm lần gửi thứ 2
    const sub2 = await repo.submissions.create({
      certificateId: cert.row.id,
      msgId: '7500126112300000000000004000800000000000102',
      sendDatetime: 1781084652000,
      dataSha256: sha('SUB_SHA_2'),
      attempts: 1,
      httpStatus: 200,
      resCode: 'PS_SYNC_SUCCESS',
      resultStatus: 'rejected',
      errors: [{ code: 'GKSK_FACILITY_MISMATCH', field: 'IDBENHVIEN' }],
    });

    const latest = await repo.submissions.findLatestByCertificateId(cert.row.id);
    expect(latest?.id).toBe(sub2.id);

    const latestMap = await repo.submissions.findLatestByCertificateIds([cert.row.id]);
    expect(latestMap.get(cert.row.id)?.id).toBe(sub2.id);
  });

  it('9. Kiểm thử MssqlRepositories và runMigrations qua Mock ConnectionPool (xác nhận 100% tham số hóa qua .input())', async () => {
    const recordedCalls: Array<{
      inputs: Array<{ name: string; value: unknown }>;
      sqlText: string;
    }> = [];

    const fakePool = {
      request() {
        const inputs: Array<{ name: string; value: unknown }> = [];
        const reqObj = {
          input(name: string, _type: unknown, value: unknown) {
            inputs.push({ name, value });
            return reqObj;
          },
          async query(sqlText: string) {
            recordedCalls.push({ inputs: [...inputs], sqlText });
            if (sqlText.includes('INSERT INTO dbo.gksk_import_batches')) {
              return {
                recordset: [
                  {
                    id: 10,
                    filename: 'batch_mssql.xlsx',
                    row_count: 5,
                    created_at: new Date('2026-11-23T10:00:00.000Z'),
                  },
                ],
                rowsAffected: [1],
              };
            }
            if (sqlText.includes('GROUP BY c.status')) {
              return {
                recordset: [
                  { status: 'ready', cnt: 3 },
                  { status: 'accepted', cnt: 2 },
                  { status: 'invalid', cnt: 1 },
                ],
                rowsAffected: [3],
              };
            }
            if (sqlText.includes('SELECT COUNT(1) AS total')) {
              return {
                recordset: [{ total: 6 }],
                rowsAffected: [1],
              };
            }
            if (sqlText.includes('FROM dbo.gksk_certificates')) {
              return {
                recordset: [
                  {
                    id: 1,
                    so: 'TEST.75001.MSSQL.1',
                    fields_json: JSON.stringify(
                      makeRecord({ SO: 'TEST.75001.MSSQL.1' }),
                    ),
                    data_sha256: sha('MSSQL1'),
                    status: 'ready',
                    batch_id: 10,
                    batch_filename: 'batch_mssql.xlsx',
                    excel_row_number: 2,
                    server_certificate_id: null,
                    created_at: new Date('2026-11-23T10:00:00.000Z'),
                    updated_at: new Date('2026-11-23T10:00:00.000Z'),
                  },
                ],
                rowsAffected: [1],
              };
            }
            if (sqlText.includes(' dbo.gksk_submissions')) {
              return {
                recordset: [
                  {
                    id: 50,
                    certificate_id: 1,
                    msg_id: '7500126112300000000000004000800000000000999',
                    send_datetime: 1781084650999,
                    data_sha256: sha('MSSQL1'),
                    attempts: 1,
                    http_status: 200,
                    res_code: 'PS_SYNC_SUCCESS',
                    result_status: 'accepted',
                    server_submission_id: 'srv-50',
                    errors_json: '[]',
                    warnings_json: '[{"code":"GKSK_UNSIGNED","field":null}]',
                    last_error: null,
                    created_at: new Date('2026-11-23T10:01:00.000Z'),
                    finished_at: new Date('2026-11-23T10:01:02.000Z'),
                  },
                ],
                rowsAffected: [1],
              };
            }
            if (
              sqlText.includes('INSERT INTO dbo.gksk_cslt_batches') ||
              sqlText.includes('FROM dbo.gksk_cslt_batches')
            ) {
              return {
                recordset: [
                  {
                    id: 21,
                    cslt_env: 'demo',
                    source_type: 'his',
                    source_label: 'HIS Toàn viện 2026-12-25',
                    qt: 291,
                    fetched_count: 2,
                    inserted_count: 2,
                    updated_count: 0,
                    skipped_count: 0,
                    created_by: 'admin',
                    created_at: new Date('2026-12-25T08:00:00.000Z'),
                  },
                ],
                rowsAffected: [1],
              };
            }
            if (sqlText.includes('INSERT INTO dbo.gksk_cslt_cases')) {
              return {
                recordset: [{ id: 31 }],
                rowsAffected: [1],
              };
            }
            if (
              sqlText.includes('FROM dbo.gksk_cslt_cases') &&
              sqlText.includes('GROUP BY c.status')
            ) {
              return {
                recordset: [
                  { status: 'unsent', cnt: 2 },
                  { status: 'sent', cnt: 1 },
                ],
                rowsAffected: [2],
              };
            }
            if (
              sqlText.includes('FROM dbo.gksk_cslt_cases') &&
              sqlText.includes('SELECT COUNT(1) AS total')
            ) {
              return {
                recordset: [{ total: 3 }],
                rowsAffected: [1],
              };
            }
            if (sqlText.includes('FROM dbo.gksk_cslt_cases')) {
              return {
                recordset: [
                  {
                    id: 31,
                    cslt_env: 'demo',
                    record_key: 'TESTBA260001',
                    so_benh_an: 'TESTBA260001',
                    qt: 291,
                    ho_ten: 'TEST NGUYEN VAN AN',
                    so_giay_to: '075085000111',
                    khoa_id: 22,
                    ten_khoa: 'Khoa Nội tổng hợp',
                    ngay_den_date: '2026-12-25',
                    ngay_di_date: '2026-12-28',
                    case_fields_json: JSON.stringify(makeCsltFields()),
                    data_sha256: sha('CSLT1'),
                    status: 'unsent',
                    previous_status: null,
                    manual_edited: 0,
                    last_action: null,
                    last_extended_to: null,
                    last_message: null,
                    cslt_id: null,
                    batch_id: 21,
                    batch_label: 'HIS Toàn viện 2026-12-25',
                    first_sent_at: null,
                    updated_by: 'admin',
                    created_at: new Date('2026-12-25T08:00:00.000Z'),
                    updated_at: new Date('2026-12-25T08:00:00.000Z'),
                  },
                ],
                rowsAffected: [1],
              };
            }
            if (sqlText.includes('dbo.gksk_cslt_submissions')) {
              return {
                recordset: [
                  {
                    id: 61,
                    case_id: 31,
                    cslt_env: 'demo',
                    action: 'declare',
                    operation: 'vn-stay',
                    http_status: 200,
                    api_code: '200',
                    result_status: 'sent',
                    cslt_id: '75001',
                    cslt_username: 'cslt_test',
                    actor_username: 'admin',
                    extended_to: null,
                    response_message: 'OK',
                    created_at: new Date('2026-12-25T08:10:00.000Z'),
                  },
                ],
                rowsAffected: [1],
              };
            }
            return { recordset: [], rowsAffected: [1] };
          },
        };
        return reqObj;
      },
    } as unknown as sql.ConnectionPool;

    const poolCfg = buildMssqlPoolConfig({
      host: 'localhost',
      port: 1433,
      user: 'sa',
      dbPassword: 'secret',
      name: 'GKSKLaiXe',
      encrypt: false,
      trustServerCert: true,
    });
    expect(poolCfg.server).toBe('localhost');
    expect(poolCfg.database).toBe('GKSKLaiXe');

    const applied = await runMigrations(fakePool);
    expect(applied).toEqual(['001_init', '002_users', '003_cslt', '004_rbac']);

    const mssqlRepo = new MssqlRepositories(fakePool);
    expect(mssqlRepo.kind).toBe('mssql');

    const batch = await mssqlRepo.batches.create({
      filename: 'batch_mssql.xlsx',
      rowCount: 5,
    });
    expect(batch.id).toBe(10);

    const listRes = await mssqlRepo.certificates.list({
      tab: 'unsent',
      batchId: 10,
      q: "100%_test'quote",
      page: 1,
      pageSize: 20,
    });
    expect(listRes.total).toBe(6);
    expect(listRes.counts.all).toBe(6);
    expect(listRes.items[0]?.so).toBe('TEST.75001.MSSQL.1');

    // Kiểm tra tham số @qPattern đã được escape % và _ và truyền qua .input()
    const listQueryCall = recordedCalls.find((c) =>
      c.sqlText.includes('OFFSET @offset ROWS'),
    );
    expect(listQueryCall).toBeDefined();
    expect(listQueryCall?.inputs).toContainEqual({
      name: 'qPattern',
      value: "%100\\%\\_test'quote%",
    });

    await mssqlRepo.certificates.findBySoList(['TEST.75001.MSSQL.1']);
    await mssqlRepo.certificates.findByIds([1]);
    await mssqlRepo.certificates.updateStatus(1, {
      status: 'accepted',
      serverCertificateId: 'srv-cert-1',
    });
    await mssqlRepo.certificates.recoverOnStartup();
    await mssqlRepo.certificates.deleteById(1);

    const createdSub = await mssqlRepo.submissions.create({
      certificateId: 1,
      msgId: '7500126112300000000000004000800000000000999',
      sendDatetime: 1781084650999,
      dataSha256: sha('MSSQL1'),
    });
    expect(createdSub.id).toBe(50);
    await mssqlRepo.submissions.update(50, { attempts: 2 });
    await mssqlRepo.submissions.findByMsgId(createdSub.msgId);
    await mssqlRepo.submissions.listByCertificateId(1);
    await mssqlRepo.submissions.findLatestByCertificateId(1);
    await mssqlRepo.submissions.findLatestByCertificateIds([1]);
    await mssqlRepo.submissions.findPendingByCertificateAndSha(1, sha('MSSQL1'));

    // Kiểm tra các phương thức CSLT trên MssqlRepositories qua fakePool
    const csltBatch = await mssqlRepo.csltBatches.create({
      csltEnv: 'demo',
      sourceType: 'his',
      sourceLabel: 'HIS Toàn viện 2026-12-25',
      qt: 291,
      fetchedCount: 2,
      insertedCount: 2,
      updatedCount: 0,
      skippedCount: 0,
      createdBy: 'admin',
    });
    expect(csltBatch.id).toBe(21);
    await mssqlRepo.csltBatches.findById(21);
    await mssqlRepo.csltBatches.list({ csltEnv: 'demo', qt: 291 });

    await mssqlRepo.csltCases.upsertByEnvAndKey({
      csltEnv: 'demo',
      recordKey: 'TESTBA260001',
      soBenhAn: 'TESTBA260001',
      qt: 291,
      hoTen: 'TEST NGUYEN VAN AN',
      soGiayTo: '075085000111',
      khoaId: 22,
      tenKhoa: 'Khoa Nội tổng hợp',
      ngayDenDate: '2026-12-25',
      ngayDiDate: '2026-12-28',
      caseFields: makeCsltFields(),
      dataSha256: sha('CSLT1'),
      status: 'unsent',
      batchId: 21,
      updatedBy: 'admin',
    });
    await mssqlRepo.csltCases.findById(31);
    await mssqlRepo.csltCases.findByIds([31]);
    await mssqlRepo.csltCases.findByEnvAndRecordKeys('demo', ['TESTBA260001']);
    await mssqlRepo.csltCases.findByEnvQtDocAndArrival(
      'demo',
      291,
      '075085000111',
      '2026-12-25',
    );
    const csltList = await mssqlRepo.csltCases.list({
      csltEnv: 'demo',
      tab: 'unsent',
      q: "100%_test'quote",
      page: 1,
      pageSize: 20,
    });
    expect(csltList.items[0]?.recordKey).toBe('TESTBA260001');
    await mssqlRepo.csltCases.updateById(31, {
      manualEdited: true,
      updatedBy: 'admin',
    });
    await mssqlRepo.csltCases.markSending([31], 'admin');
    const csltRecover = await mssqlRepo.csltCases.recoverCsltOnStartup();
    expect(csltRecover.totalRecovered).toBe(2);
    await mssqlRepo.csltCases.deleteById(31);

    const csltSub = await mssqlRepo.csltSubmissions.create({
      caseId: 31,
      csltEnv: 'demo',
      action: 'declare',
      operation: 'vn-stay',
      httpStatus: 200,
      apiCode: '200',
      resultStatus: 'sent',
      csltId: '75001',
      csltUsername: 'cslt_test',
      actorUsername: 'admin',
    });
    expect(csltSub.id).toBe(61);
    await mssqlRepo.csltSubmissions.findById(61);
    await mssqlRepo.csltSubmissions.listByCaseId(31);
    await mssqlRepo.csltSubmissions.findLatestByCaseIds([31]);
  });

  it('10. Quét tĩnh toàn bộ migrations/*.sql, mssqlRepo.ts và connection.ts: đủ 12 bảng gksk_*, 8 chỉ mục, 0 DROP/TRUNCATE, 100% truy vấn dùng @param qua .input()', () => {
    const migrationsDir = resolveDefaultMigrationsDir();
    const migrationFiles = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort((a, b) => a.localeCompare(b));
    expect(migrationFiles).toEqual([
      '001_init.sql',
      '002_users.sql',
      '003_cslt.sql',
      '004_rbac.sql',
    ]);

    const sqlContent = migrationFiles
      .map((f) => fs.readFileSync(path.join(migrationsDir, f), 'utf8'))
      .join('\n');
    const rbacSqlContent = fs.readFileSync(
      path.join(migrationsDir, '004_rbac.sql'),
      'utf8',
    );
    const mssqlRepoPath = path.join(__dirname, 'mssqlRepo.ts');
    const connectionPath = path.join(__dirname, 'connection.ts');
    const mssqlRepoContent = fs.readFileSync(mssqlRepoPath, 'utf8');
    const connectionContent = fs.readFileSync(connectionPath, 'utf8');

    // 1. Không có lệnh DROP hoặc TRUNCATE trong migration SQL, mssqlRepo.ts và connection.ts
    expect(/\b(DROP|TRUNCATE)\b/i.test(sqlContent)).toBe(false);
    expect(/\b(DROP|TRUNCATE)\b/i.test(mssqlRepoContent)).toBe(false);
    expect(/\b(DROP|TRUNCATE)\b/i.test(connectionContent)).toBe(false);

    // 2. Mọi bảng tạo trong migrations/*.sql đều thuộc đúng 12 bảng tiền tố gksk_ theo thứ tự tạo và có IF OBJECT_ID(...) IS NULL
    const createdTables = Array.from(
      sqlContent.matchAll(/CREATE\s+TABLE\s+(?:dbo\.)?([A-Za-z0-9_]+)/gi),
      (m) => m[1] ?? '',
    );
    expect(GKSK_TABLE_NAMES).toHaveLength(12);
    expect(createdTables).toEqual([...GKSK_TABLE_NAMES]);
    for (const tbl of createdTables) {
      expect(tbl.startsWith('gksk_')).toBe(true);
      expect(sqlContent).toContain(`IF OBJECT_ID(N'dbo.${tbl}', N'U') IS NULL`);
    }

    // 2a. Kiểm tra ràng buộc ON DELETE CASCADE và CHECK (effect IN ('allow', 'deny')) trong 004_rbac.sql
    expect(rbacSqlContent).toMatch(
      /REFERENCES\s+dbo\.gksk_roles\(id\)\s+ON\s+DELETE\s+CASCADE/i,
    );
    expect(rbacSqlContent).toMatch(
      /REFERENCES\s+dbo\.gksk_users\(id\)\s+ON\s+DELETE\s+CASCADE/i,
    );
    expect(rbacSqlContent).toMatch(
      /CHECK\s*\(\s*effect\s+IN\s*\(\s*'allow'\s*,\s*'deny'\s*\)\s*\)/i,
    );

    // 2b. Kiểm tra đủ 8 chỉ mục (3 GKSK + 4 CSLT ix_gksk_cslt_* + 1 RBAC ix_gksk_user_roles_role)
    const createdIndexes = Array.from(
      sqlContent.matchAll(/CREATE\s+INDEX\s+([A-Za-z0-9_]+)\s+ON\s+(?:dbo\.)?([A-Za-z0-9_]+)/gi),
      (m) => ({ name: m[1] ?? '', table: m[2] ?? '' }),
    );
    expect(createdIndexes).toHaveLength(8);
    const csltIndexes = createdIndexes
      .filter((idx) => idx.name.startsWith('ix_gksk_cslt_'))
      .map((idx) => idx.name);
    expect(csltIndexes).toEqual([
      'ix_gksk_cslt_case_env_qt_status',
      'ix_gksk_cslt_case_env_ngayden',
      'ix_gksk_cslt_case_env_soba',
      'ix_gksk_cslt_sub_case',
    ]);
    expect(createdIndexes).toContainEqual({
      name: 'ix_gksk_user_roles_role',
      table: 'gksk_user_roles',
    });

    // 3. Mọi bảng tham chiếu trong câu SQL của mssqlRepo.ts đều bắt đầu bằng gksk_
    const referencedTables = Array.from(
      mssqlRepoContent.matchAll(
        /\b(?:FROM|INTO|UPDATE|JOIN)\s+dbo\.([A-Za-z0-9_]+)/gi,
      ),
      (m) => m[1] ?? '',
    );
    expect(referencedTables.length).toBeGreaterThan(0);
    for (const tbl of referencedTables) {
      expect(tbl.startsWith('gksk_')).toBe(true);
    }

    // 4. Mọi câu lệnh DELETE trong mssqlRepo.ts bắt buộc phải có mệnh đề WHERE tham số hóa
    //    (WHERE (id = @id | role_id = @roleId | user_id = @userId)), tuyệt đối cấm DELETE không WHERE
    const rawDeleteKeywordCount = Array.from(
      mssqlRepoContent.matchAll(/\bDELETE\b/gi),
    ).length;
    const deleteMatches = Array.from(
      mssqlRepoContent.matchAll(/DELETE\s+FROM\s+dbo\.([A-Za-z0-9_]+)[\s\S]*?;/gi),
      (m) => m[0],
    );
    expect(deleteMatches.length).toBeGreaterThanOrEqual(5);
    expect(deleteMatches.length).toBe(rawDeleteKeywordCount);
    for (const delSql of deleteMatches) {
      expect(delSql).toMatch(
        /\bWHERE\s+(?:id\s*=\s*@id|role_id\s*=\s*@roleId|user_id\s*=\s*@userId)\b/i,
      );
    }

    // 5. Tuyệt đối không có phép nội suy chuỗi ${...} bên trong bất kỳ lời gọi .query(`...`) nào của mssqlRepo.ts và connection.ts
    const mssqlQueryBlocks = Array.from(
      mssqlRepoContent.matchAll(/\.query(?:<[^>]+>)?\(\s*`([\s\S]*?)`\s*,?\s*\)/g),
      (m) => m[1] ?? '',
    );
    const connectionQueryBlocks = Array.from(
      connectionContent.matchAll(/\.query(?:<[^>]+>)?\(\s*`([\s\S]*?)`\s*,?\s*\)/g),
      (m) => m[1] ?? '',
    );
    const queryBlocks = [...mssqlQueryBlocks, ...connectionQueryBlocks];
    expect(queryBlocks.length).toBeGreaterThanOrEqual(35);
    for (const sqlBlock of queryBlocks) {
      expect(sqlBlock).not.toContain('${');
    }

    // 6. Mọi tham số @param sử dụng trong các câu SQL của mssqlRepo.ts đều được đăng ký qua .input('param', ...)
    const declaredInputs = new Set(
      Array.from(
        mssqlRepoContent.matchAll(/\.input\(\s*'([A-Za-z0-9_]+)'/g),
        (m) => m[1] ?? '',
      ),
    );
    const usedSqlParams = new Set(
      mssqlQueryBlocks.flatMap((block) =>
        Array.from(block.matchAll(/@([A-Za-z0-9_]+)/g), (m) => m[1] ?? ''),
      ),
    );
    expect(usedSqlParams.size).toBeGreaterThanOrEqual(35);
    for (const param of usedSqlParams) {
      expect(declaredInputs.has(param)).toBe(true);
    }
  });

  it('11. UsersRepository (InMemory & MSSQL): upsertByUsername, findByUsername, list (ẩn passwordHash), updatePassword, updateActiveStatus', async () => {
    const repo = createRepositories();

    const u1 = await repo.users.upsertByUsername({
      username: 'thangnh',
      passwordHash: '$2b$10$hash1',
      fullName: 'Nguyễn Hoàng Thắng',
    });
    expect(u1.created).toBe(true);
    expect(u1.row.id).toBe(1);
    expect(u1.row.username).toBe('thangnh');
    expect(u1.row.fullName).toBe('Nguyễn Hoàng Thắng');
    expect(u1.row.isActive).toBe(true);
    expect('passwordHash' in u1.row).toBe(false);

    // Upsert lại cùng username -> cập nhật thông tin, giữ nguyên id
    const u1Updated = await repo.users.upsertByUsername({
      username: 'thangnh',
      passwordHash: '$2b$10$hash2',
      fullName: 'Nguyễn Hoàng Thắng (KHTH)',
    });
    expect(u1Updated.created).toBe(false);
    expect(u1Updated.row.id).toBe(1);
    expect(u1Updated.row.fullName).toBe('Nguyễn Hoàng Thắng (KHTH)');

    const found = await repo.users.findByUsername('THANGNH');
    expect(found?.id).toBe(1);
    expect(found?.passwordHash).toBe('$2b$10$hash2');

    // Cập nhật mật khẩu & trạng thái
    const afterPass = await repo.users.updatePassword(1, '$2b$10$hash3');
    expect(afterPass?.id).toBe(1);
    expect((await repo.users.findById(1))?.passwordHash).toBe('$2b$10$hash3');

    const afterStatus = await repo.users.updateActiveStatus(1, false);
    expect(afterStatus?.isActive).toBe(false);
    expect((await repo.users.findById(1))?.isActive).toBe(false);

    const list = await repo.users.list();
    expect(list).toHaveLength(1);
    expect(list[0]?.username).toBe('thangnh');
  });

  it('12. CSLT Batches & Cases: tách biệt demo/production, UNIQUE (cslt_env, record_key) và bảo toàn manual_edited', async () => {
    const repo = createRepositories();

    const batchDemo = await repo.csltBatches.create({
      csltEnv: 'demo',
      sourceType: 'his',
      sourceLabel: 'HIS Toàn viện 2026-12-25',
      qt: 291,
      fetchedCount: 2,
      insertedCount: 2,
      updatedCount: 0,
      skippedCount: 0,
      createdBy: 'thangnh',
      createdAt: '2026-12-25T08:00:00.000Z',
    });
    const batchProd = await repo.csltBatches.create({
      csltEnv: 'production',
      sourceType: 'excel_bca_nn',
      sourceLabel: 'tblt_nn_import.xlsx',
      qt: 0,
      fetchedCount: 1,
      insertedCount: 1,
      updatedCount: 0,
      skippedCount: 0,
      createdBy: 'admin',
      createdAt: '2026-12-25T09:00:00.000Z',
    });

    expect(await repo.csltBatches.findById(batchDemo.id)).toEqual(batchDemo);
    expect((await repo.csltBatches.list({ csltEnv: 'demo' })).map((b) => b.id)).toEqual([
      batchDemo.id,
    ]);
    expect((await repo.csltBatches.list({ qt: 0 })).map((b) => b.id)).toEqual([
      batchProd.id,
    ]);

    // Cùng record_key='TESTBA260001' nhưng khác cslt_env ('demo' vs 'production') -> tạo 2 bản ghi độc lập
    const demoUpsert = await repo.csltCases.upsertByEnvAndKey({
      csltEnv: 'demo',
      recordKey: 'TESTBA260001',
      soBenhAn: 'TESTBA260001',
      qt: 291,
      hoTen: 'TEST NGUYEN VAN AN',
      soGiayTo: '075085000111',
      khoaId: 22,
      tenKhoa: 'Khoa Nội tổng hợp',
      ngayDenDate: '2026-12-25',
      ngayDiDate: '2026-12-28',
      caseFields: makeCsltFields(),
      dataSha256: sha('CSLT_DEMO_1'),
      status: 'unsent',
      manualEdited: true,
      batchId: batchDemo.id,
      updatedBy: 'thangnh',
    });
    const prodUpsert = await repo.csltCases.upsertByEnvAndKey({
      csltEnv: 'production',
      recordKey: 'TESTBA260001',
      soBenhAn: 'TESTBA260001',
      qt: 291,
      hoTen: 'TEST NGUYEN VAN AN PROD',
      soGiayTo: '075085000111',
      khoaId: 22,
      tenKhoa: 'Khoa Nội tổng hợp',
      ngayDenDate: '2026-12-25',
      ngayDiDate: '2026-12-29',
      caseFields: makeCsltFields({ hoTen: 'TEST NGUYEN VAN AN PROD' }),
      dataSha256: sha('CSLT_PROD_1'),
      status: 'sent',
      batchId: batchProd.id,
      updatedBy: 'admin',
    });

    expect(demoUpsert.created).toBe(true);
    expect(prodUpsert.created).toBe(true);
    expect(demoUpsert.row.id).not.toBe(prodUpsert.row.id);
    expect(demoUpsert.row.batchLabel).toBe('HIS Toàn viện 2026-12-25');
    expect(demoUpsert.row.manualEdited).toBe(true);

    // Upsert lại cùng (demo, TESTBA260001) không truyền manualEdited -> giữ nguyên id và bảo toàn manualEdited=true
    const demoOverwrite = await repo.csltCases.upsertByEnvAndKey({
      csltEnv: 'demo',
      recordKey: 'TESTBA260001',
      soBenhAn: 'TESTBA260001',
      qt: 291,
      hoTen: 'TEST NGUYEN VAN AN V2',
      soGiayTo: '075085000111',
      khoaId: 22,
      tenKhoa: 'Khoa Nội tổng hợp',
      ngayDenDate: '2026-12-25',
      ngayDiDate: '2026-12-30',
      caseFields: makeCsltFields({ hoTen: 'TEST NGUYEN VAN AN V2' }),
      dataSha256: sha('CSLT_DEMO_2'),
      status: 'unsent',
      batchId: batchDemo.id,
      updatedBy: 'thangnh',
    });

    expect(demoOverwrite.created).toBe(false);
    expect(demoOverwrite.row.id).toBe(demoUpsert.row.id);
    expect(demoOverwrite.row.manualEdited).toBe(true);
    expect(demoOverwrite.row.ngayDiDate).toBe('2026-12-30');

    // Bản ghi ở production không bị ảnh hưởng
    const prodFetched = await repo.csltCases.findByEnvAndRecordKey(
      'production',
      'TESTBA260001',
    );
    expect(prodFetched?.status).toBe('sent');
    expect(prodFetched?.hoTen).toBe('TEST NGUYEN VAN AN PROD');

    // Tra cứu khớp theo (csltEnv, qt, soGiayTo, ngayDenDate) hỗ trợ import mẫu BCA không có SoBenhAn
    const matchedDoc = await repo.csltCases.findByEnvQtDocAndArrival(
      'demo',
      291,
      '075085000111',
      '2026-12-25',
    );
    expect(matchedDoc).toHaveLength(1);
    expect(matchedDoc[0]?.id).toBe(demoUpsert.row.id);

    // updateById cho phép reset manualEdited=false khi overwriteEmpty=true
    const resetManual = await repo.csltCases.updateById(demoUpsert.row.id, {
      manualEdited: false,
      updatedBy: 'admin',
    });
    expect(resetManual?.manualEdited).toBe(false);
  });

  it('13. CSLT Cases: lọc 6 tab, counts đủ 9 trường, tách qt/khoa/ngày đến, phân trang và tìm kiếm q an toàn %, _, \'', async () => {
    const repo = createRepositories();
    const b1 = await repo.csltBatches.create({
      csltEnv: 'demo',
      sourceType: 'his',
      sourceLabel: 'Đợt 1',
      qt: 291,
      createdBy: 'admin',
    });

    await repo.csltCases.upsertManyByEnvAndKey([
      {
        csltEnv: 'demo',
        recordKey: 'TESTBA01',
        soBenhAn: 'TESTBA01',
        qt: 291,
        hoTen: 'TEST MOT',
        soGiayTo: '075085000001',
        khoaId: 22,
        tenKhoa: 'Khoa Nội tổng hợp',
        ngayDenDate: '2026-12-20',
        caseFields: makeCsltFields({ soBenhAn: 'TESTBA01', hoTen: 'TEST MOT' }),
        dataSha256: sha('C1'),
        status: 'unsent',
        batchId: b1.id,
        updatedBy: 'admin',
      },
      {
        csltEnv: 'demo',
        recordKey: 'TESTBA02',
        soBenhAn: 'TESTBA02',
        qt: 291,
        hoTen: 'TEST HAI',
        soGiayTo: '075085000002',
        khoaId: 20,
        tenKhoa: 'Khoa Ngoại tổng hợp',
        ngayDenDate: '2026-12-21',
        caseFields: makeCsltFields({ soBenhAn: 'TESTBA02', hoTen: 'TEST HAI' }),
        dataSha256: sha('C2'),
        status: 'sent',
        batchId: b1.id,
        updatedBy: 'admin',
      },
      {
        csltEnv: 'demo',
        recordKey: 'TESTBA03',
        soBenhAn: 'TESTBA03',
        qt: 291,
        hoTen: 'TEST BA',
        soGiayTo: '075085000003',
        khoaId: 20,
        tenKhoa: 'Khoa Ngoại tổng hợp',
        ngayDenDate: '2026-12-22',
        caseFields: makeCsltFields({ soBenhAn: 'TESTBA03', hoTen: 'TEST BA' }),
        dataSha256: sha('C3'),
        status: 'invalid',
        batchId: b1.id,
        updatedBy: 'admin',
      },
      {
        csltEnv: 'demo',
        recordKey: 'TESTBA04',
        soBenhAn: 'TESTBA04',
        qt: 291,
        hoTen: "TEST O'CONNOR_100%",
        soGiayTo: '075085000004',
        khoaId: 22,
        tenKhoa: 'Khoa Nội tổng hợp',
        ngayDenDate: '2026-12-23',
        caseFields: makeCsltFields({ soBenhAn: 'TESTBA04', hoTen: "TEST O'CONNOR_100%" }),
        dataSha256: sha('C4'),
        status: 'failed',
        batchId: b1.id,
        updatedBy: 'admin',
      },
      {
        csltEnv: 'demo',
        recordKey: 'TESTBA05',
        soBenhAn: 'TESTBA05',
        qt: 0,
        hoTen: 'TEST JOHN CHECKOUT',
        soGiayTo: 'TESTP555',
        khoaId: 286,
        tenKhoa: 'Khoa Cấp cứu',
        ngayDenDate: '2026-12-24',
        caseFields: makeCsltFields({ qt: 0, soBenhAn: 'TESTBA05', hoTen: 'TEST JOHN CHECKOUT' }),
        dataSha256: sha('C5'),
        status: 'checked_out',
        batchId: b1.id,
        updatedBy: 'admin',
      },
      {
        csltEnv: 'demo',
        recordKey: 'TESTBA06',
        soBenhAn: 'TESTBA06',
        qt: 0,
        hoTen: 'TEST JANE EXTEND',
        soGiayTo: 'TESTP666',
        khoaId: 286,
        tenKhoa: 'Khoa Cấp cứu',
        ngayDenDate: '2026-12-25',
        caseFields: makeCsltFields({ qt: 0, soBenhAn: 'TESTBA06', hoTen: 'TEST JANE EXTEND' }),
        dataSha256: sha('C6'),
        status: 'extended',
        batchId: b1.id,
        updatedBy: 'admin',
      },
      {
        csltEnv: 'demo',
        recordKey: 'TESTBA07',
        soBenhAn: 'TESTBA07',
        qt: 291,
        hoTen: 'TEST SENDING',
        soGiayTo: '075085000007',
        khoaId: 22,
        tenKhoa: 'Khoa Nội tổng hợp',
        ngayDenDate: '2026-12-25',
        caseFields: makeCsltFields({ soBenhAn: 'TESTBA07', hoTen: 'TEST SENDING' }),
        dataSha256: sha('C7'),
        status: 'sending',
        previousStatus: 'unsent',
        batchId: b1.id,
        updatedBy: 'admin',
      },
      // Bản ghi khác môi trường -> tuyệt đối không lẫn vào demo
      {
        csltEnv: 'production',
        recordKey: 'TESTBA_PROD_ONLY',
        soBenhAn: 'TESTBA_PROD_ONLY',
        qt: 291,
        hoTen: 'TEST PROD',
        soGiayTo: '075085000099',
        khoaId: 22,
        tenKhoa: 'Khoa Nội tổng hợp',
        ngayDenDate: '2026-12-25',
        caseFields: makeCsltFields({ soBenhAn: 'TESTBA_PROD_ONLY' }),
        dataSha256: sha('C_PROD'),
        status: 'unsent',
        updatedBy: 'admin',
      },
    ]);

    const counts = await repo.csltCases.countByStatus({ csltEnv: 'demo' });
    expect(counts).toEqual({
      all: 7,
      unsent: 1,
      sent: 1,
      attention: 2, // invalid(1) + failed(1)
      checked_out: 1,
      extended: 1,
      invalid: 1,
      failed: 1,
      sending: 1,
    });

    expect((await repo.csltCases.list({ csltEnv: 'demo', tab: 'unsent' })).total).toBe(1);
    expect((await repo.csltCases.list({ csltEnv: 'demo', tab: 'sent' })).total).toBe(1);
    expect((await repo.csltCases.list({ csltEnv: 'demo', tab: 'attention' })).total).toBe(2);
    expect(
      (await repo.csltCases.list({ csltEnv: 'demo', tab: 'attention', status: 'failed' })).total,
    ).toBe(1);
    expect((await repo.csltCases.list({ csltEnv: 'demo', tab: 'checked_out' })).total).toBe(1);
    expect((await repo.csltCases.list({ csltEnv: 'demo', tab: 'extended' })).total).toBe(1);

    // Lọc theo qt, khoaId, khoảng ngày đến
    expect((await repo.csltCases.list({ csltEnv: 'demo', qt: 0 })).total).toBe(2);
    expect((await repo.csltCases.list({ csltEnv: 'demo', khoaId: 20 })).total).toBe(2);
    expect(
      (
        await repo.csltCases.list({
          csltEnv: 'demo',
          fromDate: '2026-12-22',
          toDate: '2026-12-24',
        })
      ).total,
    ).toBe(3);

    // Tìm kiếm an toàn với %, _, ', SQL injection
    expect((await repo.csltCases.list({ csltEnv: 'demo', q: '100%' })).items[0]?.recordKey).toBe(
      'TESTBA04',
    );
    expect((await repo.csltCases.list({ csltEnv: 'demo', q: "O'CONNOR_" })).total).toBe(1);
    expect((await repo.csltCases.list({ csltEnv: 'demo', q: "' OR '1'='1" })).total).toBe(0);
  });

  it('14. CSLT recoverCsltOnStartup(): xử lý chuẩn cả 2 nhánh previous_status (sent/extended -> khôi phục; unsent/failed/invalid/null -> failed)', async () => {
    const repo = createRepositories();

    const { rows } = await repo.csltCases.upsertManyByEnvAndKey([
      {
        csltEnv: 'demo',
        recordKey: 'TESTBA_REC_SENT',
        soBenhAn: 'TESTBA_REC_SENT',
        qt: 291,
        hoTen: 'TEST REC SENT',
        caseFields: makeCsltFields({ soBenhAn: 'TESTBA_REC_SENT' }),
        dataSha256: sha('RS1'),
        status: 'sent',
        updatedBy: 'admin',
      },
      {
        csltEnv: 'demo',
        recordKey: 'TESTBA_REC_EXT',
        soBenhAn: 'TESTBA_REC_EXT',
        qt: 291,
        hoTen: 'TEST REC EXT',
        caseFields: makeCsltFields({ soBenhAn: 'TESTBA_REC_EXT' }),
        dataSha256: sha('RS2'),
        status: 'extended',
        updatedBy: 'admin',
      },
      {
        csltEnv: 'demo',
        recordKey: 'TESTBA_REC_UNSENT',
        soBenhAn: 'TESTBA_REC_UNSENT',
        qt: 291,
        hoTen: 'TEST REC UNSENT',
        caseFields: makeCsltFields({ soBenhAn: 'TESTBA_REC_UNSENT' }),
        dataSha256: sha('RS3'),
        status: 'unsent',
        updatedBy: 'admin',
      },
      {
        csltEnv: 'demo',
        recordKey: 'TESTBA_REC_FAILED',
        soBenhAn: 'TESTBA_REC_FAILED',
        qt: 291,
        hoTen: 'TEST REC FAILED',
        caseFields: makeCsltFields({ soBenhAn: 'TESTBA_REC_FAILED' }),
        dataSha256: sha('RS4'),
        status: 'failed',
        updatedBy: 'admin',
      },
      {
        csltEnv: 'demo',
        recordKey: 'TESTBA_REC_NULL',
        soBenhAn: 'TESTBA_REC_NULL',
        qt: 291,
        hoTen: 'TEST REC NULL',
        caseFields: makeCsltFields({ soBenhAn: 'TESTBA_REC_NULL' }),
        dataSha256: sha('RS5'),
        status: 'sending',
        previousStatus: null,
        updatedBy: 'admin',
      },
      {
        csltEnv: 'demo',
        recordKey: 'TESTBA_REC_SAFE',
        soBenhAn: 'TESTBA_REC_SAFE',
        qt: 291,
        hoTen: 'TEST REC SAFE',
        caseFields: makeCsltFields({ soBenhAn: 'TESTBA_REC_SAFE' }),
        dataSha256: sha('RS6'),
        status: 'checked_out',
        updatedBy: 'admin',
      },
    ]);

    // Chuyển 4 bản ghi đầu sang sending qua markSending (tự lưu previous_status)
    const marked = await repo.csltCases.markSending(
      rows.slice(0, 4).map((r) => r.id),
      'thangnh',
      '2026-12-25T10:00:00.000Z',
    );
    expect(marked).toBe(4);

    // Gọi markSending lần 2 cho cùng các ID đang sending -> không ghi đè previous_status
    expect(
      await repo.csltCases.markSending(
        rows.slice(0, 4).map((r) => r.id),
        'thangnh',
      ),
    ).toBe(0);

    const recovered = await repo.csltCases.recoverCsltOnStartup(
      '2026-12-25T10:05:00.000Z',
    );
    expect(recovered).toEqual({
      restoredPreviousCount: 2,
      markedFailedCount: 3,
      totalRecovered: 5,
    });

    const afterSent = await repo.csltCases.findByEnvAndRecordKey('demo', 'TESTBA_REC_SENT');
    expect(afterSent?.status).toBe('sent');
    expect(afterSent?.previousStatus).toBeNull();
    expect(afterSent?.lastMessage).toBe(CSLT_RECOVER_TS_GH_MESSAGE);

    const afterExt = await repo.csltCases.findByEnvAndRecordKey('demo', 'TESTBA_REC_EXT');
    expect(afterExt?.status).toBe('extended');
    expect(afterExt?.previousStatus).toBeNull();
    expect(afterExt?.lastMessage).toBe(CSLT_RECOVER_TS_GH_MESSAGE);

    for (const key of ['TESTBA_REC_UNSENT', 'TESTBA_REC_FAILED', 'TESTBA_REC_NULL']) {
      const row = await repo.csltCases.findByEnvAndRecordKey('demo', key);
      expect(row?.status).toBe('failed');
      expect(row?.previousStatus).toBeNull();
      expect(row?.lastMessage).toBe(CSLT_RECOVER_DECLARE_MESSAGE);
    }

    // Bản ghi checked_out không bị tác động
    const safeRow = await repo.csltCases.findByEnvAndRecordKey('demo', 'TESTBA_REC_SAFE');
    expect(safeRow?.status).toBe('checked_out');
    expect(safeRow?.lastMessage).toBeNull();
  });

  it('15. CSLT Submissions & ON DELETE CASCADE: tạo/liệt kê lịch sử gửi và xóa dây chuyền khi xóa HSBA', async () => {
    const repo = createRepositories();

    const c1 = await repo.csltCases.upsertByEnvAndKey({
      csltEnv: 'demo',
      recordKey: 'TESTBA_DEL_1',
      soBenhAn: 'TESTBA_DEL_1',
      qt: 291,
      hoTen: 'TEST DEL 1',
      caseFields: makeCsltFields({ soBenhAn: 'TESTBA_DEL_1' }),
      dataSha256: sha('CD1'),
      status: 'failed',
      updatedBy: 'admin',
    });
    const c2 = await repo.csltCases.upsertByEnvAndKey({
      csltEnv: 'demo',
      recordKey: 'TESTBA_DEL_2',
      soBenhAn: 'TESTBA_DEL_2',
      qt: 291,
      hoTen: 'TEST DEL 2',
      caseFields: makeCsltFields({ soBenhAn: 'TESTBA_DEL_2' }),
      dataSha256: sha('CD2'),
      status: 'sent',
      updatedBy: 'admin',
    });

    const s1 = await repo.csltSubmissions.create({
      caseId: c1.row.id,
      csltEnv: 'demo',
      action: 'declare',
      operation: 'vn-stay',
      httpStatus: 400,
      apiCode: '400',
      resultStatus: 'failed',
      actorUsername: 'thangnh',
      responseMessage: 'Thiếu số phòng',
    });
    const s2 = await repo.csltSubmissions.create({
      caseId: c1.row.id,
      csltEnv: 'demo',
      action: 'manual_confirm',
      operation: 'manual-sync',
      resultStatus: 'sent',
      actorUsername: 'thangnh',
      responseMessage: 'Đã nộp Excel trên cổng BCA',
    });
    const sOther = await repo.csltSubmissions.create({
      caseId: c2.row.id,
      csltEnv: 'demo',
      action: 'declare',
      operation: 'vn-stay',
      httpStatus: 200,
      apiCode: '200',
      resultStatus: 'sent',
      csltId: '75001',
      csltUsername: 'cslt_nv',
      actorUsername: 'thangnh',
      responseMessage: 'Thành công',
    });

    const listC1 = await repo.csltSubmissions.listByCaseId(c1.row.id);
    expect(listC1.map((s) => s.id)).toEqual([s2.id, s1.id]);

    const latestMap = await repo.csltSubmissions.findLatestByCaseIds([c1.row.id, c2.row.id]);
    expect(latestMap.get(c1.row.id)?.id).toBe(s2.id);
    expect(latestMap.get(c2.row.id)?.id).toBe(sOther.id);

    // Xóa c1 -> xóa dây chuyền s1 & s2, giữ nguyên sOther của c2
    expect(await repo.csltCases.deleteById(c1.row.id)).toBe(true);
    expect(await repo.csltCases.deleteById(c1.row.id)).toBe(false);
    expect(await repo.csltCases.findById(c1.row.id)).toBeNull();
    expect(await repo.csltSubmissions.listByCaseId(c1.row.id)).toEqual([]);
    expect(await repo.csltSubmissions.findById(s1.id)).toBeNull();
    expect(await repo.csltSubmissions.findById(sOther.id)).not.toBeNull();
  });

  async function assertRbacRepositoryParity(repo: DbRepositories): Promise<void> {
    // 1. Seed 5 nhóm mặc định, kiểm tra list/findById/findByCode & chuẩn hóa thứ tự quyền
    for (const seed of DEFAULT_ROLE_SEEDS) {
      const created = await repo.roles.create({
        code: seed.code,
        name: seed.name,
        description: seed.description,
        isSystem: seed.isSystem,
        permissions: [...seed.permissions].reverse(),
      });
      expect(created.code).toBe(seed.code);
      expect(created.isSystem).toBe(seed.isSystem);
      expect(created.permissions).toEqual([...seed.permissions]);
      expect(created.userCount).toBe(0);
    }

    const listed = await repo.roles.list();
    expect(listed.map((r) => r.code)).toEqual([
      'super_admin',
      'staff_all',
      'gksk_staff',
      'cslt_staff',
      'viewer',
    ]);

    // Trùng code (không phân biệt hoa/thường) -> ném lỗi ràng buộc ux_gksk_roles_code
    await expect(
      repo.roles.create({
        code: 'VIEWER',
        name: 'Nhóm trùng',
      }),
    ).rejects.toThrow(/ux_gksk_roles_code/);

    // Update & setRolePermissions cho nhóm tùy chỉnh
    const custom = await repo.roles.create({
      code: 'khoa_noi_staff',
      name: 'Nhân viên Khoa Nội',
      description: 'Nhóm thử nghiệm',
      permissions: ['cslt.submit', 'cslt.view'],
    });
    expect(custom.permissions).toEqual(['cslt.view', 'cslt.submit']);

    const updatedCustom = await repo.roles.update(custom.id, {
      name: 'Nhân viên Khoa Nội Tổng hợp',
      description: 'Đã cập nhật',
      permissions: ['cslt.view', 'cslt.edit', 'cslt.export'],
    });
    expect(updatedCustom?.name).toBe('Nhân viên Khoa Nội Tổng hợp');
    expect(updatedCustom?.permissions).toEqual([
      'cslt.view',
      'cslt.edit',
      'cslt.export',
    ]);

    const afterSetPerms = await repo.roles.setRolePermissions(custom.id, [
      'cslt.export',
      'cslt.view',
    ]);
    expect(afterSetPerms?.permissions).toEqual(['cslt.view', 'cslt.export']);
    expect(await repo.roles.update(99999, { name: 'Không tồn tại' })).toBeNull();
    expect(await repo.roles.setRolePermissions(99999, ['gksk.view'])).toBeNull();

    // 2. Gán nhiều nhóm & ghi đè allow/deny cho user, đếm active users
    const superAdminRole = (await repo.roles.findByCode(SUPER_ADMIN_ROLE_CODE))!;
    const gkskRole = (await repo.roles.findByCode('gksk_staff'))!;

    const uAdminActive = await repo.users.upsertByUsername({
      username: 'admin',
      passwordHash: '$2b$10$a1',
      fullName: 'Admin Hoạt động',
      isActive: true,
    });
    const uAdminInactive = await repo.users.upsertByUsername({
      username: 'old_admin',
      passwordHash: '$2b$10$a2',
      fullName: 'Admin Đã khóa',
      isActive: false,
    });
    const uStaff = await repo.users.upsertByUsername({
      username: 'nv_khth',
      passwordHash: '$2b$10$a3',
      fullName: 'Nhân viên KHTH',
      isActive: true,
    });

    await repo.roles.setUserRoles(uAdminActive.row.id, [superAdminRole.id]);
    await repo.roles.setUserRoles(uAdminInactive.row.id, [superAdminRole.id]);
    await repo.roles.setUserRoles(uStaff.row.id, [
      custom.id,
      gkskRole.id,
      custom.id,
    ]);

    expect(await repo.roles.countUsersInRole(superAdminRole.id)).toBe(2);
    expect(
      await repo.roles.countActiveUsersWithRoleCode(SUPER_ADMIN_ROLE_CODE),
    ).toBe(1);

    await repo.roles.setUserPermissionOverrides(uStaff.row.id, [
      { permissionCode: 'gksk.delete', effect: 'deny' },
      { permissionCode: 'system.check_connection', effect: 'allow' },
    ]);

    const staffAccess = await repo.roles.getUserAccess(uStaff.row.id);
    expect(staffAccess.roleIds).toEqual([gkskRole.id, custom.id]);
    expect(staffAccess.overrides).toEqual([
      { permissionCode: 'gksk.delete', effect: 'deny' },
      { permissionCode: 'system.check_connection', effect: 'allow' },
    ]);

    const effectiveStaff = resolveEffectivePermissions({
      isSuperAdmin: staffAccess.roles.some((r) => r.code === SUPER_ADMIN_ROLE_CODE),
      rolePermissions: staffAccess.roles.map((r) => r.permissions),
      overrides: staffAccess.overrides,
    });
    expect(effectiveStaff).toEqual([
      'gksk.view',
      'gksk.import',
      'gksk.export',
      'gksk.send',
      'cslt.view',
      'cslt.export',
      'system.check_connection',
    ]);

    const accessMap = await repo.roles.getUserAccessMap([
      uAdminActive.row.id,
      uStaff.row.id,
    ]);
    expect(accessMap.get(uAdminActive.row.id)?.roles[0]?.code).toBe('super_admin');
    expect(accessMap.get(uStaff.row.id)?.overrides).toHaveLength(2);

    // 3. ON DELETE CASCADE khi xóa Role -> tự xóa gksk_role_permissions và liên kết trong gksk_user_roles
    expect(await repo.roles.deleteById(custom.id)).toBe(true);
    expect(await repo.roles.deleteById(custom.id)).toBe(false);
    expect(await repo.roles.findById(custom.id)).toBeNull();
    const staffAfterRoleDelete = await repo.roles.getUserAccess(uStaff.row.id);
    expect(staffAfterRoleDelete.roleIds).toEqual([gkskRole.id]);
    expect(staffAfterRoleDelete.overrides).toHaveLength(2);

    // 4. ON DELETE CASCADE khi xóa User -> tự xóa gksk_user_roles và gksk_user_permissions
    expect(await repo.roles.countUsersInRole(gkskRole.id)).toBe(1);
    expect(await repo.users.deleteById(uStaff.row.id)).toBe(true);
    expect(await repo.users.deleteById(uStaff.row.id)).toBe(false);
    expect(await repo.roles.countUsersInRole(gkskRole.id)).toBe(0);
    const staffAfterUserDelete = await repo.roles.getUserAccess(uStaff.row.id);
    expect(staffAfterUserDelete.roleIds).toEqual([]);
    expect(staffAfterUserDelete.overrides).toEqual([]);

    // 5. Dấu mốc migration ('rbac_bootstrap_v1') trong dbo.gksk_schema_migrations
    expect(await repo.roles.hasMigrationMarker('rbac_bootstrap_v1')).toBe(false);
    expect(await repo.roles.markMigrationApplied('rbac_bootstrap_v1')).toBe(true);
    expect(await repo.roles.hasMigrationMarker('rbac_bootstrap_v1')).toBe(true);
    expect(await repo.roles.markMigrationApplied('rbac_bootstrap_v1')).toBe(false);
  }

  it('16. RolesRepository Parity (InMemoryRepositories): CRUD nhóm, trùng code, gán quyền/ghi đè, ON DELETE CASCADE & migration marker', async () => {
    const repo = new InMemoryRepositories();
    await assertRbacRepositoryParity(repo);

    // Kiểm chứng resetAll() xóa sạch toàn bộ store RBAC và dấu mốc rbac_bootstrap_v1
    repo.resetAll();
    expect(await repo.roles.list()).toEqual([]);
    expect(await repo.users.list()).toEqual([]);
    expect(await repo.roles.hasMigrationMarker('rbac_bootstrap_v1')).toBe(false);
  });

  it('17. RolesRepository Parity (MssqlRepositories trên Stateful T-SQL Emulator): đồng bộ 100% hành vi với InMemoryRepositories', async () => {
    const { pool, state } = createStatefulMssqlPoolEmulator();
    const applied = await runMigrations(pool);
    expect(applied).toEqual(['001_init', '002_users', '003_cslt', '004_rbac']);
    expect(state.tablesCreated.size).toBe(12);
    expect(state.indexesCreated.size).toBe(8);

    const mssqlRepo = createRepositories(pool);
    await assertRbacRepositoryParity(mssqlRepo);
  });

  it('18. CLI scripts/set-user.ts: tách cờ --super-admin ở mọi vị trí (không bao giờ lưu nhầm thành fullName) và tự gán super_admin đủ 17 quyền', async () => {
    // 1. Không truyền họ tên, cờ --super-admin ở cuối -> fullName phải là '' (tuyệt đối không phải '--super-admin')
    expect(parseSetUserCliArgs(['admin', 'Secret@2026', '--super-admin'])).toEqual({
      username: 'admin',
      password: 'Secret@2026',
      fullName: '',
      superAdmin: true,
    });

    // 2. Cờ --super-admin ở đầu hoặc ở giữa
    expect(
      parseSetUserCliArgs(['--super-admin', 'thangnh', 'Secret@2026']),
    ).toEqual({
      username: 'thangnh',
      password: 'Secret@2026',
      fullName: '',
      superAdmin: true,
    });
    expect(
      parseSetUserCliArgs([
        'thangnh',
        '--super-admin',
        'Secret@2026',
        'Nguyễn Hoàng Thắng',
      ]),
    ).toEqual({
      username: 'thangnh',
      password: 'Secret@2026',
      fullName: 'Nguyễn Hoàng Thắng',
      superAdmin: true,
    });

    // 3. Không có cờ --super-admin
    expect(
      parseSetUserCliArgs(['nv_tiepdon', 'Secret@2026', 'Nhân viên Tiếp đón']),
    ).toEqual({
      username: 'nv_tiepdon',
      password: 'Secret@2026',
      fullName: 'Nhân viên Tiếp đón',
      superAdmin: false,
    });

    // 4. Cờ lạ -> báo lỗi rõ ràng
    expect(() =>
      parseSetUserCliArgs(['admin', 'Secret@2026', '--unknown-flag']),
    ).toThrow(/Cờ tùy chọn không hợp lệ/);

    // 5. Thực thi applySetUserToRepos với --super-admin trên kho chưa seed -> tự tạo super_admin 17 quyền & gán cho tài khoản
    const repo = createRepositories();
    const parsedRescue = parseSetUserCliArgs([
      'rescue_admin',
      'Secret@2026',
      '--super-admin',
    ]);
    const outcome = await applySetUserToRepos(repo, parsedRescue);
    expect(outcome.created).toBe(true);
    expect(outcome.user.username).toBe('rescue_admin');
    expect(outcome.user.fullName).toBe('');
    expect(outcome.grantedSuperAdminRole?.code).toBe('super_admin');
    expect(outcome.grantedSuperAdminRole?.isSystem).toBe(true);
    expect(outcome.grantedSuperAdminRole?.permissions).toEqual([...ALL_PERMISSIONS]);

    const access = await repo.roles.getUserAccess(outcome.user.id);
    expect(access.roles.map((r) => r.code)).toEqual(['super_admin']);

    // Nếu trước đó nhóm super_admin bị thiếu quyền hoặc user bị gắn deny -> ensureSuperAdminRoleAndGrantUser tự phục hồi đủ 17 quyền và xóa overrides
    const saRole = outcome.grantedSuperAdminRole!;
    await repo.roles.setRolePermissions(saRole.id, ['gksk.view']);
    await repo.roles.setUserPermissionOverrides(outcome.user.id, [
      { permissionCode: 'users.manage', effect: 'deny' },
    ]);
    const healed = await ensureSuperAdminRoleAndGrantUser(repo, outcome.user.id);
    expect(healed.permissions).toEqual([...ALL_PERMISSIONS]);
    expect((await repo.roles.getUserAccess(outcome.user.id)).overrides).toEqual([]);
  });
});
