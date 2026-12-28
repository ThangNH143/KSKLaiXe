import type { Logger } from 'pino';
import {
  addCalendarDays,
  buildCsltRecordKey,
  cleanText,
  computeCsltCaseHash,
  CSLT_OTHER_STAY_REASON_ID,
  formatDateTimeForCslt,
  hasCsltBlockingErrors,
  mergeCsltCaseFields,
  normalizeCsltDocumentType,
  normalizeCsltGender,
  normalizeCsltResidenceType,
  normalizeCsltStayReason,
  normalizeHisRowToCsltCase,
  parseCsltDateTime,
  parseDobForCslt,
  validateCsltCaseStatic,
  type CsltCaseFields,
  type CsltCaseStatus,
  type CsltConflictMode,
  type CsltEnv,
  type CsltIssue,
  type CsltQt,
  type CsltSourceType,
} from '@gksk/shared';
import type { CsltClient, CsltWardItem } from '../cslt/csltClient.js';
import {
  extractDateOnlyFromCsltDateTime,
  inferKhoaIdFromName,
  loadOfflineCsltCatalogs,
  parseCsltExcelBuffer,
  resolveNationalityWithCatalogs,
  resolveProvinceAndWardWithCatalogs,
  type CsltLiveCatalogOverrides,
} from '../cslt/excelTemplate.js';
import type { HisClient } from '../cslt/hisClient.js';
import type {
  CsltBatchRow,
  CsltCaseRow,
  DbRepositories,
  UpsertCsltCaseInput,
} from '../db/types.js';
import { logger as defaultLogger } from '../logger.js';
import { AppError } from '../middleware/errorHandler.js';

/** Các trạng thái cho phép chỉnh sửa nhanh Drawer, đặt ngày đi hàng loạt và xóa cục bộ (`Q24`). */
export const CSLT_EDITABLE_STATUSES: ReadonlySet<CsltCaseStatus> = new Set([
  'invalid',
  'unsent',
  'failed',
]);

/** Các trạng thái khóa sửa / khóa xóa cục bộ (`409 CSLT_CASE_LOCKED` — `Q24`). */
export const CSLT_LOCKED_STATUSES: ReadonlySet<CsltCaseStatus> = new Set([
  'sending',
  'sent',
  'checked_out',
  'extended',
]);

export interface CsltSyncPreviewRow {
  rowNumber: number;
  recordKey: string;
  qt: CsltQt;
  khoaId: number | null;
  tenKhoa: string;
  caseFields: CsltCaseFields;
  dataSha256: string;
  status: 'unsent' | 'invalid';
  conflictMode: CsltConflictMode;
  canCommit: boolean;
  defaultSelected: boolean;
  existingCaseId: number | null;
  existingStatus: CsltCaseStatus | null;
  existingManualEdited: boolean;
  issues: CsltIssue[];
}

export interface CsltSyncPreviewSummary {
  totalRows: number;
  validCount: number;
  invalidCount: number;
  newCount: number;
  existingPendingUnchangedCount: number;
  existingPendingModifiedCount: number;
  alreadySentCount: number;
  defaultSelectedCount: number;
}

export interface CsltSyncPreviewResult {
  csltEnv: CsltEnv;
  sourceType: CsltSourceType;
  sourceLabel: string;
  qt: CsltQt;
  ignoredColumns: string[];
  skippedSampleRows: number[];
  summary: CsltSyncPreviewSummary;
  rows: CsltSyncPreviewRow[];
}

export interface CommitCsltSyncItemInput {
  recordKey?: string;
  khoaId?: number | null;
  selected?: boolean;
  caseFields: CsltCaseFields;
}

export interface CommitCsltSyncParams {
  sourceType: CsltSourceType;
  sourceLabel: string;
  qt: CsltQt;
  /** Mặc định `false` (Non-empty Merge bảo vệ dữ liệu `manual_edited` — `Q18`). */
  overwriteEmpty?: boolean;
  items: readonly CommitCsltSyncItemInput[];
  actorUsername: string;
}

export interface CommitCsltSyncResult {
  batch: CsltBatchRow;
  totalCommitted: number;
  insertedCount: number;
  updatedCount: number;
  skippedCount: number;
  validCount: number;
  invalidCount: number;
  rows: CsltCaseRow[];
}

export interface PreviewFromHisParams {
  fromDate: string;
  toDate: string;
  /** `0` hoặc `null` = lấy toàn viện 1 lần gọi; số nguyên dương = lọc khoa. */
  khoaId: number | null;
  qt: CsltQt;
  reportUser?: string;
}

export interface PreviewFromExcelParams {
  buffer: Buffer;
  filename?: string;
}

export interface BulkExpectedDepartureParams {
  ids: readonly number[];
  mode: 'add_days' | 'fixed_date';
  /** Số ngày cộng vào ngày đến (`1..30`) khi `mode === 'add_days'`. */
  days?: number;
  /** Ngày giờ cố định (`YYYY-MM-DD[ HH:mm:ss]`) khi `mode === 'fixed_date'`. */
  fixedDateTime?: string;
  /** Mặc định `false`: chỉ điền vào hồ sơ đang trống `ngayDiDuKienStr` (`Q17`). */
  overwriteExisting?: boolean;
  actorUsername: string;
}

export interface BulkExpectedDepartureSkipped {
  id: number;
  reason: 'not_found' | 'locked' | 'already_has_value' | 'missing_arrival';
}

export interface BulkExpectedDepartureResult {
  updatedCount: number;
  skippedExistingCount: number;
  skippedLockedCount: number;
  skippedNoArrivalCount: number;
  notFoundCount: number;
  updatedIds: number[];
  skipped: BulkExpectedDepartureSkipped[];
}

export interface CsltSyncServiceOptions {
  repos: DbRepositories;
  hisClient: HisClient;
  csltClient?: CsltClient;
  getCsltEnv: () => CsltEnv;
  templatesDir?: string;
  now?: () => number;
  logger?: Logger;
}

