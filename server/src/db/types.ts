import type {
  CertificateStatus,
  CsltActionType,
  CsltCaseFields,
  CsltCaseStatus,
  CsltEnv,
  CsltQt,
  CsltSourceType,
  CsltTab,
  GkskRecord,
  PermissionCode,
  PermissionOverrideEffect,
  ReconcileTab,
  ServerIssue,
} from '@gksk/shared';

/** Danh sách 12 bảng chuẩn trong CSDL MSSQL theo đúng thứ tự tạo trong 001..004 (bắt buộc 100% có tiền tố `gksk_`). */
export const GKSK_TABLE_NAMES = [
  'gksk_schema_migrations',
  'gksk_import_batches',
  'gksk_certificates',
  'gksk_submissions',
  'gksk_users',
  'gksk_cslt_batches',
  'gksk_cslt_cases',
  'gksk_cslt_submissions',
  'gksk_roles',
  'gksk_role_permissions',
  'gksk_user_roles',
  'gksk_user_permissions',
] as const;

export type GkskTableName = (typeof GKSK_TABLE_NAMES)[number];

/** Bản ghi tài khoản người dùng nội bộ trong CSDL (`gksk_users`). */
export interface UserRow {
  id: number;
  username: string;
  passwordHash: string;
  fullName: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Thông tin người dùng an toàn trả về API (tuyệt đối không có `passwordHash`). */
export interface SafeUserRow {
  id: number;
  username: string;
  fullName: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertUserInput {
  username: string;
  passwordHash: string;
  fullName?: string;
  isActive?: boolean;
  now?: string | Date;
}

/** Kho lưu trữ tài khoản người dùng nội bộ (`gksk_users`). */
export interface UsersRepository {
  findByUsername(username: string): Promise<UserRow | null>;
  findById(id: number): Promise<UserRow | null>;
  list(): Promise<SafeUserRow[]>;
  upsertByUsername(
    input: UpsertUserInput,
  ): Promise<{ row: SafeUserRow; created: boolean }>;
  updatePassword(
    id: number,
    passwordHash: string,
    now?: string | Date,
  ): Promise<SafeUserRow | null>;
  updateActiveStatus(
    id: number,
    isActive: boolean,
    now?: string | Date,
  ): Promise<SafeUserRow | null>;
  deleteById(id: number): Promise<boolean>;
}

/** Bản ghi đợt Import file Excel (`gksk_import_batches`). */
export interface ImportBatchRow {
  id: number;
  filename: string;
  rowCount: number;
  createdAt: string;
}

export interface CreateImportBatchInput {
  filename: string;
  rowCount: number;
  createdAt?: string | Date;
}

/** Bản ghi giấy khám sức khỏe lái xe trong CSDL (`gksk_certificates`). */
export interface CertificateRow {
  id: number;
  so: string;
  fields: GkskRecord;
  fieldsJson: string;
  dataSha256: string;
  status: CertificateStatus;
  batchId: number | null;
  batchFilename: string | null;
  excelRowNumber: number | null;
  serverCertificateId: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Dữ liệu đầu vào khi thêm mới hoặc ghi đè giấy theo mã `so` (`upsertBySo`). */
export interface UpsertCertificateInput {
  so: string;
  fields: GkskRecord;
  dataSha256: string;
  status: CertificateStatus;
  batchId?: number | null;
  excelRowNumber?: number | null;
  serverCertificateId?: string | null;
  now?: string | Date;
}

/** Kết quả của thao tác `upsertBySo`. */
export interface UpsertCertificateResult {
  row: CertificateRow;
  /** `true` nếu thêm mới, `false` nếu ghi đè bản ghi đã tồn tại cùng `so`. */
  created: boolean;
}

/** Số đếm thống kê đối soát theo 4 tab và từng trạng thái chi tiết (ARCHITECTURE.md §4 & §8). */
export interface ReconcileCounts {
  /** Tổng số giấy (`ready + accepted + invalid + rejected + error + sending`). */
  all: number;
  /** Tab "Chưa đẩy (Sẵn sàng)" (`status = 'ready'`). */
  unsent: number;
  /** Tab "Đã đẩy thành công" (`status = 'accepted'`). */
  accepted: number;
  /** Tab "Cần xử lý" (`invalid + rejected + error`). */
  attention: number;
  /** Số lượng từng trạng thái đơn lẻ. */
  ready: number;
  invalid: number;
  rejected: number;
  error: number;
  sending: number;
}

/** Bộ lọc chung khi đếm thống kê `counts` (không phụ thuộc `tab` đang chọn). */
export interface CertificateCountFilter {
  batchId?: number;
  fromDate?: string;
  toDate?: string;
  q?: string;
}

/** Tham số truy vấn danh sách giấy có phân trang và lọc đối soát (ARCHITECTURE.md §4). */
export interface CertificateListQuery extends CertificateCountFilter {
  /** Tab lọc nhanh: `all | unsent | accepted | attention` (mặc định `all`). */
  tab?: ReconcileTab;
  /** Lọc chi tiết theo 1 trạng thái cụ thể (ví dụ lọc con trong tab `attention`: `invalid | rejected | error`). */
  status?: CertificateStatus;
  /** Trang hiện tại (bắt đầu từ 1, mặc định 1). */
  page?: number;
  /** Số bản ghi mỗi trang (mặc định 50, tối đa 1000). */
  pageSize?: number;
}

/** Kết quả truy vấn danh sách giấy phân trang kèm thống kê `counts`. */
export interface CertificateListResult {
  items: CertificateRow[];
  total: number;
  page: number;
  pageSize: number;
  counts: ReconcileCounts;
}

/** Dữ liệu cập nhật trạng thái giấy trong quá trình đẩy cổng. */
export interface UpdateCertificateStatusInput {
  status: CertificateStatus;
  serverCertificateId?: string | null;
  now?: string | Date;
}

/** Bản ghi một lần đẩy gói tin lên Hệ thống Sở (`gksk_submissions`). */
export interface SubmissionRow {
  id: number;
  certificateId: number;
  msgId: string;
  sendDatetime: number;
  dataSha256: string;
  attempts: number;
  httpStatus: number | null;
  resCode: string | null;
  resultStatus: 'accepted' | 'rejected' | null;
  serverSubmissionId: string | null;
  errors: ServerIssue[];
  errorsJson: string | null;
  warnings: ServerIssue[];
  warningsJson: string | null;
  lastError: string | null;
  createdAt: string;
  finishedAt: string | null;
}

export interface CreateSubmissionInput {
  certificateId: number;
  msgId: string;
  sendDatetime: number;
  dataSha256: string;
  attempts?: number;
  httpStatus?: number | null;
  resCode?: string | null;
  resultStatus?: 'accepted' | 'rejected' | null;
  serverSubmissionId?: string | null;
  errors?: ServerIssue[] | null;
  warnings?: ServerIssue[] | null;
  lastError?: string | null;
  createdAt?: string | Date;
  finishedAt?: string | Date | null;
}

export interface UpdateSubmissionInput {
  msgId?: string;
  sendDatetime?: number;
  attempts?: number;
  httpStatus?: number | null;
  resCode?: string | null;
  resultStatus?: 'accepted' | 'rejected' | null;
  serverSubmissionId?: string | null;
  errors?: ServerIssue[] | null;
  warnings?: ServerIssue[] | null;
  lastError?: string | null;
  finishedAt?: string | Date | null;
}

/** Kho lưu trữ đợt import Excel (`gksk_import_batches`). */
export interface BatchesRepository {
  create(input: CreateImportBatchInput): Promise<ImportBatchRow>;
  findById(id: number): Promise<ImportBatchRow | null>;
  list(): Promise<ImportBatchRow[]>;
}

/** Kho lưu trữ giấy GKSK lái xe (`gksk_certificates`). */
export interface CertificatesRepository {
  /** Thêm mới hoặc ghi đè theo mã `so` (lưu cả bản ghi `ready` lẫn `invalid` có `so`). */
  upsertBySo(input: UpsertCertificateInput): Promise<UpsertCertificateResult>;
  /** Upsert hàng loạt theo danh sách (phục vụ `commitImport` ở S11). */
  upsertManyBySo(inputs: readonly UpsertCertificateInput[]): Promise<{
    inserted: number;
    updated: number;
    rows: CertificateRow[];
  }>;
  findById(id: number): Promise<CertificateRow | null>;
  findByIds(ids: readonly number[]): Promise<CertificateRow[]>;
  findBySo(so: string): Promise<CertificateRow | null>;
  /** Tra cứu hàng loạt theo danh sách mã `so` (phục vụ xem trước ghi đè thông minh khi Import Excel). */
  findBySoList(soList: readonly string[]): Promise<CertificateRow[]>;
  /** Truy vấn phân trang theo 4 tab đối soát (`all | unsent | accepted | attention`), đợt import, ngày, từ khóa `q`. */
  list(query?: CertificateListQuery): Promise<CertificateListResult>;
  /** Đếm số lượng theo từng nhóm đối soát và trạng thái. */
  countByStatus(filter?: CertificateCountFilter): Promise<ReconcileCounts>;
  /** Cập nhật trạng thái giấy và `server_certificate_id`. */
  updateStatus(
    id: number,
    input: UpdateCertificateStatusInput,
  ): Promise<CertificateRow | null>;
  /** Xóa giấy cục bộ khỏi DB (kéo theo xóa toàn bộ `submissions` của giấy đó). */
  deleteById(id: number): Promise<boolean>;
  /** Khi khởi động server: chuyển mọi giấy đang kẹt ở `sending` về `error` (ARCHITECTURE.md §6). */
  recoverOnStartup(now?: string | Date): Promise<number>;
}

/** Kho lưu trữ lịch sử các lần gửi (`gksk_submissions`). */
export interface SubmissionsRepository {
  create(input: CreateSubmissionInput): Promise<SubmissionRow>;
  update(id: number, input: UpdateSubmissionInput): Promise<SubmissionRow | null>;
  findById(id: number): Promise<SubmissionRow | null>;
  findByMsgId(msgId: string): Promise<SubmissionRow | null>;
  listByCertificateId(certificateId: number): Promise<SubmissionRow[]>;
  findLatestByCertificateId(certificateId: number): Promise<SubmissionRow | null>;
  findLatestByCertificateIds(
    certificateIds: readonly number[],
  ): Promise<Map<number, SubmissionRow>>;
  /**
   * Tìm lần gửi gần nhất của giấy chưa có kết quả (`resultStatus === null`) và cùng `dataSha256`
   * để giữ nguyên `msg_id` & `send_datetime` khi gửi lại sau lỗi mạng (ARCHITECTURE.md §6).
   */
  findPendingByCertificateAndSha(
    certificateId: number,
    dataSha256: string,
  ): Promise<SubmissionRow | null>;
}

// =============================================================================
// Phân hệ 2 — Khai báo Lưu trú & Tạm trú CSLT Bộ Công An (`gksk_cslt_*`)
// =============================================================================

export type CsltCaseLastAction = CsltActionType | 'manual_confirm';

export type CsltSubmissionOperation =
  | 'vn-stay'
  | 'foreign-stay'
  | 'vn-checkout'
  | 'foreign-checkout'
  | 'manual-sync';

export type CsltSubmissionResultStatus = 'sent' | 'failed' | 'skipped';

/** Thông điệp cảnh báo chuẩn khi khôi phục hồ sơ kẹt `sending` lúc khởi động server (CSLT-SPEC.md §4.2). */
export const CSLT_RECOVER_TS_GH_MESSAGE =
  'Tiến trình máy chủ bị gián đoạn khi đang gọi TS/GH — vui lòng kiểm tra lại trên cổng BCA.';

export const CSLT_RECOVER_DECLARE_MESSAGE =
  'Tiến trình máy chủ bị gián đoạn khi đang gửi cổng CSLT — vui lòng kiểm tra trên cổng BCA trước khi đẩy lại để tránh khai báo trùng.';

/** Bản ghi đợt kéo HIS / Import Excel CSLT (`gksk_cslt_batches`). */
export interface CsltBatchRow {
  id: number;
  csltEnv: CsltEnv;
  sourceType: CsltSourceType;
  sourceLabel: string;
  qt: CsltQt;
  fetchedCount: number;
  insertedCount: number;
  updatedCount: number;
  skippedCount: number;
  createdBy: string;
  createdAt: string;
}

export interface CreateCsltBatchInput {
  csltEnv: CsltEnv;
  sourceType: CsltSourceType;
  sourceLabel: string;
  qt: CsltQt;
  fetchedCount?: number;
  insertedCount?: number;
  updatedCount?: number;
  skippedCount?: number;
  createdBy: string;
  createdAt?: string | Date;
}

export interface CsltBatchListFilter {
  csltEnv?: CsltEnv;
  qt?: CsltQt;
}

/** Bản ghi HSBA lưu trú CSLT trong CSDL (`gksk_cslt_cases`). */
export interface CsltCaseRow {
  id: number;
  csltEnv: CsltEnv;
  recordKey: string;
  soBenhAn: string | null;
  qt: CsltQt;
  hoTen: string;
  soGiayTo: string;
  khoaId: number | null;
  tenKhoa: string;
  ngayDenDate: string | null;
  ngayDiDate: string | null;
  caseFields: CsltCaseFields;
  caseFieldsJson: string;
  dataSha256: string;
  status: CsltCaseStatus;
  previousStatus: CsltCaseStatus | null;
  manualEdited: boolean;
  lastAction: CsltCaseLastAction | null;
  lastExtendedTo: string | null;
  lastMessage: string | null;
  csltId: string | null;
  batchId: number | null;
  batchLabel: string | null;
  firstSentAt: string | null;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

/** Dữ liệu đầu vào khi thêm mới hoặc cập nhật HSBA CSLT theo `(cslt_env, record_key)`. */
export interface UpsertCsltCaseInput {
  csltEnv: CsltEnv;
  recordKey: string;
  soBenhAn?: string | null;
  qt: CsltQt;
  hoTen: string;
  soGiayTo?: string;
  khoaId?: number | null;
  tenKhoa?: string;
  ngayDenDate?: string | null;
  ngayDiDate?: string | null;
  caseFields: CsltCaseFields;
  dataSha256: string;
  status: CsltCaseStatus;
  previousStatus?: CsltCaseStatus | null;
  manualEdited?: boolean;
  lastAction?: CsltCaseLastAction | null;
  lastExtendedTo?: string | null;
  lastMessage?: string | null;
  csltId?: string | null;
  batchId?: number | null;
  firstSentAt?: string | Date | null;
  updatedBy: string;
  now?: string | Date;
}

export interface UpsertCsltCaseResult {
  row: CsltCaseRow;
  created: boolean;
}

/** Dữ liệu cập nhật cục bộ HSBA CSLT (sửa nhanh Drawer, đặt ngày đi hàng loạt, kết quả gửi cổng, manual_confirm). */
export interface UpdateCsltCaseInput {
  soBenhAn?: string | null;
  hoTen?: string;
  soGiayTo?: string;
  khoaId?: number | null;
  tenKhoa?: string;
  ngayDenDate?: string | null;
  ngayDiDate?: string | null;
  caseFields?: CsltCaseFields;
  dataSha256?: string;
  status?: CsltCaseStatus;
  previousStatus?: CsltCaseStatus | null;
  manualEdited?: boolean;
  lastAction?: CsltCaseLastAction | null;
  lastExtendedTo?: string | null;
  lastMessage?: string | null;
  csltId?: string | null;
  batchId?: number | null;
  firstSentAt?: string | Date | null;
  updatedBy?: string;
  now?: string | Date;
}

/** Bộ đếm 6 tab đối soát + chi tiết trạng thái trên `/cslt` (CSLT-SPEC.md §7). */
export interface CsltCaseCounts {
  all: number;
  unsent: number;
  sent: number;
  /** Tab "Cần xử lý" (`invalid + failed`). */
  attention: number;
  checked_out: number;
  extended: number;
  invalid: number;
  failed: number;
  sending: number;
}

export interface CsltCaseCountFilter {
  csltEnv: CsltEnv;
  qt?: CsltQt;
  khoaId?: number;
  batchId?: number;
  /** Ngày đến từ (`YYYY-MM-DD`, lọc cột `ngay_den_date`). */
  fromDate?: string;
  /** Ngày đến tới (`YYYY-MM-DD`, lọc cột `ngay_den_date`). */
  toDate?: string;
  /** Từ khóa tìm kiếm trên `so_benh_an`, `record_key`, `ho_ten`, `so_giay_to`, `ten_khoa`. */
  q?: string;
}

export interface CsltCaseListQuery extends CsltCaseCountFilter {
  tab?: CsltTab;
  status?: CsltCaseStatus;
  page?: number;
  pageSize?: number;
}

export interface CsltCaseListResult {
  items: CsltCaseRow[];
  total: number;
  page: number;
  pageSize: number;
  counts: CsltCaseCounts;
}

export interface RecoverCsltStartupResult {
  /** Số bản ghi `sending` có `previous_status ∈ {'sent', 'extended'}` được khôi phục về `previous_status`. */
  restoredPreviousCount: number;
  /** Số bản ghi `sending` còn lại được chuyển về `failed` kèm cảnh báo kiểm tra cổng BCA. */
  markedFailedCount: number;
  /** Tổng số bản ghi được khôi phục. */
  totalRecovered: number;
}

/** Bản ghi lịch sử đẩy cổng / xác nhận thủ công CSLT (`gksk_cslt_submissions`). */
export interface CsltSubmissionRow {
  id: number;
  caseId: number;
  csltEnv: CsltEnv;
  action: CsltCaseLastAction;
  operation: CsltSubmissionOperation;
  httpStatus: number | null;
  apiCode: string | null;
  resultStatus: CsltSubmissionResultStatus;
  csltId: string | null;
  csltUsername: string | null;
  actorUsername: string;
  extendedTo: string | null;
  responseMessage: string | null;
  createdAt: string;
}

export interface CreateCsltSubmissionInput {
  caseId: number;
  csltEnv: CsltEnv;
  action: CsltCaseLastAction;
  operation: CsltSubmissionOperation;
  httpStatus?: number | null;
  apiCode?: string | null;
  resultStatus: CsltSubmissionResultStatus;
  csltId?: string | null;
  csltUsername?: string | null;
  actorUsername: string;
  extendedTo?: string | null;
  responseMessage?: string | null;
  createdAt?: string | Date;
}

/** Kho lưu trữ đợt kéo HIS / Import Excel CSLT (`gksk_cslt_batches`). */
export interface CsltBatchesRepository {
  create(input: CreateCsltBatchInput): Promise<CsltBatchRow>;
  findById(id: number): Promise<CsltBatchRow | null>;
  list(filter?: CsltBatchListFilter): Promise<CsltBatchRow[]>;
}

/** Kho lưu trữ HSBA lưu trú CSLT (`gksk_cslt_cases`). */
export interface CsltCasesRepository {
  upsertByEnvAndKey(input: UpsertCsltCaseInput): Promise<UpsertCsltCaseResult>;
  upsertManyByEnvAndKey(inputs: readonly UpsertCsltCaseInput[]): Promise<{
    inserted: number;
    updated: number;
    rows: CsltCaseRow[];
  }>;
  findById(id: number): Promise<CsltCaseRow | null>;
  findByIds(ids: readonly number[]): Promise<CsltCaseRow[]>;
  findByEnvAndRecordKey(
    csltEnv: CsltEnv,
    recordKey: string,
  ): Promise<CsltCaseRow | null>;
  findByEnvAndRecordKeys(
    csltEnv: CsltEnv,
    recordKeys: readonly string[],
  ): Promise<CsltCaseRow[]>;
  /**
   * Tra cứu khớp theo `(cslt_env, qt, UPPER(so_giay_to), ngay_den_date)` phục vụ
   * Import ngược từ mẫu Excel Cổng BCA không có cột `SoBenhAn` (CSLT-SPEC.md §3.1).
   */
  findByEnvQtDocAndArrival(
    csltEnv: CsltEnv,
    qt: CsltQt,
    soGiayTo: string,
    ngayDenDate: string,
  ): Promise<CsltCaseRow[]>;
  countByStatus(filter: CsltCaseCountFilter): Promise<CsltCaseCounts>;
  list(query: CsltCaseListQuery): Promise<CsltCaseListResult>;
  updateById(id: number, input: UpdateCsltCaseInput): Promise<CsltCaseRow | null>;
  /**
   * Lưu `previous_status = status` và chuyển các bản ghi sang `status = 'sending'`
   * ngay trước khi gửi HTTP thật tới cổng BCA (CSLT-SPEC.md §4.2).
   */
  markSending(
    ids: readonly number[],
    updatedBy: string,
    now?: string | Date,
  ): Promise<number>;
  /** Xóa cục bộ HSBA khỏi DB (kéo theo `ON DELETE CASCADE` xóa `gksk_cslt_submissions`). */
  deleteById(id: number): Promise<boolean>;
  /**
   * Khi server khởi động: khôi phục toàn bộ bản ghi bị kẹt ở `status = 'sending'`:
   * - `previous_status ∈ {'sent', 'extended'}` -> trả về `previous_status` kèm cảnh báo TS/GH.
   * - Còn lại (`'unsent' | 'failed' | 'invalid' | null`) -> chuyển sang `'failed'` kèm cảnh báo chống khai báo trùng.
   */
  recoverCsltOnStartup(now?: string | Date): Promise<RecoverCsltStartupResult>;
}

/** Kho lưu trữ lịch sử đẩy cổng / xác nhận thủ công CSLT (`gksk_cslt_submissions`). */
export interface CsltSubmissionsRepository {
  create(input: CreateCsltSubmissionInput): Promise<CsltSubmissionRow>;
  findById(id: number): Promise<CsltSubmissionRow | null>;
  listByCaseId(caseId: number): Promise<CsltSubmissionRow[]>;
  findLatestByCaseIds(
    caseIds: readonly number[],
  ): Promise<Map<number, CsltSubmissionRow>>;
}

// =============================================================================
// Phân quyền theo Nhóm & Ghi đè từng User — RBAC (`004_rbac.sql`)
// =============================================================================

/** Bản ghi nhóm quyền trong CSDL (`gksk_roles`). */
export interface RoleRow {
  id: number;
  code: string;
  name: string;
  description: string;
  isSystem: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Bản ghi nhóm quyền kèm danh sách quyền (`gksk_role_permissions`) và số thành viên (`gksk_user_roles`). */
export interface RoleWithPermissions extends RoleRow {
  permissions: PermissionCode[];
  userCount: number;
}

export interface CreateRoleInput {
  code: string;
  name: string;
  description?: string;
  isSystem?: boolean;
  permissions?: readonly PermissionCode[];
  now?: string | Date;
}

export interface UpdateRoleInput {
  code?: string;
  name?: string;
  description?: string;
  isSystem?: boolean;
  permissions?: readonly PermissionCode[];
  now?: string | Date;
}

/** Một bản ghi ghi đè quyền cá nhân của người dùng (`gksk_user_permissions`). */
export interface UserPermissionOverride {
  permissionCode: PermissionCode;
  effect: PermissionOverrideEffect;
}

/** Toàn bộ thông tin phân quyền gắn với một tài khoản người dùng (`gksk_user_roles` + `gksk_user_permissions`). */
export interface UserAccessRecord {
  userId: number;
  roles: RoleWithPermissions[];
  roleIds: number[];
  overrides: UserPermissionOverride[];
}

/** Kho lưu trữ nhóm quyền, phân quyền từng user và dấu mốc bootstrap (`004_rbac.sql`). */
export interface RolesRepository {
  list(): Promise<RoleWithPermissions[]>;
  findById(id: number): Promise<RoleWithPermissions | null>;
  findByCode(code: string): Promise<RoleWithPermissions | null>;
  create(input: CreateRoleInput): Promise<RoleWithPermissions>;
  update(id: number, input: UpdateRoleInput): Promise<RoleWithPermissions | null>;
  deleteById(id: number): Promise<boolean>;
  setRolePermissions(
    roleId: number,
    permissions: readonly PermissionCode[],
    now?: string | Date,
  ): Promise<RoleWithPermissions | null>;
  getUserAccess(userId: number): Promise<UserAccessRecord>;
  getUserAccessMap(
    userIds?: readonly number[],
  ): Promise<Map<number, UserAccessRecord>>;
  setUserRoles(
    userId: number,
    roleIds: readonly number[],
  ): Promise<RoleWithPermissions[]>;
  setUserPermissionOverrides(
    userId: number,
    overrides: readonly UserPermissionOverride[],
  ): Promise<UserPermissionOverride[]>;
  countUsersInRole(roleId: number): Promise<number>;
  countActiveUsersWithRoleCode(roleCode: string): Promise<number>;
  hasMigrationMarker(version: string): Promise<boolean>;
  markMigrationApplied(version: string, now?: string | Date): Promise<boolean>;
}

/** Giao diện tổng hợp 8 kho dữ liệu (trên 12 bảng `gksk_*`) của hệ thống GKSKLaiXe (ARCHITECTURE.md §5). */
export interface DbRepositories {
  readonly kind: 'in-memory' | 'mssql';
  readonly batches: BatchesRepository;
  readonly certificates: CertificatesRepository;
  readonly submissions: SubmissionsRepository;
  readonly users: UsersRepository;
  readonly csltBatches: CsltBatchesRepository;
  readonly csltCases: CsltCasesRepository;
  readonly csltSubmissions: CsltSubmissionsRepository;
  readonly roles: RolesRepository;
}
