import {
  ALL_PERMISSIONS,
  createEmptyRecord,
  FIELD_ORDER,
  isPermissionCode,
  type CsltCaseFields,
  type CsltCaseStatus,
  type CsltEnv,
  type CsltQt,
  type GkskRecord,
  type PermissionCode,
  type PermissionOverrideEffect,
  type ServerIssue,
} from '@gksk/shared';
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
  type CsltCaseListQuery,
  type CsltCaseListResult,
  type CsltCaseRow,
  type CsltCasesRepository,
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

export function toSafeUserRow(row: UserRow): SafeUserRow {
  return {
    id: row.id,
    username: row.username,
    fullName: row.fullName,
    isActive: row.isActive,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * Kiểm tra và chuẩn hóa danh sách `PermissionCode` (loại trùng, sắp xếp cố định theo `ALL_PERMISSIONS`).
 */
export function normalizePermissionCodeList(
  codes?: readonly PermissionCode[],
): PermissionCode[] {
  if (!codes || codes.length === 0) {
    return [];
  }
  const set = new Set<PermissionCode>();
  for (const raw of codes) {
    if (!isPermissionCode(raw)) {
      throw new Error(`Mã quyền không hợp lệ: ${String(raw)}`);
    }
    set.add(raw);
  }
  return ALL_PERMISSIONS.filter((code) => set.has(code));
}

/**
 * Kiểm tra và chuẩn hóa danh sách ghi đè quyền cá nhân (`allow` | `deny`),
 * loại trùng theo `permissionCode` (nếu trùng khóa thì `deny` thắng `allow`) và sắp xếp theo `ALL_PERMISSIONS`.
 */
export function normalizePermissionOverridesList(
  overrides?: readonly UserPermissionOverride[],
): UserPermissionOverride[] {
  if (!overrides || overrides.length === 0) {
    return [];
  }
  const effectByCode = new Map<PermissionCode, PermissionOverrideEffect>();
  for (const entry of overrides) {
    if (!entry || !isPermissionCode(entry.permissionCode)) {
      throw new Error(
        `Mã quyền ghi đè không hợp lệ: ${String(entry?.permissionCode)}`,
      );
    }
    if (entry.effect !== 'allow' && entry.effect !== 'deny') {
      throw new Error(
        `Vi phạm ràng buộc ck_gksk_user_permissions_effect: effect=${String(entry.effect)}`,
      );
    }
    const prev = effectByCode.get(entry.permissionCode);
    if (prev === 'deny') {
      continue;
    }
    effectByCode.set(entry.permissionCode, entry.effect);
  }

  const out: UserPermissionOverride[] = [];
  for (const code of ALL_PERMISSIONS) {
    const effect = effectByCode.get(code);
    if (effect) {
      out.push({ permissionCode: code, effect });
    }
  }
  return out;
}

export function cloneRoleWithPermissions(
  role: RoleWithPermissions,
): RoleWithPermissions {
  return {
    ...role,
    permissions: [...role.permissions],
  };
}

export function toIsoTimestamp(value?: string | Date | null): string {
  if (!value) {
    return new Date().toISOString();
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : new Date().toISOString();
}

export function parseDateFilterStartIso(fromDate?: string): string | null {
  if (!fromDate || fromDate.trim().length === 0) {
    return null;
  }
  const trimmed = fromDate.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return `${trimmed}T00:00:00.000Z`;
  }
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

export function parseDateFilterEndIso(toDate?: string): string | null {
  if (!toDate || toDate.trim().length === 0) {
    return null;
  }
  const trimmed = toDate.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return `${trimmed}T23:59:59.999Z`;
  }
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

export function cloneGkskRecord(record: GkskRecord): GkskRecord {
  const out = createEmptyRecord();
  for (const tag of FIELD_ORDER) {
    out[tag] = typeof record[tag] === 'string' ? record[tag] : '';
  }
  return out;
}

export function parseFieldsJson(fieldsJson: string): GkskRecord {
  const out = createEmptyRecord();
  try {
    const parsed = JSON.parse(fieldsJson) as Record<string, unknown>;
    if (parsed && typeof parsed === 'object') {
      for (const tag of FIELD_ORDER) {
        const val = parsed[tag];
        out[tag] = typeof val === 'string' ? val : '';
      }
    }
  } catch {
    // Giữ bản ghi rỗng nếu JSON hỏng
  }
  return out;
}

export function parseServerIssuesJson(json: string | null): ServerIssue[] {
  if (!json) {
    return [];
  }
  try {
    const parsed = JSON.parse(json) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    const items: ServerIssue[] = [];
    for (const item of parsed) {
      if (item && typeof item === 'object' && typeof (item as { code?: unknown }).code === 'string') {
        const rawField = (item as { field?: unknown }).field;
        items.push({
          code: (item as { code: string }).code,
          field: typeof rawField === 'string' ? rawField : null,
        });
      }
    }
    return items;
  } catch {
    return [];
  }
}

export function createEmptyReconcileCounts(): ReconcileCounts {
  return {
    all: 0,
    unsent: 0,
    accepted: 0,
    attention: 0,
    ready: 0,
    invalid: 0,
    rejected: 0,
    error: 0,
    sending: 0,
  };
}

export function createEmptyCsltCaseCounts(): CsltCaseCounts {
  return {
    all: 0,
    unsent: 0,
    sent: 0,
    attention: 0,
    checked_out: 0,
    extended: 0,
    invalid: 0,
    failed: 0,
    sending: 0,
  };
}

export function normalizeDateOnlyFilter(raw?: string | null): string | null {
  if (!raw) {
    return null;
  }
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  if (/^\d{4}-\d{2}-\d{2}[T\s]/.test(trimmed)) {
    return trimmed.slice(0, 10);
  }
  return null;
}

export function cloneCsltCaseFields(fields: CsltCaseFields): CsltCaseFields {
  return {
    qt: fields.qt === 0 ? 0 : 291,
    soBenhAn: typeof fields.soBenhAn === 'string' ? fields.soBenhAn : '',
    hoTen: typeof fields.hoTen === 'string' ? fields.hoTen : '',
    gioiTinh: typeof fields.gioiTinh === 'string' ? fields.gioiTinh : '',
    gioiTinhDisplay: typeof fields.gioiTinhDisplay === 'string' ? fields.gioiTinhDisplay : '',
    ngayThangNamSinhStr:
      typeof fields.ngayThangNamSinhStr === 'string' ? fields.ngayThangNamSinhStr : '',
    ngaySinhDisplay: typeof fields.ngaySinhDisplay === 'string' ? fields.ngaySinhDisplay : '',
    loaiNgayThangNamSinh:
      typeof fields.loaiNgayThangNamSinh === 'string' ? fields.loaiNgayThangNamSinh : '',
    ngaySinhDungDenRaw:
      typeof fields.ngaySinhDungDenRaw === 'string' ? fields.ngaySinhDungDenRaw : '',
    quocTich: typeof fields.quocTich === 'string' ? fields.quocTich : '',
    quocTichDisplay: typeof fields.quocTichDisplay === 'string' ? fields.quocTichDisplay : '',
    loaiGiayTo:
      typeof fields.loaiGiayTo === 'number' && Number.isFinite(fields.loaiGiayTo)
        ? fields.loaiGiayTo
        : null,
    loaiGiayToDisplay:
      typeof fields.loaiGiayToDisplay === 'string' ? fields.loaiGiayToDisplay : '',
    tenGiayToKhac: typeof fields.tenGiayToKhac === 'string' ? fields.tenGiayToKhac : '',
    soGiayTo: typeof fields.soGiayTo === 'string' ? fields.soGiayTo : '',
    soHoChieu: typeof fields.soHoChieu === 'string' ? fields.soHoChieu : '',
    soDienThoai: typeof fields.soDienThoai === 'string' ? fields.soDienThoai : '',
    noiCuTru:
      typeof fields.noiCuTru === 'number' && Number.isFinite(fields.noiCuTru)
        ? fields.noiCuTru
        : null,
    noiCuTruDisplay: typeof fields.noiCuTruDisplay === 'string' ? fields.noiCuTruDisplay : '',
    maTT: typeof fields.maTT === 'string' ? fields.maTT : '',
    tinhDisplay: typeof fields.tinhDisplay === 'string' ? fields.tinhDisplay : '',
    maPX: typeof fields.maPX === 'string' ? fields.maPX : '',
    xaDisplay: typeof fields.xaDisplay === 'string' ? fields.xaDisplay : '',
    diaChi: typeof fields.diaChi === 'string' ? fields.diaChi : '',
    ngayDenCsltStr: typeof fields.ngayDenCsltStr === 'string' ? fields.ngayDenCsltStr : '',
    ngayDiDuKienStr: typeof fields.ngayDiDuKienStr === 'string' ? fields.ngayDiDuKienStr : '',
    ngayTraPhongStr: typeof fields.ngayTraPhongStr === 'string' ? fields.ngayTraPhongStr : '',
    thoiHanTamTruStr: typeof fields.thoiHanTamTruStr === 'string' ? fields.thoiHanTamTruStr : '',
    soPhong: typeof fields.soPhong === 'string' ? fields.soPhong : '',
    lyDoCuTru:
      typeof fields.lyDoCuTru === 'number' && Number.isFinite(fields.lyDoCuTru)
        ? fields.lyDoCuTru
        : null,
    lyDoCuTruDisplay: typeof fields.lyDoCuTruDisplay === 'string' ? fields.lyDoCuTruDisplay : '',
    lyDoChiTiet: typeof fields.lyDoChiTiet === 'string' ? fields.lyDoChiTiet : '',
    ghiChu: typeof fields.ghiChu === 'string' ? fields.ghiChu : '',
    ...(typeof fields.anhHoChieuB64 === 'string' ? { anhHoChieuB64: fields.anhHoChieuB64 } : {}),
    ...(typeof fields.anhTruocB64 === 'string' ? { anhTruocB64: fields.anhTruocB64 } : {}),
    ...(typeof fields.anhSauB64 === 'string' ? { anhSauB64: fields.anhSauB64 } : {}),
  };
}

export function parseCsltCaseFieldsJson(json: string, fallbackQt: CsltQt = 291): CsltCaseFields {
  try {
    const parsed = JSON.parse(json) as Partial<CsltCaseFields> | null;
    if (parsed && typeof parsed === 'object') {
      const qtVal: CsltQt = parsed.qt === 0 ? 0 : parsed.qt === 291 ? 291 : fallbackQt;
      return cloneCsltCaseFields({
        qt: qtVal,
        soBenhAn: parsed.soBenhAn ?? '',
        hoTen: parsed.hoTen ?? '',
        gioiTinh: parsed.gioiTinh ?? '',
        gioiTinhDisplay: parsed.gioiTinhDisplay ?? '',
        ngayThangNamSinhStr: parsed.ngayThangNamSinhStr ?? '',
        ngaySinhDisplay: parsed.ngaySinhDisplay ?? '',
        loaiNgayThangNamSinh: parsed.loaiNgayThangNamSinh ?? '',
        ngaySinhDungDenRaw: parsed.ngaySinhDungDenRaw ?? '',
        quocTich: parsed.quocTich ?? '',
        quocTichDisplay: parsed.quocTichDisplay ?? '',
        loaiGiayTo: parsed.loaiGiayTo ?? null,
        loaiGiayToDisplay: parsed.loaiGiayToDisplay ?? '',
        tenGiayToKhac: parsed.tenGiayToKhac ?? '',
        soGiayTo: parsed.soGiayTo ?? '',
        soHoChieu: parsed.soHoChieu ?? '',
        soDienThoai: parsed.soDienThoai ?? '',
        noiCuTru: parsed.noiCuTru ?? null,
        noiCuTruDisplay: parsed.noiCuTruDisplay ?? '',
        maTT: parsed.maTT ?? '',
        tinhDisplay: parsed.tinhDisplay ?? '',
        maPX: parsed.maPX ?? '',
        xaDisplay: parsed.xaDisplay ?? '',
        diaChi: parsed.diaChi ?? '',
        ngayDenCsltStr: parsed.ngayDenCsltStr ?? '',
        ngayDiDuKienStr: parsed.ngayDiDuKienStr ?? '',
        ngayTraPhongStr: parsed.ngayTraPhongStr ?? '',
        thoiHanTamTruStr: parsed.thoiHanTamTruStr ?? '',
        soPhong: parsed.soPhong ?? '',
        lyDoCuTru: parsed.lyDoCuTru ?? null,
        lyDoCuTruDisplay: parsed.lyDoCuTruDisplay ?? '',
        lyDoChiTiet: parsed.lyDoChiTiet ?? '',
        ghiChu: parsed.ghiChu ?? '',
        ...(typeof parsed.anhHoChieuB64 === 'string'
          ? { anhHoChieuB64: parsed.anhHoChieuB64 }
          : {}),
        ...(typeof parsed.anhTruocB64 === 'string' ? { anhTruocB64: parsed.anhTruocB64 } : {}),
        ...(typeof parsed.anhSauB64 === 'string' ? { anhSauB64: parsed.anhSauB64 } : {}),
      });
    }
  } catch {
    // Giữ bản ghi rỗng nếu JSON hỏng
  }
  return cloneCsltCaseFields({
    qt: fallbackQt,
    soBenhAn: '',
    hoTen: '',
    gioiTinh: '',
    gioiTinhDisplay: '',
    ngayThangNamSinhStr: '',
    ngaySinhDisplay: '',
    loaiNgayThangNamSinh: '',
    ngaySinhDungDenRaw: '',
    quocTich: '',
    quocTichDisplay: '',
    loaiGiayTo: null,
    loaiGiayToDisplay: '',
    tenGiayToKhac: '',
    soGiayTo: '',
    soHoChieu: '',
    soDienThoai: '',
    noiCuTru: null,
    noiCuTruDisplay: '',
    maTT: '',
    tinhDisplay: '',
    maPX: '',
    xaDisplay: '',
    diaChi: '',
    ngayDenCsltStr: '',
    ngayDiDuKienStr: '',
    ngayTraPhongStr: '',
    thoiHanTamTruStr: '',
    soPhong: '',
    lyDoCuTru: null,
    lyDoCuTruDisplay: '',
    lyDoChiTiet: '',
    ghiChu: '',
  });
}

function makeCsltEnvKey(csltEnv: CsltEnv, recordKey: string): string {
  return `${csltEnv}|${recordKey}`;
}

function cloneCsltCaseRow(row: CsltCaseRow): CsltCaseRow {
  return {
    ...row,
    caseFields: cloneCsltCaseFields(row.caseFields),
  };
}

function matchesBaseCsltCaseFilter(row: CsltCaseRow, filter: CsltCaseCountFilter): boolean {
  if (row.csltEnv !== filter.csltEnv) {
    return false;
  }

  if (filter.qt !== undefined && row.qt !== filter.qt) {
    return false;
  }

  if (filter.khoaId !== undefined && row.khoaId !== filter.khoaId) {
    return false;
  }

  if (filter.batchId !== undefined && row.batchId !== filter.batchId) {
    return false;
  }

  const fromYmd = normalizeDateOnlyFilter(filter.fromDate);
  if (fromYmd && (!row.ngayDenDate || row.ngayDenDate < fromYmd)) {
    return false;
  }

  const toYmd = normalizeDateOnlyFilter(filter.toDate);
  if (toYmd && (!row.ngayDenDate || row.ngayDenDate > toYmd)) {
    return false;
  }

  if (filter.q && filter.q.trim().length > 0) {
    const qLower = filter.q.trim().toLowerCase();
    const soBaMatch = (row.soBenhAn ?? '').toLowerCase().includes(qLower);
    const keyMatch = row.recordKey.toLowerCase().includes(qLower);
    const nameMatch = row.hoTen.toLowerCase().includes(qLower);
    const docMatch = row.soGiayTo.toLowerCase().includes(qLower);
    const khoaMatch = row.tenKhoa.toLowerCase().includes(qLower);
    if (!soBaMatch && !keyMatch && !nameMatch && !docMatch && !khoaMatch) {
      return false;
    }
  }

  return true;
}

function matchesCsltTabAndStatus(row: CsltCaseRow, query: CsltCaseListQuery): boolean {
  const tab = query.tab ?? 'all';
  if (tab === 'unsent' && row.status !== 'unsent') {
    return false;
  }
  if (tab === 'sent' && row.status !== 'sent') {
    return false;
  }
  if (tab === 'attention' && row.status !== 'invalid' && row.status !== 'failed') {
    return false;
  }
  if (tab === 'checked_out' && row.status !== 'checked_out') {
    return false;
  }
  if (tab === 'extended' && row.status !== 'extended') {
    return false;
  }

  if (query.status !== undefined && row.status !== query.status) {
    return false;
  }

  return true;
}

function cloneCertificateRow(row: CertificateRow): CertificateRow {
  return {
    ...row,
    fields: cloneGkskRecord(row.fields),
  };
}

function cloneSubmissionRow(row: SubmissionRow): SubmissionRow {
  return {
    ...row,
    errors: row.errors.map((e) => ({ ...e })),
    warnings: row.warnings.map((w) => ({ ...w })),
  };
}

function matchesBaseCertificateFilter(
  row: CertificateRow,
  filter?: CertificateCountFilter,
): boolean {
  if (!filter) {
    return true;
  }

  if (filter.batchId !== undefined && row.batchId !== filter.batchId) {
    return false;
  }

  const fromIso = parseDateFilterStartIso(filter.fromDate);
  if (fromIso && Date.parse(row.createdAt) < Date.parse(fromIso)) {
    return false;
  }

  const toIso = parseDateFilterEndIso(filter.toDate);
  if (toIso && Date.parse(row.createdAt) > Date.parse(toIso)) {
    return false;
  }

  if (filter.q && filter.q.trim().length > 0) {
    const qLower = filter.q.trim().toLowerCase();
    const soMatch = row.so.toLowerCase().includes(qLower);
    const hotenMatch = row.fields.HOTEN.toLowerCase().includes(qLower);
    const idMatch = row.fields.SOCMND_PASSPORT.toLowerCase().includes(qLower);
    if (!soMatch && !hotenMatch && !idMatch) {
      return false;
    }
  }

  return true;
}

function matchesTabAndStatus(
  row: CertificateRow,
  query?: CertificateListQuery,
): boolean {
  const tab = query?.tab ?? 'all';
  if (tab === 'unsent' && row.status !== 'ready') {
    return false;
  }
  if (tab === 'accepted' && row.status !== 'accepted') {
    return false;
  }
  if (
    tab === 'attention' &&
    row.status !== 'invalid' &&
    row.status !== 'rejected' &&
    row.status !== 'error'
  ) {
    return false;
  }

  if (query?.status !== undefined && row.status !== query.status) {
    return false;
  }

  return true;
}

/**
 * Cài đặt `DbRepositories` lưu trữ hoàn toàn trong bộ nhớ RAM (`InMemoryRepositories`).
 * Dùng mặc định cho toàn bộ `npm test` để chạy nhanh và tuyệt đối không chạm vào MSSQL đang vận hành.
 */
export class InMemoryRepositories implements DbRepositories {
  public readonly kind = 'in-memory' as const;
  public readonly batches: BatchesRepository;
  public readonly certificates: CertificatesRepository;
  public readonly submissions: SubmissionsRepository;
  public readonly users: UsersRepository;
  public readonly csltBatches: CsltBatchesRepository;
  public readonly csltCases: CsltCasesRepository;
  public readonly csltSubmissions: CsltSubmissionsRepository;
  public readonly roles: RolesRepository;

  private nextBatchId = 1;
  private nextCertificateId = 1;
  private nextSubmissionId = 1;
  private nextUserId = 1;
  private nextCsltBatchId = 1;
  private nextCsltCaseId = 1;
  private nextCsltSubmissionId = 1;
  private nextRoleId = 1;

  private readonly batchStore = new Map<number, ImportBatchRow>();
  private readonly certificateStore = new Map<number, CertificateRow>();
  private readonly certificateIdBySo = new Map<string, number>();
  private readonly submissionStore = new Map<number, SubmissionRow>();
  private readonly submissionIdByMsgId = new Map<string, number>();
  private readonly userStore = new Map<number, UserRow>();
  private readonly userIdByUsernameLower = new Map<string, number>();
  private readonly csltBatchStore = new Map<number, CsltBatchRow>();
  private readonly csltCaseStore = new Map<number, CsltCaseRow>();
  private readonly csltCaseIdByEnvKey = new Map<string, number>();
  private readonly csltSubmissionStore = new Map<number, CsltSubmissionRow>();
  private readonly roleStore = new Map<number, RoleRow>();
  private readonly roleIdByCodeLower = new Map<string, number>();
  private readonly rolePermissionsStore = new Map<number, Set<PermissionCode>>();
  private readonly userRolesStore = new Map<number, Set<number>>();
  private readonly userPermissionsStore = new Map<
    number,
    Map<PermissionCode, PermissionOverrideEffect>
  >();
  private readonly migrationMarkers = new Map<string, string>();

  constructor() {
    this.users = {
      findByUsername: async (username: string): Promise<UserRow | null> => {
        const key = username.trim().toLowerCase();
        if (!key) {
          return null;
        }
        const id = this.userIdByUsernameLower.get(key);
        if (id === undefined) {
          return null;
        }
        const row = this.userStore.get(id);
        return row ? { ...row } : null;
      },

      findById: async (id: number): Promise<UserRow | null> => {
        const row = this.userStore.get(id);
        return row ? { ...row } : null;
      },

      list: async (): Promise<SafeUserRow[]> => {
        return Array.from(this.userStore.values())
          .sort((a, b) => a.id - b.id)
          .map(toSafeUserRow);
      },

      upsertByUsername: async (
        input: UpsertUserInput,
      ): Promise<{ row: SafeUserRow; created: boolean }> => {
        const cleanUsername = input.username.trim();
        if (!cleanUsername) {
          throw new Error('Tên đăng nhập (username) không được để trống.');
        }
        const lowerKey = cleanUsername.toLowerCase();
        const nowIso = toIsoTimestamp(input.now);
        const existingId = this.userIdByUsernameLower.get(lowerKey);

        if (existingId !== undefined) {
          const existing = this.userStore.get(existingId);
          if (existing) {
            const updated: UserRow = {
              ...existing,
              username: cleanUsername,
              passwordHash: input.passwordHash,
              fullName:
                input.fullName !== undefined
                  ? input.fullName.trim()
                  : existing.fullName,
              isActive:
                input.isActive !== undefined ? input.isActive : existing.isActive,
              updatedAt: nowIso,
            };
            this.userStore.set(existingId, updated);
            return {
              row: toSafeUserRow(updated),
              created: false,
            };
          }
        }

        const id = this.nextUserId++;
        const newRow: UserRow = {
          id,
          username: cleanUsername,
          passwordHash: input.passwordHash,
          fullName: (input.fullName ?? '').trim(),
          isActive: input.isActive ?? true,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        this.userStore.set(id, newRow);
        this.userIdByUsernameLower.set(lowerKey, id);
        return {
          row: toSafeUserRow(newRow),
          created: true,
        };
      },

      updatePassword: async (
        id: number,
        passwordHash: string,
        now?: string | Date,
      ): Promise<SafeUserRow | null> => {
        const existing = this.userStore.get(id);
        if (!existing) {
          return null;
        }
        const updated: UserRow = {
          ...existing,
          passwordHash,
          updatedAt: toIsoTimestamp(now),
        };
        this.userStore.set(id, updated);
        return toSafeUserRow(updated);
      },

      updateActiveStatus: async (
        id: number,
        isActive: boolean,
        now?: string | Date,
      ): Promise<SafeUserRow | null> => {
        const existing = this.userStore.get(id);
        if (!existing) {
          return null;
        }
        const updated: UserRow = {
          ...existing,
          isActive,
          updatedAt: toIsoTimestamp(now),
        };
        this.userStore.set(id, updated);
        return toSafeUserRow(updated);
      },

      deleteById: async (id: number): Promise<boolean> => {
        const existing = this.userStore.get(id);
        if (!existing) {
          return false;
        }
        this.userStore.delete(id);
        this.userIdByUsernameLower.delete(existing.username.toLowerCase());
        // ON DELETE CASCADE cho gksk_user_roles & gksk_user_permissions
        this.userRolesStore.delete(id);
        this.userPermissionsStore.delete(id);
        return true;
      },
    };

    this.batches = {
      create: async (input: CreateImportBatchInput): Promise<ImportBatchRow> => {
        const id = this.nextBatchId++;
        const row: ImportBatchRow = {
          id,
          filename: input.filename.trim(),
          rowCount: input.rowCount,
          createdAt: toIsoTimestamp(input.createdAt),
        };
        this.batchStore.set(id, row);
        return { ...row };
      },

      findById: async (id: number): Promise<ImportBatchRow | null> => {
        const found = this.batchStore.get(id);
        return found ? { ...found } : null;
      },

      list: async (): Promise<ImportBatchRow[]> => {
        return Array.from(this.batchStore.values())
          .sort((a, b) => b.id - a.id)
          .map((row) => ({ ...row }));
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

        const nowIso = toIsoTimestamp(input.now);
        const cleanFields = cloneGkskRecord(input.fields);
        const fieldsJson = JSON.stringify(cleanFields);
        const existingId = this.certificateIdBySo.get(cleanSo);

        if (existingId !== undefined) {
          const existing = this.certificateStore.get(existingId);
          if (existing) {
            const nextBatchId =
              input.batchId !== undefined ? input.batchId : existing.batchId;
            const nextBatchFilename =
              nextBatchId !== null
                ? (this.batchStore.get(nextBatchId)?.filename ?? null)
                : null;

            const updatedRow: CertificateRow = {
              ...existing,
              so: cleanSo,
              fields: cleanFields,
              fieldsJson,
              dataSha256: input.dataSha256,
              status: input.status,
              batchId: nextBatchId,
              batchFilename: nextBatchFilename,
              excelRowNumber:
                input.excelRowNumber !== undefined
                  ? input.excelRowNumber
                  : existing.excelRowNumber,
              serverCertificateId:
                input.serverCertificateId !== undefined
                  ? input.serverCertificateId
                  : existing.serverCertificateId,
              updatedAt: nowIso,
            };
            this.certificateStore.set(existingId, updatedRow);
            return {
              row: cloneCertificateRow(updatedRow),
              created: false,
            };
          }
        }

        const id = this.nextCertificateId++;
        const batchId = input.batchId ?? null;
        const batchFilename =
          batchId !== null ? (this.batchStore.get(batchId)?.filename ?? null) : null;

        const newRow: CertificateRow = {
          id,
          so: cleanSo,
          fields: cleanFields,
          fieldsJson,
          dataSha256: input.dataSha256,
          status: input.status,
          batchId,
          batchFilename,
          excelRowNumber: input.excelRowNumber ?? null,
          serverCertificateId: input.serverCertificateId ?? null,
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        this.certificateStore.set(id, newRow);
        this.certificateIdBySo.set(cleanSo, id);

        return {
          row: cloneCertificateRow(newRow),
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
        const row = this.certificateStore.get(id);
        return row ? this.withBatchFilename(row) : null;
      },

      findByIds: async (ids: readonly number[]): Promise<CertificateRow[]> => {
        const rows: CertificateRow[] = [];
        for (const id of ids) {
          const row = this.certificateStore.get(id);
          if (row) {
            rows.push(this.withBatchFilename(row));
          }
        }
        return rows;
      },

      findBySo: async (so: string): Promise<CertificateRow | null> => {
        const id = this.certificateIdBySo.get(so.trim());
        if (id === undefined) {
          return null;
        }
        const row = this.certificateStore.get(id);
        return row ? this.withBatchFilename(row) : null;
      },

      findBySoList: async (soList: readonly string[]): Promise<CertificateRow[]> => {
        const uniqueSos = new Set(
          soList.map((s) => s.trim()).filter((s) => s.length > 0),
        );
        const result: CertificateRow[] = [];
        for (const so of uniqueSos) {
          const id = this.certificateIdBySo.get(so);
          if (id !== undefined) {
            const row = this.certificateStore.get(id);
            if (row) {
              result.push(this.withBatchFilename(row));
            }
          }
        }
        return result.sort((a, b) => a.id - b.id);
      },

      countByStatus: async (
        filter?: CertificateCountFilter,
      ): Promise<ReconcileCounts> => {
        const counts = createEmptyReconcileCounts();
        for (const row of this.certificateStore.values()) {
          if (!matchesBaseCertificateFilter(row, filter)) {
            continue;
          }
          counts.all += 1;
          counts[row.status] += 1;
        }
        counts.unsent = counts.ready;
        counts.attention = counts.invalid + counts.rejected + counts.error;
        return counts;
      },

      list: async (query?: CertificateListQuery): Promise<CertificateListResult> => {
        const page = Math.max(1, Math.floor(query?.page ?? 1));
        const pageSize = Math.min(1000, Math.max(1, Math.floor(query?.pageSize ?? 50)));

        const counts = await this.certificates.countByStatus(query);
        const matched: CertificateRow[] = [];

        for (const row of this.certificateStore.values()) {
          if (!matchesBaseCertificateFilter(row, query)) {
            continue;
          }
          if (!matchesTabAndStatus(row, query)) {
            continue;
          }
          matched.push(this.withBatchFilename(row));
        }

        matched.sort((a, b) => b.id - a.id);

        const total = matched.length;
        const offset = (page - 1) * pageSize;
        const items = matched.slice(offset, offset + pageSize);

        return {
          items,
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
        const existing = this.certificateStore.get(id);
        if (!existing) {
          return null;
        }

        const updated: CertificateRow = {
          ...existing,
          status: input.status,
          serverCertificateId:
            input.serverCertificateId !== undefined
              ? input.serverCertificateId
              : existing.serverCertificateId,
          updatedAt: toIsoTimestamp(input.now),
        };
        this.certificateStore.set(id, updated);
        return this.withBatchFilename(updated);
      },

      deleteById: async (id: number): Promise<boolean> => {
        const existing = this.certificateStore.get(id);
        if (!existing) {
          return false;
        }

        this.certificateStore.delete(id);
        this.certificateIdBySo.delete(existing.so);

        // ON DELETE CASCADE cho gksk_submissions
        for (const [subId, subRow] of this.submissionStore.entries()) {
          if (subRow.certificateId === id) {
            this.submissionStore.delete(subId);
            this.submissionIdByMsgId.delete(subRow.msgId);
          }
        }

        return true;
      },

      recoverOnStartup: async (now?: string | Date): Promise<number> => {
        const nowIso = toIsoTimestamp(now);
        let recovered = 0;
        for (const [id, row] of this.certificateStore.entries()) {
          if (row.status === 'sending') {
            this.certificateStore.set(id, {
              ...row,
              status: 'error',
              updatedAt: nowIso,
            });
            recovered += 1;
          }
        }
        return recovered;
      },
    };

    this.submissions = {
      create: async (input: CreateSubmissionInput): Promise<SubmissionRow> => {
        if (!this.certificateStore.has(input.certificateId)) {
          throw new Error(
            `Không tìm thấy certificate_id=${input.certificateId} khi tạo submission.`,
          );
        }
        const cleanMsgId = input.msgId.trim();
        if (this.submissionIdByMsgId.has(cleanMsgId)) {
          throw new Error(`Vi phạm ràng buộc ux_gksk_sub_msg_id: trùng msg_id=${cleanMsgId}`);
        }

        const id = this.nextSubmissionId++;
        const errors = input.errors ? input.errors.map((e) => ({ ...e })) : [];
        const warnings = input.warnings ? input.warnings.map((w) => ({ ...w })) : [];

        const row: SubmissionRow = {
          id,
          certificateId: input.certificateId,
          msgId: cleanMsgId,
          sendDatetime: input.sendDatetime,
          dataSha256: input.dataSha256,
          attempts: input.attempts ?? 0,
          httpStatus: input.httpStatus ?? null,
          resCode: input.resCode ?? null,
          resultStatus: input.resultStatus ?? null,
          serverSubmissionId: input.serverSubmissionId ?? null,
          errors,
          errorsJson: input.errors !== undefined && input.errors !== null ? JSON.stringify(errors) : null,
          warnings,
          warningsJson:
            input.warnings !== undefined && input.warnings !== null
              ? JSON.stringify(warnings)
              : null,
          lastError: input.lastError ?? null,
          createdAt: toIsoTimestamp(input.createdAt),
          finishedAt: input.finishedAt ? toIsoTimestamp(input.finishedAt) : null,
        };

        this.submissionStore.set(id, row);
        this.submissionIdByMsgId.set(cleanMsgId, id);
        return cloneSubmissionRow(row);
      },

      update: async (
        id: number,
        input: UpdateSubmissionInput,
      ): Promise<SubmissionRow | null> => {
        const existing = this.submissionStore.get(id);
        if (!existing) {
          return null;
        }

        let nextMsgId = existing.msgId;
        if (input.msgId !== undefined) {
          const cleanNextMsgId = input.msgId.trim();
          const conflictId = this.submissionIdByMsgId.get(cleanNextMsgId);
          if (conflictId !== undefined && conflictId !== id) {
            throw new Error(
              `Vi phạm ràng buộc ux_gksk_sub_msg_id: trùng msg_id=${cleanNextMsgId}`,
            );
          }
          this.submissionIdByMsgId.delete(existing.msgId);
          this.submissionIdByMsgId.set(cleanNextMsgId, id);
          nextMsgId = cleanNextMsgId;
        }

        const nextErrors =
          input.errors !== undefined
            ? input.errors
              ? input.errors.map((e) => ({ ...e }))
              : []
            : existing.errors;
        const nextErrorsJson =
          input.errors !== undefined
            ? input.errors !== null
              ? JSON.stringify(nextErrors)
              : null
            : existing.errorsJson;

        const nextWarnings =
          input.warnings !== undefined
            ? input.warnings
              ? input.warnings.map((w) => ({ ...w }))
              : []
            : existing.warnings;
        const nextWarningsJson =
          input.warnings !== undefined
            ? input.warnings !== null
              ? JSON.stringify(nextWarnings)
              : null
            : existing.warningsJson;

        const updated: SubmissionRow = {
          ...existing,
          msgId: nextMsgId,
          sendDatetime: input.sendDatetime ?? existing.sendDatetime,
          attempts: input.attempts ?? existing.attempts,
          httpStatus:
            input.httpStatus !== undefined ? input.httpStatus : existing.httpStatus,
          resCode: input.resCode !== undefined ? input.resCode : existing.resCode,
          resultStatus:
            input.resultStatus !== undefined ? input.resultStatus : existing.resultStatus,
          serverSubmissionId:
            input.serverSubmissionId !== undefined
              ? input.serverSubmissionId
              : existing.serverSubmissionId,
          errors: nextErrors,
          errorsJson: nextErrorsJson,
          warnings: nextWarnings,
          warningsJson: nextWarningsJson,
          lastError:
            input.lastError !== undefined ? input.lastError : existing.lastError,
          finishedAt:
            input.finishedAt !== undefined
              ? input.finishedAt
                ? toIsoTimestamp(input.finishedAt)
                : null
              : existing.finishedAt,
        };

        this.submissionStore.set(id, updated);
        return cloneSubmissionRow(updated);
      },

      findById: async (id: number): Promise<SubmissionRow | null> => {
        const row = this.submissionStore.get(id);
        return row ? cloneSubmissionRow(row) : null;
      },

      findByMsgId: async (msgId: string): Promise<SubmissionRow | null> => {
        const id = this.submissionIdByMsgId.get(msgId.trim());
        if (id === undefined) {
          return null;
        }
        const row = this.submissionStore.get(id);
        return row ? cloneSubmissionRow(row) : null;
      },

      listByCertificateId: async (certificateId: number): Promise<SubmissionRow[]> => {
        const rows: SubmissionRow[] = [];
        for (const row of this.submissionStore.values()) {
          if (row.certificateId === certificateId) {
            rows.push(cloneSubmissionRow(row));
          }
        }
        return rows.sort((a, b) => b.id - a.id);
      },

      findLatestByCertificateId: async (
        certificateId: number,
      ): Promise<SubmissionRow | null> => {
        const list = await this.submissions.listByCertificateId(certificateId);
        return list[0] ?? null;
      },

      findLatestByCertificateIds: async (
        certificateIds: readonly number[],
      ): Promise<Map<number, SubmissionRow>> => {
        const idSet = new Set(certificateIds);
        const latestMap = new Map<number, SubmissionRow>();
        const allSorted = Array.from(this.submissionStore.values()).sort(
          (a, b) => b.id - a.id,
        );
        for (const sub of allSorted) {
          if (idSet.has(sub.certificateId) && !latestMap.has(sub.certificateId)) {
            latestMap.set(sub.certificateId, cloneSubmissionRow(sub));
          }
        }
        return latestMap;
      },

      findPendingByCertificateAndSha: async (
        certificateId: number,
        dataSha256: string,
      ): Promise<SubmissionRow | null> => {
        const list = await this.submissions.listByCertificateId(certificateId);
        const pending = list.find(
          (sub) => sub.resultStatus === null && sub.dataSha256 === dataSha256,
        );
        return pending ?? null;
      },
    };

    this.csltBatches = {
      create: async (input: CreateCsltBatchInput): Promise<CsltBatchRow> => {
        const id = this.nextCsltBatchId++;
        const row: CsltBatchRow = {
          id,
          csltEnv: input.csltEnv,
          sourceType: input.sourceType,
          sourceLabel: input.sourceLabel.trim(),
          qt: input.qt,
          fetchedCount: input.fetchedCount ?? 0,
          insertedCount: input.insertedCount ?? 0,
          updatedCount: input.updatedCount ?? 0,
          skippedCount: input.skippedCount ?? 0,
          createdBy: input.createdBy.trim(),
          createdAt: toIsoTimestamp(input.createdAt),
        };
        this.csltBatchStore.set(id, row);
        return { ...row };
      },

      findById: async (id: number): Promise<CsltBatchRow | null> => {
        const found = this.csltBatchStore.get(id);
        return found ? { ...found } : null;
      },

      list: async (filter?: CsltBatchListFilter): Promise<CsltBatchRow[]> => {
        const rows: CsltBatchRow[] = [];
        for (const row of this.csltBatchStore.values()) {
          if (filter?.csltEnv !== undefined && row.csltEnv !== filter.csltEnv) {
            continue;
          }
          if (filter?.qt !== undefined && row.qt !== filter.qt) {
            continue;
          }
          rows.push({ ...row });
        }
        return rows.sort((a, b) => b.id - a.id);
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

        const nowIso = toIsoTimestamp(input.now);
        const cleanFields = cloneCsltCaseFields(input.caseFields);
        const caseFieldsJson = JSON.stringify(cleanFields);
        const envKey = makeCsltEnvKey(input.csltEnv, cleanKey);
        const existingId = this.csltCaseIdByEnvKey.get(envKey);

        if (existingId !== undefined) {
          const existing = this.csltCaseStore.get(existingId);
          if (existing) {
            const nextBatchId =
              input.batchId !== undefined ? input.batchId : existing.batchId;
            const nextBatchLabel =
              nextBatchId !== null
                ? (this.csltBatchStore.get(nextBatchId)?.sourceLabel ?? null)
                : null;
            const nextFirstSentAt =
              input.firstSentAt !== undefined
                ? input.firstSentAt
                  ? toIsoTimestamp(input.firstSentAt)
                  : null
                : existing.firstSentAt;

            const updatedRow: CsltCaseRow = {
              ...existing,
              soBenhAn:
                input.soBenhAn !== undefined
                  ? (input.soBenhAn?.trim() || null)
                  : existing.soBenhAn,
              qt: input.qt,
              hoTen: input.hoTen.trim(),
              soGiayTo:
                input.soGiayTo !== undefined ? input.soGiayTo.trim() : existing.soGiayTo,
              khoaId: input.khoaId !== undefined ? input.khoaId : existing.khoaId,
              tenKhoa:
                input.tenKhoa !== undefined ? input.tenKhoa.trim() : existing.tenKhoa,
              ngayDenDate:
                input.ngayDenDate !== undefined
                  ? normalizeDateOnlyFilter(input.ngayDenDate)
                  : existing.ngayDenDate,
              ngayDiDate:
                input.ngayDiDate !== undefined
                  ? normalizeDateOnlyFilter(input.ngayDiDate)
                  : existing.ngayDiDate,
              caseFields: cleanFields,
              caseFieldsJson,
              dataSha256: input.dataSha256,
              status: input.status,
              previousStatus:
                input.previousStatus !== undefined
                  ? input.previousStatus
                  : existing.previousStatus,
              manualEdited:
                input.manualEdited !== undefined
                  ? input.manualEdited
                  : existing.manualEdited,
              lastAction:
                input.lastAction !== undefined ? input.lastAction : existing.lastAction,
              lastExtendedTo:
                input.lastExtendedTo !== undefined
                  ? input.lastExtendedTo
                  : existing.lastExtendedTo,
              lastMessage:
                input.lastMessage !== undefined ? input.lastMessage : existing.lastMessage,
              csltId: input.csltId !== undefined ? input.csltId : existing.csltId,
              batchId: nextBatchId,
              batchLabel: nextBatchLabel,
              firstSentAt: nextFirstSentAt,
              updatedBy: input.updatedBy.trim(),
              updatedAt: nowIso,
            };

            this.csltCaseStore.set(existingId, updatedRow);
            return {
              row: this.withCsltBatchLabel(updatedRow),
              created: false,
            };
          }
        }

        const id = this.nextCsltCaseId++;
        const batchId = input.batchId ?? null;
        const batchLabel =
          batchId !== null ? (this.csltBatchStore.get(batchId)?.sourceLabel ?? null) : null;

        const newRow: CsltCaseRow = {
          id,
          csltEnv: input.csltEnv,
          recordKey: cleanKey,
          soBenhAn: input.soBenhAn?.trim() || null,
          qt: input.qt,
          hoTen: input.hoTen.trim(),
          soGiayTo: (input.soGiayTo ?? '').trim(),
          khoaId: input.khoaId ?? null,
          tenKhoa: (input.tenKhoa ?? '').trim(),
          ngayDenDate: normalizeDateOnlyFilter(input.ngayDenDate),
          ngayDiDate: normalizeDateOnlyFilter(input.ngayDiDate),
          caseFields: cleanFields,
          caseFieldsJson,
          dataSha256: input.dataSha256,
          status: input.status,
          previousStatus: input.previousStatus ?? null,
          manualEdited: input.manualEdited ?? false,
          lastAction: input.lastAction ?? null,
          lastExtendedTo: input.lastExtendedTo ?? null,
          lastMessage: input.lastMessage ?? null,
          csltId: input.csltId ?? null,
          batchId,
          batchLabel,
          firstSentAt: input.firstSentAt ? toIsoTimestamp(input.firstSentAt) : null,
          updatedBy: input.updatedBy.trim(),
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        this.csltCaseStore.set(id, newRow);
        this.csltCaseIdByEnvKey.set(envKey, id);
        return {
          row: this.withCsltBatchLabel(newRow),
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
        const row = this.csltCaseStore.get(id);
        return row ? this.withCsltBatchLabel(row) : null;
      },

      findByIds: async (ids: readonly number[]): Promise<CsltCaseRow[]> => {
        const uniqueIds = new Set(ids);
        const rows: CsltCaseRow[] = [];
        for (const id of uniqueIds) {
          const row = this.csltCaseStore.get(id);
          if (row) {
            rows.push(this.withCsltBatchLabel(row));
          }
        }
        return rows.sort((a, b) => a.id - b.id);
      },

      findByEnvAndRecordKey: async (
        csltEnv: CsltEnv,
        recordKey: string,
      ): Promise<CsltCaseRow | null> => {
        const cleanKey = recordKey.trim();
        if (!cleanKey) {
          return null;
        }
        const id = this.csltCaseIdByEnvKey.get(makeCsltEnvKey(csltEnv, cleanKey));
        if (id === undefined) {
          return null;
        }
        const row = this.csltCaseStore.get(id);
        return row ? this.withCsltBatchLabel(row) : null;
      },

      findByEnvAndRecordKeys: async (
        csltEnv: CsltEnv,
        recordKeys: readonly string[],
      ): Promise<CsltCaseRow[]> => {
        const uniqueKeys = new Set(
          recordKeys.map((k) => k.trim()).filter((k) => k.length > 0),
        );
        const rows: CsltCaseRow[] = [];
        for (const key of uniqueKeys) {
          const id = this.csltCaseIdByEnvKey.get(makeCsltEnvKey(csltEnv, key));
          if (id !== undefined) {
            const row = this.csltCaseStore.get(id);
            if (row) {
              rows.push(this.withCsltBatchLabel(row));
            }
          }
        }
        return rows.sort((a, b) => a.id - b.id);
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
        const rows: CsltCaseRow[] = [];
        for (const row of this.csltCaseStore.values()) {
          if (
            row.csltEnv === csltEnv &&
            row.qt === qt &&
            row.soGiayTo.trim().toUpperCase() === docUpper &&
            row.ngayDenDate === arrival
          ) {
            rows.push(this.withCsltBatchLabel(row));
          }
        }
        return rows.sort((a, b) => a.id - b.id);
      },

      countByStatus: async (filter: CsltCaseCountFilter): Promise<CsltCaseCounts> => {
        const counts = createEmptyCsltCaseCounts();
        for (const row of this.csltCaseStore.values()) {
          if (!matchesBaseCsltCaseFilter(row, filter)) {
            continue;
          }
          counts.all += 1;
          counts[row.status] += 1;
        }
        counts.attention = counts.invalid + counts.failed;
        return counts;
      },

      list: async (query: CsltCaseListQuery): Promise<CsltCaseListResult> => {
        const page = Math.max(1, Math.floor(query.page ?? 1));
        const pageSize = Math.min(1000, Math.max(1, Math.floor(query.pageSize ?? 50)));

        const counts = await this.csltCases.countByStatus(query);
        const matched: CsltCaseRow[] = [];

        for (const row of this.csltCaseStore.values()) {
          if (!matchesBaseCsltCaseFilter(row, query)) {
            continue;
          }
          if (!matchesCsltTabAndStatus(row, query)) {
            continue;
          }
          matched.push(this.withCsltBatchLabel(row));
        }

        matched.sort((a, b) => b.id - a.id);

        const total = matched.length;
        const offset = (page - 1) * pageSize;
        const items = matched.slice(offset, offset + pageSize);

        return {
          items,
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
        const existing = this.csltCaseStore.get(id);
        if (!existing) {
          return null;
        }

        const nextFields =
          input.caseFields !== undefined
            ? cloneCsltCaseFields(input.caseFields)
            : cloneCsltCaseFields(existing.caseFields);
        const nextFieldsJson =
          input.caseFields !== undefined
            ? JSON.stringify(nextFields)
            : existing.caseFieldsJson;
        const nextBatchId =
          input.batchId !== undefined ? input.batchId : existing.batchId;
        const nextBatchLabel =
          nextBatchId !== null
            ? (this.csltBatchStore.get(nextBatchId)?.sourceLabel ?? null)
            : null;
        const nextFirstSentAt =
          input.firstSentAt !== undefined
            ? input.firstSentAt
              ? toIsoTimestamp(input.firstSentAt)
              : null
            : existing.firstSentAt;

        const updated: CsltCaseRow = {
          ...existing,
          soBenhAn:
            input.soBenhAn !== undefined
              ? (input.soBenhAn?.trim() || null)
              : existing.soBenhAn,
          hoTen: input.hoTen !== undefined ? input.hoTen.trim() : existing.hoTen,
          soGiayTo:
            input.soGiayTo !== undefined ? input.soGiayTo.trim() : existing.soGiayTo,
          khoaId: input.khoaId !== undefined ? input.khoaId : existing.khoaId,
          tenKhoa:
            input.tenKhoa !== undefined ? input.tenKhoa.trim() : existing.tenKhoa,
          ngayDenDate:
            input.ngayDenDate !== undefined
              ? normalizeDateOnlyFilter(input.ngayDenDate)
              : existing.ngayDenDate,
          ngayDiDate:
            input.ngayDiDate !== undefined
              ? normalizeDateOnlyFilter(input.ngayDiDate)
              : existing.ngayDiDate,
          caseFields: nextFields,
          caseFieldsJson: nextFieldsJson,
          dataSha256: input.dataSha256 ?? existing.dataSha256,
          status: input.status ?? existing.status,
          previousStatus:
            input.previousStatus !== undefined
              ? input.previousStatus
              : existing.previousStatus,
          manualEdited:
            input.manualEdited !== undefined ? input.manualEdited : existing.manualEdited,
          lastAction:
            input.lastAction !== undefined ? input.lastAction : existing.lastAction,
          lastExtendedTo:
            input.lastExtendedTo !== undefined
              ? input.lastExtendedTo
              : existing.lastExtendedTo,
          lastMessage:
            input.lastMessage !== undefined ? input.lastMessage : existing.lastMessage,
          csltId: input.csltId !== undefined ? input.csltId : existing.csltId,
          batchId: nextBatchId,
          batchLabel: nextBatchLabel,
          firstSentAt: nextFirstSentAt,
          updatedBy:
            input.updatedBy !== undefined ? input.updatedBy.trim() : existing.updatedBy,
          updatedAt: toIsoTimestamp(input.now),
        };

        this.csltCaseStore.set(id, updated);
        return this.withCsltBatchLabel(updated);
      },

      markSending: async (
        ids: readonly number[],
        updatedBy: string,
        now?: string | Date,
      ): Promise<number> => {
        if (ids.length === 0) {
          return 0;
        }
        const nowIso = toIsoTimestamp(now);
        const cleanActor = updatedBy.trim();
        const uniqueIds = new Set(ids);
        let updatedCount = 0;

        for (const id of uniqueIds) {
          const row = this.csltCaseStore.get(id);
          if (!row || row.status === 'sending') {
            continue;
          }
          this.csltCaseStore.set(id, {
            ...row,
            previousStatus: row.status,
            status: 'sending',
            updatedBy: cleanActor,
            updatedAt: nowIso,
          });
          updatedCount += 1;
        }
        return updatedCount;
      },

      deleteById: async (id: number): Promise<boolean> => {
        const existing = this.csltCaseStore.get(id);
        if (!existing) {
          return false;
        }

        this.csltCaseStore.delete(id);
        this.csltCaseIdByEnvKey.delete(
          makeCsltEnvKey(existing.csltEnv, existing.recordKey),
        );

        // ON DELETE CASCADE cho gksk_cslt_submissions
        for (const [subId, subRow] of this.csltSubmissionStore.entries()) {
          if (subRow.caseId === id) {
            this.csltSubmissionStore.delete(subId);
          }
        }

        return true;
      },

      recoverCsltOnStartup: async (
        now?: string | Date,
      ): Promise<RecoverCsltStartupResult> => {
        const nowIso = toIsoTimestamp(now);
        let restoredPreviousCount = 0;
        let markedFailedCount = 0;

        for (const [id, row] of this.csltCaseStore.entries()) {
          if (row.status !== 'sending') {
            continue;
          }

          if (row.previousStatus === 'sent' || row.previousStatus === 'extended') {
            const restoredStatus: CsltCaseStatus = row.previousStatus;
            this.csltCaseStore.set(id, {
              ...row,
              status: restoredStatus,
              previousStatus: null,
              lastMessage: CSLT_RECOVER_TS_GH_MESSAGE,
              updatedAt: nowIso,
            });
            restoredPreviousCount += 1;
          } else {
            this.csltCaseStore.set(id, {
              ...row,
              status: 'failed',
              previousStatus: null,
              lastMessage: CSLT_RECOVER_DECLARE_MESSAGE,
              updatedAt: nowIso,
            });
            markedFailedCount += 1;
          }
        }

        return {
          restoredPreviousCount,
          markedFailedCount,
          totalRecovered: restoredPreviousCount + markedFailedCount,
        };
      },
    };

    this.csltSubmissions = {
      create: async (input: CreateCsltSubmissionInput): Promise<CsltSubmissionRow> => {
        if (!this.csltCaseStore.has(input.caseId)) {
          throw new Error(
            `Không tìm thấy case_id=${input.caseId} khi tạo bản ghi gksk_cslt_submissions.`,
          );
        }

        const id = this.nextCsltSubmissionId++;
        const row: CsltSubmissionRow = {
          id,
          caseId: input.caseId,
          csltEnv: input.csltEnv,
          action: input.action,
          operation: input.operation,
          httpStatus: input.httpStatus ?? null,
          apiCode: input.apiCode ?? null,
          resultStatus: input.resultStatus,
          csltId: input.csltId ?? null,
          csltUsername: input.csltUsername ?? null,
          actorUsername: input.actorUsername.trim(),
          extendedTo: input.extendedTo ?? null,
          responseMessage: input.responseMessage ?? null,
          createdAt: toIsoTimestamp(input.createdAt),
        };
        this.csltSubmissionStore.set(id, row);
        return { ...row };
      },

      findById: async (id: number): Promise<CsltSubmissionRow | null> => {
        const row = this.csltSubmissionStore.get(id);
        return row ? { ...row } : null;
      },

      listByCaseId: async (caseId: number): Promise<CsltSubmissionRow[]> => {
        const rows: CsltSubmissionRow[] = [];
        for (const row of this.csltSubmissionStore.values()) {
          if (row.caseId === caseId) {
            rows.push({ ...row });
          }
        }
        return rows.sort((a, b) => b.id - a.id);
      },

      findLatestByCaseIds: async (
        caseIds: readonly number[],
      ): Promise<Map<number, CsltSubmissionRow>> => {
        const idSet = new Set(caseIds);
        const latestMap = new Map<number, CsltSubmissionRow>();
        const allSorted = Array.from(this.csltSubmissionStore.values()).sort(
          (a, b) => b.id - a.id,
        );
        for (const sub of allSorted) {
          if (idSet.has(sub.caseId) && !latestMap.has(sub.caseId)) {
            latestMap.set(sub.caseId, { ...sub });
          }
        }
        return latestMap;
      },
    };

    this.roles = {
      list: async (): Promise<RoleWithPermissions[]> => {
        return Array.from(this.roleStore.values())
          .sort((a, b) => a.id - b.id)
          .map((row) => this.buildRoleWithPermissions(row));
      },

      findById: async (id: number): Promise<RoleWithPermissions | null> => {
        const row = this.roleStore.get(id);
        return row ? this.buildRoleWithPermissions(row) : null;
      },

      findByCode: async (code: string): Promise<RoleWithPermissions | null> => {
        const cleanCode = code.trim().toLowerCase();
        if (!cleanCode) {
          return null;
        }
        const id = this.roleIdByCodeLower.get(cleanCode);
        if (id === undefined) {
          return null;
        }
        const row = this.roleStore.get(id);
        return row ? this.buildRoleWithPermissions(row) : null;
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
        if (this.roleIdByCodeLower.has(cleanCode)) {
          throw new Error(
            `Vi phạm ràng buộc ux_gksk_roles_code: trùng mã nhóm quyền code=${cleanCode}`,
          );
        }

        const normalizedPerms = normalizePermissionCodeList(input.permissions);
        const nowIso = toIsoTimestamp(input.now);
        const id = this.nextRoleId++;
        const row: RoleRow = {
          id,
          code: cleanCode,
          name: cleanName,
          description: (input.description ?? '').trim(),
          isSystem: Boolean(input.isSystem),
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        this.roleStore.set(id, row);
        this.roleIdByCodeLower.set(cleanCode, id);
        this.rolePermissionsStore.set(id, new Set<PermissionCode>(normalizedPerms));

        return this.buildRoleWithPermissions(row);
      },

      update: async (
        id: number,
        input: UpdateRoleInput,
      ): Promise<RoleWithPermissions | null> => {
        const existing = this.roleStore.get(id);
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

        const conflictId = this.roleIdByCodeLower.get(nextCode);
        if (conflictId !== undefined && conflictId !== id) {
          throw new Error(
            `Vi phạm ràng buộc ux_gksk_roles_code: trùng mã nhóm quyền code=${nextCode}`,
          );
        }

        const normalizedPerms =
          input.permissions !== undefined
            ? normalizePermissionCodeList(input.permissions)
            : null;

        if (nextCode !== existing.code) {
          this.roleIdByCodeLower.delete(existing.code);
          this.roleIdByCodeLower.set(nextCode, id);
        }

        const updated: RoleRow = {
          ...existing,
          code: nextCode,
          name: nextName,
          description:
            input.description !== undefined
              ? input.description.trim()
              : existing.description,
          isSystem:
            input.isSystem !== undefined ? Boolean(input.isSystem) : existing.isSystem,
          updatedAt: toIsoTimestamp(input.now),
        };
        this.roleStore.set(id, updated);

        if (normalizedPerms !== null) {
          this.rolePermissionsStore.set(id, new Set<PermissionCode>(normalizedPerms));
        }

        return this.buildRoleWithPermissions(updated);
      },

      deleteById: async (id: number): Promise<boolean> => {
        const existing = this.roleStore.get(id);
        if (!existing) {
          return false;
        }

        this.roleStore.delete(id);
        this.roleIdByCodeLower.delete(existing.code);
        // ON DELETE CASCADE cho gksk_role_permissions & gksk_user_roles
        this.rolePermissionsStore.delete(id);
        for (const [userId, roleSet] of this.userRolesStore.entries()) {
          roleSet.delete(id);
          if (roleSet.size === 0) {
            this.userRolesStore.delete(userId);
          }
        }
        return true;
      },

      setRolePermissions: async (
        roleId: number,
        permissions: readonly PermissionCode[],
        now?: string | Date,
      ): Promise<RoleWithPermissions | null> => {
        const normalizedPerms = normalizePermissionCodeList(permissions);
        const existing = this.roleStore.get(roleId);
        if (!existing) {
          return null;
        }

        const updated: RoleRow = {
          ...existing,
          updatedAt: toIsoTimestamp(now),
        };
        this.roleStore.set(roleId, updated);
        this.rolePermissionsStore.set(roleId, new Set<PermissionCode>(normalizedPerms));
        return this.buildRoleWithPermissions(updated);
      },

      getUserAccess: async (userId: number): Promise<UserAccessRecord> => {
        return this.buildUserAccessRecord(userId);
      },

      getUserAccessMap: async (
        userIds?: readonly number[],
      ): Promise<Map<number, UserAccessRecord>> => {
        const targetUserIds =
          userIds !== undefined
            ? Array.from(new Set(userIds))
            : Array.from(this.userStore.keys()).sort((a, b) => a - b);

        const result = new Map<number, UserAccessRecord>();
        for (const uid of targetUserIds) {
          result.set(uid, this.buildUserAccessRecord(uid));
        }
        return result;
      },

      setUserRoles: async (
        userId: number,
        roleIds: readonly number[],
      ): Promise<RoleWithPermissions[]> => {
        if (!this.userStore.has(userId)) {
          throw new Error(
            `Vi phạm khóa ngoại gksk_user_roles: không tìm thấy user_id=${userId}`,
          );
        }
        const uniqueRoleIds = Array.from(new Set(roleIds)).sort((a, b) => a - b);
        for (const rid of uniqueRoleIds) {
          if (!this.roleStore.has(rid)) {
            throw new Error(
              `Vi phạm khóa ngoại gksk_user_roles: không tìm thấy role_id=${rid}`,
            );
          }
        }

        if (uniqueRoleIds.length === 0) {
          this.userRolesStore.delete(userId);
        } else {
          this.userRolesStore.set(userId, new Set<number>(uniqueRoleIds));
        }

        return uniqueRoleIds
          .map((rid) => this.roleStore.get(rid))
          .filter((row): row is RoleRow => row !== undefined)
          .map((row) => this.buildRoleWithPermissions(row));
      },

      setUserPermissionOverrides: async (
        userId: number,
        overrides: readonly UserPermissionOverride[],
      ): Promise<UserPermissionOverride[]> => {
        if (!this.userStore.has(userId)) {
          throw new Error(
            `Vi phạm khóa ngoại gksk_user_permissions: không tìm thấy user_id=${userId}`,
          );
        }
        const normalized = normalizePermissionOverridesList(overrides);
        if (normalized.length === 0) {
          this.userPermissionsStore.delete(userId);
        } else {
          const map = new Map<PermissionCode, PermissionOverrideEffect>();
          for (const item of normalized) {
            map.set(item.permissionCode, item.effect);
          }
          this.userPermissionsStore.set(userId, map);
        }
        return normalized.map((item) => ({ ...item }));
      },

      countUsersInRole: async (roleId: number): Promise<number> => {
        return this.countUsersForRoleId(roleId);
      },

      countActiveUsersWithRoleCode: async (roleCode: string): Promise<number> => {
        const cleanCode = roleCode.trim().toLowerCase();
        if (!cleanCode) {
          return 0;
        }
        const roleId = this.roleIdByCodeLower.get(cleanCode);
        if (roleId === undefined) {
          return 0;
        }
        let count = 0;
        for (const [userId, roleSet] of this.userRolesStore.entries()) {
          if (!roleSet.has(roleId)) {
            continue;
          }
          const user = this.userStore.get(userId);
          if (user && user.isActive) {
            count += 1;
          }
        }
        return count;
      },

      hasMigrationMarker: async (version: string): Promise<boolean> => {
        const cleanVersion = version.trim();
        if (!cleanVersion) {
          return false;
        }
        return this.migrationMarkers.has(cleanVersion);
      },

      markMigrationApplied: async (
        version: string,
        now?: string | Date,
      ): Promise<boolean> => {
        const cleanVersion = version.trim();
        if (!cleanVersion) {
          throw new Error('Tên dấu mốc migration (version) không được để trống.');
        }
        if (this.migrationMarkers.has(cleanVersion)) {
          return false;
        }
        this.migrationMarkers.set(cleanVersion, toIsoTimestamp(now));
        return true;
      },
    };
  }

  private countUsersForRoleId(roleId: number): number {
    let count = 0;
    for (const [userId, roleSet] of this.userRolesStore.entries()) {
      if (this.userStore.has(userId) && roleSet.has(roleId)) {
        count += 1;
      }
    }
    return count;
  }

  private buildRoleWithPermissions(row: RoleRow): RoleWithPermissions {
    const permSet = this.rolePermissionsStore.get(row.id);
    const permissions = permSet
      ? ALL_PERMISSIONS.filter((code) => permSet.has(code))
      : [];
    return cloneRoleWithPermissions({
      ...row,
      permissions,
      userCount: this.countUsersForRoleId(row.id),
    });
  }

  private buildUserAccessRecord(userId: number): UserAccessRecord {
    const roleSet = this.userRolesStore.get(userId);
    const roles: RoleWithPermissions[] = [];
    if (roleSet) {
      const sortedRoleIds = Array.from(roleSet).sort((a, b) => a - b);
      for (const rid of sortedRoleIds) {
        const roleRow = this.roleStore.get(rid);
        if (roleRow) {
          roles.push(this.buildRoleWithPermissions(roleRow));
        }
      }
    }

    const overrideMap = this.userPermissionsStore.get(userId);
    const overrides: UserPermissionOverride[] = [];
    if (overrideMap) {
      for (const code of ALL_PERMISSIONS) {
        const effect = overrideMap.get(code);
        if (effect) {
          overrides.push({ permissionCode: code, effect });
        }
      }
    }

    return {
      userId,
      roles,
      roleIds: roles.map((r) => r.id),
      overrides,
    };
  }

  private withCsltBatchLabel(row: CsltCaseRow): CsltCaseRow {
    const batchLabel =
      row.batchId !== null
        ? (this.csltBatchStore.get(row.batchId)?.sourceLabel ?? row.batchLabel)
        : null;
    return {
      ...cloneCsltCaseRow(row),
      batchLabel,
    };
  }

  private withBatchFilename(row: CertificateRow): CertificateRow {
    const batchFilename =
      row.batchId !== null
        ? (this.batchStore.get(row.batchId)?.filename ?? row.batchFilename)
        : null;
    return {
      ...cloneCertificateRow(row),
      batchFilename,
    };
  }

  /**
   * Làm sạch toàn bộ dữ liệu trong bộ nhớ RAM (dùng cho E2E / test cô lập giữa các lượt chạy).
   */
  public resetAll(): void {
    this.batchStore.clear();
    this.certificateStore.clear();
    this.certificateIdBySo.clear();
    this.submissionStore.clear();
    this.submissionIdByMsgId.clear();
    this.userStore.clear();
    this.userIdByUsernameLower.clear();
    this.csltBatchStore.clear();
    this.csltCaseStore.clear();
    this.csltCaseIdByEnvKey.clear();
    this.csltSubmissionStore.clear();
    this.roleStore.clear();
    this.roleIdByCodeLower.clear();
    this.rolePermissionsStore.clear();
    this.userRolesStore.clear();
    this.userPermissionsStore.clear();
    this.migrationMarkers.clear();
    this.nextBatchId = 1;
    this.nextCertificateId = 1;
    this.nextSubmissionId = 1;
    this.nextUserId = 1;
    this.nextCsltBatchId = 1;
    this.nextCsltCaseId = 1;
    this.nextCsltSubmissionId = 1;
    this.nextRoleId = 1;
  }
}

export function createInMemoryRepositories(): InMemoryRepositories {
  return new InMemoryRepositories();
}