function getDocValueForMatch(fields: CsltCaseFields): string {
  return fields.qt === 0 ? fields.soHoChieu : fields.soGiayTo;
}

function cleanCaseFieldsForSave(fields: CsltCaseFields): CsltCaseFields {
  const next: CsltCaseFields = {
    ...fields,
    soBenhAn: cleanText(fields.soBenhAn),
    hoTen: cleanText(fields.hoTen),
    soGiayTo: cleanText(fields.soGiayTo),
    soHoChieu: cleanText(fields.soHoChieu),
    soDienThoai: cleanText(fields.soDienThoai),
    tenGiayToKhac: cleanText(fields.tenGiayToKhac),
    diaChi: cleanText(fields.diaChi),
    soPhong: cleanText(fields.soPhong),
    lyDoChiTiet:
      fields.qt === 291 && fields.lyDoCuTru === CSLT_OTHER_STAY_REASON_ID
        ? cleanText(fields.lyDoChiTiet)
        : '',
    ghiChu: cleanText(fields.ghiChu),
  };
  return next;
}

/**
 * Dịch vụ điều phối kéo HSBA từ HIS/C#, Import Excel (2 biểu mẫu BCA & Đối soát),
 * đối chiếu 4 chế độ "tránh lấy lại", Non-empty Merge (`Q18`), sửa nhanh Drawer / khóa xóa `409` (`Q24`),
 * và đặt ngày đi dự kiến hàng loạt (`Q17`).
 */
export class CsltSyncService {
  private readonly repos: DbRepositories;
  private readonly hisClient: HisClient;
  private readonly csltClient: CsltClient | undefined;
  private readonly getCsltEnvFn: () => CsltEnv;
  private readonly templatesDir: string | undefined;
  private readonly nowFn: () => number;
  private readonly log: Logger;

  constructor(options: CsltSyncServiceOptions) {
    this.repos = options.repos;
    this.hisClient = options.hisClient;
    this.csltClient = options.csltClient;
    this.getCsltEnvFn = options.getCsltEnv;
    this.templatesDir = options.templatesDir;
    this.nowFn = options.now ?? (() => Date.now());
    this.log = options.logger ?? defaultLogger;
  }

  private getCsltEnv(): CsltEnv {
    return this.getCsltEnvFn();
  }

  private async fetchLiveCatalogsBestEffort(
    qt: CsltQt,
    maTTList: readonly string[] = [],
  ): Promise<CsltLiveCatalogOverrides | undefined> {
    if (!this.csltClient || !this.csltClient.getConfigSummary().baseUrl) {
      return undefined;
    }

    const overrides: CsltLiveCatalogOverrides = {};
    try {
      const natRes = await this.csltClient.getNationalities();
      if (natRes.ok) {
        overrides.nationalities = natRes.data;
      }
    } catch {
      // Fallback sang danh mục offline Excel mẫu gốc BCA
    }

    if (qt === 291) {
      try {
        const provRes = await this.csltClient.getProvinces();
        if (provRes.ok) {
          overrides.provinces = provRes.data;
        }
      } catch {
        // Fallback sang sheet TINH_THANH / GSO2_TO_MATT
      }

      const uniqueMaTT = Array.from(new Set(maTTList.filter((m) => /^\d{3}$/.test(m))));
      if (uniqueMaTT.length > 0) {
        const wardsMap = new Map<string, readonly CsltWardItem[]>();
        for (const maTT of uniqueMaTT) {
          try {
            const wardRes = await this.csltClient.getWards(maTT);
            if (wardRes.ok) {
              wardsMap.set(maTT, wardRes.data);
            }
          } catch {
            // Bỏ qua -> fallback sheet PHUONG_XA
          }
        }
        if (wardsMap.size > 0) {
          overrides.wardsByMaTT = wardsMap;
        }
      }
    }

    return overrides;
  }

  /**
   * Xem trước HSBA lấy từ API HIS/C# (`POST /api/baocaobv/soluutru`, hỗ trợ `khoaId = 0 | null` toàn viện).
   * Đối chiếu 4 chế độ "tránh lấy lại" với `gksk_cslt_cases` trên `csltEnv` hiện tại.
   */
  public async previewFromHis(
    params: PreviewFromHisParams,
  ): Promise<CsltSyncPreviewResult> {
    const hisRes = await this.hisClient.fetchSoLuuTru({
      fromDate: params.fromDate,
      toDate: params.toDate,
      khoaId: params.khoaId,
      qt: params.qt,
      ...(params.reportUser ? { reportUser: params.reportUser } : {}),
    });

    if (!hisRes.ok) {
      const httpStatus =
        hisRes.kind === 'config'
          ? hisRes.message.includes('Chưa cấu hình')
            ? 503
            : 400
          : hisRes.kind === 'timeout'
            ? 504
            : hisRes.kind === 'auth'
              ? 502
              : 502;
      throw new AppError(
        `HIS_${hisRes.kind.toUpperCase()}`,
        hisRes.message,
        httpStatus,
      );
    }

    const offline = await loadOfflineCsltCatalogs(this.templatesDir);
    const preliminary = hisRes.rows.map((rawRow) => normalizeHisRowToCsltCase(rawRow, params.qt));
    const maTTList =
      params.qt === 291
        ? preliminary.map((f) => f.maTT).filter((m) => /^\d{3}$/.test(m))
        : [];
    const liveCatalogs = await this.fetchLiveCatalogsBestEffort(params.qt, maTTList);

    const rawItems = preliminary.map((fields, idx) => {
      const rawRow = hisRes.rows[idx] ?? {};
      const nat = resolveNationalityWithCatalogs(
        fields.quocTichDisplay || fields.quocTich,
        params.qt,
        offline,
        liveCatalogs,
      );
      let enriched: CsltCaseFields = {
        ...fields,
        quocTich: nat.code,
        quocTichDisplay: nat.display,
      };
      if (params.qt === 291) {
        const rawTinh = rawRow.Tinh ?? rawRow.maTT ?? fields.tinhDisplay ?? fields.maTT;
        const rawXa = rawRow.Xa ?? rawRow.Phuong ?? rawRow.maPX ?? fields.xaDisplay ?? fields.maPX;
        const provWard = resolveProvinceAndWardWithCatalogs(
          rawTinh,
          rawXa,
          offline,
          liveCatalogs,
        );
        enriched = {
          ...enriched,
          maTT: provWard.maTT,
          tinhDisplay: provWard.tinhDisplay,
          maPX: provWard.maPX,
          xaDisplay: provWard.xaDisplay,
        };
      }

      const inferredKhoaId =
        params.khoaId !== null && params.khoaId > 0
          ? params.khoaId
          : inferKhoaIdFromName(enriched.soPhong);

      return {
        rowNumber: idx + 1,
        khoaId: inferredKhoaId,
        fields: cleanCaseFieldsForSave(enriched),
      };
    });

    const khoaLabel =
      params.khoaId === null || params.khoaId === 0
        ? 'Toàn viện'
        : `Khoa ${params.khoaId}`;
    const sourceLabel = `HIS ${params.fromDate}..${params.toDate} (${khoaLabel}, qt=${params.qt})`;

    return this.buildSyncPreview({
      sourceType: 'his',
      sourceLabel,
      qt: params.qt,
      ignoredColumns: [],
      skippedSampleRows: [],
      rawItems,
    });
  }

