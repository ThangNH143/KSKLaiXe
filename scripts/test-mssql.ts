import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import type sql from 'mssql';
import {
  ALL_PERMISSIONS,
  createEmptyRecord,
  FIELD_ORDER,
  normalizeHisRowToCsltCase,
  SUPER_ADMIN_ROLE_CODE,
  type CertificateStatus,
  type CsltCaseStatus,
  type GkskRecord,
} from '@gksk/shared';
import type { AppConfig } from '../server/src/config.js';
import {
  buildMssqlPoolConfig,
  createMssqlPool,
  createRepositories,
  resolveDefaultMigrationsDir,
  runMigrations,
} from '../server/src/db/connection.js';
import { MssqlRepositories } from '../server/src/db/mssqlRepo.js';
import {
  CSLT_RECOVER_DECLARE_MESSAGE,
  CSLT_RECOVER_TS_GH_MESSAGE,
  GKSK_TABLE_NAMES,
} from '../server/src/db/types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

function makeSampleRecord(overrides: Partial<GkskRecord> = {}): GkskRecord {
  const base = createEmptyRecord();
  return {
    ...base,
    SO: 'TEST.75001.MSSQL.01',
    NGAYKHAM: '05/11/2026',
    HOTEN: 'TEST NGUYEN VAN MSSQL',
    GIOITINHVAL: '0',
    NGAYSINH: '21/05/1990',
    DIACHITHUONGTRU: 'Bien Hoa, Dong Nai',
    MATINH_THUONGTRU: '75',
    MAHUYEN_THUONGTRU: '75731',
    MAXA_THUONGTRU: '7573126041',
    SOCMND_PASSPORT: 'TESTGKSK01',
    NGAYTHANGNAMCAP: '01/02/2021',
    NOICAP: 'Cuc CS QLHC ve TTXH Bo Cong An',
    HANGBANGLAI: 'B2',
    IDBENHVIEN: '75001',
    BENHVIEN: 'Benh vien Da khoa Dong Nai',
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

function sha(label: string): string {
  return label.padEnd(64, '0').slice(0, 64).toUpperCase();
}

export interface MssqlEmulatorState {
  tablesCreated: Set<string>;
  indexesCreated: Set<string>;
  migrations: Array<{ version: string; applied_at: Date }>;
  batches: Array<{
    id: number;
    filename: string;
    row_count: number;
    created_at: Date;
  }>;
  certificates: Array<{
    id: number;
    so: string;
    fields_json: string;
    data_sha256: string;
    status: CertificateStatus;
    batch_id: number | null;
    excel_row_number: number | null;
    server_certificate_id: string | null;
    created_at: Date;
    updated_at: Date;
  }>;
  submissions: Array<{
    id: number;
    certificate_id: number;
    msg_id: string;
    send_datetime: number;
    data_sha256: string;
    attempts: number;
    http_status: number | null;
    res_code: string | null;
    result_status: string | null;
    server_submission_id: string | null;
    errors_json: string | null;
    warnings_json: string | null;
    last_error: string | null;
    created_at: Date;
    finished_at: Date | null;
  }>;
  csltBatches: Array<{
    id: number;
    cslt_env: string;
    source_type: string;
    source_label: string;
    qt: number;
    fetched_count: number;
    inserted_count: number;
    updated_count: number;
    skipped_count: number;
    created_by: string;
    created_at: Date;
  }>;
  csltCases: Array<{
    id: number;
    cslt_env: string;
    record_key: string;
    so_benh_an: string | null;
    qt: number;
    ho_ten: string;
    so_giay_to: string;
    khoa_id: number | null;
    ten_khoa: string;
    ngay_den_date: string | null;
    ngay_di_date: string | null;
    case_fields_json: string;
    data_sha256: string;
    status: CsltCaseStatus;
    previous_status: CsltCaseStatus | null;
    manual_edited: boolean;
    last_action: string | null;
    last_extended_to: string | null;
    last_message: string | null;
    cslt_id: string | null;
    batch_id: number | null;
    first_sent_at: Date | null;
    updated_by: string;
    created_at: Date;
    updated_at: Date;
  }>;
  csltSubmissions: Array<{
    id: number;
    case_id: number;
    cslt_env: string;
    action: string;
    operation: string;
    http_status: number | null;
    api_code: string | null;
    result_status: string;
    cslt_id: string | null;
    cslt_username: string | null;
    actor_username: string;
    extended_to: string | null;
    response_message: string | null;
    created_at: Date;
  }>;
  users: Array<{
    id: number;
    username: string;
    password_hash: string;
    full_name: string;
    is_active: boolean;
    created_at: Date;
    updated_at: Date;
  }>;
  roles: Array<{
    id: number;
    code: string;
    name: string;
    description: string;
    is_system: boolean;
    created_at: Date;
    updated_at: Date;
  }>;
  rolePermissions: Array<{
    role_id: number;
    permission_code: string;
  }>;
  userRoles: Array<{
    user_id: number;
    role_id: number;
  }>;
  userPermissions: Array<{
    user_id: number;
    permission_code: string;
    effect: string;
  }>;
  sqlCallLog: Array<{
    sqlText: string;
    params: Record<string, unknown>;
  }>;
}

/**
 * Tạo `sql.ConnectionPool` giả lập động cơ T-SQL cho đủ 12 bảng `dbo.gksk_*`
 * để kiểm thử 100% đường chạy `runMigrations(pool)` và `MssqlRepositories(pool)`
 * ngay cả khi máy trạm kiểm thử chưa mở cổng TCP 1433.
 */
export function createStatefulMssqlPoolEmulator(): {
  pool: sql.ConnectionPool;
  state: MssqlEmulatorState;
} {
  let nextBatchId = 1;
  let nextCertId = 1;
  let nextSubId = 1;
  let nextCsltBatchId = 1;
  let nextCsltCaseId = 1;
  let nextCsltSubId = 1;
  let nextUserId = 1;
  let nextRoleId = 1;

  const state: MssqlEmulatorState = {
    tablesCreated: new Set<string>(),
    indexesCreated: new Set<string>(),
    migrations: [],
    batches: [],
    certificates: [],
    submissions: [],
    csltBatches: [],
    csltCases: [],
    csltSubmissions: [],
    users: [],
    roles: [],
    rolePermissions: [],
    userRoles: [],
    userPermissions: [],
    sqlCallLog: [],
  };

  function matchCertWhere(
    cert: MssqlEmulatorState['certificates'][number],
    params: Record<string, unknown>,
    checkTabAndStatus: boolean,
  ): boolean {
    const batchId = params.batchId as number | null | undefined;
    if (batchId !== null && batchId !== undefined && cert.batch_id !== batchId) {
      return false;
    }

    const fromDate = params.fromDate as Date | null | undefined;
    if (fromDate instanceof Date && cert.created_at.getTime() < fromDate.getTime()) {
      return false;
    }

    const toDate = params.toDate as Date | null | undefined;
    if (toDate instanceof Date && cert.created_at.getTime() > toDate.getTime()) {
      return false;
    }

    const qPattern = params.qPattern as string | null | undefined;
    if (typeof qPattern === 'string' && qPattern.length > 0) {
      // Bỏ % đầu cuối và unescape T-SQL LIKE ESCAPE '\'
      const inner = qPattern
        .replace(/^%/, '')
        .replace(/%$/, '')
        .replace(/\\([%_\\[])/g, '$1')
        .toLowerCase();
      let hoten = '';
      let socmnd = '';
      try {
        const parsed = JSON.parse(cert.fields_json) as Record<string, string>;
        hoten = (parsed.HOTEN ?? '').toLowerCase();
        socmnd = (parsed.SOCMND_PASSPORT ?? '').toLowerCase();
      } catch {
        // ignore
      }
      if (
        !cert.so.toLowerCase().includes(inner) &&
        !hoten.includes(inner) &&
        !socmnd.includes(inner)
      ) {
        return false;
      }
    }

    if (checkTabAndStatus) {
      const tab = (params.tab as string | undefined) ?? 'all';
      if (tab === 'unsent' && cert.status !== 'ready') return false;
      if (tab === 'accepted' && cert.status !== 'accepted') return false;
      if (
        tab === 'attention' &&
        cert.status !== 'invalid' &&
        cert.status !== 'rejected' &&
        cert.status !== 'error'
      ) {
        return false;
      }
      const statusFilter = params.statusFilter as string | null | undefined;
      if (
        statusFilter !== null &&
        statusFilter !== undefined &&
        cert.status !== statusFilter
      ) {
        return false;
      }
    }

    return true;
  }

  function joinBatchFilename(
    cert: MssqlEmulatorState['certificates'][number],
  ) {
    const batch = state.batches.find((b) => b.id === cert.batch_id);
    return {
      ...cert,
      batch_filename: batch ? batch.filename : null,
    };
  }

  function joinCsltBatchLabel(
    csltCase: MssqlEmulatorState['csltCases'][number],
  ) {
    const batch = state.csltBatches.find((b) => b.id === csltCase.batch_id);
    return {
      ...csltCase,
      batch_label: batch ? batch.source_label : null,
    };
  }

  function matchCsltCaseWhere(
    row: MssqlEmulatorState['csltCases'][number],
    params: Record<string, unknown>,
    checkTabAndStatus: boolean,
  ): boolean {
    if (row.cslt_env !== String(params.csltEnv ?? '')) {
      return false;
    }
    const qt = params.qt as number | null | undefined;
    if (qt !== null && qt !== undefined && row.qt !== Number(qt)) {
      return false;
    }
    const khoaId = params.khoaId as number | null | undefined;
    if (khoaId !== null && khoaId !== undefined && row.khoa_id !== Number(khoaId)) {
      return false;
    }
    const batchId = params.batchId as number | null | undefined;
    if (batchId !== null && batchId !== undefined && row.batch_id !== Number(batchId)) {
      return false;
    }
    const fromDate = params.fromDate as string | null | undefined;
    if (typeof fromDate === 'string' && fromDate.length > 0) {
      if (!row.ngay_den_date || row.ngay_den_date < fromDate) {
        return false;
      }
    }
    const toDate = params.toDate as string | null | undefined;
    if (typeof toDate === 'string' && toDate.length > 0) {
      if (!row.ngay_den_date || row.ngay_den_date > toDate) {
        return false;
      }
    }
    const qPattern = params.qPattern as string | null | undefined;
    if (typeof qPattern === 'string' && qPattern.length > 0) {
      const inner = qPattern
        .replace(/^%/, '')
        .replace(/%$/, '')
        .replace(/\\([%_\\[])/g, '$1')
        .toLowerCase();
      if (
        !(row.so_benh_an ?? '').toLowerCase().includes(inner) &&
        !row.record_key.toLowerCase().includes(inner) &&
        !row.ho_ten.toLowerCase().includes(inner) &&
        !row.so_giay_to.toLowerCase().includes(inner) &&
        !row.ten_khoa.toLowerCase().includes(inner)
      ) {
        return false;
      }
    }
    if (checkTabAndStatus) {
      const tab = String(params.tab ?? 'all');
      if (tab === 'unsent' && row.status !== 'unsent') return false;
      if (tab === 'sent' && row.status !== 'sent') return false;
      if (tab === 'attention' && row.status !== 'invalid' && row.status !== 'failed') {
        return false;
      }
      if (tab === 'checked_out' && row.status !== 'checked_out') return false;
      if (tab === 'extended' && row.status !== 'extended') return false;

      const statusFilter = params.statusFilter as string | null | undefined;
      if (
        statusFilter !== null &&
        statusFilter !== undefined &&
        row.status !== statusFilter
      ) {
        return false;
      }
    }
    return true;
  }

  const pool = {
    request() {
      const params: Record<string, unknown> = {};
      const reqObj = {
        input(name: string, _type: unknown, value: unknown) {
          params[name] = value;
          return reqObj;
        },
        async query(sqlText: string) {
          state.sqlCallLog.push({ sqlText: sqlText.trim(), params: { ...params } });

          // 1. Migrations (001_init.sql, 002_users.sql, 003_cslt.sql)
          if (sqlText.includes('CREATE TABLE dbo.gksk_')) {
            for (const match of sqlText.matchAll(
              /CREATE\s+TABLE\s+dbo\.([A-Za-z0-9_]+)/gi,
            )) {
              if (match[1]) {
                state.tablesCreated.add(match[1]);
              }
            }
            for (const match of sqlText.matchAll(
              /CREATE\s+INDEX\s+([A-Za-z0-9_]+)\s+ON/gi,
            )) {
              if (match[1]) {
                state.indexesCreated.add(match[1]);
              }
            }
            return { recordset: [], rowsAffected: [0] };
          }

          // 2. Ghi nhận & kiểm tra dấu mốc phiên bản trong gksk_schema_migrations
          if (sqlText.includes('INSERT INTO dbo.gksk_schema_migrations')) {
            const version = String(params.version ?? '');
            const appliedAt =
              params.appliedAt instanceof Date ? params.appliedAt : new Date();
            if (!state.migrations.some((m) => m.version === version)) {
              state.migrations.push({ version, applied_at: appliedAt });
              return { recordset: [], rowsAffected: [1] };
            }
            return { recordset: [], rowsAffected: [0] };
          }

          if (
            sqlText.includes('FROM dbo.gksk_schema_migrations') &&
            sqlText.includes('WHERE version = @version')
          ) {
            const version = String(params.version ?? '');
            const found = state.migrations.find((m) => m.version === version);
            return {
              recordset: found ? [found] : [],
              rowsAffected: [found ? 1 : 0],
            };
          }

          // 3. gksk_import_batches
          if (sqlText.includes('INSERT INTO dbo.gksk_import_batches')) {
            const row = {
              id: nextBatchId++,
              filename: String(params.filename ?? ''),
              row_count: Number(params.rowCount ?? 0),
              created_at:
                params.createdAt instanceof Date ? params.createdAt : new Date(),
            };
            state.batches.push(row);
            return { recordset: [row], rowsAffected: [1] };
          }

          if (
            sqlText.includes('FROM dbo.gksk_import_batches') &&
            sqlText.includes('WHERE id = @id')
          ) {
            const found = state.batches.find((b) => b.id === Number(params.id));
            return {
              recordset: found ? [found] : [],
              rowsAffected: [found ? 1 : 0],
            };
          }

          if (
            sqlText.includes('FROM dbo.gksk_import_batches') &&
            sqlText.includes('ORDER BY id DESC')
          ) {
            const sorted = [...state.batches].sort((a, b) => b.id - a.id);
            return { recordset: sorted, rowsAffected: [sorted.length] };
          }

          // 4. gksk_certificates
          if (sqlText.includes('INSERT INTO dbo.gksk_certificates')) {
            const row = {
              id: nextCertId++,
              so: String(params.so ?? ''),
              fields_json: String(params.fieldsJson ?? '{}'),
              data_sha256: String(params.dataSha256 ?? ''),
              status: String(params.status ?? 'ready') as CertificateStatus,
              batch_id:
                params.batchId !== null && params.batchId !== undefined
                  ? Number(params.batchId)
                  : null,
              excel_row_number:
                params.excelRowNumber !== null &&
                params.excelRowNumber !== undefined
                  ? Number(params.excelRowNumber)
                  : null,
              server_certificate_id:
                params.serverCertificateId !== null &&
                params.serverCertificateId !== undefined
                  ? String(params.serverCertificateId)
                  : null,
              created_at:
                params.createdAt instanceof Date ? params.createdAt : new Date(),
              updated_at:
                params.updatedAt instanceof Date ? params.updatedAt : new Date(),
            };
            state.certificates.push(row);
            return { recordset: [{ id: row.id }], rowsAffected: [1] };
          }

          if (
            sqlText.includes('UPDATE dbo.gksk_certificates') &&
            sqlText.includes('SET fields_json = @fieldsJson')
          ) {
            const target = state.certificates.find(
              (c) => c.id === Number(params.id),
            );
            if (target) {
              target.fields_json = String(params.fieldsJson ?? target.fields_json);
              target.data_sha256 = String(params.dataSha256 ?? target.data_sha256);
              target.status = String(
                params.status ?? target.status,
              ) as CertificateStatus;
              target.batch_id =
                params.batchId !== null && params.batchId !== undefined
                  ? Number(params.batchId)
                  : null;
              target.excel_row_number =
                params.excelRowNumber !== null &&
                params.excelRowNumber !== undefined
                  ? Number(params.excelRowNumber)
                  : null;
              target.server_certificate_id =
                params.serverCertificateId !== null &&
                params.serverCertificateId !== undefined
                  ? String(params.serverCertificateId)
                  : null;
              target.updated_at =
                params.updatedAt instanceof Date ? params.updatedAt : new Date();
            }
            return { recordset: [], rowsAffected: [target ? 1 : 0] };
          }

          if (
            sqlText.includes('UPDATE dbo.gksk_certificates') &&
            sqlText.includes('WHERE status = @fromStatus')
          ) {
            const fromStatus = String(params.fromStatus ?? 'sending');
            const toStatus = String(params.toStatus ?? 'error') as CertificateStatus;
            let count = 0;
            for (const c of state.certificates) {
              if (c.status === fromStatus) {
                c.status = toStatus;
                c.updated_at =
                  params.updatedAt instanceof Date ? params.updatedAt : new Date();
                count += 1;
              }
            }
            return { recordset: [], rowsAffected: [count] };
          }

          if (
            sqlText.includes('UPDATE dbo.gksk_certificates') &&
            sqlText.includes('SET status = @status')
          ) {
            const target = state.certificates.find(
              (c) => c.id === Number(params.id),
            );
            if (target) {
              target.status = String(params.status) as CertificateStatus;
              target.server_certificate_id =
                params.serverCertificateId !== null &&
                params.serverCertificateId !== undefined
                  ? String(params.serverCertificateId)
                  : null;
              target.updated_at =
                params.updatedAt instanceof Date ? params.updatedAt : new Date();
            }
            return { recordset: [], rowsAffected: [target ? 1 : 0] };
          }

          if (sqlText.includes('DELETE FROM dbo.gksk_certificates')) {
            const id = Number(params.id);
            const idx = state.certificates.findIndex((c) => c.id === id);
            if (idx === -1) {
              return { recordset: [], rowsAffected: [0] };
            }
            state.certificates.splice(idx, 1);
            // ON DELETE CASCADE
            for (let i = state.submissions.length - 1; i >= 0; i -= 1) {
              if (state.submissions[i]?.certificate_id === id) {
                state.submissions.splice(i, 1);
              }
            }
            return { recordset: [], rowsAffected: [1] };
          }

          if (
            sqlText.includes('FROM dbo.gksk_certificates c') &&
            sqlText.includes('WHERE c.id = @id')
          ) {
            const found = state.certificates.find(
              (c) => c.id === Number(params.id),
            );
            return {
              recordset: found ? [joinBatchFilename(found)] : [],
              rowsAffected: [found ? 1 : 0],
            };
          }

          if (
            sqlText.includes('FROM dbo.gksk_certificates c') &&
            sqlText.includes('WHERE c.so = @so')
          ) {
            const found = state.certificates.find(
              (c) => c.so === String(params.so ?? ''),
            );
            return {
              recordset: found ? [joinBatchFilename(found)] : [],
              rowsAffected: [found ? 1 : 0],
            };
          }

          if (
            sqlText.includes('FROM dbo.gksk_certificates c') &&
            sqlText.includes('OPENJSON(@idsJson)')
          ) {
            const ids = JSON.parse(String(params.idsJson ?? '[]')) as number[];
            const idSet = new Set(ids.map(Number));
            const rows = state.certificates
              .filter((c) => idSet.has(c.id))
              .sort((a, b) => a.id - b.id)
              .map(joinBatchFilename);
            return { recordset: rows, rowsAffected: [rows.length] };
          }

          if (
            sqlText.includes('FROM dbo.gksk_certificates c') &&
            sqlText.includes('OPENJSON(@soListJson)')
          ) {
            const sos = JSON.parse(String(params.soListJson ?? '[]')) as string[];
            const soSet = new Set(sos);
            const rows = state.certificates
              .filter((c) => soSet.has(c.so))
              .sort((a, b) => a.id - b.id)
              .map(joinBatchFilename);
            return { recordset: rows, rowsAffected: [rows.length] };
          }

          if (
            sqlText.includes('FROM dbo.gksk_certificates c') &&
            sqlText.includes('GROUP BY c.status')
          ) {
            const grouped = new Map<string, number>();
            for (const c of state.certificates) {
              if (!matchCertWhere(c, params, false)) continue;
              grouped.set(c.status, (grouped.get(c.status) ?? 0) + 1);
            }
            const recordset = Array.from(grouped.entries()).map(
              ([status, cnt]) => ({ status, cnt }),
            );
            return { recordset, rowsAffected: [recordset.length] };
          }

          if (
            sqlText.includes('FROM dbo.gksk_certificates c') &&
            sqlText.includes('SELECT COUNT(1) AS total')
          ) {
            const matched = state.certificates.filter((c) =>
              matchCertWhere(c, params, true),
            );
            return {
              recordset: [{ total: matched.length }],
              rowsAffected: [1],
            };
          }

          if (
            sqlText.includes('FROM dbo.gksk_certificates c') &&
            sqlText.includes('OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY')
          ) {
            const offset = Number(params.offset ?? 0);
            const pageSize = Number(params.pageSize ?? 50);
            const matched = state.certificates
              .filter((c) => matchCertWhere(c, params, true))
              .sort((a, b) => b.id - a.id)
              .slice(offset, offset + pageSize)
              .map(joinBatchFilename);
            return { recordset: matched, rowsAffected: [matched.length] };
          }

          // 5. gksk_submissions
          if (sqlText.includes('INSERT INTO dbo.gksk_submissions')) {
            const row = {
              id: nextSubId++,
              certificate_id: Number(params.certificateId),
              msg_id: String(params.msgId ?? ''),
              send_datetime: Number(params.sendDatetime ?? 0),
              data_sha256: String(params.dataSha256 ?? ''),
              attempts: Number(params.attempts ?? 0),
              http_status:
                params.httpStatus !== null && params.httpStatus !== undefined
                  ? Number(params.httpStatus)
                  : null,
              res_code:
                params.resCode !== null && params.resCode !== undefined
                  ? String(params.resCode)
                  : null,
              result_status:
                params.resultStatus !== null && params.resultStatus !== undefined
                  ? String(params.resultStatus)
                  : null,
              server_submission_id:
                params.serverSubmissionId !== null &&
                params.serverSubmissionId !== undefined
                  ? String(params.serverSubmissionId)
                  : null,
              errors_json:
                params.errorsJson !== null && params.errorsJson !== undefined
                  ? String(params.errorsJson)
                  : null,
              warnings_json:
                params.warningsJson !== null && params.warningsJson !== undefined
                  ? String(params.warningsJson)
                  : null,
              last_error:
                params.lastError !== null && params.lastError !== undefined
                  ? String(params.lastError)
                  : null,
              created_at:
                params.createdAt instanceof Date ? params.createdAt : new Date(),
              finished_at:
                params.finishedAt instanceof Date ? params.finishedAt : null,
            };
            state.submissions.push(row);
            return { recordset: [row], rowsAffected: [1] };
          }

          if (sqlText.includes('UPDATE dbo.gksk_submissions')) {
            const target = state.submissions.find(
              (s) => s.id === Number(params.id),
            );
            if (!target) {
              return { recordset: [], rowsAffected: [0] };
            }
            target.msg_id = String(params.msgId ?? target.msg_id);
            target.send_datetime = Number(
              params.sendDatetime ?? target.send_datetime,
            );
            target.attempts = Number(params.attempts ?? target.attempts);
            target.http_status =
              params.httpStatus !== null && params.httpStatus !== undefined
                ? Number(params.httpStatus)
                : null;
            target.res_code =
              params.resCode !== null && params.resCode !== undefined
                ? String(params.resCode)
                : null;
            target.result_status =
              params.resultStatus !== null && params.resultStatus !== undefined
                ? String(params.resultStatus)
                : null;
            target.server_submission_id =
              params.serverSubmissionId !== null &&
              params.serverSubmissionId !== undefined
                ? String(params.serverSubmissionId)
                : null;
            target.errors_json =
              params.errorsJson !== null && params.errorsJson !== undefined
                ? String(params.errorsJson)
                : null;
            target.warnings_json =
              params.warningsJson !== null && params.warningsJson !== undefined
                ? String(params.warningsJson)
                : null;
            target.last_error =
              params.lastError !== null && params.lastError !== undefined
                ? String(params.lastError)
                : null;
            target.finished_at =
              params.finishedAt instanceof Date ? params.finishedAt : null;

            return { recordset: [target], rowsAffected: [1] };
          }

          if (
            sqlText.includes('FROM dbo.gksk_submissions') &&
            sqlText.includes('WHERE id = @id')
          ) {
            const found = state.submissions.find(
              (s) => s.id === Number(params.id),
            );
            return {
              recordset: found ? [found] : [],
              rowsAffected: [found ? 1 : 0],
            };
          }

          if (
            sqlText.includes('FROM dbo.gksk_submissions') &&
            sqlText.includes('WHERE msg_id = @msgId')
          ) {
            const found = state.submissions.find(
              (s) => s.msg_id === String(params.msgId ?? ''),
            );
            return {
              recordset: found ? [found] : [],
              rowsAffected: [found ? 1 : 0],
            };
          }

          if (
            sqlText.includes('FROM dbo.gksk_submissions') &&
            sqlText.includes('AND result_status IS NULL')
          ) {
            const certId = Number(params.certificateId);
            const dataSha = String(params.dataSha256 ?? '');
            const pending = [...state.submissions]
              .filter(
                (s) =>
                  s.certificate_id === certId &&
                  s.data_sha256 === dataSha &&
                  s.result_status === null,
              )
              .sort((a, b) => b.id - a.id)[0];
            return {
              recordset: pending ? [pending] : [],
              rowsAffected: [pending ? 1 : 0],
            };
          }

          if (
            sqlText.includes('SELECT TOP (1) *') &&
            sqlText.includes('FROM dbo.gksk_submissions')
          ) {
            const certId = Number(params.certificateId);
            const latest = [...state.submissions]
              .filter((s) => s.certificate_id === certId)
              .sort((a, b) => b.id - a.id)[0];
            return {
              recordset: latest ? [latest] : [],
              rowsAffected: [latest ? 1 : 0],
            };
          }

          if (
            sqlText.includes('FROM dbo.gksk_submissions s') &&
            sqlText.includes('OPENJSON(@idsJson)')
          ) {
            const ids = JSON.parse(String(params.idsJson ?? '[]')) as number[];
            const idSet = new Set(ids.map(Number));
            const rows = [...state.submissions]
              .filter((s) => idSet.has(s.certificate_id))
              .sort((a, b) => b.id - a.id);
            return { recordset: rows, rowsAffected: [rows.length] };
          }

          if (
            sqlText.includes('FROM dbo.gksk_submissions') &&
            sqlText.includes('WHERE certificate_id = @certificateId')
          ) {
            const certId = Number(params.certificateId);
            const rows = [...state.submissions]
              .filter((s) => s.certificate_id === certId)
              .sort((a, b) => b.id - a.id);
            return { recordset: rows, rowsAffected: [rows.length] };
          }

          // 6. gksk_cslt_batches
          if (sqlText.includes('INSERT INTO dbo.gksk_cslt_batches')) {
            const row = {
              id: nextCsltBatchId++,
              cslt_env: String(params.csltEnv ?? 'demo'),
              source_type: String(params.sourceType ?? 'his'),
              source_label: String(params.sourceLabel ?? ''),
              qt: Number(params.qt ?? 291),
              fetched_count: Number(params.fetchedCount ?? 0),
              inserted_count: Number(params.insertedCount ?? 0),
              updated_count: Number(params.updatedCount ?? 0),
              skipped_count: Number(params.skippedCount ?? 0),
              created_by: String(params.createdBy ?? ''),
              created_at:
                params.createdAt instanceof Date ? params.createdAt : new Date(),
            };
            state.csltBatches.push(row);
            return { recordset: [row], rowsAffected: [1] };
          }

          if (
            sqlText.includes('FROM dbo.gksk_cslt_batches') &&
            sqlText.includes('WHERE id = @id')
          ) {
            const found = state.csltBatches.find((b) => b.id === Number(params.id));
            return {
              recordset: found ? [found] : [],
              rowsAffected: [found ? 1 : 0],
            };
          }

          if (
            sqlText.includes('FROM dbo.gksk_cslt_batches') &&
            sqlText.includes('ORDER BY id DESC')
          ) {
            const csltEnv = params.csltEnv as string | null | undefined;
            const qt = params.qt as number | null | undefined;
            const rows = [...state.csltBatches]
              .filter(
                (b) =>
                  (csltEnv === null || csltEnv === undefined || b.cslt_env === csltEnv) &&
                  (qt === null || qt === undefined || b.qt === Number(qt)),
              )
              .sort((a, b) => b.id - a.id);
            return { recordset: rows, rowsAffected: [rows.length] };
          }

          // 7. gksk_cslt_cases
          if (sqlText.includes('INSERT INTO dbo.gksk_cslt_cases')) {
            const env = String(params.csltEnv ?? 'demo');
            const key = String(params.recordKey ?? '');
            if (
              state.csltCases.some(
                (c) => c.cslt_env === env && c.record_key === key,
              )
            ) {
              throw new Error(
                `Vi phạm ràng buộc ux_gksk_cslt_case_env_key (${env}, ${key})`,
              );
            }
            const row = {
              id: nextCsltCaseId++,
              cslt_env: env,
              record_key: key,
              so_benh_an:
                params.soBenhAn !== null && params.soBenhAn !== undefined
                  ? String(params.soBenhAn)
                  : null,
              qt: Number(params.qt ?? 291),
              ho_ten: String(params.hoTen ?? ''),
              so_giay_to: String(params.soGiayTo ?? ''),
              khoa_id:
                params.khoaId !== null && params.khoaId !== undefined
                  ? Number(params.khoaId)
                  : null,
              ten_khoa: String(params.tenKhoa ?? ''),
              ngay_den_date:
                params.ngayDenDate !== null && params.ngayDenDate !== undefined
                  ? String(params.ngayDenDate)
                  : null,
              ngay_di_date:
                params.ngayDiDate !== null && params.ngayDiDate !== undefined
                  ? String(params.ngayDiDate)
                  : null,
              case_fields_json: String(params.caseFieldsJson ?? '{}'),
              data_sha256: String(params.dataSha256 ?? ''),
              status: String(params.status ?? 'unsent') as CsltCaseStatus,
              previous_status:
                params.previousStatus !== null && params.previousStatus !== undefined
                  ? (String(params.previousStatus) as CsltCaseStatus)
                  : null,
              manual_edited: Boolean(params.manualEdited),
              last_action:
                params.lastAction !== null && params.lastAction !== undefined
                  ? String(params.lastAction)
                  : null,
              last_extended_to:
                params.lastExtendedTo !== null && params.lastExtendedTo !== undefined
                  ? String(params.lastExtendedTo)
                  : null,
              last_message:
                params.lastMessage !== null && params.lastMessage !== undefined
                  ? String(params.lastMessage)
                  : null,
              cslt_id:
                params.csltId !== null && params.csltId !== undefined
                  ? String(params.csltId)
                  : null,
              batch_id:
                params.batchId !== null && params.batchId !== undefined
                  ? Number(params.batchId)
                  : null,
              first_sent_at:
                params.firstSentAt instanceof Date ? params.firstSentAt : null,
              updated_by: String(params.updatedBy ?? ''),
              created_at:
                params.createdAt instanceof Date ? params.createdAt : new Date(),
              updated_at:
                params.updatedAt instanceof Date ? params.updatedAt : new Date(),
            };
            state.csltCases.push(row);
            return { recordset: [{ id: row.id }], rowsAffected: [1] };
          }

          if (
            sqlText.includes('UPDATE dbo.gksk_cslt_cases') &&
            sqlText.includes('SET previous_status = status')
          ) {
            const ids = JSON.parse(String(params.idsJson ?? '[]')) as number[];
            const idSet = new Set(ids.map(Number));
            const sendingStatus = String(params.sendingStatus ?? 'sending') as CsltCaseStatus;
            let count = 0;
            for (const row of state.csltCases) {
              if (idSet.has(row.id) && row.status !== sendingStatus) {
                row.previous_status = row.status;
                row.status = sendingStatus;
                row.updated_by = String(params.updatedBy ?? row.updated_by);
                row.updated_at =
                  params.updatedAt instanceof Date ? params.updatedAt : new Date();
                count += 1;
              }
            }
            return { recordset: [], rowsAffected: [count] };
          }

          if (
            sqlText.includes('UPDATE dbo.gksk_cslt_cases') &&
            sqlText.includes('SET status = previous_status')
          ) {
            const sendingStatus = String(params.sendingStatus ?? 'sending');
            const sentStatus = String(params.sentStatus ?? 'sent');
            const extendedStatus = String(params.extendedStatus ?? 'extended');
            let count = 0;
            for (const row of state.csltCases) {
              if (
                row.status === sendingStatus &&
                (row.previous_status === sentStatus ||
                  row.previous_status === extendedStatus)
              ) {
                row.status = row.previous_status;
                row.previous_status = null;
                row.last_message = String(params.tsGhMessage ?? '');
                row.updated_at =
                  params.updatedAt instanceof Date ? params.updatedAt : new Date();
                count += 1;
              }
            }
            return { recordset: [], rowsAffected: [count] };
          }

          if (
            sqlText.includes('UPDATE dbo.gksk_cslt_cases') &&
            sqlText.includes('SET status = @failedStatus')
          ) {
            const sendingStatus = String(params.sendingStatus ?? 'sending');
            const failedStatus = String(params.failedStatus ?? 'failed') as CsltCaseStatus;
            let count = 0;
            for (const row of state.csltCases) {
              if (row.status === sendingStatus) {
                row.status = failedStatus;
                row.previous_status = null;
                row.last_message = String(params.declareMessage ?? '');
                row.updated_at =
                  params.updatedAt instanceof Date ? params.updatedAt : new Date();
                count += 1;
              }
            }
            return { recordset: [], rowsAffected: [count] };
          }

          if (
            sqlText.includes('UPDATE dbo.gksk_cslt_cases') &&
            sqlText.includes('WHERE id = @id')
          ) {
            const target = state.csltCases.find((c) => c.id === Number(params.id));
            if (target) {
              target.so_benh_an =
                params.soBenhAn !== null && params.soBenhAn !== undefined
                  ? String(params.soBenhAn)
                  : null;
              if (params.qt !== undefined) {
                target.qt = Number(params.qt);
              }
              target.ho_ten = String(params.hoTen ?? target.ho_ten);
              target.so_giay_to = String(params.soGiayTo ?? target.so_giay_to);
              target.khoa_id =
                params.khoaId !== null && params.khoaId !== undefined
                  ? Number(params.khoaId)
                  : null;
              target.ten_khoa = String(params.tenKhoa ?? target.ten_khoa);
              target.ngay_den_date =
                params.ngayDenDate !== null && params.ngayDenDate !== undefined
                  ? String(params.ngayDenDate)
                  : null;
              target.ngay_di_date =
                params.ngayDiDate !== null && params.ngayDiDate !== undefined
                  ? String(params.ngayDiDate)
                  : null;
              target.case_fields_json = String(
                params.caseFieldsJson ?? target.case_fields_json,
              );
              target.data_sha256 = String(params.dataSha256 ?? target.data_sha256);
              target.status = String(params.status ?? target.status) as CsltCaseStatus;
              target.previous_status =
                params.previousStatus !== null && params.previousStatus !== undefined
                  ? (String(params.previousStatus) as CsltCaseStatus)
                  : null;
              target.manual_edited = Boolean(params.manualEdited);
              target.last_action =
                params.lastAction !== null && params.lastAction !== undefined
                  ? String(params.lastAction)
                  : null;
              target.last_extended_to =
                params.lastExtendedTo !== null && params.lastExtendedTo !== undefined
                  ? String(params.lastExtendedTo)
                  : null;
              target.last_message =
                params.lastMessage !== null && params.lastMessage !== undefined
                  ? String(params.lastMessage)
                  : null;
              target.cslt_id =
                params.csltId !== null && params.csltId !== undefined
                  ? String(params.csltId)
                  : null;
              target.batch_id =
                params.batchId !== null && params.batchId !== undefined
                  ? Number(params.batchId)
                  : null;
              target.first_sent_at =
                params.firstSentAt instanceof Date ? params.firstSentAt : null;
              target.updated_by = String(params.updatedBy ?? target.updated_by);
              target.updated_at =
                params.updatedAt instanceof Date ? params.updatedAt : new Date();
            }
            return { recordset: [], rowsAffected: [target ? 1 : 0] };
          }

          if (sqlText.includes('DELETE FROM dbo.gksk_cslt_cases')) {
            const id = Number(params.id);
            const idx = state.csltCases.findIndex((c) => c.id === id);
            if (idx === -1) {
              return { recordset: [], rowsAffected: [0] };
            }
            state.csltCases.splice(idx, 1);
            for (let i = state.csltSubmissions.length - 1; i >= 0; i -= 1) {
              if (state.csltSubmissions[i]?.case_id === id) {
                state.csltSubmissions.splice(i, 1);
              }
            }
            return { recordset: [], rowsAffected: [1] };
          }

          if (
            sqlText.includes('FROM dbo.gksk_cslt_cases c') &&
            sqlText.includes('WHERE c.id = @id')
          ) {
            const found = state.csltCases.find((c) => c.id === Number(params.id));
            return {
              recordset: found ? [joinCsltBatchLabel(found)] : [],
              rowsAffected: [found ? 1 : 0],
            };
          }

          if (
            sqlText.includes('FROM dbo.gksk_cslt_cases c') &&
            sqlText.includes('AND c.record_key = @recordKey')
          ) {
            const found = state.csltCases.find(
              (c) =>
                c.cslt_env === String(params.csltEnv ?? '') &&
                c.record_key === String(params.recordKey ?? ''),
            );
            return {
              recordset: found ? [joinCsltBatchLabel(found)] : [],
              rowsAffected: [found ? 1 : 0],
            };
          }

          if (
            sqlText.includes('FROM dbo.gksk_cslt_cases c') &&
            sqlText.includes('OPENJSON(@idsJson)')
          ) {
            const ids = JSON.parse(String(params.idsJson ?? '[]')) as number[];
            const idSet = new Set(ids.map(Number));
            const rows = state.csltCases
              .filter((c) => idSet.has(c.id))
              .sort((a, b) => a.id - b.id)
              .map(joinCsltBatchLabel);
            return { recordset: rows, rowsAffected: [rows.length] };
          }

          if (
            sqlText.includes('FROM dbo.gksk_cslt_cases c') &&
            sqlText.includes('OPENJSON(@recordKeysJson)')
          ) {
            const keys = JSON.parse(String(params.recordKeysJson ?? '[]')) as string[];
            const keySet = new Set(keys);
            const rows = state.csltCases
              .filter(
                (c) =>
                  c.cslt_env === String(params.csltEnv ?? '') &&
                  keySet.has(c.record_key),
              )
              .sort((a, b) => a.id - b.id)
              .map(joinCsltBatchLabel);
            return { recordset: rows, rowsAffected: [rows.length] };
          }

          if (
            sqlText.includes('FROM dbo.gksk_cslt_cases c') &&
            sqlText.includes('UPPER(c.so_giay_to) = @soGiayToUpper')
          ) {
            const rows = state.csltCases
              .filter(
                (c) =>
                  c.cslt_env === String(params.csltEnv ?? '') &&
                  c.qt === Number(params.qt) &&
                  c.so_giay_to.trim().toUpperCase() ===
                    String(params.soGiayToUpper ?? '') &&
                  c.ngay_den_date === String(params.ngayDenDate ?? ''),
              )
              .sort((a, b) => a.id - b.id)
              .map(joinCsltBatchLabel);
            return { recordset: rows, rowsAffected: [rows.length] };
          }

          if (
            sqlText.includes('FROM dbo.gksk_cslt_cases c') &&
            sqlText.includes('GROUP BY c.status')
          ) {
            const grouped = new Map<string, number>();
            for (const c of state.csltCases) {
              if (!matchCsltCaseWhere(c, params, false)) continue;
              grouped.set(c.status, (grouped.get(c.status) ?? 0) + 1);
            }
            const recordset = Array.from(grouped.entries()).map(
              ([status, cnt]) => ({ status, cnt }),
            );
            return { recordset, rowsAffected: [recordset.length] };
          }

          if (
            sqlText.includes('FROM dbo.gksk_cslt_cases c') &&
            sqlText.includes('SELECT COUNT(1) AS total')
          ) {
            const matched = state.csltCases.filter((c) =>
              matchCsltCaseWhere(c, params, true),
            );
            return {
              recordset: [{ total: matched.length }],
              rowsAffected: [1],
            };
          }

          if (
            sqlText.includes('FROM dbo.gksk_cslt_cases c') &&
            sqlText.includes('OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY')
          ) {
            const offset = Number(params.offset ?? 0);
            const pageSize = Number(params.pageSize ?? 50);
            const matched = state.csltCases
              .filter((c) => matchCsltCaseWhere(c, params, true))
              .sort((a, b) => b.id - a.id)
              .slice(offset, offset + pageSize)
              .map(joinCsltBatchLabel);
            return { recordset: matched, rowsAffected: [matched.length] };
          }

          // 8. gksk_cslt_submissions
          if (sqlText.includes('INSERT INTO dbo.gksk_cslt_submissions')) {
            const row = {
              id: nextCsltSubId++,
              case_id: Number(params.caseId),
              cslt_env: String(params.csltEnv ?? 'demo'),
              action: String(params.action ?? 'declare'),
              operation: String(params.operation ?? 'vn-stay'),
              http_status:
                params.httpStatus !== null && params.httpStatus !== undefined
                  ? Number(params.httpStatus)
                  : null,
              api_code:
                params.apiCode !== null && params.apiCode !== undefined
                  ? String(params.apiCode)
                  : null,
              result_status: String(params.resultStatus ?? 'sent'),
              cslt_id:
                params.csltId !== null && params.csltId !== undefined
                  ? String(params.csltId)
                  : null,
              cslt_username:
                params.csltUsername !== null && params.csltUsername !== undefined
                  ? String(params.csltUsername)
                  : null,
              actor_username: String(params.actorUsername ?? ''),
              extended_to:
                params.extendedTo !== null && params.extendedTo !== undefined
                  ? String(params.extendedTo)
                  : null,
              response_message:
                params.responseMessage !== null && params.responseMessage !== undefined
                  ? String(params.responseMessage)
                  : null,
              created_at:
                params.createdAt instanceof Date ? params.createdAt : new Date(),
            };
            state.csltSubmissions.push(row);
            return { recordset: [row], rowsAffected: [1] };
          }

          if (
            sqlText.includes('FROM dbo.gksk_cslt_submissions') &&
            sqlText.includes('WHERE id = @id')
          ) {
            const found = state.csltSubmissions.find(
              (s) => s.id === Number(params.id),
            );
            return {
              recordset: found ? [found] : [],
              rowsAffected: [found ? 1 : 0],
            };
          }

          if (
            sqlText.includes('FROM dbo.gksk_cslt_submissions s') &&
            sqlText.includes('OPENJSON(@idsJson)')
          ) {
            const ids = JSON.parse(String(params.idsJson ?? '[]')) as number[];
            const idSet = new Set(ids.map(Number));
            const rows = [...state.csltSubmissions]
              .filter((s) => idSet.has(s.case_id))
              .sort((a, b) => b.id - a.id);
            return { recordset: rows, rowsAffected: [rows.length] };
          }

          if (
            sqlText.includes('FROM dbo.gksk_cslt_submissions') &&
            sqlText.includes('WHERE case_id = @caseId')
          ) {
            const caseId = Number(params.caseId);
            const rows = [...state.csltSubmissions]
              .filter((s) => s.case_id === caseId)
              .sort((a, b) => b.id - a.id);
            return { recordset: rows, rowsAffected: [rows.length] };
          }

          // 9. gksk_users + thống kê JOIN active users với role
          if (
            sqlText.includes('COUNT(DISTINCT u.id) AS cnt') &&
            sqlText.includes('INNER JOIN dbo.gksk_user_roles ur') &&
            sqlText.includes('INNER JOIN dbo.gksk_roles r')
          ) {
            const wantActive = Boolean(params.isActive);
            const codeLower = String(params.codeLower ?? '').toLowerCase();
            const matchingRoleIds = new Set<number>(
              state.roles
                .filter((r) => r.code.toLowerCase() === codeLower)
                .map((r) => r.id),
            );
            const activeUserIds = new Set<number>();
            for (const ur of state.userRoles) {
              if (!matchingRoleIds.has(ur.role_id)) {
                continue;
              }
              const userRow = state.users.find((u) => u.id === ur.user_id);
              if (userRow && userRow.is_active === wantActive) {
                activeUserIds.add(userRow.id);
              }
            }
            return {
              recordset: [{ cnt: activeUserIds.size }],
              rowsAffected: [1],
            };
          }

          if (sqlText.includes('INSERT INTO dbo.gksk_users')) {
            const uname = String(params.username ?? '');
            if (
              state.users.some(
                (u) => u.username.toLowerCase() === uname.toLowerCase(),
              )
            ) {
              throw new Error(
                `Vi phạm ràng buộc ux_gksk_users_username: trùng username=${uname}`,
              );
            }
            const row = {
              id: nextUserId++,
              username: uname,
              password_hash: String(params.passwordHash ?? ''),
              full_name: String(params.fullName ?? ''),
              is_active: Boolean(params.isActive ?? true),
              created_at:
                params.createdAt instanceof Date ? params.createdAt : new Date(),
              updated_at:
                params.updatedAt instanceof Date ? params.updatedAt : new Date(),
            };
            state.users.push(row);
            return { recordset: [row], rowsAffected: [1] };
          }

          if (
            sqlText.includes('UPDATE dbo.gksk_users') &&
            sqlText.includes('full_name = @fullName')
          ) {
            const target = state.users.find((u) => u.id === Number(params.id));
            if (!target) {
              return { recordset: [], rowsAffected: [0] };
            }
            target.password_hash = String(
              params.passwordHash ?? target.password_hash,
            );
            target.full_name = String(params.fullName ?? target.full_name);
            target.is_active = Boolean(params.isActive ?? target.is_active);
            target.updated_at =
              params.updatedAt instanceof Date ? params.updatedAt : new Date();
            return { recordset: [target], rowsAffected: [1] };
          }

          if (
            sqlText.includes('UPDATE dbo.gksk_users') &&
            sqlText.includes('SET password_hash = @passwordHash')
          ) {
            const target = state.users.find((u) => u.id === Number(params.id));
            if (!target) {
              return { recordset: [], rowsAffected: [0] };
            }
            target.password_hash = String(
              params.passwordHash ?? target.password_hash,
            );
            target.updated_at =
              params.updatedAt instanceof Date ? params.updatedAt : new Date();
            return { recordset: [target], rowsAffected: [1] };
          }

          if (
            sqlText.includes('UPDATE dbo.gksk_users') &&
            sqlText.includes('SET is_active = @isActive')
          ) {
            const target = state.users.find((u) => u.id === Number(params.id));
            if (!target) {
              return { recordset: [], rowsAffected: [0] };
            }
            target.is_active = Boolean(params.isActive);
            target.updated_at =
              params.updatedAt instanceof Date ? params.updatedAt : new Date();
            return { recordset: [target], rowsAffected: [1] };
          }

          if (sqlText.includes('DELETE FROM dbo.gksk_users')) {
            const id = Number(params.id);
            const idx = state.users.findIndex((u) => u.id === id);
            if (idx === -1) {
              return { recordset: [], rowsAffected: [0] };
            }
            state.users.splice(idx, 1);
            // ON DELETE CASCADE cho gksk_user_roles & gksk_user_permissions
            for (let i = state.userRoles.length - 1; i >= 0; i -= 1) {
              if (state.userRoles[i]?.user_id === id) {
                state.userRoles.splice(i, 1);
              }
            }
            for (let i = state.userPermissions.length - 1; i >= 0; i -= 1) {
              if (state.userPermissions[i]?.user_id === id) {
                state.userPermissions.splice(i, 1);
              }
            }
            return { recordset: [], rowsAffected: [1] };
          }

          if (
            sqlText.includes('FROM dbo.gksk_users') &&
            sqlText.includes('WHERE username = @username')
          ) {
            const unameLower = String(params.username ?? '').toLowerCase();
            const found = state.users.find(
              (u) => u.username.toLowerCase() === unameLower,
            );
            return {
              recordset: found ? [found] : [],
              rowsAffected: [found ? 1 : 0],
            };
          }

          if (
            sqlText.includes('FROM dbo.gksk_users') &&
            sqlText.includes('WHERE id = @id')
          ) {
            const found = state.users.find((u) => u.id === Number(params.id));
            return {
              recordset: found ? [found] : [],
              rowsAffected: [found ? 1 : 0],
            };
          }

          if (
            sqlText.includes('FROM dbo.gksk_users') &&
            sqlText.includes('ORDER BY id ASC')
          ) {
            const sorted = [...state.users].sort((a, b) => a.id - b.id);
            return { recordset: sorted, rowsAffected: [sorted.length] };
          }

          // 10. gksk_roles (004_rbac.sql)
          if (sqlText.includes('INSERT INTO dbo.gksk_roles')) {
            const code = String(params.code ?? '').toLowerCase();
            if (state.roles.some((r) => r.code.toLowerCase() === code)) {
              throw new Error(
                `Vi phạm ràng buộc ux_gksk_roles_code: trùng code=${code}`,
              );
            }
            const row = {
              id: nextRoleId++,
              code,
              name: String(params.name ?? ''),
              description: String(params.description ?? ''),
              is_system: Boolean(params.isSystem),
              created_at:
                params.createdAt instanceof Date ? params.createdAt : new Date(),
              updated_at:
                params.updatedAt instanceof Date ? params.updatedAt : new Date(),
            };
            state.roles.push(row);
            return { recordset: [row], rowsAffected: [1] };
          }

          if (
            sqlText.includes('UPDATE dbo.gksk_roles') &&
            sqlText.includes('SET code = @code')
          ) {
            const id = Number(params.id);
            const target = state.roles.find((r) => r.id === id);
            if (!target) {
              return { recordset: [], rowsAffected: [0] };
            }
            const nextCode = String(params.code ?? target.code).toLowerCase();
            if (
              state.roles.some(
                (r) => r.id !== id && r.code.toLowerCase() === nextCode,
              )
            ) {
              throw new Error(
                `Vi phạm ràng buộc ux_gksk_roles_code: trùng code=${nextCode}`,
              );
            }
            target.code = nextCode;
            target.name = String(params.name ?? target.name);
            target.description = String(params.description ?? target.description);
            target.is_system = Boolean(params.isSystem);
            target.updated_at =
              params.updatedAt instanceof Date ? params.updatedAt : new Date();
            return { recordset: [], rowsAffected: [1] };
          }

          if (
            sqlText.includes('UPDATE dbo.gksk_roles') &&
            sqlText.includes('SET updated_at = @updatedAt')
          ) {
            const target = state.roles.find((r) => r.id === Number(params.id));
            if (target) {
              target.updated_at =
                params.updatedAt instanceof Date ? params.updatedAt : new Date();
            }
            return { recordset: [], rowsAffected: [target ? 1 : 0] };
          }

          if (sqlText.includes('DELETE FROM dbo.gksk_roles')) {
            const id = Number(params.id);
            const idx = state.roles.findIndex((r) => r.id === id);
            if (idx === -1) {
              return { recordset: [], rowsAffected: [0] };
            }
            state.roles.splice(idx, 1);
            // ON DELETE CASCADE cho gksk_role_permissions & gksk_user_roles
            for (let i = state.rolePermissions.length - 1; i >= 0; i -= 1) {
              if (state.rolePermissions[i]?.role_id === id) {
                state.rolePermissions.splice(i, 1);
              }
            }
            for (let i = state.userRoles.length - 1; i >= 0; i -= 1) {
              if (state.userRoles[i]?.role_id === id) {
                state.userRoles.splice(i, 1);
              }
            }
            return { recordset: [], rowsAffected: [1] };
          }

          if (
            sqlText.includes('FROM dbo.gksk_roles') &&
            sqlText.includes('WHERE id = @id')
          ) {
            const found = state.roles.find((r) => r.id === Number(params.id));
            return {
              recordset: found ? [found] : [],
              rowsAffected: [found ? 1 : 0],
            };
          }

          if (
            sqlText.includes('FROM dbo.gksk_roles') &&
            sqlText.includes('WHERE LOWER(code) = @codeLower')
          ) {
            const codeLower = String(params.codeLower ?? '').toLowerCase();
            const found = state.roles.find(
              (r) => r.code.toLowerCase() === codeLower,
            );
            return {
              recordset: found ? [found] : [],
              rowsAffected: [found ? 1 : 0],
            };
          }

          if (
            sqlText.includes('FROM dbo.gksk_roles') &&
            sqlText.includes('ORDER BY id ASC')
          ) {
            const sorted = [...state.roles].sort((a, b) => a.id - b.id);
            return { recordset: sorted, rowsAffected: [sorted.length] };
          }

          // 11. gksk_role_permissions
          if (sqlText.includes('DELETE FROM dbo.gksk_role_permissions')) {
            const roleId = Number(params.roleId);
            let removed = 0;
            for (let i = state.rolePermissions.length - 1; i >= 0; i -= 1) {
              if (state.rolePermissions[i]?.role_id === roleId) {
                state.rolePermissions.splice(i, 1);
                removed += 1;
              }
            }
            return { recordset: [], rowsAffected: [removed] };
          }

          if (sqlText.includes('INSERT INTO dbo.gksk_role_permissions')) {
            const roleId = Number(params.roleId);
            const permCode = String(params.permissionCode ?? '');
            if (!state.roles.some((r) => r.id === roleId)) {
              throw new Error(
                `Vi phạm khóa ngoại gksk_role_permissions: role_id=${roleId}`,
              );
            }
            if (
              state.rolePermissions.some(
                (rp) =>
                  rp.role_id === roleId && rp.permission_code === permCode,
              )
            ) {
              throw new Error(
                `Vi phạm khóa chính pk_gksk_role_permissions (${roleId}, ${permCode})`,
              );
            }
            state.rolePermissions.push({
              role_id: roleId,
              permission_code: permCode,
            });
            return { recordset: [], rowsAffected: [1] };
          }

          if (
            sqlText.includes('FROM dbo.gksk_role_permissions') &&
            sqlText.includes('WHERE role_id = @roleId')
          ) {
            const roleId = Number(params.roleId);
            const rows = state.rolePermissions.filter(
              (rp) => rp.role_id === roleId,
            );
            return { recordset: rows, rowsAffected: [rows.length] };
          }

          if (sqlText.includes('FROM dbo.gksk_role_permissions')) {
            return {
              recordset: [...state.rolePermissions],
              rowsAffected: [state.rolePermissions.length],
            };
          }

          // 12. gksk_user_roles
          if (sqlText.includes('DELETE FROM dbo.gksk_user_roles')) {
            const userId = Number(params.userId);
            let removed = 0;
            for (let i = state.userRoles.length - 1; i >= 0; i -= 1) {
              if (state.userRoles[i]?.user_id === userId) {
                state.userRoles.splice(i, 1);
                removed += 1;
              }
            }
            return { recordset: [], rowsAffected: [removed] };
          }

          if (sqlText.includes('INSERT INTO dbo.gksk_user_roles')) {
            const userId = Number(params.userId);
            const roleId = Number(params.roleId);
            if (!state.users.some((u) => u.id === userId)) {
              throw new Error(
                `Vi phạm khóa ngoại gksk_user_roles: user_id=${userId}`,
              );
            }
            if (!state.roles.some((r) => r.id === roleId)) {
              throw new Error(
                `Vi phạm khóa ngoại gksk_user_roles: role_id=${roleId}`,
              );
            }
            if (
              state.userRoles.some(
                (ur) => ur.user_id === userId && ur.role_id === roleId,
              )
            ) {
              throw new Error(
                `Vi phạm khóa chính pk_gksk_user_roles (${userId}, ${roleId})`,
              );
            }
            state.userRoles.push({ user_id: userId, role_id: roleId });
            return { recordset: [], rowsAffected: [1] };
          }

          if (
            sqlText.includes('FROM dbo.gksk_user_roles') &&
            sqlText.includes('GROUP BY role_id')
          ) {
            const grouped = new Map<number, number>();
            for (const ur of state.userRoles) {
              grouped.set(ur.role_id, (grouped.get(ur.role_id) ?? 0) + 1);
            }
            const recordset = Array.from(grouped.entries()).map(
              ([role_id, cnt]) => ({ role_id, cnt }),
            );
            return { recordset, rowsAffected: [recordset.length] };
          }

          if (
            sqlText.includes('SELECT COUNT(1) AS cnt') &&
            sqlText.includes('FROM dbo.gksk_user_roles') &&
            sqlText.includes('WHERE role_id = @roleId')
          ) {
            const roleId = Number(params.roleId);
            const cnt = state.userRoles.filter(
              (ur) => ur.role_id === roleId,
            ).length;
            return { recordset: [{ cnt }], rowsAffected: [1] };
          }

          if (
            sqlText.includes('FROM dbo.gksk_user_roles') &&
            sqlText.includes('WHERE user_id = @userId')
          ) {
            const userId = Number(params.userId);
            const rows = [...state.userRoles]
              .filter((ur) => ur.user_id === userId)
              .sort((a, b) => a.role_id - b.role_id);
            return { recordset: rows, rowsAffected: [rows.length] };
          }

          if (sqlText.includes('FROM dbo.gksk_user_roles')) {
            const rows = [...state.userRoles].sort((a, b) =>
              a.user_id !== b.user_id
                ? a.user_id - b.user_id
                : a.role_id - b.role_id,
            );
            return { recordset: rows, rowsAffected: [rows.length] };
          }

          // 13. gksk_user_permissions
          if (sqlText.includes('DELETE FROM dbo.gksk_user_permissions')) {
            const userId = Number(params.userId);
            let removed = 0;
            for (let i = state.userPermissions.length - 1; i >= 0; i -= 1) {
              if (state.userPermissions[i]?.user_id === userId) {
                state.userPermissions.splice(i, 1);
                removed += 1;
              }
            }
            return { recordset: [], rowsAffected: [removed] };
          }

          if (sqlText.includes('INSERT INTO dbo.gksk_user_permissions')) {
            const userId = Number(params.userId);
            const permCode = String(params.permissionCode ?? '');
            const effect = String(params.effect ?? '');
            if (!state.users.some((u) => u.id === userId)) {
              throw new Error(
                `Vi phạm khóa ngoại gksk_user_permissions: user_id=${userId}`,
              );
            }
            if (effect !== 'allow' && effect !== 'deny') {
              throw new Error(
                `Vi phạm ràng buộc ck_gksk_user_permissions_effect: effect=${effect}`,
              );
            }
            if (
              state.userPermissions.some(
                (up) =>
                  up.user_id === userId && up.permission_code === permCode,
              )
            ) {
              throw new Error(
                `Vi phạm khóa chính pk_gksk_user_permissions (${userId}, ${permCode})`,
              );
            }
            state.userPermissions.push({
              user_id: userId,
              permission_code: permCode,
              effect,
            });
            return { recordset: [], rowsAffected: [1] };
          }

          if (
            sqlText.includes('FROM dbo.gksk_user_permissions') &&
            sqlText.includes('WHERE user_id = @userId')
          ) {
            const userId = Number(params.userId);
            const rows = state.userPermissions.filter(
              (up) => up.user_id === userId,
            );
            return { recordset: rows, rowsAffected: [rows.length] };
          }

          if (sqlText.includes('FROM dbo.gksk_user_permissions')) {
            const rows = [...state.userPermissions].sort(
              (a, b) => a.user_id - b.user_id,
            );
            return { recordset: rows, rowsAffected: [rows.length] };
          }

          return { recordset: [], rowsAffected: [0] };
        },
      };
      return reqObj;
    },
    async close() {
      // no-op
    },
  } as unknown as sql.ConnectionPool;

  return { pool, state };
}

function assert(cond: boolean, msg: string): asserts cond {
  if (!cond) {
    throw new Error(`[test:mssql] FAILED: ${msg}`);
  }
}

export async function runMssqlIntegrationSuite(
  pool: sql.ConnectionPool,
  modeLabel: string,
): Promise<{
  mode: string;
  appliedMigrations: string[];
  tablesVerified: readonly string[];
  testsPassed: number;
}> {
  let testsPassed = 0;

  // Test 1: runMigrations tạo đủ 12 bảng gksk_* an toàn (001_init, 002_users, 003_cslt, 004_rbac)
  const applied = await runMigrations(pool);
  assert(
    applied.includes('001_init') &&
      applied.includes('002_users') &&
      applied.includes('003_cslt') &&
      applied.includes('004_rbac'),
    'runMigrations phải thực thi đầy đủ 001_init, 002_users, 003_cslt và 004_rbac',
  );

  const repo = createRepositories(pool);
  assert(
    repo.kind === 'mssql' && repo instanceof MssqlRepositories,
    'createRepositories(pool) phải trả về MssqlRepositories (kind="mssql")',
  );
  testsPassed += 1;

  // Test 2: Tạo đợt import vào gksk_import_batches
  const uniqueSuffix = Date.now().toString().slice(-6);
  const so1 = `TEST.75001.SQL.${uniqueSuffix}.1`;
  const so2 = `TEST.75001.SQL.${uniqueSuffix}.2`;

  const batch = await repo.batches.create({
    filename: `GKSK_test_mssql_${uniqueSuffix}.xlsx`,
    rowCount: 2,
  });
  assert(batch.id >= 1, 'Tạo đợt import thành công');
  const foundBatch = await repo.batches.findById(batch.id);
  assert(
    foundBatch?.filename === batch.filename,
    'findById trên gksk_import_batches khớp dữ liệu',
  );
  testsPassed += 1;

  // Test 3: Upsert giấy hợp lệ (ready) và giấy lỗi (invalid) vào gksk_certificates
  const up1 = await repo.certificates.upsertBySo({
    so: so1,
    fields: makeSampleRecord({ SO: so1, HOTEN: 'TEST NGUYEN VAN SQL 1' }),
    dataSha256: sha('SQL_1'),
    status: 'ready',
    batchId: batch.id,
    excelRowNumber: 2,
  });
  assert(up1.created === true, 'Upsert giấy mới so1 phải có created=true');

  const up2 = await repo.certificates.upsertBySo({
    so: so2,
    fields: makeSampleRecord({
      SO: so2,
      HOTEN: 'TEST TRAN THI SQL 2',
      NGAYSINH: '31/02/1990',
    }),
    dataSha256: sha('SQL_2_BAD'),
    status: 'invalid',
    batchId: batch.id,
    excelRowNumber: 3,
  });
  assert(up2.created === true, 'Upsert giấy lỗi so2 phải có created=true');
  testsPassed += 1;

  // Test 4: Ghi đè thông minh cùng mã SO (giữ nguyên certificate id)
  const up2Fixed = await repo.certificates.upsertBySo({
    so: so2,
    fields: makeSampleRecord({
      SO: so2,
      HOTEN: 'TEST TRAN THI SQL 2 DA SUA',
      NGAYSINH: '28/02/1990',
    }),
    dataSha256: sha('SQL_2_FIXED'),
    status: 'ready',
    batchId: batch.id,
    excelRowNumber: 3,
  });
  assert(
    up2Fixed.created === false && up2Fixed.row.id === up2.row.id,
    'Ghi đè theo mã SO giữ nguyên id trong gksk_certificates',
  );
  testsPassed += 1;

  // Test 5: Tạo và cập nhật lịch sử gửi trong gksk_submissions
  const msgId = `75001261125${uniqueSuffix.padEnd(12, '0')}4000800000000000001`;
  const sub = await repo.submissions.create({
    certificateId: up1.row.id,
    msgId,
    sendDatetime: Date.now(),
    dataSha256: sha('SQL_1'),
    attempts: 1,
  });
  const pending = await repo.submissions.findPendingByCertificateAndSha(
    up1.row.id,
    sha('SQL_1'),
  );
  assert(pending?.msgId === msgId, 'Tìm thấy submission đang chờ cùng data_sha256');

  const updatedSub = await repo.submissions.update(sub.id, {
    attempts: 1,
    httpStatus: 200,
    resCode: 'PS_SYNC_SUCCESS',
    resultStatus: 'accepted',
    serverSubmissionId: `srv-sub-${uniqueSuffix}`,
    warnings: [{ code: 'GKSK_UNSIGNED', field: null }],
    finishedAt: new Date(),
  });
  assert(
    updatedSub?.resultStatus === 'accepted',
    'Cập nhật kết quả submission accepted thành công',
  );
  await repo.certificates.updateStatus(up1.row.id, {
    status: 'accepted',
    serverCertificateId: `srv-cert-${uniqueSuffix}`,
  });
  testsPassed += 1;

  // Test 6: Lọc danh sách và đếm thống kê đối soát theo batchId
  const listRes = await repo.certificates.list({
    batchId: batch.id,
    tab: 'all',
  });
  assert(
    listRes.total === 2 &&
      listRes.counts.accepted === 1 &&
      listRes.counts.unsent === 1,
    'Truy vấn đối soát list() và countByStatus() trên gksk_certificates chính xác',
  );
  testsPassed += 1;

  // Test 7: Dọn sạch 2 giấy kiểm thử vừa tạo (ON DELETE CASCADE xóa luôn submission)
  const del1 = await repo.certificates.deleteById(up1.row.id);
  const del2 = await repo.certificates.deleteById(up2.row.id);
  assert(del1 && del2, 'Xóa dữ liệu kiểm thử tạm thời thành công');
  const subAfterDelete = await repo.submissions.findByMsgId(msgId);
  assert(
    subAfterDelete === null,
    'ON DELETE CASCADE tự động xóa bản ghi gksk_submissions khi xóa giấy',
  );
  testsPassed += 1;

  // Test 8: Kiểm thử 3 bảng CSLT (gksk_cslt_batches, gksk_cslt_cases, gksk_cslt_submissions)
  const csltBatch = await repo.csltBatches.create({
    csltEnv: 'demo',
    sourceType: 'his',
    sourceLabel: `TEST_HIS_${uniqueSuffix}`,
    qt: 291,
    fetchedCount: 2,
    insertedCount: 2,
    updatedCount: 0,
    skippedCount: 0,
    createdBy: 'admin',
  });
  assert(csltBatch.id >= 1, 'Tạo đợt kéo HIS vào gksk_cslt_batches thành công');

  const csltKey1 = `TESTBA_SQL_${uniqueSuffix}_1`;
  const csltKey2 = `TESTBA_SQL_${uniqueSuffix}_2`;
  const csltFields1 = normalizeHisRowToCsltCase(
    {
      SoBenhAn: csltKey1,
      TenBenhNhan: 'TEST NGUYEN VAN CSLT 1',
      NamSinh: '1990-05-10',
      GioiTinh: '0',
      QuocTich: 'VN',
      LoaiGT: 'CCCD',
      SoGiayTo: '075090000111',
      TuNgay: '2026-12-25 08:00:00',
      DenNgay: '2026-12-27 16:00:00',
      Khoa: 'Khoa Nội tổng hợp',
    },
    291,
  );
  const csltFields2 = normalizeHisRowToCsltCase(
    {
      SoBenhAn: csltKey2,
      TenBenhNhan: 'TEST TRAN THI CSLT 2',
      NamSinh: '1992-07-15',
      GioiTinh: '1',
      QuocTich: 'VN',
      LoaiGT: 'CCCD',
      SoGiayTo: '075192000222',
      TuNgay: '2026-12-25 09:00:00',
      DenNgay: '2026-12-28 16:00:00',
      Khoa: 'Khoa Ngoại tổng hợp',
    },
    291,
  );

  const csltCase1 = await repo.csltCases.upsertByEnvAndKey({
    csltEnv: 'demo',
    recordKey: csltKey1,
    soBenhAn: csltKey1,
    qt: 291,
    hoTen: csltFields1.hoTen,
    soGiayTo: csltFields1.soGiayTo,
    khoaId: 22,
    tenKhoa: csltFields1.soPhong,
    ngayDenDate: '2026-12-25',
    ngayDiDate: '2026-12-27',
    caseFields: csltFields1,
    dataSha256: sha('CSLT_SQL_1'),
    status: 'sent',
    manualEdited: true,
    batchId: csltBatch.id,
    updatedBy: 'admin',
  });
  const csltCase2 = await repo.csltCases.upsertByEnvAndKey({
    csltEnv: 'demo',
    recordKey: csltKey2,
    soBenhAn: csltKey2,
    qt: 291,
    hoTen: csltFields2.hoTen,
    soGiayTo: csltFields2.soGiayTo,
    khoaId: 20,
    tenKhoa: csltFields2.soPhong,
    ngayDenDate: '2026-12-25',
    ngayDiDate: '2026-12-28',
    caseFields: csltFields2,
    dataSha256: sha('CSLT_SQL_2'),
    status: 'unsent',
    batchId: csltBatch.id,
    updatedBy: 'admin',
  });
  assert(
    csltCase1.created && csltCase2.created && csltCase1.row.manualEdited,
    'Upsert 2 bản ghi CSLT vào gksk_cslt_cases thành công và giữ manual_edited',
  );
  testsPassed += 1;

  // Test 9: markSending + recoverCsltOnStartup() cả 2 nhánh previous_status
  const markedSending = await repo.csltCases.markSending(
    [csltCase1.row.id, csltCase2.row.id],
    'admin',
  );
  assert(markedSending === 2, 'markSending chuyển 2 hồ sơ sang sending');

  const recoveredCslt = await repo.csltCases.recoverCsltOnStartup();
  assert(
    recoveredCslt.restoredPreviousCount >= 1 && recoveredCslt.markedFailedCount >= 1,
    'recoverCsltOnStartup phải xử lý đúng cả 2 nhánh previous_status',
  );
  const c1AfterRecover = await repo.csltCases.findById(csltCase1.row.id);
  const c2AfterRecover = await repo.csltCases.findById(csltCase2.row.id);
  assert(
    c1AfterRecover?.status === 'sent' &&
      c1AfterRecover.lastMessage === CSLT_RECOVER_TS_GH_MESSAGE,
    'Bản ghi previous_status=sent phải khôi phục về sent kèm cảnh báo TS/GH',
  );
  assert(
    c2AfterRecover?.status === 'failed' &&
      c2AfterRecover.lastMessage === CSLT_RECOVER_DECLARE_MESSAGE,
    'Bản ghi previous_status=unsent phải chuyển sang failed kèm cảnh báo chống trùng',
  );
  testsPassed += 1;

  // Test 10: gksk_cslt_submissions & ON DELETE CASCADE khi dọn sạch dữ liệu kiểm thử CSLT
  const csltSub = await repo.csltSubmissions.create({
    caseId: csltCase1.row.id,
    csltEnv: 'demo',
    action: 'declare',
    operation: 'vn-stay',
    httpStatus: 200,
    apiCode: '200',
    resultStatus: 'sent',
    actorUsername: 'admin',
    responseMessage: 'OK',
  });
  assert(csltSub.id >= 1, 'Tạo bản ghi gksk_cslt_submissions thành công');

  const delCslt1 = await repo.csltCases.deleteById(csltCase1.row.id);
  const delCslt2 = await repo.csltCases.deleteById(csltCase2.row.id);
  assert(delCslt1 && delCslt2, 'Xóa dữ liệu kiểm thử CSLT tạm thời thành công');
  const csltSubAfterDel = await repo.csltSubmissions.findById(csltSub.id);
  assert(
    csltSubAfterDel === null,
    'ON DELETE CASCADE tự động xóa bản ghi gksk_cslt_submissions khi xóa HSBA',
  );
  testsPassed += 1;

  // Test 11: Kiểm thử 4 bảng RBAC (gksk_roles, gksk_role_permissions, gksk_user_roles, gksk_user_permissions) & ON DELETE CASCADE
  const rbacRoleCode1 = `test_role_a_${uniqueSuffix}`;
  const rbacRoleCode2 = `test_role_b_${uniqueSuffix}`;
  const rbacUser1Name = `test_rbac_u1_${uniqueSuffix}`;
  const rbacUser2Name = `test_rbac_u2_${uniqueSuffix}`;

  const roleA = await repo.roles.create({
    code: rbacRoleCode1,
    name: `Nhóm kiểm thử A ${uniqueSuffix}`,
    description: 'Nhóm GKSK mẫu kiểm thử MSSQL',
    isSystem: false,
    permissions: ['gksk.view', 'gksk.export', 'gksk.send'],
  });
  const roleB = await repo.roles.create({
    code: rbacRoleCode2,
    name: `Nhóm kiểm thử B ${uniqueSuffix}`,
    description: 'Nhóm CSLT mẫu kiểm thử MSSQL',
    isSystem: false,
    permissions: ['cslt.view', 'cslt.export'],
  });
  assert(
    roleA.permissions.length === 3 && roleB.permissions.length === 2,
    'Tạo nhóm quyền kèm gksk_role_permissions thành công',
  );

  let duplicateBlocked = false;
  try {
    await repo.roles.create({
      code: rbacRoleCode1.toUpperCase(),
      name: 'Nhóm trùng mã',
    });
  } catch {
    duplicateBlocked = true;
  }
  assert(
    duplicateBlocked,
    'Ràng buộc ux_gksk_roles_code phải chặn tạo nhóm trùng mã code',
  );

  const u1 = await repo.users.upsertByUsername({
    username: rbacUser1Name,
    passwordHash: '$2b$10$testrbac1',
    fullName: 'TEST RBAC USER 1',
    isActive: true,
  });
  const u2 = await repo.users.upsertByUsername({
    username: rbacUser2Name,
    passwordHash: '$2b$10$testrbac2',
    fullName: 'TEST RBAC USER 2',
    isActive: false,
  });

  await repo.roles.setUserRoles(u1.row.id, [roleA.id, roleB.id]);
  await repo.roles.setUserRoles(u2.row.id, [roleA.id]);
  await repo.roles.setUserPermissionOverrides(u1.row.id, [
    { permissionCode: 'gksk.send', effect: 'deny' },
    { permissionCode: 'users.manage', effect: 'allow' },
  ]);

  assert(
    (await repo.roles.countUsersInRole(roleA.id)) === 2,
    'countUsersInRole đếm đúng 2 thành viên thuộc roleA',
  );
  assert(
    (await repo.roles.countActiveUsersWithRoleCode(rbacRoleCode1)) === 1,
    'countActiveUsersWithRoleCode chỉ đếm tài khoản đang is_active=1',
  );

  const u1Access = await repo.roles.getUserAccess(u1.row.id);
  assert(
    u1Access.roleIds.length === 2 && u1Access.overrides.length === 2,
    'getUserAccess đọc đúng gksk_user_roles và gksk_user_permissions',
  );

  // Xóa roleB -> ON DELETE CASCADE tự động xóa gksk_role_permissions và liên kết trong gksk_user_roles
  const delRoleB = await repo.roles.deleteById(roleB.id);
  assert(delRoleB === true, 'Xóa roleB thành công');
  const u1AccessAfterRoleDel = await repo.roles.getUserAccess(u1.row.id);
  assert(
    u1AccessAfterRoleDel.roleIds.length === 1 &&
      u1AccessAfterRoleDel.roleIds[0] === roleA.id,
    'ON DELETE CASCADE tự gỡ roleB khỏi gksk_user_roles của u1',
  );

  // Xóa user u1 -> ON DELETE CASCADE tự động xóa gksk_user_roles & gksk_user_permissions của u1
  const delU1 = await repo.users.deleteById(u1.row.id);
  assert(delU1 === true, 'Xóa user kiểm thử u1 thành công');
  assert(
    (await repo.roles.countUsersInRole(roleA.id)) === 1,
    'ON DELETE CASCADE khi xóa user tự giảm số thành viên của roleA',
  );
  const u1AccessAfterUserDel = await repo.roles.getUserAccess(u1.row.id);
  assert(
    u1AccessAfterUserDel.roleIds.length === 0 &&
      u1AccessAfterUserDel.overrides.length === 0,
    'ON DELETE CASCADE tự xóa sạch gksk_user_roles & gksk_user_permissions khi xóa user',
  );

  // Dọn sạch u2 và roleA tạm thời
  await repo.users.deleteById(u2.row.id);
  await repo.roles.deleteById(roleA.id);
  testsPassed += 1;

  // Test 12: Kiểm thử hasMigrationMarker & markMigrationApplied (idempotent) và nhóm super_admin 17 quyền
  assert(
    SUPER_ADMIN_ROLE_CODE === 'super_admin' && ALL_PERMISSIONS.length === 17,
    'Danh mục SUPER_ADMIN_ROLE_CODE và 17 ALL_PERMISSIONS chuẩn xác',
  );
  assert(
    await repo.roles.hasMigrationMarker('004_rbac'),
    'hasMigrationMarker phải nhận diện phiên bản 004_rbac đã chạy trong gksk_schema_migrations',
  );
  if (modeLabel.startsWith('STATEFUL_TSQL_POOL_EMULATOR')) {
    assert(
      (await repo.roles.hasMigrationMarker('rbac_bootstrap_v1')) === false,
      'Trước bootstrap chưa có dấu mốc rbac_bootstrap_v1',
    );
    const firstMark = await repo.roles.markMigrationApplied('rbac_bootstrap_v1');
    const secondMark = await repo.roles.markMigrationApplied('rbac_bootstrap_v1');
    assert(
      firstMark === true &&
        secondMark === false &&
        (await repo.roles.hasMigrationMarker('rbac_bootstrap_v1')) === true,
      'markMigrationApplied hoạt động idempotent trên dbo.gksk_schema_migrations',
    );
  }
  testsPassed += 1;

  return {
    mode: modeLabel,
    appliedMigrations: applied,
    tablesVerified: GKSK_TABLE_NAMES,
    testsPassed,
  };
}

function resolveLiveMssqlConfigFromEnv(): AppConfig['db'] | null {
  dotenv.config({ path: path.join(ROOT_DIR, '.env') });

  const host = (process.env.TEST_MSSQL_HOST ?? process.env.DB_HOST ?? '').trim();
  const user = (process.env.TEST_MSSQL_USER ?? process.env.DB_USER ?? '').trim();
  const dbPassword =
    process.env.TEST_MSSQL_PASSWORD ?? process.env.DB_PASSWORD ?? '';
  const name = (process.env.TEST_MSSQL_DATABASE ?? process.env.DB_NAME ?? '').trim();
  const portRaw = (process.env.TEST_MSSQL_PORT ?? process.env.DB_PORT ?? '1433').trim();
  const encryptRaw = (
    process.env.TEST_MSSQL_ENCRYPT ??
    process.env.DB_ENCRYPT ??
    'false'
  )
    .trim()
    .toLowerCase();
  const trustRaw = (
    process.env.TEST_MSSQL_TRUST_SERVER_CERT ??
    process.env.DB_TRUST_SERVER_CERT ??
    'true'
  )
    .trim()
    .toLowerCase();

  if (
    !host ||
    !user ||
    !dbPassword ||
    !name ||
    dbPassword === 'CHANGE_ME_DB_PASSWORD'
  ) {
    return null;
  }

  return {
    host,
    port: Number.parseInt(portRaw, 10) || 1433,
    user,
    dbPassword,
    name,
    encrypt: encryptRaw === 'true' || encryptRaw === '1',
    trustServerCert: trustRaw === 'true' || trustRaw === '1',
  };
}

async function main(): Promise<void> {
  const migrationsDir = resolveDefaultMigrationsDir();
  const initSqlPath = path.join(migrationsDir, '001_init.sql');
  const csltSqlPath = path.join(migrationsDir, '003_cslt.sql');
  const rbacSqlPath = path.join(migrationsDir, '004_rbac.sql');
  assert(fs.existsSync(initSqlPath), 'Phải tồn tại file 001_init.sql');
  assert(fs.existsSync(csltSqlPath), 'Phải tồn tại file 003_cslt.sql');
  assert(fs.existsSync(rbacSqlPath), 'Phải tồn tại file 004_rbac.sql');
  assert(FIELD_ORDER.length === 25, 'Đủ 25 trường chuẩn BHXH');

  const liveDbConfig = resolveLiveMssqlConfigFromEnv();
  if (liveDbConfig) {
    const safePoolCfg = buildMssqlPoolConfig(liveDbConfig);
    process.stdout.write(
      `[test:mssql] Đang kết nối tới MSSQL thật tại ${safePoolCfg.server}:${safePoolCfg.port ?? 1433} (database=${safePoolCfg.database})...\n`,
    );
    const pool = await createMssqlPool(liveDbConfig);
    try {
      const summary = await runMssqlIntegrationSuite(
        pool,
        `LIVE_MSSQL (${safePoolCfg.server}:${safePoolCfg.port ?? 1433}/${safePoolCfg.database})`,
      );
      process.stdout.write(
        `[test:mssql] PASS 100% trên MSSQL thật: ${summary.testsPassed}/12 nhóm kiểm thử, ${summary.tablesVerified.length} bảng [${summary.tablesVerified.join(', ')}] hoạt động an toàn.\n`,
      );
    } finally {
      await pool.close();
    }
    return;
  }

  process.stdout.write(
    '[test:mssql] Chưa phát hiện biến môi trường TEST_MSSQL_* hoặc file .env kết nối MSSQL thật -> Chạy kiểm chứng toàn trình MssqlRepositories + migrations/*.sql trên Stateful T-SQL Pool Emulator...\n',
  );
  const { pool, state } = createStatefulMssqlPoolEmulator();
  const summary = await runMssqlIntegrationSuite(
    pool,
    'STATEFUL_TSQL_POOL_EMULATOR (001_init + 002_users + 003_cslt + 004_rbac + MssqlRepositories)',
  );
  assert(
    state.tablesCreated.size === GKSK_TABLE_NAMES.length,
    `Phải tạo đủ ${GKSK_TABLE_NAMES.length} bảng tiền tố gksk_* (thực tế: ${state.tablesCreated.size})`,
  );
  assert(
    state.indexesCreated.size === 8,
    `Phải tạo đủ 8 chỉ mục tiền tố ix_gksk_* (thực tế: ${state.indexesCreated.size})`,
  );
  process.stdout.write(
    `[test:mssql] PASS 100%: ${summary.testsPassed}/12 nhóm kiểm thử MssqlRepositories (${state.sqlCallLog.length} câu lệnh T-SQL tham số hóa đã thực thi trên ${summary.tablesVerified.length} bảng [${summary.tablesVerified.join(', ')}]).\n`,
  );
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMain) {
  main().catch((err) => {
    process.stderr.write(
      `[test:mssql] ERROR: ${err instanceof Error ? err.stack ?? err.message : String(err)}\n`,
    );
    process.exit(1);
  });
}
