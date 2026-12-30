import sql from 'mssql';
import {
  ALL_PERMISSIONS,
  isPermissionCode,
  type CertificateStatus,
  type CsltCaseStatus,
  type CsltEnv,
  type CsltQt,
  type CsltSourceType,
  type PermissionCode,
  type PermissionOverrideEffect,
} from '@gksk/shared';
import {
  cloneCsltCaseFields,
  cloneGkskRecord,
  cloneRoleWithPermissions,
  createEmptyCsltCaseCounts,
  createEmptyReconcileCounts,
  normalizeDateOnlyFilter,
  normalizePermissionCodeList,
  normalizePermissionOverridesList,
  parseCsltCaseFieldsJson,
  parseDateFilterEndIso,
  parseDateFilterStartIso,
  parseFieldsJson,
  parseServerIssuesJson,
  toIsoTimestamp,
  toSafeUserRow,
} from './inMemoryRepo.js';
import {
  CSLT_RECOVER_DECLARE_MESSAGE,
  CSLT_RECOVER_TS_GH_MESSAGE,
  type BatchesRepository,
  type CertificateCountFilter,
  type CertificateListQuery,
  type CertificateListResult,
  type CertificateRow,
  type CertificatesRepository,
  type CreateCsltBatchInput,
  type CreateCsltSubmissionInput,
  type CreateImportBatchInput,
  type CreateRoleInput,
  type CreateSubmissionInput,
  type CsltBatchListFilter,
  type CsltBatchRow,
  type CsltBatchesRepository,
  type CsltCaseCountFilter,
  type CsltCaseCounts,
  type CsltCaseLastAction,
  type CsltCaseListQuery,
  type CsltCaseListResult,
  type CsltCaseRow,
  type CsltCasesRepository,
  type CsltSubmissionOperation,
  type CsltSubmissionResultStatus,
  type CsltSubmissionRow,
  type CsltSubmissionsRepository,
  type DbRepositories,
  type ImportBatchRow,
  type ReconcileCounts,
  type RecoverCsltStartupResult,
  type RoleRow,
  type RolesRepository,
  type RoleWithPermissions,
  type SafeUserRow,
  type SubmissionRow,
  type SubmissionsRepository,
  type UpdateCertificateStatusInput,
  type UpdateCsltCaseInput,
  type UpdateRoleInput,
  type UpdateSubmissionInput,
  type UpsertCertificateInput,
  type UpsertCertificateResult,
  type UpsertCsltCaseInput,
  type UpsertCsltCaseResult,
  type UpsertUserInput,
  type UserAccessRecord,
  type UserPermissionOverride,
  type UserRow,
  type UsersRepository,
} from './types.js';

interface RawUserRecord {
  id: number;
  username: string;
  password_hash: string;
  full_name: string;
  is_active: boolean | number;
  created_at: Date | string;
  updated_at: Date | string;
}

function mapRawUserRow(raw: RawUserRecord): UserRow {
  return {
    id: Number(raw.id),
    username: raw.username,
    passwordHash: raw.password_hash,
    fullName: raw.full_name ?? '',
    isActive: Boolean(raw.is_active),
    createdAt: toIsoTimestamp(raw.created_at),
    updatedAt: toIsoTimestamp(raw.updated_at),
  };
}

interface RawBatchRecord {
  id: number;
  filename: string;
  row_count: number;
  created_at: Date | string;
}

interface RawCertificateRecord {
  id: number;
  so: string;
  fields_json: string;
  data_sha256: string;
  status: string;
  batch_id: number | null;
  batch_filename?: string | null;
  excel_row_number: number | null;
  server_certificate_id: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface RawSubmissionRecord {
  id: number;
  certificate_id: number;
  msg_id: string;
  send_datetime: number | string;
  data_sha256: string;
  attempts: number;
  http_status: number | null;
  res_code: string | null;
  result_status: string | null;
  server_submission_id: string | null;
  errors_json: string | null;
  warnings_json: string | null;
  last_error: string | null;
  created_at: Date | string;
  finished_at: Date | string | null;
}

interface RawCsltBatchRecord {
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
  created_at: Date | string;
}

interface RawCsltCaseRecord {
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
  status: string;
  previous_status: string | null;
  manual_edited: boolean | number;
  last_action: string | null;
  last_extended_to: string | null;
  last_message: string | null;
  cslt_id: string | null;
  batch_id: number | null;
  batch_label?: string | null;
  first_sent_at: Date | string | null;
  updated_by: string;
  created_at: Date | string;
  updated_at: Date | string;
}

interface RawCsltSubmissionRecord {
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
  created_at: Date | string;
}

interface RawRoleRecord {
  id: number;
  code: string;
  name: string;
  description: string;
  is_system: boolean | number;
  created_at: Date | string;
  updated_at: Date | string;
}

interface RawRolePermissionRecord {
  role_id: number;
  permission_code: string;
}

interface RawUserRoleRecord {
  user_id: number;
  role_id: number;
}

interface RawUserPermissionRecord {
  user_id: number;
  permission_code: string;
  effect: string;
}

interface RawRoleUserCountRecord {
  role_id: number;
  cnt: number;
}

function mapRawRoleRow(raw: RawRoleRecord): RoleRow {
  return {
    id: Number(raw.id),
    code: raw.code,
    name: raw.name,
    description: raw.description ?? '',
    isSystem: Boolean(raw.is_system),
    createdAt: toIsoTimestamp(raw.created_at),
    updatedAt: toIsoTimestamp(raw.updated_at),
  };
}

/**
 * Escape các ký tự đại diện đặc biệt của T-SQL `LIKE` (`\`, `%`, `_`, `[`)
 * để tìm kiếm chuỗi con chính xác khi kết hợp với `LIKE @qPattern ESCAPE N'\'`.
 */
export function escapeSqlLikePattern(raw: string): string {
  return raw.replace(/[\\%_[]/g, (ch) => `\\${ch}`);
}

function truncateDbStr(
  value: string | null | undefined,
  maxLen: number,
): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  return value.length > maxLen ? value.slice(0, maxLen) : value;
}

function mapRawBatchRow(raw: RawBatchRecord): ImportBatchRow {
  return {
    id: Number(raw.id),
    filename: raw.filename,
    rowCount: Number(raw.row_count),
    createdAt: toIsoTimestamp(raw.created_at),
  };
}

function mapRawCertificateRow(raw: RawCertificateRecord): CertificateRow {
  return {
    id: Number(raw.id),
    so: raw.so,
    fields: parseFieldsJson(raw.fields_json),
    fieldsJson: raw.fields_json,
    dataSha256: raw.data_sha256.trim(),
    status: raw.status as CertificateStatus,
    batchId: raw.batch_id !== null && raw.batch_id !== undefined ? Number(raw.batch_id) : null,
    batchFilename: raw.batch_filename ?? null,
    excelRowNumber:
      raw.excel_row_number !== null && raw.excel_row_number !== undefined
        ? Number(raw.excel_row_number)
        : null,
    serverCertificateId: raw.server_certificate_id ?? null,
    createdAt: toIsoTimestamp(raw.created_at),
    updatedAt: toIsoTimestamp(raw.updated_at),
  };
}

function mapRawSubmissionRow(raw: RawSubmissionRecord): SubmissionRow {
  const resultStatus =
    raw.result_status === 'accepted' || raw.result_status === 'rejected'
      ? raw.result_status
      : null;

  return {
    id: Number(raw.id),
    certificateId: Number(raw.certificate_id),
    msgId: raw.msg_id,
    sendDatetime: Number(raw.send_datetime),
    dataSha256: raw.data_sha256.trim(),
    attempts: Number(raw.attempts),
    httpStatus:
      raw.http_status !== null && raw.http_status !== undefined
        ? Number(raw.http_status)
        : null,
    resCode: raw.res_code ?? null,
    resultStatus,
    serverSubmissionId: raw.server_submission_id ?? null,
    errors: parseServerIssuesJson(raw.errors_json),
    errorsJson: raw.errors_json ?? null,
    warnings: parseServerIssuesJson(raw.warnings_json),
    warningsJson: raw.warnings_json ?? null,
    lastError: raw.last_error ?? null,
    createdAt: toIsoTimestamp(raw.created_at),
    finishedAt: raw.finished_at ? toIsoTimestamp(raw.finished_at) : null,
  };
}

function bindBaseFilterInputs(
  request: sql.Request,
  filter?: CertificateCountFilter,
): sql.Request {
  const batchId = filter?.batchId !== undefined ? filter.batchId : null;
  const fromIso = parseDateFilterStartIso(filter?.fromDate);
  const toIso = parseDateFilterEndIso(filter?.toDate);
  const qTrimmed = filter?.q?.trim() ?? '';
  const qPattern =
    qTrimmed.length > 0 ? `%${escapeSqlLikePattern(qTrimmed)}%` : null;

  request.input('batchId', sql.Int, batchId);
  request.input('fromDate', sql.DateTime2, fromIso ? new Date(fromIso) : null);
  request.input('toDate', sql.DateTime2, toIso ? new Date(toIso) : null);
  request.input('qPattern', sql.NVarChar(260), qPattern);
  return request;
}

function mapRawCsltBatchRow(raw: RawCsltBatchRecord): CsltBatchRow {
  return {
    id: Number(raw.id),
    csltEnv: raw.cslt_env === 'production' ? 'production' : 'demo',
    sourceType: raw.source_type as CsltSourceType,
    sourceLabel: raw.source_label,
    qt: Number(raw.qt) === 0 ? 0 : 291,
    fetchedCount: Number(raw.fetched_count),
    insertedCount: Number(raw.inserted_count),
    updatedCount: Number(raw.updated_count),
    skippedCount: Number(raw.skipped_count),
    createdBy: raw.created_by,
    createdAt: toIsoTimestamp(raw.created_at),
  };
}

function mapRawCsltCaseRow(raw: RawCsltCaseRecord): CsltCaseRow {
  const qt: CsltQt = Number(raw.qt) === 0 ? 0 : 291;
  return {
    id: Number(raw.id),
    csltEnv: raw.cslt_env === 'production' ? 'production' : 'demo',
    recordKey: raw.record_key,
    soBenhAn: raw.so_benh_an ?? null,
    qt,
    hoTen: raw.ho_ten,
    soGiayTo: raw.so_giay_to ?? '',
    khoaId:
      raw.khoa_id !== null && raw.khoa_id !== undefined ? Number(raw.khoa_id) : null,
    tenKhoa: raw.ten_khoa ?? '',
    ngayDenDate: raw.ngay_den_date ? raw.ngay_den_date.trim() : null,
    ngayDiDate: raw.ngay_di_date ? raw.ngay_di_date.trim() : null,
    caseFields: parseCsltCaseFieldsJson(raw.case_fields_json, qt),
    caseFieldsJson: raw.case_fields_json,
    dataSha256: raw.data_sha256.trim(),
    status: raw.status as CsltCaseStatus,
    previousStatus: raw.previous_status
      ? (raw.previous_status as CsltCaseStatus)
      : null,
    manualEdited: Boolean(raw.manual_edited),
    lastAction: raw.last_action ? (raw.last_action as CsltCaseLastAction) : null,
    lastExtendedTo: raw.last_extended_to ?? null,
    lastMessage: raw.last_message ?? null,
    csltId: raw.cslt_id ?? null,
    batchId:
      raw.batch_id !== null && raw.batch_id !== undefined ? Number(raw.batch_id) : null,
    batchLabel: raw.batch_label ?? null,
    firstSentAt: raw.first_sent_at ? toIsoTimestamp(raw.first_sent_at) : null,
    updatedBy: raw.updated_by,
    createdAt: toIsoTimestamp(raw.created_at),
    updatedAt: toIsoTimestamp(raw.updated_at),
  };
}

function mapRawCsltSubmissionRow(raw: RawCsltSubmissionRecord): CsltSubmissionRow {
  return {
    id: Number(raw.id),
    caseId: Number(raw.case_id),
    csltEnv: raw.cslt_env === 'production' ? 'production' : 'demo',
    action: raw.action as CsltCaseLastAction,
    operation: raw.operation as CsltSubmissionOperation,
    httpStatus:
      raw.http_status !== null && raw.http_status !== undefined
        ? Number(raw.http_status)
        : null,
    apiCode: raw.api_code ?? null,
    resultStatus: raw.result_status as CsltSubmissionResultStatus,
    csltId: raw.cslt_id ?? null,
    csltUsername: raw.cslt_username ?? null,
    actorUsername: raw.actor_username,
    extendedTo: raw.extended_to ?? null,
    responseMessage: raw.response_message ?? null,
    createdAt: toIsoTimestamp(raw.created_at),
  };
}

function bindCsltBaseFilterInputs(
  request: sql.Request,
  filter: CsltCaseCountFilter,
): sql.Request {
  const qt = filter.qt !== undefined ? filter.qt : null;
  const khoaId = filter.khoaId !== undefined ? filter.khoaId : null;
  const batchId = filter.batchId !== undefined ? filter.batchId : null;
  const fromDate = normalizeDateOnlyFilter(filter.fromDate);
  const toDate = normalizeDateOnlyFilter(filter.toDate);
  const qTrimmed = filter.q?.trim() ?? '';
  const qPattern =
    qTrimmed.length > 0 ? `%${escapeSqlLikePattern(qTrimmed)}%` : null;

  request.input('csltEnv', sql.VarChar(16), filter.csltEnv);
  request.input('qt', sql.Int, qt);
  request.input('khoaId', sql.Int, khoaId);
  request.input('batchId', sql.Int, batchId);
  request.input('fromDate', sql.Char(10), fromDate);
  request.input('toDate', sql.Char(10), toDate);
  request.input('qPattern', sql.NVarChar(260), qPattern);
  return request;
}

/**
 * Cài đặt `DbRepositories` trên Microsoft SQL Server (`MssqlRepositories`).
 * Tuân thủ nghiêm ngặt quy tắc an toàn CSDL (AGENTS.md §3 & ARCHITECTURE.md §5):
 * - 100% bảng có tiền tố `gksk_` (đủ 12 bảng `gksk_*`).
 * - 100% câu truy vấn SQL dùng tham số `@param` qua `request.input('param', sql.Type, value)`.
 * - Tuyệt đối không ghép chuỗi giá trị vào SQL.
 */
export class MssqlRepositories implements DbRepositories {
  public readonly kind = 'mssql' as const;
  public readonly batches: BatchesRepository;
  public readonly certificates: CertificatesRepository;
  public readonly submissions: SubmissionsRepository;
  public readonly users: UsersRepository;
  public readonly csltBatches: CsltBatchesRepository;
  public readonly csltCases: CsltCasesRepository;
  public readonly csltSubmissions: CsltSubmissionsRepository;
  public readonly roles: RolesRepository;