  /**
   * Xem trước HSBA từ file Excel tải lên (tự nhận diện 2 biểu mẫu BCA & mẫu Đối soát, tự suy `qt`).
   */
  public async previewFromExcel(
    params: PreviewFromExcelParams,
  ): Promise<CsltSyncPreviewResult> {
    const liveCatalogs = await this.fetchLiveCatalogsBestEffort(291, []);
    const parsed = await parseCsltExcelBuffer(params.buffer, {
      ...(this.templatesDir ? { templatesDir: this.templatesDir } : {}),
      ...(liveCatalogs ? { liveCatalogs } : {}),
    });

    const rawItems = parsed.rows.map((r) => ({
      rowNumber: r.rowNumber,
      khoaId: inferKhoaIdFromName(r.fields.soPhong),
      fields: cleanCaseFieldsForSave(r.fields),
    }));

    const sourceLabel = (params.filename ?? '').trim() || `Excel (${parsed.sheetName})`;

    return this.buildSyncPreview({
      sourceType: parsed.sourceType,
      sourceLabel,
      qt: parsed.qt,
      ignoredColumns: parsed.ignoredColumns,
      skippedSampleRows: parsed.skippedSampleRows,
      rawItems,
    });
  }

  private async resolveRecordKeyWithExisting(
    csltEnv: CsltEnv,
    fields: CsltCaseFields,
    explicitLookup: Map<string, CsltCaseRow>,
  ): Promise<{ recordKey: string; existing: CsltCaseRow | null }> {
    const hasSoBenhAn = fields.soBenhAn.trim() !== '';
    if (hasSoBenhAn) {
      const recordKey = buildCsltRecordKey({
        qt: fields.qt,
        soBenhAn: fields.soBenhAn,
        soGiayTo: fields.soGiayTo,
        soHoChieu: fields.soHoChieu,
        ngayDenCsltStr: fields.ngayDenCsltStr,
      });
      return {
        recordKey,
        existing: explicitLookup.get(recordKey) ?? null,
      };
    }

    // Trường hợp Import mẫu BCA không có cột SoBenhAn -> thử khớp duy nhất 1 bản ghi theo (env, qt, UPPER(doc), ngay_den_date)
    const doc = getDocValueForMatch(fields);
    const arrivalDate = extractDateOnlyFromCsltDateTime(fields.ngayDenCsltStr);
    if (doc && arrivalDate) {
      const matches = await this.repos.csltCases.findByEnvQtDocAndArrival(
        csltEnv,
        fields.qt,
        doc,
        arrivalDate,
      );
      if (matches.length === 1) {
        return {
          recordKey: matches[0]!.recordKey,
          existing: matches[0]!,
        };
      }
    }

    const hashKey = buildCsltRecordKey({
      qt: fields.qt,
      soGiayTo: fields.soGiayTo,
      soHoChieu: fields.soHoChieu,
      ngayDenCsltStr: fields.ngayDenCsltStr,
    });
    const byHash =
      explicitLookup.get(hashKey) ??
      (await this.repos.csltCases.findByEnvAndRecordKey(csltEnv, hashKey));
    return {
      recordKey: hashKey,
      existing: byHash,
    };
  }

  private async buildSyncPreview(params: {
    sourceType: CsltSourceType;
    sourceLabel: string;
    qt: CsltQt;
    ignoredColumns: string[];
    skippedSampleRows: number[];
    rawItems: ReadonlyArray<{
      rowNumber: number;
      khoaId: number | null;
      fields: CsltCaseFields;
    }>;
  }): Promise<CsltSyncPreviewResult> {
    const csltEnv = this.getCsltEnv();

    const candidateKeys = params.rawItems.map((item) =>
      buildCsltRecordKey({
        qt: item.fields.qt,
        soBenhAn: item.fields.soBenhAn,
        soGiayTo: item.fields.soGiayTo,
        soHoChieu: item.fields.soHoChieu,
        ngayDenCsltStr: item.fields.ngayDenCsltStr,
      }),
    );

    const existingList =
      candidateKeys.length > 0
        ? await this.repos.csltCases.findByEnvAndRecordKeys(csltEnv, candidateKeys)
        : [];
    const existingByKey = new Map<string, CsltCaseRow>(
      existingList.map((row) => [row.recordKey, row]),
    );

    const summary: CsltSyncPreviewSummary = {
      totalRows: params.rawItems.length,
      validCount: 0,
      invalidCount: 0,
      newCount: 0,
      existingPendingUnchangedCount: 0,
      existingPendingModifiedCount: 0,
      alreadySentCount: 0,
      defaultSelectedCount: 0,
    };

    const rows: CsltSyncPreviewRow[] = [];

    for (const item of params.rawItems) {
      const { recordKey, existing } = await this.resolveRecordKeyWithExisting(
        csltEnv,
        item.fields,
        existingByKey,
      );
      const issues = validateCsltCaseStatic(item.fields);
      const status: 'unsent' | 'invalid' = hasCsltBlockingErrors(issues)
        ? 'invalid'
        : 'unsent';
      const dataSha256 = computeCsltCaseHash(item.fields);

      let conflictMode: CsltConflictMode;
      let canCommit = true;
      let defaultSelected = false;

      if (!existing) {
        conflictMode = 'new';
        defaultSelected = true;
        summary.newCount += 1;
      } else if (existing.status === 'sending') {
        conflictMode = 'already_sent';
        canCommit = false;
        defaultSelected = false;
        summary.alreadySentCount += 1;
      } else if (
        existing.status === 'sent' ||
        existing.status === 'checked_out' ||
        existing.status === 'extended'
      ) {
        conflictMode = 'already_sent';
        canCommit = true;
        defaultSelected = false;
        summary.alreadySentCount += 1;
      } else if (existing.dataSha256 === dataSha256) {
        conflictMode = 'existing_pending_unchanged';
        canCommit = true;
        defaultSelected = false;
        summary.existingPendingUnchangedCount += 1;
      } else {
        conflictMode = 'existing_pending_modified';
        canCommit = true;
        defaultSelected = false;
        summary.existingPendingModifiedCount += 1;
      }

      if (status === 'unsent') {
        summary.validCount += 1;
      } else {
        summary.invalidCount += 1;
      }
      if (defaultSelected) {
        summary.defaultSelectedCount += 1;
      }

      rows.push({
        rowNumber: item.rowNumber,
        recordKey,
        qt: item.fields.qt,
        khoaId: item.khoaId,
        tenKhoa: item.fields.soPhong,
        caseFields: item.fields,
        dataSha256,
        status,
        conflictMode,
        canCommit,
        defaultSelected,
        existingCaseId: existing?.id ?? null,
        existingStatus: existing?.status ?? null,
        existingManualEdited: existing?.manualEdited ?? false,
        issues,
      });
    }

    this.log.info(
      {
        csltEnv,
        sourceType: params.sourceType,
        qt: params.qt,
        ...summary,
      },
      'Hoàn tất xem trước đồng bộ HSBA CSLT',
    );

    return {
      csltEnv,
      sourceType: params.sourceType,
      sourceLabel: params.sourceLabel,
      qt: params.qt,
      ignoredColumns: params.ignoredColumns,
      skippedSampleRows: params.skippedSampleRows,
      summary,
      rows,
    };
  }