  private readonly pool: sql.ConnectionPool;

  constructor(pool: sql.ConnectionPool) {
    this.pool = pool;

    this.users = {
      findByUsername: async (username: string): Promise<UserRow | null> => {
        const cleanUsername = username.trim();
        if (!cleanUsername) {
          return null;
        }
        const result = await this.pool
          .request()
          .input('username', sql.NVarChar(64), cleanUsername)
          .query<RawUserRecord>(
            `
            SELECT id, username, password_hash, full_name, is_active, created_at, updated_at
            FROM dbo.gksk_users
            WHERE username = @username;
            `,
          );
        const row = result.recordset[0];
        return row ? mapRawUserRow(row) : null;
      },

      findById: async (id: number): Promise<UserRow | null> => {
        const result = await this.pool
          .request()
          .input('id', sql.Int, id)
          .query<RawUserRecord>(
            `
            SELECT id, username, password_hash, full_name, is_active, created_at, updated_at
            FROM dbo.gksk_users
            WHERE id = @id;
            `,
          );
        const row = result.recordset[0];
        return row ? mapRawUserRow(row) : null;
      },

      list: async (): Promise<SafeUserRow[]> => {
        const result = await this.pool.request().query<RawUserRecord>(
          `
          SELECT id, username, password_hash, full_name, is_active, created_at, updated_at
          FROM dbo.gksk_users
          ORDER BY id ASC;
          `,
        );
        return result.recordset.map((raw) => toSafeUserRow(mapRawUserRow(raw)));
      },

      upsertByUsername: async (
        input: UpsertUserInput,
      ): Promise<{ row: SafeUserRow; created: boolean }> => {
        const cleanUsername = input.username.trim();
        if (!cleanUsername) {
          throw new Error('Tên đăng nhập (username) không được để trống.');
        }

        const nowDate = new Date(toIsoTimestamp(input.now));
        const existing = await this.users.findByUsername(cleanUsername);

        if (existing) {
          const nextFullName =
            input.fullName !== undefined ? input.fullName.trim() : existing.fullName;
          const nextIsActive =
            input.isActive !== undefined ? input.isActive : existing.isActive;

          const result = await this.pool
            .request()
            .input('id', sql.Int, existing.id)
            .input('passwordHash', sql.NVarChar(255), input.passwordHash)
            .input('fullName', sql.NVarChar(128), nextFullName)
            .input('isActive', sql.Bit, nextIsActive)
            .input('updatedAt', sql.DateTime2, nowDate)
            .query<RawUserRecord>(
              `
              UPDATE dbo.gksk_users
              SET password_hash = @passwordHash,
                  full_name = @fullName,
                  is_active = @isActive,
                  updated_at = @updatedAt
              OUTPUT INSERTED.id, INSERTED.username, INSERTED.password_hash, INSERTED.full_name, INSERTED.is_active, INSERTED.created_at, INSERTED.updated_at
              WHERE id = @id;
              `,
            );

          const updatedRaw = result.recordset[0];
          if (!updatedRaw) {
            throw new Error('Không tìm thấy bản ghi sau khi cập nhật dbo.gksk_users.');
          }
          return {
            row: toSafeUserRow(mapRawUserRow(updatedRaw)),
            created: false,
          };
        }

        const insertResult = await this.pool
          .request()
          .input('username', sql.NVarChar(64), cleanUsername)
          .input('passwordHash', sql.NVarChar(255), input.passwordHash)
          .input('fullName', sql.NVarChar(128), (input.fullName ?? '').trim())
          .input('isActive', sql.Bit, input.isActive ?? true)
          .input('createdAt', sql.DateTime2, nowDate)
          .input('updatedAt', sql.DateTime2, nowDate)
          .query<RawUserRecord>(
            `
            INSERT INTO dbo.gksk_users (
              username,
              password_hash,
              full_name,
              is_active,
              created_at,
              updated_at
            )
            OUTPUT INSERTED.id, INSERTED.username, INSERTED.password_hash, INSERTED.full_name, INSERTED.is_active, INSERTED.created_at, INSERTED.updated_at
            VALUES (
              @username,
              @passwordHash,
              @fullName,
              @isActive,
              @createdAt,
              @updatedAt
            );
            `,
          );

        const createdRaw = insertResult.recordset[0];
        if (!createdRaw) {
          throw new Error('Không thể thêm mới bản ghi vào dbo.gksk_users.');
        }
        return {
          row: toSafeUserRow(mapRawUserRow(createdRaw)),
          created: true,
        };
      },

      updatePassword: async (
        id: number,
        passwordHash: string,
        now?: string | Date,
      ): Promise<SafeUserRow | null> => {
        const updatedAt = new Date(toIsoTimestamp(now));
        const result = await this.pool
          .request()
          .input('id', sql.Int, id)
          .input('passwordHash', sql.NVarChar(255), passwordHash)
          .input('updatedAt', sql.DateTime2, updatedAt)
          .query<RawUserRecord>(
            `
            UPDATE dbo.gksk_users
            SET password_hash = @passwordHash,
                updated_at = @updatedAt
            OUTPUT INSERTED.id, INSERTED.username, INSERTED.password_hash, INSERTED.full_name, INSERTED.is_active, INSERTED.created_at, INSERTED.updated_at
            WHERE id = @id;
            `,
          );
        const row = result.recordset[0];
        return row ? toSafeUserRow(mapRawUserRow(row)) : null;
      },

      updateActiveStatus: async (
        id: number,
        isActive: boolean,
        now?: string | Date,
      ): Promise<SafeUserRow | null> => {
        const updatedAt = new Date(toIsoTimestamp(now));
        const result = await this.pool
          .request()
          .input('id', sql.Int, id)
          .input('isActive', sql.Bit, isActive)
          .input('updatedAt', sql.DateTime2, updatedAt)
          .query<RawUserRecord>(
            `
            UPDATE dbo.gksk_users
            SET is_active = @isActive,
                updated_at = @updatedAt
            OUTPUT INSERTED.id, INSERTED.username, INSERTED.password_hash, INSERTED.full_name, INSERTED.is_active, INSERTED.created_at, INSERTED.updated_at
            WHERE id = @id;
            `,
          );
        const row = result.recordset[0];
        return row ? toSafeUserRow(mapRawUserRow(row)) : null;
      },

      deleteById: async (id: number): Promise<boolean> => {
        const result = await this.pool
          .request()
          .input('id', sql.Int, id)
          .query(
            `
            DELETE FROM dbo.gksk_users
            WHERE id = @id;
            `,
          );
        const affected = result.rowsAffected[0] ?? 0;
        return affected > 0;
      },
    };

    this.batches = {
      create: async (input: CreateImportBatchInput): Promise<ImportBatchRow> => {
        const createdAt = new Date(toIsoTimestamp(input.createdAt));
        const result = await this.pool
          .request()
          .input('filename', sql.NVarChar(255), truncateDbStr(input.filename.trim(), 255)!)
          .input('rowCount', sql.Int, input.rowCount)
          .input('createdAt', sql.DateTime2, createdAt)
          .query<RawBatchRecord>(
            `
            INSERT INTO dbo.gksk_import_batches (filename, row_count, created_at)
            OUTPUT INSERTED.id, INSERTED.filename, INSERTED.row_count, INSERTED.created_at
            VALUES (@filename, @rowCount, @createdAt);
            `,
          );

        const row = result.recordset[0];
        if (!row) {
          throw new Error('Không thể tạo bản ghi trong dbo.gksk_import_batches.');
        }
        return mapRawBatchRow(row);
      },

      findById: async (id: number): Promise<ImportBatchRow | null> => {
        const result = await this.pool
          .request()
          .input('id', sql.Int, id)
          .query<RawBatchRecord>(
            `
            SELECT id, filename, row_count, created_at
            FROM dbo.gksk_import_batches
            WHERE id = @id;
            `,
          );

        const row = result.recordset[0];
        return row ? mapRawBatchRow(row) : null;
      },

      list: async (): Promise<ImportBatchRow[]> => {
        const result = await this.pool.request().query<RawBatchRecord>(
          `
          SELECT id, filename, row_count, created_at
          FROM dbo.gksk_import_batches
          ORDER BY id DESC;
          `,
        );

        return result.recordset.map(mapRawBatchRow);
      },
    };

    this.certificates = {
      upsertBySo: async (
        input: UpsertCertificateInput,
      ): Promise<UpsertCertificateResult> => {
        const cleanSo = input.so.trim();
        if (cleanSo.length === 0) {
          throw new Error('Mã số giấy (so) không được để trống khi lưu vào CSDL.');
        }

        const nowDate = new Date(toIsoTimestamp(input.now));
        const cleanFields = cloneGkskRecord(input.fields);
        const fieldsJson = JSON.stringify(cleanFields);

        const existing = await this.certificates.findBySo(cleanSo);
        if (existing) {
          const nextBatchId =
            input.batchId !== undefined ? input.batchId : existing.batchId;
          const nextExcelRow =
            input.excelRowNumber !== undefined
              ? input.excelRowNumber
              : existing.excelRowNumber;
          const nextServerCertId =
            input.serverCertificateId !== undefined
              ? input.serverCertificateId
              : existing.serverCertificateId;

          await this.pool
            .request()
            .input('id', sql.Int, existing.id)
            .input('fieldsJson', sql.NVarChar(sql.MAX), fieldsJson)
            .input('dataSha256', sql.Char(64), input.dataSha256)
            .input('status', sql.VarChar(20), input.status)
            .input('batchId', sql.Int, nextBatchId)
            .input('excelRowNumber', sql.Int, nextExcelRow)
            .input('serverCertificateId', sql.NVarChar(64), nextServerCertId)
            .input('updatedAt', sql.DateTime2, nowDate)
            .query(
              `
              UPDATE dbo.gksk_certificates
              SET fields_json = @fieldsJson,
                  data_sha256 = @dataSha256,
                  status = @status,
                  batch_id = @batchId,
                  excel_row_number = @excelRowNumber,
                  server_certificate_id = @serverCertificateId,
                  updated_at = @updatedAt
              WHERE id = @id;
              `,
            );

          const updatedRow = await this.certificates.findById(existing.id);
          if (!updatedRow) {
            throw new Error('Không tìm thấy bản ghi sau khi cập nhật dbo.gksk_certificates.');
          }
          return {
            row: updatedRow,
            created: false,
          };
        }

        const insertResult = await this.pool
          .request()
          .input('so', sql.NVarChar(64), cleanSo)
          .input('fieldsJson', sql.NVarChar(sql.MAX), fieldsJson)
          .input('dataSha256', sql.Char(64), input.dataSha256)
          .input('status', sql.VarChar(20), input.status)
          .input('batchId', sql.Int, input.batchId ?? null)
          .input('excelRowNumber', sql.Int, input.excelRowNumber ?? null)
          .input('serverCertificateId', sql.NVarChar(64), input.serverCertificateId ?? null)
          .input('createdAt', sql.DateTime2, nowDate)
          .input('updatedAt', sql.DateTime2, nowDate)
          .query<{ id: number }>(
            `
            INSERT INTO dbo.gksk_certificates (
              so,
              fields_json,
              data_sha256,
              status,
              batch_id,
              excel_row_number,
              server_certificate_id,
              created_at,
              updated_at
            )
            OUTPUT INSERTED.id
            VALUES (
              @so,
              @fieldsJson,
              @dataSha256,
              @status,
              @batchId,
              @excelRowNumber,
              @serverCertificateId,
              @createdAt,
              @updatedAt
            );
            `,
          );

        const insertedId = insertResult.recordset[0]?.id;
        if (insertedId === undefined) {
          throw new Error('Không thể thêm mới bản ghi vào dbo.gksk_certificates.');
        }

        const createdRow = await this.certificates.findById(Number(insertedId));
        if (!createdRow) {
          throw new Error('Không tìm thấy bản ghi vừa thêm trong dbo.gksk_certificates.');
        }

        return {
          row: createdRow,
          created: true,
        };
      },

      upsertManyBySo: async (inputs: readonly UpsertCertificateInput[]) => {
        let inserted = 0;
        let updated = 0;
        const rows: CertificateRow[] = [];

        for (const item of inputs) {
          const res = await this.certificates.upsertBySo(item);
          if (res.created) {
            inserted += 1;
          } else {
            updated += 1;
          }
          rows.push(res.row);
        }

        return { inserted, updated, rows };
      },

      findById: async (id: number): Promise<CertificateRow | null> => {
        const result = await this.pool
          .request()
          .input('id', sql.Int, id)
          .query<RawCertificateRecord>(
            `
            SELECT
              c.id,
              c.so,
              c.fields_json,
              c.data_sha256,
              c.status,
              c.batch_id,
              b.filename AS batch_filename,
              c.excel_row_number,
              c.server_certificate_id,
              c.created_at,
              c.updated_at
            FROM dbo.gksk_certificates c
            LEFT JOIN dbo.gksk_import_batches b ON b.id = c.batch_id
            WHERE c.id = @id;
            `,
          );

        const row = result.recordset[0];
        return row ? mapRawCertificateRow(row) : null;
      },

      findByIds: async (ids: readonly number[]): Promise<CertificateRow[]> => {
        if (ids.length === 0) {
          return [];
        }
        const idsJson = JSON.stringify(ids);
        const result = await this.pool
          .request()
          .input('idsJson', sql.NVarChar(sql.MAX), idsJson)
          .query<RawCertificateRecord>(
            `
            SELECT
              c.id,
              c.so,
              c.fields_json,
              c.data_sha256,
              c.status,
              c.batch_id,
              b.filename AS batch_filename,
              c.excel_row_number,
              c.server_certificate_id,
              c.created_at,
              c.updated_at
            FROM dbo.gksk_certificates c
            LEFT JOIN dbo.gksk_import_batches b ON b.id = c.batch_id
            WHERE c.id IN (
              SELECT CAST([value] AS INT) FROM OPENJSON(@idsJson)
            )
            ORDER BY c.id ASC;
            `,
          );

        return result.recordset.map(mapRawCertificateRow);
      },

      findBySo: async (so: string): Promise<CertificateRow | null> => {
        const result = await this.pool
          .request()
          .input('so', sql.NVarChar(64), so.trim())
          .query<RawCertificateRecord>(
            `
            SELECT
              c.id,
              c.so,
              c.fields_json,
              c.data_sha256,
              c.status,
              c.batch_id,
              b.filename AS batch_filename,
              c.excel_row_number,
              c.server_certificate_id,
              c.created_at,
              c.updated_at
            FROM dbo.gksk_certificates c
            LEFT JOIN dbo.gksk_import_batches b ON b.id = c.batch_id
            WHERE c.so = @so;
            `,
          );

        const row = result.recordset[0];
        return row ? mapRawCertificateRow(row) : null;
      },

      findBySoList: async (soList: readonly string[]): Promise<CertificateRow[]> => {
        const uniqueSos = Array.from(
          new Set(soList.map((s) => s.trim()).filter((s) => s.length > 0)),
        );
        if (uniqueSos.length === 0) {
          return [];
        }

        const soListJson = JSON.stringify(uniqueSos);
        const result = await this.pool
          .request()
          .input('soListJson', sql.NVarChar(sql.MAX), soListJson)
          .query<RawCertificateRecord>(
            `
            SELECT
              c.id,
              c.so,
              c.fields_json,
              c.data_sha256,
              c.status,
              c.batch_id,
              b.filename AS batch_filename,
              c.excel_row_number,
              c.server_certificate_id,
              c.created_at,
              c.updated_at
            FROM dbo.gksk_certificates c
            LEFT JOIN dbo.gksk_import_batches b ON b.id = c.batch_id
            WHERE c.so IN (
              SELECT [value] FROM OPENJSON(@soListJson)
            )
            ORDER BY c.id ASC;
            `,
          );

        return result.recordset.map(mapRawCertificateRow);
      },

      countByStatus: async (
        filter?: CertificateCountFilter,
      ): Promise<ReconcileCounts> => {
        const request = bindBaseFilterInputs(this.pool.request(), filter);
        const result = await request.query<{
          status: string;
          cnt: number;
        }>(
          `
          SELECT c.status, COUNT(1) AS cnt
          FROM dbo.gksk_certificates c
          WHERE (@batchId IS NULL OR c.batch_id = @batchId)
            AND (@fromDate IS NULL OR c.created_at >= @fromDate)
            AND (@toDate IS NULL OR c.created_at <= @toDate)
            AND (
              @qPattern IS NULL
              OR c.so LIKE @qPattern ESCAPE N'\\'
              OR JSON_VALUE(c.fields_json, N'$.HOTEN') LIKE @qPattern ESCAPE N'\\'
              OR JSON_VALUE(c.fields_json, N'$.SOCMND_PASSPORT') LIKE @qPattern ESCAPE N'\\'
            )
          GROUP BY c.status;
          `,
        );

        const counts = createEmptyReconcileCounts();
        for (const row of result.recordset) {
          const st = row.status as CertificateStatus;
          const cnt = Number(row.cnt);
          if (st in counts) {
            counts[st] += cnt;
            counts.all += cnt;
          }
        }
        counts.unsent = counts.ready;
        counts.attention = counts.invalid + counts.rejected + counts.error;
        return counts;
      },

      list: async (query?: CertificateListQuery): Promise<CertificateListResult> => {
        const page = Math.max(1, Math.floor(query?.page ?? 1));
        const pageSize = Math.min(1000, Math.max(1, Math.floor(query?.pageSize ?? 50)));
        const offset = (page - 1) * pageSize;
        const tab = query?.tab ?? 'all';
        const statusFilter = query?.status ?? null;

        const counts = await this.certificates.countByStatus(query);

        const countRequest = bindBaseFilterInputs(this.pool.request(), query)
          .input('tab', sql.VarChar(20), tab)
          .input('statusFilter', sql.VarChar(20), statusFilter);

        const totalResult = await countRequest.query<{ total: number }>(
          `
          SELECT COUNT(1) AS total
          FROM dbo.gksk_certificates c
          WHERE (@batchId IS NULL OR c.batch_id = @batchId)
            AND (@fromDate IS NULL OR c.created_at >= @fromDate)
            AND (@toDate IS NULL OR c.created_at <= @toDate)
            AND (
              @qPattern IS NULL
              OR c.so LIKE @qPattern ESCAPE N'\\'
              OR JSON_VALUE(c.fields_json, N'$.HOTEN') LIKE @qPattern ESCAPE N'\\'
              OR JSON_VALUE(c.fields_json, N'$.SOCMND_PASSPORT') LIKE @qPattern ESCAPE N'\\'
            )
            AND (
              @tab = 'all'
              OR (@tab = 'unsent' AND c.status = 'ready')
              OR (@tab = 'accepted' AND c.status = 'accepted')
              OR (@tab = 'attention' AND c.status IN ('invalid', 'rejected', 'error'))
            )
            AND (@statusFilter IS NULL OR c.status = @statusFilter);
          `,
        );

        const total = Number(totalResult.recordset[0]?.total ?? 0);

        const listRequest = bindBaseFilterInputs(this.pool.request(), query)
          .input('tab', sql.VarChar(20), tab)
          .input('statusFilter', sql.VarChar(20), statusFilter)
          .input('offset', sql.Int, offset)
          .input('pageSize', sql.Int, pageSize);

        const itemsResult = await listRequest.query<RawCertificateRecord>(
          `
          SELECT
            c.id,
            c.so,
            c.fields_json,
            c.data_sha256,
            c.status,
            c.batch_id,
            b.filename AS batch_filename,
            c.excel_row_number,
            c.server_certificate_id,
            c.created_at,
            c.updated_at
          FROM dbo.gksk_certificates c
          LEFT JOIN dbo.gksk_import_batches b ON b.id = c.batch_id
          WHERE (@batchId IS NULL OR c.batch_id = @batchId)
            AND (@fromDate IS NULL OR c.created_at >= @fromDate)
            AND (@toDate IS NULL OR c.created_at <= @toDate)
            AND (
              @qPattern IS NULL
              OR c.so LIKE @qPattern ESCAPE N'\\'
              OR JSON_VALUE(c.fields_json, N'$.HOTEN') LIKE @qPattern ESCAPE N'\\'
              OR JSON_VALUE(c.fields_json, N'$.SOCMND_PASSPORT') LIKE @qPattern ESCAPE N'\\'
            )
            AND (
              @tab = 'all'
              OR (@tab = 'unsent' AND c.status = 'ready')
              OR (@tab = 'accepted' AND c.status = 'accepted')
              OR (@tab = 'attention' AND c.status IN ('invalid', 'rejected', 'error'))
            )
            AND (@statusFilter IS NULL OR c.status = @statusFilter)
          ORDER BY c.id DESC
          OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY;
          `,
        );

        return {
          items: itemsResult.recordset.map(mapRawCertificateRow),
          total,
          page,
          pageSize,
          counts,
        };
      },

      updateStatus: async (
        id: number,
        input: UpdateCertificateStatusInput,
      ): Promise<CertificateRow | null> => {
        const existing = await this.certificates.findById(id);
        if (!existing) {
          return null;
        }

        const nextServerCertId =
          input.serverCertificateId !== undefined
            ? input.serverCertificateId
            : existing.serverCertificateId;
        const updatedAt = new Date(toIsoTimestamp(input.now));

        await this.pool
          .request()
          .input('id', sql.Int, id)
          .input('status', sql.VarChar(20), input.status)
          .input('serverCertificateId', sql.NVarChar(64), nextServerCertId)
          .input('updatedAt', sql.DateTime2, updatedAt)
          .query(
            `
            UPDATE dbo.gksk_certificates
            SET status = @status,
                server_certificate_id = @serverCertificateId,
                updated_at = @updatedAt
            WHERE id = @id;
            `,
          );

        return this.certificates.findById(id);
      },

      deleteById: async (id: number): Promise<boolean> => {
        const result = await this.pool
          .request()
          .input('id', sql.Int, id)
          .query(
            `
            DELETE FROM dbo.gksk_certificates
            WHERE id = @id;
            `,
          );

        const affected = result.rowsAffected[0] ?? 0;
        return affected > 0;
      },

      recoverOnStartup: async (now?: string | Date): Promise<number> => {
        const updatedAt = new Date(toIsoTimestamp(now));
        const result = await this.pool
          .request()
          .input('fromStatus', sql.VarChar(20), 'sending')
          .input('toStatus', sql.VarChar(20), 'error')
          .input('updatedAt', sql.DateTime2, updatedAt)
          .query(
            `
            UPDATE dbo.gksk_certificates
            SET status = @toStatus,
                updated_at = @updatedAt
            WHERE status = @fromStatus;
            `,
          );

        return result.rowsAffected[0] ?? 0;
      },
    };

    this.submissions = {
      create: async (input: CreateSubmissionInput): Promise<SubmissionRow> => {
        const errorsJson =
          input.errors !== undefined && input.errors !== null
            ? JSON.stringify(input.errors)
            : null;
        const warningsJson =
          input.warnings !== undefined && input.warnings !== null
            ? JSON.stringify(input.warnings)
            : null;
        const createdAt = new Date(toIsoTimestamp(input.createdAt));
        const finishedAt = input.finishedAt
          ? new Date(toIsoTimestamp(input.finishedAt))
          : null;

        const result = await this.pool
          .request()
          .input('certificateId', sql.Int, input.certificateId)
          .input('msgId', sql.VarChar(64), input.msgId.trim())
          .input('sendDatetime', sql.BigInt, input.sendDatetime)
          .input('dataSha256', sql.Char(64), input.dataSha256)
          .input('attempts', sql.Int, input.attempts ?? 0)
          .input('httpStatus', sql.Int, input.httpStatus ?? null)
          .input('resCode', sql.VarChar(64), truncateDbStr(input.resCode ?? null, 64))
          .input('resultStatus', sql.VarChar(20), input.resultStatus ?? null)
          .input('serverSubmissionId', sql.NVarChar(64), truncateDbStr(input.serverSubmissionId ?? null, 64))
          .input('errorsJson', sql.NVarChar(sql.MAX), errorsJson)
          .input('warningsJson', sql.NVarChar(sql.MAX), warningsJson)
          .input('lastError', sql.NVarChar(500), truncateDbStr(input.lastError ?? null, 500))
          .input('createdAt', sql.DateTime2, createdAt)
          .input('finishedAt', sql.DateTime2, finishedAt)
          .query<RawSubmissionRecord>(
            `
            INSERT INTO dbo.gksk_submissions (
              certificate_id,
              msg_id,
              send_datetime,
              data_sha256,
              attempts,
              http_status,
              res_code,
              result_status,
              server_submission_id,
              errors_json,
              warnings_json,
              last_error,
              created_at,
              finished_at
            )
            OUTPUT INSERTED.*
            VALUES (
              @certificateId,
              @msgId,
              @sendDatetime,
              @dataSha256,
              @attempts,
              @httpStatus,
              @resCode,
              @resultStatus,
              @serverSubmissionId,
              @errorsJson,
              @warningsJson,
              @lastError,
              @createdAt,
              @finishedAt
            );
            `,
          );

        const row = result.recordset[0];
        if (!row) {
          throw new Error('Không thể tạo bản ghi trong dbo.gksk_submissions.');
        }
        return mapRawSubmissionRow(row);
      },

      update: async (
        id: number,
        input: UpdateSubmissionInput,
      ): Promise<SubmissionRow | null> => {
        const existing = await this.submissions.findById(id);
        if (!existing) {
          return null;
        }

        const nextMsgId =
          input.msgId !== undefined ? input.msgId.trim() : existing.msgId;
        const nextSendDatetime = input.sendDatetime ?? existing.sendDatetime;
        const nextAttempts = input.attempts ?? existing.attempts;
        const nextHttpStatus =
          input.httpStatus !== undefined ? input.httpStatus : existing.httpStatus;
        const nextResCode =
          input.resCode !== undefined ? input.resCode : existing.resCode;
        const nextResultStatus =
          input.resultStatus !== undefined ? input.resultStatus : existing.resultStatus;
        const nextServerSubmissionId =
          input.serverSubmissionId !== undefined
            ? input.serverSubmissionId
            : existing.serverSubmissionId;
        const nextErrorsJson =
          input.errors !== undefined
            ? input.errors !== null
              ? JSON.stringify(input.errors)
              : null
            : existing.errorsJson;
        const nextWarningsJson =
          input.warnings !== undefined
            ? input.warnings !== null
              ? JSON.stringify(input.warnings)
              : null
            : existing.warningsJson;
        const nextLastError =
          input.lastError !== undefined ? input.lastError : existing.lastError;
        const nextFinishedAt =
          input.finishedAt !== undefined
            ? input.finishedAt
              ? new Date(toIsoTimestamp(input.finishedAt))
              : null
            : existing.finishedAt
              ? new Date(existing.finishedAt)
              : null;

        const result = await this.pool
          .request()
          .input('id', sql.Int, id)
          .input('msgId', sql.VarChar(64), nextMsgId)
          .input('sendDatetime', sql.BigInt, nextSendDatetime)
          .input('attempts', sql.Int, nextAttempts)
          .input('httpStatus', sql.Int, nextHttpStatus)
          .input('resCode', sql.VarChar(64), truncateDbStr(nextResCode, 64))
          .input('resultStatus', sql.VarChar(20), nextResultStatus)
          .input('serverSubmissionId', sql.NVarChar(64), truncateDbStr(nextServerSubmissionId, 64))
          .input('errorsJson', sql.NVarChar(sql.MAX), nextErrorsJson)
          .input('warningsJson', sql.NVarChar(sql.MAX), nextWarningsJson)
          .input('lastError', sql.NVarChar(500), truncateDbStr(nextLastError, 500))
          .input('finishedAt', sql.DateTime2, nextFinishedAt)
          .query<RawSubmissionRecord>(
            `
            UPDATE dbo.gksk_submissions
            SET msg_id = @msgId,
                send_datetime = @sendDatetime,
                attempts = @attempts,
                http_status = @httpStatus,
                res_code = @resCode,
                result_status = @resultStatus,
                server_submission_id = @serverSubmissionId,
                errors_json = @errorsJson,
                warnings_json = @warningsJson,
                last_error = @lastError,
                finished_at = @finishedAt
            OUTPUT INSERTED.*
            WHERE id = @id;
            `,
          );

        const row = result.recordset[0];
        return row ? mapRawSubmissionRow(row) : null;
      },

      findById: async (id: number): Promise<SubmissionRow | null> => {
        const result = await this.pool
          .request()
          .input('id', sql.Int, id)
          .query<RawSubmissionRecord>(
            `
            SELECT *
            FROM dbo.gksk_submissions
            WHERE id = @id;
            `,
          );

        const row = result.recordset[0];
        return row ? mapRawSubmissionRow(row) : null;
      },

      findByMsgId: async (msgId: string): Promise<SubmissionRow | null> => {
        const result = await this.pool
          .request()
          .input('msgId', sql.VarChar(64), msgId.trim())
          .query<RawSubmissionRecord>(
            `
            SELECT *
            FROM dbo.gksk_submissions
            WHERE msg_id = @msgId;
            `,
          );

        const row = result.recordset[0];
        return row ? mapRawSubmissionRow(row) : null;
      },

      listByCertificateId: async (certificateId: number): Promise<SubmissionRow[]> => {
        const result = await this.pool
          .request()
          .input('certificateId', sql.Int, certificateId)
          .query<RawSubmissionRecord>(
            `
            SELECT *
            FROM dbo.gksk_submissions
            WHERE certificate_id = @certificateId
            ORDER BY id DESC;
            `,
          );

        return result.recordset.map(mapRawSubmissionRow);
      },

      findLatestByCertificateId: async (
        certificateId: number,
      ): Promise<SubmissionRow | null> => {
        const result = await this.pool
          .request()
          .input('certificateId', sql.Int, certificateId)
          .query<RawSubmissionRecord>(
            `
            SELECT TOP (1) *
            FROM dbo.gksk_submissions
            WHERE certificate_id = @certificateId
            ORDER BY id DESC;
            `,
          );

        const row = result.recordset[0];
        return row ? mapRawSubmissionRow(row) : null;
      },

      findLatestByCertificateIds: async (
        certificateIds: readonly number[],
      ): Promise<Map<number, SubmissionRow>> => {
        const latestMap = new Map<number, SubmissionRow>();
        if (certificateIds.length === 0) {
          return latestMap;
        }

        const idsJson = JSON.stringify(certificateIds);
        const result = await this.pool
          .request()
          .input('idsJson', sql.NVarChar(sql.MAX), idsJson)
          .query<RawSubmissionRecord>(
            `
            SELECT s.*
            FROM dbo.gksk_submissions s
            WHERE s.certificate_id IN (
              SELECT CAST([value] AS INT) FROM OPENJSON(@idsJson)
            )
            ORDER BY s.id DESC;
            `,
          );

        for (const raw of result.recordset) {
          const row = mapRawSubmissionRow(raw);
          if (!latestMap.has(row.certificateId)) {
            latestMap.set(row.certificateId, row);
          }
        }
        return latestMap;
      },

      findPendingByCertificateAndSha: async (
        certificateId: number,
        dataSha256: string,
      ): Promise<SubmissionRow | null> => {
        const result = await this.pool
          .request()
          .input('certificateId', sql.Int, certificateId)
          .input('dataSha256', sql.Char(64), dataSha256)
          .query<RawSubmissionRecord>(
            `
            SELECT TOP (1) *
            FROM dbo.gksk_submissions
            WHERE certificate_id = @certificateId
              AND data_sha256 = @dataSha256
              AND result_status IS NULL
            ORDER BY id DESC;
            `,
          );

        const row = result.recordset[0];
        return row ? mapRawSubmissionRow(row) : null;
      },
    };

    this.csltBatches = {
      create: async (input: CreateCsltBatchInput): Promise<CsltBatchRow> => {
        const createdAt = new Date(toIsoTimestamp(input.createdAt));
        const result = await this.pool
          .request()
          .input('csltEnv', sql.VarChar(16), input.csltEnv)
          .input('sourceType', sql.VarChar(24), input.sourceType)
          .input('sourceLabel', sql.NVarChar(255), truncateDbStr(input.sourceLabel.trim(), 255)!)
          .input('qt', sql.Int, input.qt)
          .input('fetchedCount', sql.Int, input.fetchedCount ?? 0)
          .input('insertedCount', sql.Int, input.insertedCount ?? 0)
          .input('updatedCount', sql.Int, input.updatedCount ?? 0)
          .input('skippedCount', sql.Int, input.skippedCount ?? 0)
          .input('createdBy', sql.NVarChar(64), input.createdBy.trim())
          .input('createdAt', sql.DateTime2, createdAt)
          .query<RawCsltBatchRecord>(
            `
            INSERT INTO dbo.gksk_cslt_batches (
              cslt_env,
              source_type,
              source_label,
              qt,
              fetched_count,
              inserted_count,
              updated_count,
              skipped_count,
              created_by,
              created_at
            )
            OUTPUT INSERTED.*
            VALUES (
              @csltEnv,
              @sourceType,
              @sourceLabel,
              @qt,
              @fetchedCount,
              @insertedCount,
              @updatedCount,
              @skippedCount,
              @createdBy,
              @createdAt
            );
            `,
          );

        const row = result.recordset[0];
        if (!row) {
          throw new Error('Không thể tạo bản ghi trong dbo.gksk_cslt_batches.');
        }
        return mapRawCsltBatchRow(row);
      },

      findById: async (id: number): Promise<CsltBatchRow | null> => {
        const result = await this.pool
          .request()
          .input('id', sql.Int, id)
          .query<RawCsltBatchRecord>(
            `
            SELECT
              id,
              cslt_env,
              source_type,
              source_label,
              qt,
              fetched_count,
              inserted_count,
              updated_count,
              skipped_count,
              created_by,
              created_at
            FROM dbo.gksk_cslt_batches
            WHERE id = @id;
            `,
          );

        const row = result.recordset[0];
        return row ? mapRawCsltBatchRow(row) : null;
      },

      list: async (filter?: CsltBatchListFilter): Promise<CsltBatchRow[]> => {
        const result = await this.pool
          .request()
          .input('csltEnv', sql.VarChar(16), filter?.csltEnv ?? null)
          .input('qt', sql.Int, filter?.qt ?? null)
          .query<RawCsltBatchRecord>(
            `
            SELECT
              id,
              cslt_env,
              source_type,
              source_label,
              qt,
              fetched_count,
              inserted_count,
              updated_count,
              skipped_count,
              created_by,
              created_at
            FROM dbo.gksk_cslt_batches
            WHERE (@csltEnv IS NULL OR cslt_env = @csltEnv)
              AND (@qt IS NULL OR qt = @qt)
            ORDER BY id DESC;
            `,
          );

        return result.recordset.map(mapRawCsltBatchRow);
      },
    };

    this.csltCases = {
      upsertByEnvAndKey: async (
        input: UpsertCsltCaseInput,
      ): Promise<UpsertCsltCaseResult> => {
        const cleanKey = input.recordKey.trim();
        if (cleanKey.length === 0) {
          throw new Error('Khóa định danh HSBA (recordKey) không được để trống khi lưu CSLT.');
        }

        const nowDate = new Date(toIsoTimestamp(input.now));
        const cleanFields = cloneCsltCaseFields(input.caseFields);
        const caseFieldsJson = JSON.stringify(cleanFields);

        const existing = await this.csltCases.findByEnvAndRecordKey(
          input.csltEnv,
          cleanKey,
        );
        if (existing) {
          const nextSoBenhAn =
            input.soBenhAn !== undefined
              ? (input.soBenhAn?.trim() || null)
              : existing.soBenhAn;
          const nextSoGiayTo =
            input.soGiayTo !== undefined ? input.soGiayTo.trim() : existing.soGiayTo;
          const nextKhoaId =
            input.khoaId !== undefined ? input.khoaId : existing.khoaId;
          const nextTenKhoa =
            input.tenKhoa !== undefined ? input.tenKhoa.trim() : existing.tenKhoa;
          const nextNgayDenDate =
            input.ngayDenDate !== undefined
              ? normalizeDateOnlyFilter(input.ngayDenDate)
              : existing.ngayDenDate;
          const nextNgayDiDate =
            input.ngayDiDate !== undefined
              ? normalizeDateOnlyFilter(input.ngayDiDate)
              : existing.ngayDiDate;
          const nextPreviousStatus =
            input.previousStatus !== undefined
              ? input.previousStatus
              : existing.previousStatus;
          const nextManualEdited =
            input.manualEdited !== undefined ? input.manualEdited : existing.manualEdited;
          const nextLastAction =
            input.lastAction !== undefined ? input.lastAction : existing.lastAction;
          const nextLastExtendedTo =
            input.lastExtendedTo !== undefined
              ? input.lastExtendedTo
              : existing.lastExtendedTo;
          const nextLastMessage =
            input.lastMessage !== undefined ? input.lastMessage : existing.lastMessage;
          const nextCsltId =
            input.csltId !== undefined ? input.csltId : existing.csltId;
          const nextBatchId =
            input.batchId !== undefined ? input.batchId : existing.batchId;
          const nextFirstSentAt =
            input.firstSentAt !== undefined
              ? input.firstSentAt
                ? new Date(toIsoTimestamp(input.firstSentAt))
                : null
              : existing.firstSentAt
                ? new Date(existing.firstSentAt)
                : null;

          await this.pool
            .request()
            .input('id', sql.Int, existing.id)
            .input('soBenhAn', sql.NVarChar(64), truncateDbStr(nextSoBenhAn, 64))
            .input('qt', sql.Int, input.qt)
            .input('hoTen', sql.NVarChar(255), truncateDbStr(input.hoTen.trim(), 255)!)
            .input('soGiayTo', sql.NVarChar(32), truncateDbStr(nextSoGiayTo, 32)!)
            .input('khoaId', sql.Int, nextKhoaId)
            .input('tenKhoa', sql.NVarChar(255), truncateDbStr(nextTenKhoa, 255)!)
            .input('ngayDenDate', sql.Char(10), nextNgayDenDate)
            .input('ngayDiDate', sql.Char(10), nextNgayDiDate)
            .input('caseFieldsJson', sql.NVarChar(sql.MAX), caseFieldsJson)
            .input('dataSha256', sql.Char(64), input.dataSha256)
            .input('status', sql.VarChar(20), input.status)
            .input('previousStatus', sql.VarChar(20), nextPreviousStatus)
            .input('manualEdited', sql.Bit, nextManualEdited)
            .input('lastAction', sql.VarChar(24), nextLastAction)
            .input('lastExtendedTo', sql.VarChar(32), truncateDbStr(nextLastExtendedTo, 32))
            .input('lastMessage', sql.NVarChar(500), truncateDbStr(nextLastMessage, 500))
            .input('csltId', sql.NVarChar(40), truncateDbStr(nextCsltId, 40))
            .input('batchId', sql.Int, nextBatchId)
            .input('firstSentAt', sql.DateTime2, nextFirstSentAt)
            .input('updatedBy', sql.NVarChar(64), input.updatedBy.trim())
            .input('updatedAt', sql.DateTime2, nowDate)
            .query(
              `
              UPDATE dbo.gksk_cslt_cases
              SET so_benh_an = @soBenhAn,
                  qt = @qt,
                  ho_ten = @hoTen,
                  so_giay_to = @soGiayTo,
                  khoa_id = @khoaId,
                  ten_khoa = @tenKhoa,
                  ngay_den_date = @ngayDenDate,
                  ngay_di_date = @ngayDiDate,
                  case_fields_json = @caseFieldsJson,
                  data_sha256 = @dataSha256,
                  status = @status,
                  previous_status = @previousStatus,
                  manual_edited = @manualEdited,
                  last_action = @lastAction,
                  last_extended_to = @lastExtendedTo,
                  last_message = @lastMessage,
                  cslt_id = @csltId,
                  batch_id = @batchId,
                  first_sent_at = @firstSentAt,
                  updated_by = @updatedBy,
                  updated_at = @updatedAt
              WHERE id = @id;
              `,
            );

          const updatedRow = await this.csltCases.findById(existing.id);
          if (!updatedRow) {
            throw new Error('Không tìm thấy bản ghi sau khi cập nhật dbo.gksk_cslt_cases.');
          }
          return {
            row: updatedRow,
            created: false,
          };
        }

        const firstSentAtDate = input.firstSentAt
          ? new Date(toIsoTimestamp(input.firstSentAt))
          : null;

        const insertResult = await this.pool
          .request()
          .input('csltEnv', sql.VarChar(16), input.csltEnv)
          .input('recordKey', sql.NVarChar(80), truncateDbStr(cleanKey, 80)!)
          .input('soBenhAn', sql.NVarChar(64), truncateDbStr(input.soBenhAn?.trim() || null, 64))
          .input('qt', sql.Int, input.qt)
          .input('hoTen', sql.NVarChar(255), truncateDbStr(input.hoTen.trim(), 255)!)
          .input('soGiayTo', sql.NVarChar(32), truncateDbStr((input.soGiayTo ?? '').trim(), 32)!)
          .input('khoaId', sql.Int, input.khoaId ?? null)
          .input('tenKhoa', sql.NVarChar(255), truncateDbStr((input.tenKhoa ?? '').trim(), 255)!)
          .input('ngayDenDate', sql.Char(10), normalizeDateOnlyFilter(input.ngayDenDate))
          .input('ngayDiDate', sql.Char(10), normalizeDateOnlyFilter(input.ngayDiDate))
          .input('caseFieldsJson', sql.NVarChar(sql.MAX), caseFieldsJson)
          .input('dataSha256', sql.Char(64), input.dataSha256)
          .input('status', sql.VarChar(20), input.status)
          .input('previousStatus', sql.VarChar(20), input.previousStatus ?? null)
          .input('manualEdited', sql.Bit, input.manualEdited ?? false)
          .input('lastAction', sql.VarChar(24), input.lastAction ?? null)
          .input('lastExtendedTo', sql.VarChar(32), truncateDbStr(input.lastExtendedTo ?? null, 32))
          .input('lastMessage', sql.NVarChar(500), truncateDbStr(input.lastMessage ?? null, 500))
          .input('csltId', sql.NVarChar(40), truncateDbStr(input.csltId ?? null, 40))
          .input('batchId', sql.Int, input.batchId ?? null)
          .input('firstSentAt', sql.DateTime2, firstSentAtDate)
          .input('updatedBy', sql.NVarChar(64), input.updatedBy.trim())
          .input('createdAt', sql.DateTime2, nowDate)
          .input('updatedAt', sql.DateTime2, nowDate)
          .query<{ id: number }>(
            `
            INSERT INTO dbo.gksk_cslt_cases (
              cslt_env,
              record_key,
              so_benh_an,
              qt,
              ho_ten,
              so_giay_to,
              khoa_id,
              ten_khoa,
              ngay_den_date,
              ngay_di_date,
              case_fields_json,
              data_sha256,
              status,
              previous_status,
              manual_edited,
              last_action,
              last_extended_to,
              last_message,
              cslt_id,
              batch_id,
              first_sent_at,
              updated_by,
              created_at,
              updated_at
            )
            OUTPUT INSERTED.id
            VALUES (
              @csltEnv,
              @recordKey,
              @soBenhAn,
              @qt,
              @hoTen,
              @soGiayTo,
              @khoaId,
              @tenKhoa,
              @ngayDenDate,
              @ngayDiDate,
              @caseFieldsJson,
              @dataSha256,
              @status,
              @previousStatus,
              @manualEdited,
              @lastAction,
              @lastExtendedTo,
              @lastMessage,
              @csltId,
              @batchId,
              @firstSentAt,
              @updatedBy,
              @createdAt,
              @updatedAt
            );
            `,
          );

        const insertedId = insertResult.recordset[0]?.id;
        if (insertedId === undefined) {
          throw new Error('Không thể thêm mới bản ghi vào dbo.gksk_cslt_cases.');
        }

        const createdRow = await this.csltCases.findById(Number(insertedId));
        if (!createdRow) {
          throw new Error('Không tìm thấy bản ghi vừa thêm trong dbo.gksk_cslt_cases.');
        }

        return {
          row: createdRow,
          created: true,
        };
      },

      upsertManyByEnvAndKey: async (inputs: readonly UpsertCsltCaseInput[]) => {
        let inserted = 0;
        let updated = 0;
        const rows: CsltCaseRow[] = [];

        for (const item of inputs) {
          const res = await this.csltCases.upsertByEnvAndKey(item);
          if (res.created) {
            inserted += 1;
          } else {
            updated += 1;
          }
          rows.push(res.row);
        }

        return { inserted, updated, rows };
      },

      findById: async (id: number): Promise<CsltCaseRow | null> => {
        const result = await this.pool
          .request()
          .input('id', sql.Int, id)
          .query<RawCsltCaseRecord>(
            `
            SELECT
              c.id,
              c.cslt_env,
              c.record_key,
              c.so_benh_an,
              c.qt,
              c.ho_ten,
              c.so_giay_to,
              c.khoa_id,
              c.ten_khoa,
              c.ngay_den_date,
              c.ngay_di_date,
              c.case_fields_json,
              c.data_sha256,
              c.status,
              c.previous_status,
              c.manual_edited,
              c.last_action,
              c.last_extended_to,
              c.last_message,
              c.cslt_id,
              c.batch_id,
              b.source_label AS batch_label,
              c.first_sent_at,
              c.updated_by,
              c.created_at,
              c.updated_at
            FROM dbo.gksk_cslt_cases c
            LEFT JOIN dbo.gksk_cslt_batches b ON b.id = c.batch_id
            WHERE c.id = @id;
            `,
          );

        const row = result.recordset[0];
        return row ? mapRawCsltCaseRow(row) : null;
      },

      findByIds: async (ids: readonly number[]): Promise<CsltCaseRow[]> => {
        if (ids.length === 0) {
          return [];
        }
        const idsJson = JSON.stringify(ids);
        const result = await this.pool
          .request()
          .input('idsJson', sql.NVarChar(sql.MAX), idsJson)
          .query<RawCsltCaseRecord>(
            `
            SELECT
              c.id,
              c.cslt_env,
              c.record_key,
              c.so_benh_an,
              c.qt,
              c.ho_ten,
              c.so_giay_to,
              c.khoa_id,
              c.ten_khoa,
              c.ngay_den_date,
              c.ngay_di_date,
              c.case_fields_json,
              c.data_sha256,
              c.status,
              c.previous_status,
              c.manual_edited,
              c.last_action,
              c.last_extended_to,
              c.last_message,
              c.cslt_id,
              c.batch_id,
              b.source_label AS batch_label,
              c.first_sent_at,
              c.updated_by,
              c.created_at,
              c.updated_at
            FROM dbo.gksk_cslt_cases c
            LEFT JOIN dbo.gksk_cslt_batches b ON b.id = c.batch_id
            WHERE c.id IN (
              SELECT CAST([value] AS INT) FROM OPENJSON(@idsJson)
            )
            ORDER BY c.id ASC;
            `,
          );

        return result.recordset.map(mapRawCsltCaseRow);
      },

      findByEnvAndRecordKey: async (
        csltEnv: CsltEnv,
        recordKey: string,
      ): Promise<CsltCaseRow | null> => {
        const cleanKey = recordKey.trim();
        if (!cleanKey) {
          return null;
        }
        const result = await this.pool
          .request()
          .input('csltEnv', sql.VarChar(16), csltEnv)
          .input('recordKey', sql.NVarChar(80), cleanKey)
          .query<RawCsltCaseRecord>(
            `
            SELECT
              c.id,
              c.cslt_env,
              c.record_key,
              c.so_benh_an,
              c.qt,
              c.ho_ten,
              c.so_giay_to,
              c.khoa_id,
              c.ten_khoa,
              c.ngay_den_date,
              c.ngay_di_date,
              c.case_fields_json,
              c.data_sha256,
              c.status,
              c.previous_status,
              c.manual_edited,
              c.last_action,
              c.last_extended_to,
              c.last_message,
              c.cslt_id,
              c.batch_id,
              b.source_label AS batch_label,
              c.first_sent_at,
              c.updated_by,
              c.created_at,
              c.updated_at
            FROM dbo.gksk_cslt_cases c
            LEFT JOIN dbo.gksk_cslt_batches b ON b.id = c.batch_id
            WHERE c.cslt_env = @csltEnv
              AND c.record_key = @recordKey;
            `,
          );

        const row = result.recordset[0];
        return row ? mapRawCsltCaseRow(row) : null;
      },

      findByEnvAndRecordKeys: async (
        csltEnv: CsltEnv,
        recordKeys: readonly string[],
      ): Promise<CsltCaseRow[]> => {
        const uniqueKeys = Array.from(
          new Set(recordKeys.map((k) => k.trim()).filter((k) => k.length > 0)),
        );
        if (uniqueKeys.length === 0) {
          return [];
        }

        const recordKeysJson = JSON.stringify(uniqueKeys);
        const result = await this.pool
          .request()
          .input('csltEnv', sql.VarChar(16), csltEnv)
          .input('recordKeysJson', sql.NVarChar(sql.MAX), recordKeysJson)
          .query<RawCsltCaseRecord>(
            `
            SELECT
              c.id,
              c.cslt_env,
              c.record_key,
              c.so_benh_an,
              c.qt,
              c.ho_ten,
              c.so_giay_to,
              c.khoa_id,
              c.ten_khoa,
              c.ngay_den_date,
              c.ngay_di_date,
              c.case_fields_json,
              c.data_sha256,
              c.status,
              c.previous_status,
              c.manual_edited,
              c.last_action,
              c.last_extended_to,
              c.last_message,
              c.cslt_id,
              c.batch_id,
              b.source_label AS batch_label,
              c.first_sent_at,
              c.updated_by,
              c.created_at,
              c.updated_at
            FROM dbo.gksk_cslt_cases c
            LEFT JOIN dbo.gksk_cslt_batches b ON b.id = c.batch_id
            WHERE c.cslt_env = @csltEnv
              AND c.record_key IN (
                SELECT [value] FROM OPENJSON(@recordKeysJson)
              )
            ORDER BY c.id ASC;
            `,
          );

        return result.recordset.map(mapRawCsltCaseRow);
      },

      findByEnvQtDocAndArrival: async (
        csltEnv: CsltEnv,
        qt: CsltQt,
        soGiayTo: string,
        ngayDenDate: string,
      ): Promise<CsltCaseRow[]> => {
        const docUpper = soGiayTo.trim().toUpperCase();
        const arrival = normalizeDateOnlyFilter(ngayDenDate);
        if (!docUpper || !arrival) {
          return [];
        }

        const result = await this.pool
          .request()
          .input('csltEnv', sql.VarChar(16), csltEnv)
          .input('qt', sql.Int, qt)
          .input('soGiayToUpper', sql.NVarChar(32), docUpper)
          .input('ngayDenDate', sql.Char(10), arrival)
          .query<RawCsltCaseRecord>(
            `
            SELECT
              c.id,
              c.cslt_env,
              c.record_key,
              c.so_benh_an,
              c.qt,
              c.ho_ten,
              c.so_giay_to,
              c.khoa_id,
              c.ten_khoa,
              c.ngay_den_date,
              c.ngay_di_date,
              c.case_fields_json,
              c.data_sha256,
              c.status,
              c.previous_status,
              c.manual_edited,
              c.last_action,
              c.last_extended_to,
              c.last_message,
              c.cslt_id,
              c.batch_id,
              b.source_label AS batch_label,
              c.first_sent_at,
              c.updated_by,
              c.created_at,
              c.updated_at
            FROM dbo.gksk_cslt_cases c
            LEFT JOIN dbo.gksk_cslt_batches b ON b.id = c.batch_id
            WHERE c.cslt_env = @csltEnv
              AND c.qt = @qt
              AND UPPER(c.so_giay_to) = @soGiayToUpper
              AND c.ngay_den_date = @ngayDenDate
            ORDER BY c.id ASC;
            `,
          );

        return result.recordset.map(mapRawCsltCaseRow);
      },

      countByStatus: async (filter: CsltCaseCountFilter): Promise<CsltCaseCounts> => {
        const request = bindCsltBaseFilterInputs(this.pool.request(), filter);
        const result = await request.query<{ status: string; cnt: number }>(
          `
          SELECT c.status, COUNT(1) AS cnt
          FROM dbo.gksk_cslt_cases c
          WHERE c.cslt_env = @csltEnv
            AND (@qt IS NULL OR c.qt = @qt)
            AND (@khoaId IS NULL OR c.khoa_id = @khoaId)
            AND (@batchId IS NULL OR c.batch_id = @batchId)
            AND (@fromDate IS NULL OR c.ngay_den_date >= @fromDate)
            AND (@toDate IS NULL OR c.ngay_den_date <= @toDate)
            AND (
              @qPattern IS NULL
              OR c.so_benh_an LIKE @qPattern ESCAPE N'\\'
              OR c.record_key LIKE @qPattern ESCAPE N'\\'
              OR c.ho_ten LIKE @qPattern ESCAPE N'\\'
              OR c.so_giay_to LIKE @qPattern ESCAPE N'\\'
              OR c.ten_khoa LIKE @qPattern ESCAPE N'\\'
            )
          GROUP BY c.status;
          `,
        );

        const counts = createEmptyCsltCaseCounts();
        for (const row of result.recordset) {
          const st = row.status as CsltCaseStatus;
          const cnt = Number(row.cnt);
          if (st in counts) {
            counts[st] += cnt;
            counts.all += cnt;
          }
        }
        counts.attention = counts.invalid + counts.failed;
        return counts;
      },

      list: async (query: CsltCaseListQuery): Promise<CsltCaseListResult> => {
        const page = Math.max(1, Math.floor(query.page ?? 1));
        const pageSize = Math.min(1000, Math.max(1, Math.floor(query.pageSize ?? 50)));
        const offset = (page - 1) * pageSize;
        const tab = query.tab ?? 'all';
        const statusFilter = query.status ?? null;

        const counts = await this.csltCases.countByStatus(query);

        const countRequest = bindCsltBaseFilterInputs(this.pool.request(), query)
          .input('tab', sql.VarChar(20), tab)
          .input('statusFilter', sql.VarChar(20), statusFilter);

        const totalResult = await countRequest.query<{ total: number }>(
          `
          SELECT COUNT(1) AS total
          FROM dbo.gksk_cslt_cases c
          WHERE c.cslt_env = @csltEnv
            AND (@qt IS NULL OR c.qt = @qt)
            AND (@khoaId IS NULL OR c.khoa_id = @khoaId)
            AND (@batchId IS NULL OR c.batch_id = @batchId)
            AND (@fromDate IS NULL OR c.ngay_den_date >= @fromDate)
            AND (@toDate IS NULL OR c.ngay_den_date <= @toDate)
            AND (
              @qPattern IS NULL
              OR c.so_benh_an LIKE @qPattern ESCAPE N'\\'
              OR c.record_key LIKE @qPattern ESCAPE N'\\'
              OR c.ho_ten LIKE @qPattern ESCAPE N'\\'
              OR c.so_giay_to LIKE @qPattern ESCAPE N'\\'
              OR c.ten_khoa LIKE @qPattern ESCAPE N'\\'
            )
            AND (
              @tab = 'all'
              OR (@tab = 'unsent' AND c.status = 'unsent')
              OR (@tab = 'sent' AND c.status = 'sent')
              OR (@tab = 'attention' AND c.status IN ('invalid', 'failed'))
              OR (@tab = 'checked_out' AND c.status = 'checked_out')
              OR (@tab = 'extended' AND c.status = 'extended')
            )
            AND (@statusFilter IS NULL OR c.status = @statusFilter);
          `,
        );

        const total = Number(totalResult.recordset[0]?.total ?? 0);

        const listRequest = bindCsltBaseFilterInputs(this.pool.request(), query)
          .input('tab', sql.VarChar(20), tab)
          .input('statusFilter', sql.VarChar(20), statusFilter)
          .input('offset', sql.Int, offset)
          .input('pageSize', sql.Int, pageSize);

        const itemsResult = await listRequest.query<RawCsltCaseRecord>(
          `
          SELECT
            c.id,
            c.cslt_env,
            c.record_key,
            c.so_benh_an,
            c.qt,
            c.ho_ten,
            c.so_giay_to,
            c.khoa_id,
            c.ten_khoa,
            c.ngay_den_date,
            c.ngay_di_date,
            c.case_fields_json,
            c.data_sha256,
            c.status,
            c.previous_status,
            c.manual_edited,
            c.last_action,
            c.last_extended_to,
            c.last_message,
            c.cslt_id,
            c.batch_id,
            b.source_label AS batch_label,
            c.first_sent_at,
            c.updated_by,
            c.created_at,
            c.updated_at
          FROM dbo.gksk_cslt_cases c
          LEFT JOIN dbo.gksk_cslt_batches b ON b.id = c.batch_id
          WHERE c.cslt_env = @csltEnv
            AND (@qt IS NULL OR c.qt = @qt)
            AND (@khoaId IS NULL OR c.khoa_id = @khoaId)
            AND (@batchId IS NULL OR c.batch_id = @batchId)
            AND (@fromDate IS NULL OR c.ngay_den_date >= @fromDate)
            AND (@toDate IS NULL OR c.ngay_den_date <= @toDate)
            AND (
              @qPattern IS NULL
              OR c.so_benh_an LIKE @qPattern ESCAPE N'\\'
              OR c.record_key LIKE @qPattern ESCAPE N'\\'
              OR c.ho_ten LIKE @qPattern ESCAPE N'\\'
              OR c.so_giay_to LIKE @qPattern ESCAPE N'\\'
              OR c.ten_khoa LIKE @qPattern ESCAPE N'\\'
            )
            AND (
              @tab = 'all'
              OR (@tab = 'unsent' AND c.status = 'unsent')
              OR (@tab = 'sent' AND c.status = 'sent')
              OR (@tab = 'attention' AND c.status IN ('invalid', 'failed'))
              OR (@tab = 'checked_out' AND c.status = 'checked_out')
              OR (@tab = 'extended' AND c.status = 'extended')
            )
            AND (@statusFilter IS NULL OR c.status = @statusFilter)
          ORDER BY c.id DESC
          OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY;
          `,
        );

        return {
          items: itemsResult.recordset.map(mapRawCsltCaseRow),
          total,
          page,
          pageSize,
          counts,
        };
      },

      updateById: async (
        id: number,
        input: UpdateCsltCaseInput,
      ): Promise<CsltCaseRow | null> => {
        const existing = await this.csltCases.findById(id);
        if (!existing) {
          return null;
        }

        const nextFieldsJson =
          input.caseFields !== undefined
            ? JSON.stringify(cloneCsltCaseFields(input.caseFields))
            : existing.caseFieldsJson;
        const nextSoBenhAn =
          input.soBenhAn !== undefined
            ? (input.soBenhAn?.trim() || null)
            : existing.soBenhAn;
        const nextHoTen =
          input.hoTen !== undefined ? input.hoTen.trim() : existing.hoTen;
        const nextSoGiayTo =
          input.soGiayTo !== undefined ? input.soGiayTo.trim() : existing.soGiayTo;
        const nextKhoaId =
          input.khoaId !== undefined ? input.khoaId : existing.khoaId;
        const nextTenKhoa =
          input.tenKhoa !== undefined ? input.tenKhoa.trim() : existing.tenKhoa;
        const nextNgayDenDate =
          input.ngayDenDate !== undefined
            ? normalizeDateOnlyFilter(input.ngayDenDate)
            : existing.ngayDenDate;
        const nextNgayDiDate =
          input.ngayDiDate !== undefined
            ? normalizeDateOnlyFilter(input.ngayDiDate)
            : existing.ngayDiDate;
        const nextDataSha256 = input.dataSha256 ?? existing.dataSha256;
        const nextStatus = input.status ?? existing.status;
        const nextPreviousStatus =
          input.previousStatus !== undefined
            ? input.previousStatus
            : existing.previousStatus;
        const nextManualEdited =
          input.manualEdited !== undefined ? input.manualEdited : existing.manualEdited;
        const nextLastAction =
          input.lastAction !== undefined ? input.lastAction : existing.lastAction;
        const nextLastExtendedTo =
          input.lastExtendedTo !== undefined
            ? input.lastExtendedTo
            : existing.lastExtendedTo;
        const nextLastMessage =
          input.lastMessage !== undefined ? input.lastMessage : existing.lastMessage;
        const nextCsltId =
          input.csltId !== undefined ? input.csltId : existing.csltId;
        const nextBatchId =
          input.batchId !== undefined ? input.batchId : existing.batchId;
        const nextFirstSentAt =
          input.firstSentAt !== undefined
            ? input.firstSentAt
              ? new Date(toIsoTimestamp(input.firstSentAt))
              : null
            : existing.firstSentAt
              ? new Date(existing.firstSentAt)
              : null;
        const nextUpdatedBy =
          input.updatedBy !== undefined ? input.updatedBy.trim() : existing.updatedBy;
        const updatedAt = new Date(toIsoTimestamp(input.now));

        await this.pool
          .request()
          .input('id', sql.Int, id)
          .input('soBenhAn', sql.NVarChar(64), truncateDbStr(nextSoBenhAn, 64))
          .input('hoTen', sql.NVarChar(255), truncateDbStr(nextHoTen, 255)!)
          .input('soGiayTo', sql.NVarChar(32), truncateDbStr(nextSoGiayTo, 32)!)
          .input('khoaId', sql.Int, nextKhoaId)
          .input('tenKhoa', sql.NVarChar(255), truncateDbStr(nextTenKhoa, 255)!)
          .input('ngayDenDate', sql.Char(10), nextNgayDenDate)
          .input('ngayDiDate', sql.Char(10), nextNgayDiDate)
          .input('caseFieldsJson', sql.NVarChar(sql.MAX), nextFieldsJson)
          .input('dataSha256', sql.Char(64), nextDataSha256)
          .input('status', sql.VarChar(20), nextStatus)
          .input('previousStatus', sql.VarChar(20), nextPreviousStatus)
          .input('manualEdited', sql.Bit, nextManualEdited)
          .input('lastAction', sql.VarChar(24), nextLastAction)
          .input('lastExtendedTo', sql.VarChar(32), truncateDbStr(nextLastExtendedTo, 32))
          .input('lastMessage', sql.NVarChar(500), truncateDbStr(nextLastMessage, 500))
          .input('csltId', sql.NVarChar(40), truncateDbStr(nextCsltId, 40))
          .input('batchId', sql.Int, nextBatchId)
          .input('firstSentAt', sql.DateTime2, nextFirstSentAt)
          .input('updatedBy', sql.NVarChar(64), nextUpdatedBy)
          .input('updatedAt', sql.DateTime2, updatedAt)
          .query(
            `
            UPDATE dbo.gksk_cslt_cases
            SET so_benh_an = @soBenhAn,
                ho_ten = @hoTen,
                so_giay_to = @soGiayTo,
                khoa_id = @khoaId,
                ten_khoa = @tenKhoa,
                ngay_den_date = @ngayDenDate,
                ngay_di_date = @ngayDiDate,
                case_fields_json = @caseFieldsJson,
                data_sha256 = @dataSha256,
                status = @status,
                previous_status = @previousStatus,
                manual_edited = @manualEdited,
                last_action = @lastAction,
                last_extended_to = @lastExtendedTo,
                last_message = @lastMessage,
                cslt_id = @csltId,
                batch_id = @batchId,
                first_sent_at = @firstSentAt,
                updated_by = @updatedBy,
                updated_at = @updatedAt
            WHERE id = @id;
            `,
          );

        return this.csltCases.findById(id);
      },

      markSending: async (
        ids: readonly number[],
        updatedBy: string,
        now?: string | Date,
      ): Promise<number> => {
        if (ids.length === 0) {
          return 0;
        }
        const idsJson = JSON.stringify(Array.from(new Set(ids)));
        const updatedAt = new Date(toIsoTimestamp(now));
        const result = await this.pool
          .request()
          .input('idsJson', sql.NVarChar(sql.MAX), idsJson)
          .input('sendingStatus', sql.VarChar(20), 'sending')
          .input('updatedBy', sql.NVarChar(64), updatedBy.trim())
          .input('updatedAt', sql.DateTime2, updatedAt)
          .query(
            `
            UPDATE dbo.gksk_cslt_cases
            SET previous_status = status,
                status = @sendingStatus,
                updated_by = @updatedBy,
                updated_at = @updatedAt
            WHERE id IN (
              SELECT CAST([value] AS INT) FROM OPENJSON(@idsJson)
            )
              AND status <> @sendingStatus;
            `,
          );

        return result.rowsAffected[0] ?? 0;
      },

      deleteById: async (id: number): Promise<boolean> => {
        const result = await this.pool
          .request()
          .input('id', sql.Int, id)
          .query(
            `
            DELETE FROM dbo.gksk_cslt_cases
            WHERE id = @id;
            `,
          );

        const affected = result.rowsAffected[0] ?? 0;
        return affected > 0;
      },

      recoverCsltOnStartup: async (
        now?: string | Date,
      ): Promise<RecoverCsltStartupResult> => {
        const updatedAt = new Date(toIsoTimestamp(now));

        // Nhánh 1: khôi phục bản ghi sending đang gọi TS/GH (previous_status IN ('sent', 'extended'))
        const restoreRes = await this.pool
          .request()
          .input('sendingStatus', sql.VarChar(20), 'sending')
          .input('sentStatus', sql.VarChar(20), 'sent')
          .input('extendedStatus', sql.VarChar(20), 'extended')
          .input('tsGhMessage', sql.NVarChar(500), CSLT_RECOVER_TS_GH_MESSAGE)
          .input('updatedAt', sql.DateTime2, updatedAt)
          .query(
            `
            UPDATE dbo.gksk_cslt_cases
            SET status = previous_status,
                previous_status = NULL,
                last_message = @tsGhMessage,
                updated_at = @updatedAt
            WHERE status = @sendingStatus
              AND previous_status IN (@sentStatus, @extendedStatus);
            `,
          );
        const restoredPreviousCount = restoreRes.rowsAffected[0] ?? 0;

        // Nhánh 2: các bản ghi sending còn lại (unsent | failed | invalid | NULL) -> chuyển về failed
        const failRes = await this.pool
          .request()
          .input('sendingStatus', sql.VarChar(20), 'sending')
          .input('failedStatus', sql.VarChar(20), 'failed')
          .input('declareMessage', sql.NVarChar(500), CSLT_RECOVER_DECLARE_MESSAGE)
          .input('updatedAt', sql.DateTime2, updatedAt)
          .query(
            `
            UPDATE dbo.gksk_cslt_cases
            SET status = @failedStatus,
                previous_status = NULL,
                last_message = @declareMessage,
                updated_at = @updatedAt
            WHERE status = @sendingStatus;
            `,
          );
        const markedFailedCount = failRes.rowsAffected[0] ?? 0;

        return {
          restoredPreviousCount,
          markedFailedCount,
          totalRecovered: restoredPreviousCount + markedFailedCount,
        };
      },
    };

    this.csltSubmissions = {
      create: async (input: CreateCsltSubmissionInput): Promise<CsltSubmissionRow> => {
        const createdAt = new Date(toIsoTimestamp(input.createdAt));
        const result = await this.pool
          .request()
          .input('caseId', sql.Int, input.caseId)
          .input('csltEnv', sql.VarChar(16), input.csltEnv)
          .input('action', sql.VarChar(24), input.action)
          .input('operation', sql.VarChar(32), input.operation)
          .input('httpStatus', sql.Int, input.httpStatus ?? null)
          .input('apiCode', sql.VarChar(32), truncateDbStr(input.apiCode ?? null, 32))
          .input('resultStatus', sql.VarChar(20), input.resultStatus)
          .input('csltId', sql.NVarChar(40), truncateDbStr(input.csltId ?? null, 40))
          .input('csltUsername', sql.NVarChar(64), truncateDbStr(input.csltUsername ?? null, 64))
          .input('actorUsername', sql.NVarChar(64), truncateDbStr(input.actorUsername.trim(), 64)!)
          .input('extendedTo', sql.VarChar(32), truncateDbStr(input.extendedTo ?? null, 32))
          .input('responseMessage', sql.NVarChar(500), truncateDbStr(input.responseMessage ?? null, 500))
          .input('createdAt', sql.DateTime2, createdAt)
          .query<RawCsltSubmissionRecord>(
            `
            INSERT INTO dbo.gksk_cslt_submissions (
              case_id,
              cslt_env,
              action,
              operation,
              http_status,
              api_code,
              result_status,
              cslt_id,
              cslt_username,
              actor_username,
              extended_to,
              response_message,
              created_at
            )
            OUTPUT INSERTED.*
            VALUES (
              @caseId,
              @csltEnv,
              @action,
              @operation,
              @httpStatus,
              @apiCode,
              @resultStatus,
              @csltId,
              @csltUsername,
              @actorUsername,
              @extendedTo,
              @responseMessage,
              @createdAt
            );
            `,
          );

        const row = result.recordset[0];
        if (!row) {
          throw new Error('Không thể tạo bản ghi trong dbo.gksk_cslt_submissions.');
        }
        return mapRawCsltSubmissionRow(row);
      },

      findById: async (id: number): Promise<CsltSubmissionRow | null> => {
        const result = await this.pool
          .request()
          .input('id', sql.Int, id)
          .query<RawCsltSubmissionRecord>(
            `
            SELECT *
            FROM dbo.gksk_cslt_submissions
            WHERE id = @id;
            `,
          );

        const row = result.recordset[0];
        return row ? mapRawCsltSubmissionRow(row) : null;
      },

      listByCaseId: async (caseId: number): Promise<CsltSubmissionRow[]> => {
        const result = await this.pool
          .request()
          .input('caseId', sql.Int, caseId)
          .query<RawCsltSubmissionRecord>(
            `
            SELECT *
            FROM dbo.gksk_cslt_submissions
            WHERE case_id = @caseId
            ORDER BY id DESC;
            `,
          );

        return result.recordset.map(mapRawCsltSubmissionRow);
      },

      findLatestByCaseIds: async (
        caseIds: readonly number[],
      ): Promise<Map<number, CsltSubmissionRow>> => {
        const latestMap = new Map<number, CsltSubmissionRow>();
        if (caseIds.length === 0) {
          return latestMap;
        }

        const idsJson = JSON.stringify(caseIds);
        const result = await this.pool
          .request()
          .input('idsJson', sql.NVarChar(sql.MAX), idsJson)
          .query<RawCsltSubmissionRecord>(
            `
            SELECT s.*
            FROM dbo.gksk_cslt_submissions s
            WHERE s.case_id IN (
              SELECT CAST([value] AS INT) FROM OPENJSON(@idsJson)
            )
            ORDER BY s.id DESC;
            `,
          );

        for (const raw of result.recordset) {
          const row = mapRawCsltSubmissionRow(raw);
          if (!latestMap.has(row.caseId)) {
            latestMap.set(row.caseId, row);
          }
        }
        return latestMap;
      },
    };

    const hydrateSingleRole = async (
      rawRole: RawRoleRecord,
    ): Promise<RoleWithPermissions> => {
      const base = mapRawRoleRow(rawRole);
      const [permRes, countRes] = await Promise.all([
        this.pool
          .request()
          .input('roleId', sql.Int, base.id)
          .query<RawRolePermissionRecord>(
            `
            SELECT role_id, permission_code
            FROM dbo.gksk_role_permissions
            WHERE role_id = @roleId;
            `,
          ),
        this.pool
          .request()
          .input('roleId', sql.Int, base.id)
          .query<{ cnt: number }>(
            `
            SELECT COUNT(1) AS cnt
            FROM dbo.gksk_user_roles
            WHERE role_id = @roleId;
            `,
          ),
      ]);

      const permSet = new Set<PermissionCode>();
      for (const item of permRes.recordset) {
        if (isPermissionCode(item.permission_code)) {
          permSet.add(item.permission_code);
        }
      }
      const permissions = ALL_PERMISSIONS.filter((code) => permSet.has(code));
      const userCount = Number(countRes.recordset[0]?.cnt ?? 0);

      return cloneRoleWithPermissions({
        ...base,
        permissions,
        userCount,
      });
    };

    const replaceRolePermissionsRows = async (
      roleId: number,
      normalizedPerms: readonly PermissionCode[],
    ): Promise<void> => {
      await this.pool
        .request()
        .input('roleId', sql.Int, roleId)
        .query(
          `
          DELETE FROM dbo.gksk_role_permissions
          WHERE role_id = @roleId;
          `,
        );

      for (const permCode of normalizedPerms) {
        await this.pool
          .request()
          .input('roleId', sql.Int, roleId)
          .input('permissionCode', sql.VarChar(64), permCode)
          .query(
            `
            INSERT INTO dbo.gksk_role_permissions (role_id, permission_code)
            VALUES (@roleId, @permissionCode);
            `,
          );
      }
    };

    this.roles = {
      list: async (): Promise<RoleWithPermissions[]> => {
        const [rolesRes, permsRes, countsRes] = await Promise.all([
          this.pool.request().query<RawRoleRecord>(
            `
            SELECT id, code, name, description, is_system, created_at, updated_at
            FROM dbo.gksk_roles
            ORDER BY id ASC;
            `,
          ),
          this.pool.request().query<RawRolePermissionRecord>(
            `
            SELECT role_id, permission_code
            FROM dbo.gksk_role_permissions;
            `,
          ),
          this.pool.request().query<RawRoleUserCountRecord>(
            `
            SELECT role_id, COUNT(1) AS cnt
            FROM dbo.gksk_user_roles
            GROUP BY role_id;
            `,
          ),
        ]);

        const permsByRoleId = new Map<number, Set<PermissionCode>>();
        for (const item of permsRes.recordset) {
          const rid = Number(item.role_id);
          if (!isPermissionCode(item.permission_code)) {
            continue;
          }
          let set = permsByRoleId.get(rid);
          if (!set) {
            set = new Set<PermissionCode>();
            permsByRoleId.set(rid, set);
          }
          set.add(item.permission_code);
        }

        const countByRoleId = new Map<number, number>();
        for (const item of countsRes.recordset) {
          countByRoleId.set(Number(item.role_id), Number(item.cnt));
        }

        return rolesRes.recordset.map((raw) => {
          const base = mapRawRoleRow(raw);
          const permSet = permsByRoleId.get(base.id);
          const permissions = permSet
            ? ALL_PERMISSIONS.filter((code) => permSet.has(code))
            : [];
          return cloneRoleWithPermissions({
            ...base,
            permissions,
            userCount: countByRoleId.get(base.id) ?? 0,
          });
        });
      },

      findById: async (id: number): Promise<RoleWithPermissions | null> => {
        const result = await this.pool
          .request()
          .input('id', sql.Int, id)
          .query<RawRoleRecord>(
            `
            SELECT id, code, name, description, is_system, created_at, updated_at
            FROM dbo.gksk_roles
            WHERE id = @id;
            `,
          );
        const raw = result.recordset[0];
        return raw ? hydrateSingleRole(raw) : null;
      },

      findByCode: async (code: string): Promise<RoleWithPermissions | null> => {
        const cleanCode = code.trim().toLowerCase();
        if (!cleanCode) {
          return null;
        }
        const result = await this.pool
          .request()
          .input('codeLower', sql.VarChar(64), cleanCode)
          .query<RawRoleRecord>(
            `
            SELECT id, code, name, description, is_system, created_at, updated_at
            FROM dbo.gksk_roles
            WHERE LOWER(code) = @codeLower;
            `,
          );
        const raw = result.recordset[0];
        return raw ? hydrateSingleRole(raw) : null;
      },

      create: async (input: CreateRoleInput): Promise<RoleWithPermissions> => {
        const cleanCode = input.code.trim().toLowerCase();
        const cleanName = input.name.trim();
        if (!cleanCode) {
          throw new Error('Mã nhóm quyền (code) không được để trống.');
        }
        if (!cleanName) {
          throw new Error('Tên hiển thị nhóm quyền (name) không được để trống.');
        }

        const normalizedPerms = normalizePermissionCodeList(input.permissions);
        const existing = await this.roles.findByCode(cleanCode);
        if (existing) {
          throw new Error(
            `Vi phạm ràng buộc ux_gksk_roles_code: trùng mã nhóm quyền code=${cleanCode}`,
          );
        }

        const nowDate = new Date(toIsoTimestamp(input.now));
        const insertRes = await this.pool
          .request()
          .input('code', sql.VarChar(64), cleanCode)
          .input('name', sql.NVarChar(128), cleanName)
          .input('description', sql.NVarChar(500), (input.description ?? '').trim())
          .input('isSystem', sql.Bit, Boolean(input.isSystem))
          .input('createdAt', sql.DateTime2, nowDate)
          .input('updatedAt', sql.DateTime2, nowDate)
          .query<RawRoleRecord>(
            `
            INSERT INTO dbo.gksk_roles (
              code,
              name,
              description,
              is_system,
              created_at,
              updated_at
            )
            OUTPUT INSERTED.id, INSERTED.code, INSERTED.name, INSERTED.description, INSERTED.is_system, INSERTED.created_at, INSERTED.updated_at
            VALUES (
              @code,
              @name,
              @description,
              @isSystem,
              @createdAt,
              @updatedAt
            );
            `,
          );

        const createdRaw = insertRes.recordset[0];
        if (!createdRaw) {
          throw new Error('Không thể tạo bản ghi trong dbo.gksk_roles.');
        }
        const createdRole = mapRawRoleRow(createdRaw);

        if (normalizedPerms.length > 0) {
          await replaceRolePermissionsRows(createdRole.id, normalizedPerms);
        }

        return cloneRoleWithPermissions({
          ...createdRole,
          permissions: [...normalizedPerms],
          userCount: 0,
        });
      },

      update: async (
        id: number,
        input: UpdateRoleInput,
      ): Promise<RoleWithPermissions | null> => {
        const existing = await this.roles.findById(id);
        if (!existing) {
          return null;
        }

        const nextCode =
          input.code !== undefined ? input.code.trim().toLowerCase() : existing.code;
        const nextName =
          input.name !== undefined ? input.name.trim() : existing.name;
        if (!nextCode) {
          throw new Error('Mã nhóm quyền (code) không được để trống.');
        }
        if (!nextName) {
          throw new Error('Tên hiển thị nhóm quyền (name) không được để trống.');
        }

        const normalizedPerms =
          input.permissions !== undefined
            ? normalizePermissionCodeList(input.permissions)
            : null;

        if (nextCode !== existing.code) {
          const conflict = await this.roles.findByCode(nextCode);
          if (conflict && conflict.id !== id) {
            throw new Error(
              `Vi phạm ràng buộc ux_gksk_roles_code: trùng mã nhóm quyền code=${nextCode}`,
            );
          }
        }

        const nextDesc =
          input.description !== undefined
            ? input.description.trim()
            : existing.description;
        const nextIsSystem =
          input.isSystem !== undefined ? Boolean(input.isSystem) : existing.isSystem;
        const updatedAt = new Date(toIsoTimestamp(input.now));

        await this.pool
          .request()
          .input('id', sql.Int, id)
          .input('code', sql.VarChar(64), nextCode)
          .input('name', sql.NVarChar(128), nextName)
          .input('description', sql.NVarChar(500), nextDesc)
          .input('isSystem', sql.Bit, nextIsSystem)
          .input('updatedAt', sql.DateTime2, updatedAt)
          .query(
            `
            UPDATE dbo.gksk_roles
            SET code = @code,
                name = @name,
                description = @description,
                is_system = @isSystem,
                updated_at = @updatedAt
            WHERE id = @id;
            `,
          );

        if (normalizedPerms !== null) {
          await replaceRolePermissionsRows(id, normalizedPerms);
        }

        return this.roles.findById(id);
      },

      deleteById: async (id: number): Promise<boolean> => {
        const result = await this.pool
          .request()
          .input('id', sql.Int, id)
          .query(
            `
            DELETE FROM dbo.gksk_roles
            WHERE id = @id;
            `,
          );
        const affected = result.rowsAffected[0] ?? 0;
        return affected > 0;
      },

      setRolePermissions: async (
        roleId: number,
        permissions: readonly PermissionCode[],
        now?: string | Date,
      ): Promise<RoleWithPermissions | null> => {
        const normalizedPerms = normalizePermissionCodeList(permissions);
        const existing = await this.roles.findById(roleId);
        if (!existing) {
          return null;
        }

        await replaceRolePermissionsRows(roleId, normalizedPerms);

        const updatedAt = new Date(toIsoTimestamp(now));
        await this.pool
          .request()
          .input('id', sql.Int, roleId)
          .input('updatedAt', sql.DateTime2, updatedAt)
          .query(
            `
            UPDATE dbo.gksk_roles
            SET updated_at = @updatedAt
            WHERE id = @id;
            `,
          );

        return this.roles.findById(roleId);
      },

      getUserAccess: async (userId: number): Promise<UserAccessRecord> => {
        const [userRolesRes, userPermsRes] = await Promise.all([
          this.pool
            .request()
            .input('userId', sql.Int, userId)
            .query<RawUserRoleRecord>(
              `
              SELECT user_id, role_id
              FROM dbo.gksk_user_roles
              WHERE user_id = @userId
              ORDER BY role_id ASC;
              `,
            ),
          this.pool
            .request()
            .input('userId', sql.Int, userId)
            .query<RawUserPermissionRecord>(
              `
              SELECT user_id, permission_code, effect
              FROM dbo.gksk_user_permissions
              WHERE user_id = @userId;
              `,
            ),
        ]);

        let roles: RoleWithPermissions[] = [];
        if (userRolesRes.recordset.length > 0) {
          const assignedIds = new Set<number>(
            userRolesRes.recordset.map((r) => Number(r.role_id)),
          );
          const allRoles = await this.roles.list();
          roles = allRoles.filter((r) => assignedIds.has(r.id));
        }

        const overrideByCode = new Map<PermissionCode, PermissionOverrideEffect>();
        for (const item of userPermsRes.recordset) {
          if (
            isPermissionCode(item.permission_code) &&
            (item.effect === 'allow' || item.effect === 'deny')
          ) {
            overrideByCode.set(item.permission_code, item.effect);
          }
        }
        const overrides: UserPermissionOverride[] = [];
        for (const code of ALL_PERMISSIONS) {
          const effect = overrideByCode.get(code);
          if (effect) {
            overrides.push({ permissionCode: code, effect });
          }
        }

        return {
          userId,
          roles,
          roleIds: roles.map((r) => r.id),
          overrides,
        };
      },

      getUserAccessMap: async (
        userIds?: readonly number[],
      ): Promise<Map<number, UserAccessRecord>> => {
        const [allRoles, userRolesRes, userPermsRes, allUsers] = await Promise.all([
          this.roles.list(),
          this.pool.request().query<RawUserRoleRecord>(
            `
            SELECT user_id, role_id
            FROM dbo.gksk_user_roles
            ORDER BY user_id ASC, role_id ASC;
            `,
          ),
          this.pool.request().query<RawUserPermissionRecord>(
            `
            SELECT user_id, permission_code, effect
            FROM dbo.gksk_user_permissions
            ORDER BY user_id ASC;
            `,
          ),
          userIds === undefined ? this.users.list() : Promise.resolve([]),
        ]);

        const roleById = new Map<number, RoleWithPermissions>(
          allRoles.map((r) => [r.id, r]),
        );

        const targetIds =
          userIds !== undefined
            ? Array.from(new Set(userIds))
            : allUsers.map((u) => u.id);
        const targetIdSet = new Set<number>(targetIds);

        const result = new Map<number, UserAccessRecord>();
        for (const uid of targetIds) {
          result.set(uid, {
            userId: uid,
            roles: [],
            roleIds: [],
            overrides: [],
          });
        }

        for (const ur of userRolesRes.recordset) {
          const uid = Number(ur.user_id);
          if (!targetIdSet.has(uid)) {
            continue;
          }
          const role = roleById.get(Number(ur.role_id));
          const record = result.get(uid);
          if (role && record) {
            const cloned = cloneRoleWithPermissions(role);
            record.roles.push(cloned);
            record.roleIds.push(cloned.id);
          }
        }

        const overridesByUser = new Map<
          number,
          Map<PermissionCode, PermissionOverrideEffect>
        >();
        for (const up of userPermsRes.recordset) {
          const uid = Number(up.user_id);
          if (!targetIdSet.has(uid)) {
            continue;
          }
          if (
            !isPermissionCode(up.permission_code) ||
            (up.effect !== 'allow' && up.effect !== 'deny')
          ) {
            continue;
          }
          let map = overridesByUser.get(uid);
          if (!map) {
            map = new Map<PermissionCode, PermissionOverrideEffect>();
            overridesByUser.set(uid, map);
          }
          map.set(up.permission_code, up.effect);
        }

        for (const [uid, map] of overridesByUser.entries()) {
          const record = result.get(uid);
          if (!record) {
            continue;
          }
          for (const code of ALL_PERMISSIONS) {
            const effect = map.get(code);
            if (effect) {
              record.overrides.push({ permissionCode: code, effect });
            }
          }
        }

        return result;
      },

      setUserRoles: async (
        userId: number,
        roleIds: readonly number[],
      ): Promise<RoleWithPermissions[]> => {
        const existingUser = await this.users.findById(userId);
        if (!existingUser) {
          throw new Error(
            `Vi phạm khóa ngoại gksk_user_roles: không tìm thấy user_id=${userId}`,
          );
        }

        const uniqueRoleIds = Array.from(new Set(roleIds)).sort((a, b) => a - b);
        if (uniqueRoleIds.length > 0) {
          const allRoles = await this.roles.list();
          const validRoleIds = new Set<number>(allRoles.map((r) => r.id));
          for (const rid of uniqueRoleIds) {
            if (!validRoleIds.has(rid)) {
              throw new Error(
                `Vi phạm khóa ngoại gksk_user_roles: không tìm thấy role_id=${rid}`,
              );
            }
          }
        }

        await this.pool
          .request()
          .input('userId', sql.Int, userId)
          .query(
            `
            DELETE FROM dbo.gksk_user_roles
            WHERE user_id = @userId;
            `,
          );

        for (const rid of uniqueRoleIds) {
          await this.pool
            .request()
            .input('userId', sql.Int, userId)
            .input('roleId', sql.Int, rid)
            .query(
              `
              INSERT INTO dbo.gksk_user_roles (user_id, role_id)
              VALUES (@userId, @roleId);
              `,
            );
        }

        const access = await this.roles.getUserAccess(userId);
        return access.roles;
      },

      setUserPermissionOverrides: async (
        userId: number,
        overrides: readonly UserPermissionOverride[],
      ): Promise<UserPermissionOverride[]> => {
        const existingUser = await this.users.findById(userId);
        if (!existingUser) {
          throw new Error(
            `Vi phạm khóa ngoại gksk_user_permissions: không tìm thấy user_id=${userId}`,
          );
        }

        const normalized = normalizePermissionOverridesList(overrides);

        await this.pool
          .request()
          .input('userId', sql.Int, userId)
          .query(
            `
            DELETE FROM dbo.gksk_user_permissions
            WHERE user_id = @userId;
            `,
          );

        for (const item of normalized) {
          await this.pool
            .request()
            .input('userId', sql.Int, userId)
            .input('permissionCode', sql.VarChar(64), item.permissionCode)
            .input('effect', sql.VarChar(8), item.effect)
            .query(
              `
              INSERT INTO dbo.gksk_user_permissions (user_id, permission_code, effect)
              VALUES (@userId, @permissionCode, @effect);
              `,
            );
        }

        return normalized.map((item) => ({ ...item }));
      },

      countUsersInRole: async (roleId: number): Promise<number> => {
        const result = await this.pool
          .request()
          .input('roleId', sql.Int, roleId)
          .query<{ cnt: number }>(
            `
            SELECT COUNT(1) AS cnt
            FROM dbo.gksk_user_roles
            WHERE role_id = @roleId;
            `,
          );
        return Number(result.recordset[0]?.cnt ?? 0);
      },

      countActiveUsersWithRoleCode: async (roleCode: string): Promise<number> => {
        const cleanCode = roleCode.trim().toLowerCase();
        if (!cleanCode) {
          return 0;
        }
        const result = await this.pool
          .request()
          .input('isActive', sql.Bit, true)
          .input('codeLower', sql.VarChar(64), cleanCode)
          .query<{ cnt: number }>(
            `
            SELECT COUNT(DISTINCT u.id) AS cnt
            FROM dbo.gksk_users u
            INNER JOIN dbo.gksk_user_roles ur ON ur.user_id = u.id
            INNER JOIN dbo.gksk_roles r ON r.id = ur.role_id
            WHERE u.is_active = @isActive
              AND LOWER(r.code) = @codeLower;
            `,
          );
        return Number(result.recordset[0]?.cnt ?? 0);
      },

      hasMigrationMarker: async (version: string): Promise<boolean> => {
        const cleanVersion = version.trim();
        if (!cleanVersion) {
          return false;
        }
        const result = await this.pool
          .request()
          .input('version', sql.NVarChar(64), cleanVersion)
          .query<{ version: string }>(
            `
            SELECT version
            FROM dbo.gksk_schema_migrations
            WHERE version = @version;
            `,
          );
        return result.recordset.length > 0;
      },

      markMigrationApplied: async (
        version: string,
        now?: string | Date,
      ): Promise<boolean> => {
        const cleanVersion = version.trim();
        if (!cleanVersion) {
          throw new Error('Tên dấu mốc migration (version) không được để trống.');
        }
        const alreadyExists = await this.roles.hasMigrationMarker(cleanVersion);
        if (alreadyExists) {
          return false;
        }
        const appliedAt = new Date(toIsoTimestamp(now));
        await this.pool
          .request()
          .input('version', sql.NVarChar(64), cleanVersion)
          .input('appliedAt', sql.DateTime2, appliedAt)
          .query(
            `
            IF NOT EXISTS (
              SELECT 1 FROM dbo.gksk_schema_migrations WHERE version = @version
            )
            BEGIN
              INSERT INTO dbo.gksk_schema_migrations (version, applied_at)
              VALUES (@version, @appliedAt);
            END;
            `,
          );
        return true;
      },
    };
  }
}