  /**
   * Lưu các HSBA được chọn vào MSSQL (`gksk_cslt_batches` + `gksk_cslt_cases`):
   * - Áp dụng **Non-empty Merge** bảo vệ `manual_edited = true` (mặc định `overwriteEmpty = false` — `Q18`).
   * - Tuyệt đối chặn ghi đè dòng đang có `status === 'sending'` (`409 CSLT_CASE_LOCKED`).
   * - Bảo toàn nguyên vẹn `status`, `firstSentAt`, `lastAction`, `lastExtendedTo`, `csltId` đối với hồ sơ đã gửi thành công.
   */
  public async commitSync(params: CommitCsltSyncParams): Promise<CommitCsltSyncResult> {
    if (params.qt !== 291 && params.qt !== 0) {
      throw new AppError(
        'CSLT_INVALID_QT',
        'Tham số qt chỉ chấp nhận 291 (Việt Nam) hoặc 0 (Nước ngoài).',
        400,
      );
    }

    const csltEnv = this.getCsltEnv();
    const overwriteEmpty = params.overwriteEmpty === true;
    const actorUsername = cleanText(params.actorUsername) || 'system';
    const sourceLabel = cleanText(params.sourceLabel) || `${params.sourceType} (qt=${params.qt})`;

    const selectedItems = params.items.filter((item) => item.selected !== false);
    const skippedCount = params.items.length - selectedItems.length;

    const preloadKeys = selectedItems
      .map((item) => {
        const cleanedKey = cleanText(item.recordKey ?? '');
        if (cleanedKey) {
          return cleanedKey;
        }
        return buildCsltRecordKey({
          qt: item.caseFields.qt ?? params.qt,
          soBenhAn: item.caseFields.soBenhAn,
          soGiayTo: item.caseFields.soGiayTo,
          soHoChieu: item.caseFields.soHoChieu,
          ngayDenCsltStr: item.caseFields.ngayDenCsltStr,
        });
      })
      .filter((k) => k.length > 0);

    const existingRows =
      preloadKeys.length > 0
        ? await this.repos.csltCases.findByEnvAndRecordKeys(csltEnv, preloadKeys)
        : [];
    const existingByKey = new Map<string, CsltCaseRow>(
      existingRows.map((row) => [row.recordKey, row]),
    );

    const preparedByKey = new Map<
      string,
      { input: Omit<UpsertCsltCaseInput, 'batchId'>; isNew: boolean }
    >();
    const nowIso = new Date(this.nowFn()).toISOString();

    for (const item of selectedItems) {
      const incomingFields = cleanCaseFieldsForSave({
        ...item.caseFields,
        qt: item.caseFields.qt === 0 ? 0 : params.qt,
      });

      const explicitKey = cleanText(item.recordKey ?? '');
      let recordKey: string;
      let existing: CsltCaseRow | null;
      if (explicitKey) {
        recordKey = explicitKey;
        existing =
          existingByKey.get(recordKey) ??
          (await this.repos.csltCases.findByEnvAndRecordKey(csltEnv, recordKey));
      } else {
        const resolved = await this.resolveRecordKeyWithExisting(
          csltEnv,
          incomingFields,
          existingByKey,
        );
        recordKey = resolved.recordKey;
        existing = resolved.existing;
      }

      // Chặn tuyệt đối ghi đè dòng đang ở trạng thái 'sending'
      if (existing && existing.status === 'sending') {
        throw new AppError(
          'CSLT_CASE_LOCKED',
          'Không thể ghi đè hồ sơ đang trong quá trình gửi cổng CSLT (status = sending).',
          409,
        );
      }

      const khoaId =
        item.khoaId !== undefined
          ? item.khoaId
          : (existing?.khoaId ?? inferKhoaIdFromName(incomingFields.soPhong));

      if (!existing) {
        const staticIssues = validateCsltCaseStatic(incomingFields);
        const status: 'unsent' | 'invalid' = hasCsltBlockingErrors(staticIssues)
          ? 'invalid'
          : 'unsent';
        const dataSha256 = computeCsltCaseHash(incomingFields);

        preparedByKey.set(recordKey, {
          isNew: true,
          input: {
            csltEnv,
            recordKey,
            soBenhAn: incomingFields.soBenhAn || null,
            qt: incomingFields.qt,
            hoTen: incomingFields.hoTen,
            soGiayTo: getDocValueForMatch(incomingFields),
            khoaId,
            tenKhoa: incomingFields.soPhong,
            ngayDenDate: extractDateOnlyFromCsltDateTime(incomingFields.ngayDenCsltStr),
            ngayDiDate: extractDateOnlyFromCsltDateTime(incomingFields.ngayDiDuKienStr),
            caseFields: incomingFields,
            dataSha256,
            status,
            previousStatus: null,
            manualEdited: false,
            lastAction: null,
            lastExtendedTo: null,
            lastMessage: null,
            csltId: null,
            firstSentAt: null,
            updatedBy: actorUsername,
            now: nowIso,
          },
        });
        continue;
      }

      const isAlreadySent =
        existing.status === 'sent' ||
        existing.status === 'checked_out' ||
        existing.status === 'extended';

      if (isAlreadySent) {
        // Bảo toàn trạng thái thành công & firstSentAt; chỉ gộp trường khác rỗng (vd ngày ra viện)
        const mergedFields = cleanCaseFieldsForSave(
          mergeCsltCaseFields(existing.caseFields, incomingFields, {
            overwriteEmpty: false,
          }),
        );
        const dataSha256 = computeCsltCaseHash(mergedFields);

        preparedByKey.set(recordKey, {
          isNew: false,
          input: {
            csltEnv,
            recordKey,
            soBenhAn: mergedFields.soBenhAn || existing.soBenhAn,
            qt: existing.qt,
            hoTen: mergedFields.hoTen,
            soGiayTo: getDocValueForMatch(mergedFields),
            khoaId: khoaId ?? existing.khoaId,
            tenKhoa: mergedFields.soPhong,
            ngayDenDate: extractDateOnlyFromCsltDateTime(mergedFields.ngayDenCsltStr),
            ngayDiDate: extractDateOnlyFromCsltDateTime(mergedFields.ngayDiDuKienStr),
            caseFields: mergedFields,
            dataSha256,
            status: existing.status,
            previousStatus: existing.previousStatus,
            manualEdited: existing.manualEdited,
            lastAction: existing.lastAction,
            lastExtendedTo: existing.lastExtendedTo,
            lastMessage: existing.lastMessage,
            csltId: existing.csltId,
            firstSentAt: existing.firstSentAt,
            updatedBy: actorUsername,
            now: nowIso,
          },
        });
        continue;
      }

      // Hồ sơ pending (`invalid | unsent | failed`):
      // - Nếu `manualEdited === true` và `!overwriteEmpty`: Non-empty Merge bảo vệ dữ liệu đã sửa tay (Q18)
      // - Nếu `overwriteEmpty === true`: ghi đè toàn bộ theo nguồn & reset `manualEdited = false`
      // - Nếu `!manualEdited`: cập nhật theo nguồn & giữ `manualEdited = false`
      let nextFields: CsltCaseFields;
      let nextManualEdited: boolean;

      if (overwriteEmpty) {
        nextFields = cleanCaseFieldsForSave(
          mergeCsltCaseFields(existing.caseFields, incomingFields, {
            overwriteEmpty: true,
          }),
        );
        nextManualEdited = false;
      } else if (existing.manualEdited) {
        nextFields = cleanCaseFieldsForSave(
          mergeCsltCaseFields(existing.caseFields, incomingFields, {
            overwriteEmpty: false,
          }),
        );
        nextManualEdited = true;
      } else {
        nextFields = incomingFields;
        nextManualEdited = false;
      }

      const staticIssues = validateCsltCaseStatic(nextFields);
      const nextStatus: 'unsent' | 'invalid' = hasCsltBlockingErrors(staticIssues)
        ? 'invalid'
        : 'unsent';
      const dataSha256 = computeCsltCaseHash(nextFields);

      preparedByKey.set(recordKey, {
        isNew: false,
        input: {
          csltEnv,
          recordKey,
          soBenhAn: nextFields.soBenhAn || null,
          qt: nextFields.qt,
          hoTen: nextFields.hoTen,
          soGiayTo: getDocValueForMatch(nextFields),
          khoaId,
          tenKhoa: nextFields.soPhong,
          ngayDenDate: extractDateOnlyFromCsltDateTime(nextFields.ngayDenCsltStr),
          ngayDiDate: extractDateOnlyFromCsltDateTime(nextFields.ngayDiDuKienStr),
          caseFields: nextFields,
          dataSha256,
          status: nextStatus,
          previousStatus: existing.previousStatus,
          manualEdited: nextManualEdited,
          lastAction: existing.lastAction,
          lastExtendedTo: existing.lastExtendedTo,
          lastMessage: existing.lastMessage,
          csltId: existing.csltId,
          firstSentAt: existing.firstSentAt,
          updatedBy: actorUsername,
          now: nowIso,
        },
      });
    }

    let insertedCount = 0;
    let updatedCount = 0;
    let validCount = 0;
    let invalidCount = 0;

    for (const entry of preparedByKey.values()) {
      if (entry.isNew) {
        insertedCount += 1;
      } else {
        updatedCount += 1;
      }
      if (entry.input.status === 'invalid') {
        invalidCount += 1;
      } else {
        validCount += 1;
      }
    }

    const batch = await this.repos.csltBatches.create({
      csltEnv,
      sourceType: params.sourceType,
      sourceLabel,
      qt: params.qt,
      fetchedCount: params.items.length,
      insertedCount,
      updatedCount,
      skippedCount,
      createdBy: actorUsername,
      createdAt: nowIso,
    });

    const upsertInputs: UpsertCsltCaseInput[] = Array.from(preparedByKey.values()).map(
      (entry) => ({
        ...entry.input,
        batchId: batch.id,
      }),
    );

    const upsertResult =
      upsertInputs.length > 0
        ? await this.repos.csltCases.upsertManyByEnvAndKey(upsertInputs)
        : { inserted: 0, updated: 0, rows: [] };

    this.log.info(
      {
        csltEnv,
        batchId: batch.id,
        sourceType: params.sourceType,
        qt: params.qt,
        overwriteEmpty,
        insertedCount,
        updatedCount,
        skippedCount,
        validCount,
        invalidCount,
        actorUsername,
      },
      'Đã lưu đồng bộ HSBA CSLT vào CSDL',
    );

    return {
      batch,
      totalCommitted: upsertResult.rows.length,
      insertedCount: upsertResult.inserted,
      updatedCount: upsertResult.updated,
      skippedCount,
      validCount,
      invalidCount,
      rows: upsertResult.rows,
    };
  }

  /**
   * Chỉnh sửa nhanh một HSBA trong Drawer (`PATCH /api/cslt/cases/:id`).
   * - Chỉ cho phép khi `status ∈ {'invalid', 'unsent', 'failed'}`.
   * - Khóa `409 CSLT_CASE_LOCKED` khi `status ∈ {'sending', 'sent', 'checked_out', 'extended'}` (`Q24`).
   * - Tự bật cờ `manualEdited = true`, chuẩn hóa & tính lại `dataSha256` / `status`.
   */
  public async updateCase(
    id: number,
    patch: Partial<CsltCaseFields>,
    actorUsername: string,
  ): Promise<{ row: CsltCaseRow; issues: CsltIssue[] }> {
    const existing = await this.repos.csltCases.findById(id);
    if (!existing) {
      throw new AppError(
        'CSLT_CASE_NOT_FOUND',
        `Không tìm thấy hồ sơ lưu trú CSLT (id=${id}).`,
        404,
      );
    }

    if (CSLT_LOCKED_STATUSES.has(existing.status)) {
      throw new AppError(
        'CSLT_CASE_LOCKED',
        'Không thể chỉnh sửa hồ sơ đang gửi hoặc đã khai báo/trả sớm/gia hạn trên cổng BCA.',
        409,
      );
    }

    const offline = await loadOfflineCsltCatalogs(this.templatesDir);
    const liveCatalogs = await this.fetchLiveCatalogsBestEffort(
      existing.qt,
      patch.maTT ? [patch.maTT] : [],
    );

    const next: CsltCaseFields = { ...existing.caseFields, qt: existing.qt };

    if (patch.hoTen !== undefined) {
      next.hoTen = cleanText(patch.hoTen);
    }
    if (patch.gioiTinh !== undefined || patch.gioiTinhDisplay !== undefined) {
      const gender = normalizeCsltGender(patch.gioiTinh ?? patch.gioiTinhDisplay);
      next.gioiTinh = gender.code || gender.display;
      next.gioiTinhDisplay = gender.display;
    }
    if (
      patch.ngayThangNamSinhStr !== undefined ||
      patch.ngaySinhDisplay !== undefined ||
      patch.ngaySinhDungDenRaw !== undefined
    ) {
      const dobInput =
        patch.ngayThangNamSinhStr !== undefined
          ? patch.ngayThangNamSinhStr
          : patch.ngaySinhDisplay !== undefined
            ? patch.ngaySinhDisplay
            : next.ngayThangNamSinhStr;
      const precInput =
        patch.ngaySinhDungDenRaw !== undefined
          ? patch.ngaySinhDungDenRaw
          : patch.loaiNgayThangNamSinh !== undefined
            ? patch.loaiNgayThangNamSinh
            : undefined;
      const dob = parseDobForCslt(dobInput, precInput);
      next.ngayThangNamSinhStr = dob.dateStr;
      next.ngaySinhDisplay = dob.display;
      next.loaiNgayThangNamSinh = dob.precision;
      next.ngaySinhDungDenRaw = dob.rawPrecisionDisplay;
    }
    if (patch.quocTich !== undefined || patch.quocTichDisplay !== undefined) {
      const rawNat =
        patch.quocTich !== undefined ? patch.quocTich : patch.quocTichDisplay;
      const nat = resolveNationalityWithCatalogs(rawNat, existing.qt, offline, liveCatalogs);
      next.quocTich = nat.code;
      next.quocTichDisplay = nat.display;
    }
    if (patch.soPhong !== undefined) {
      next.soPhong = cleanText(patch.soPhong);
    }
    if (patch.ngayDenCsltStr !== undefined) {
      next.ngayDenCsltStr = formatDateTimeForCslt(patch.ngayDenCsltStr, '00:00:00');
    }
    if (patch.ngayDiDuKienStr !== undefined) {
      next.ngayDiDuKienStr = formatDateTimeForCslt(patch.ngayDiDuKienStr, '23:59:59');
      if (existing.qt === 0 && patch.ngayTraPhongStr === undefined) {
        next.ngayTraPhongStr = next.ngayDiDuKienStr;
      }
    }
    if (patch.ngayTraPhongStr !== undefined) {
      next.ngayTraPhongStr = formatDateTimeForCslt(patch.ngayTraPhongStr, '23:59:59');
    }
    if (patch.thoiHanTamTruStr !== undefined) {
      next.thoiHanTamTruStr = formatDateTimeForCslt(patch.thoiHanTamTruStr, '23:59:59');
    }

    if (existing.qt === 291) {
      if (patch.loaiGiayTo !== undefined || patch.loaiGiayToDisplay !== undefined) {
        const rawDoc =
          patch.loaiGiayTo !== undefined ? patch.loaiGiayTo : patch.loaiGiayToDisplay;
        const docType = normalizeCsltDocumentType(rawDoc);
        next.loaiGiayTo = docType.id;
        next.loaiGiayToDisplay = docType.display;
      }
      if (patch.tenGiayToKhac !== undefined) {
        next.tenGiayToKhac = cleanText(patch.tenGiayToKhac);
      }
      if (patch.soGiayTo !== undefined) {
        next.soGiayTo = cleanText(patch.soGiayTo);
      }
      if (patch.soDienThoai !== undefined) {
        next.soDienThoai = cleanText(patch.soDienThoai);
      }
      if (patch.noiCuTru !== undefined || patch.noiCuTruDisplay !== undefined) {
        const rawRes =
          patch.noiCuTru !== undefined ? patch.noiCuTru : patch.noiCuTruDisplay;
        const resType = normalizeCsltResidenceType(rawRes);
        next.noiCuTru = resType.id;
        next.noiCuTruDisplay = resType.display;
      }
      if (
        patch.maTT !== undefined ||
        patch.tinhDisplay !== undefined ||
        patch.maPX !== undefined ||
        patch.xaDisplay !== undefined
      ) {
        const nextRawTinh =
          patch.maTT !== undefined
            ? patch.maTT
            : patch.tinhDisplay !== undefined
              ? patch.tinhDisplay
              : next.maTT;
        const nextRawXa =
          patch.maPX !== undefined
            ? patch.maPX
            : patch.xaDisplay !== undefined
              ? patch.xaDisplay
              : next.maPX;
        const provWard = resolveProvinceAndWardWithCatalogs(
          nextRawTinh,
          nextRawXa,
          offline,
          liveCatalogs,
        );
        next.maTT = provWard.maTT;
        next.tinhDisplay = provWard.tinhDisplay;
        next.maPX = provWard.maPX;
        next.xaDisplay = provWard.xaDisplay;
      }
      if (patch.diaChi !== undefined) {
        next.diaChi = cleanText(patch.diaChi);
      }
      if (patch.lyDoCuTru !== undefined || patch.lyDoCuTruDisplay !== undefined) {
        const rawReason =
          patch.lyDoCuTru !== undefined ? patch.lyDoCuTru : patch.lyDoCuTruDisplay;
        const reason = normalizeCsltStayReason(rawReason);
        next.lyDoCuTru = reason.id;
        next.lyDoCuTruDisplay = reason.display;
      }
      if (patch.lyDoChiTiet !== undefined) {
        next.lyDoChiTiet = cleanText(patch.lyDoChiTiet);
      }
      if (next.lyDoCuTru !== CSLT_OTHER_STAY_REASON_ID) {
        next.lyDoChiTiet = '';
      }
      if (patch.ghiChu !== undefined) {
        next.ghiChu = cleanText(patch.ghiChu);
      }
    } else {
      if (patch.soHoChieu !== undefined) {
        next.soHoChieu = cleanText(patch.soHoChieu);
      }
    }

    const cleanedNext = cleanCaseFieldsForSave(next);
    const issues = validateCsltCaseStatic(cleanedNext);
    const nextStatus: 'unsent' | 'invalid' = hasCsltBlockingErrors(issues)
      ? 'invalid'
      : 'unsent';
    const dataSha256 = computeCsltCaseHash(cleanedNext);
    const nowIso = new Date(this.nowFn()).toISOString();

    const updated = await this.repos.csltCases.updateById(id, {
      hoTen: cleanedNext.hoTen,
      soGiayTo: getDocValueForMatch(cleanedNext),
      khoaId: inferKhoaIdFromName(cleanedNext.soPhong) ?? existing.khoaId,
      tenKhoa: cleanedNext.soPhong,
      ngayDenDate: extractDateOnlyFromCsltDateTime(cleanedNext.ngayDenCsltStr),
      ngayDiDate: extractDateOnlyFromCsltDateTime(cleanedNext.ngayDiDuKienStr),
      caseFields: cleanedNext,
      dataSha256,
      status: nextStatus,
      manualEdited: true,
      updatedBy: cleanText(actorUsername) || 'system',
      now: nowIso,
    });

    if (!updated) {
      throw new AppError(
        'CSLT_CASE_NOT_FOUND',
        `Không tìm thấy hồ sơ lưu trú CSLT (id=${id}).`,
        404,
      );
    }

    this.log.info(
      { caseId: id, csltEnv: updated.csltEnv, nextStatus, manualEdited: true },
      'Cập nhật nhanh hồ sơ CSLT thành công',
    );

    return { row: updated, issues };
  }

  /**
   * Xóa cục bộ một HSBA CSLT (`DELETE /api/cslt/cases/:id` — `Q24`).
   * - CHỈ cho phép khi `status ∈ {'invalid', 'unsent', 'failed'}`.
   * - Khóa cứng `409 CSLT_CASE_LOCKED` khi `status ∈ {'sending', 'sent', 'checked_out', 'extended'}`.
   */
  public async deleteCase(id: number): Promise<void> {
    const existing = await this.repos.csltCases.findById(id);
    if (!existing) {
      throw new AppError(
        'CSLT_CASE_NOT_FOUND',
        `Không tìm thấy hồ sơ lưu trú CSLT (id=${id}).`,
        404,
      );
    }

    if (CSLT_LOCKED_STATUSES.has(existing.status)) {
      throw new AppError(
        'CSLT_CASE_LOCKED',
        'Không thể xóa cục bộ hồ sơ đang gửi hoặc đã khai báo/trả sớm/gia hạn trên cổng BCA.',
        409,
      );
    }

    await this.repos.csltCases.deleteById(id);
    this.log.info(
      { caseId: id, csltEnv: existing.csltEnv, previousStatus: existing.status },
      'Đã xóa cục bộ hồ sơ CSLT',
    );
  }

  /**
   * Đặt ngày đi dự kiến hàng loạt (`POST /api/cslt/cases/bulk-expected-departure` — `Q17`).
   * - Mặc định `overwriteExisting = false` (chỉ điền vào hồ sơ đang trống `ngayDiDuKienStr`).
   * - Bỏ qua các hồ sơ bị khóa (`sending | sent | checked_out | extended`).
   * - Bật `manualEdited = true` và tính lại `status` (`unsent` / `invalid`).
   */
  public async bulkSetExpectedDeparture(
    params: BulkExpectedDepartureParams,
  ): Promise<BulkExpectedDepartureResult> {
    const uniqueIds = Array.from(
      new Set(params.ids.filter((id) => Number.isInteger(id) && id > 0)),
    );
    if (uniqueIds.length === 0) {
      throw new AppError(
        'CSLT_INVALID_BULK_DEPARTURE',
        'Danh sách hồ sơ (ids) không được để trống.',
        400,
      );
    }

    let normalizedFixedDateTime = '';
    if (params.mode === 'add_days') {
      if (
        params.days === undefined ||
        !Number.isInteger(params.days) ||
        params.days < 1 ||
        params.days > 30
      ) {
        throw new AppError(
          'CSLT_INVALID_BULK_DEPARTURE',
          'Số ngày cộng thêm (days) phải là số nguyên từ 1 đến 30.',
          400,
        );
      }
    } else if (params.mode === 'fixed_date') {
      normalizedFixedDateTime = formatDateTimeForCslt(
        params.fixedDateTime ?? '',
        '23:59:59',
      );
      if (!parseCsltDateTime(normalizedFixedDateTime)) {
        throw new AppError(
          'CSLT_INVALID_BULK_DEPARTURE',
          'Ngày giờ đi cố định (fixedDateTime) không hợp lệ (định dạng YYYY-MM-DD hoặc YYYY-MM-DD HH:mm:ss).',
          400,
        );
      }
    } else {
      throw new AppError(
        'CSLT_INVALID_BULK_DEPARTURE',
        'Chế độ đặt ngày đi hàng loạt chỉ chấp nhận add_days hoặc fixed_date.',
        400,
      );
    }

    const overwriteExisting = params.overwriteExisting === true;
    const actorUsername = cleanText(params.actorUsername) || 'system';
    const nowIso = new Date(this.nowFn()).toISOString();

    const foundRows = await this.repos.csltCases.findByIds(uniqueIds);
    const rowById = new Map<number, CsltCaseRow>(foundRows.map((row) => [row.id, row]));

    const result: BulkExpectedDepartureResult = {
      updatedCount: 0,
      skippedExistingCount: 0,
      skippedLockedCount: 0,
      skippedNoArrivalCount: 0,
      notFoundCount: 0,
      updatedIds: [],
      skipped: [],
    };

    for (const id of uniqueIds) {
      const existing = rowById.get(id);
      if (!existing) {
        result.notFoundCount += 1;
        result.skipped.push({ id, reason: 'not_found' });
        continue;
      }

      if (CSLT_LOCKED_STATUSES.has(existing.status)) {
        result.skippedLockedCount += 1;
        result.skipped.push({ id, reason: 'locked' });
        continue;
      }

      if (!overwriteExisting && existing.caseFields.ngayDiDuKienStr.trim() !== '') {
        result.skippedExistingCount += 1;
        result.skipped.push({ id, reason: 'already_has_value' });
        continue;
      }

      let nextNgayDi = normalizedFixedDateTime;
      if (params.mode === 'add_days') {
        const parsedArrival = parseCsltDateTime(existing.caseFields.ngayDenCsltStr);
        if (!parsedArrival) {
          result.skippedNoArrivalCount += 1;
          result.skipped.push({ id, reason: 'missing_arrival' });
          continue;
        }
        nextNgayDi = `${addCalendarDays(parsedArrival.ymd, params.days!)} 23:59:59`;
      }

      const nextFields: CsltCaseFields = {
        ...existing.caseFields,
        ngayDiDuKienStr: nextNgayDi,
        ...(existing.qt === 0 &&
        (!existing.caseFields.ngayTraPhongStr.trim() ||
          existing.caseFields.ngayTraPhongStr === existing.caseFields.ngayDiDuKienStr)
          ? { ngayTraPhongStr: nextNgayDi }
          : {}),
      };

      const issues = validateCsltCaseStatic(nextFields);
      const nextStatus: 'unsent' | 'invalid' = hasCsltBlockingErrors(issues)
        ? 'invalid'
        : 'unsent';
      const dataSha256 = computeCsltCaseHash(nextFields);

      await this.repos.csltCases.updateById(id, {
        ngayDiDate: extractDateOnlyFromCsltDateTime(nextNgayDi),
        caseFields: nextFields,
        dataSha256,
        status: nextStatus,
        manualEdited: true,
        updatedBy: actorUsername,
        now: nowIso,
      });

      result.updatedCount += 1;
      result.updatedIds.push(id);
    }

    this.log.info(
      {
        mode: params.mode,
        overwriteExisting,
        updatedCount: result.updatedCount,
        skippedExistingCount: result.skippedExistingCount,
        skippedLockedCount: result.skippedLockedCount,
        skippedNoArrivalCount: result.skippedNoArrivalCount,
        notFoundCount: result.notFoundCount,
      },
      'Hoàn tất đặt ngày đi dự kiến hàng loạt cho HSBA CSLT',
    );

    return result;
  }
}

export function createCsltSyncService(
  options: CsltSyncServiceOptions,
): CsltSyncService {
  return new CsltSyncService(options);
}
