import type { Logger } from 'pino';
import {
  buildCsltApi12PayloadItem,
  buildCsltApi13PayloadItem,
  buildCsltApi4PayloadItem,
  buildCsltApi5PayloadItem,
  cleanText,
  computeCsltCaseHash,
  formatDateTimeForCslt,
  getVietnamTodayYmd,
  hasCsltBlockingErrors,
  isDemoSafeCsltRecord,
  validateCsltCaseStatic,
  validateCsltChangeDate,
  validateCsltDeclare,
  findCsltBatchDuplicates,
  type CsltActionType,
  type CsltApi12VnChangeDateItem,
  type CsltApi13ForeignChangeDateItem,
  type CsltApi4ForeignDeclareItem,
  type CsltApi5VnDeclareItem,
  type CsltCaseFields,
  type CsltCaseStatus,
  type CsltEnv,
  type CsltIssue,
  type CsltQt,
} from '@gksk/shared';
import type {
  CsltBatchHaltReason,
  CsltBatchSendResult,
  CsltClient,
} from '../cslt/csltClient.js';
import {
  buildCsltOwnerKey,
  type CsltSessionStore,
  type SafeCsltSessionSummary,
} from '../cslt/csltSessionStore.js';
import type {
  CsltCaseRow,
  CsltSubmissionOperation,
  CsltSubmissionRow,
  DbRepositories,
} from '../db/types.js';
import { logger as defaultLogger } from '../logger.js';
import { AppError } from '../middleware/errorHandler.js';
import { CSLT_EDITABLE_STATUSES } from './csltSyncService.js';

const PRESERVED_SUCCESS_STATUSES: ReadonlySet<CsltCaseStatus> = new Set([
  'sent',
  'checked_out',
  'extended',
]);

const CHECKOUT_ELIGIBLE_STATUSES: ReadonlySet<CsltCaseStatus> = new Set([
  'sent',
  'extended',
]);

function truncateText(val: string | null | undefined, maxLen: number): string | null {
  if (val === null || val === undefined) {
    return null;
  }
  const s = String(val);
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

export type CsltPayloadPreview =
  | CsltApi4ForeignDeclareItem
  | CsltApi5VnDeclareItem
  | CsltApi12VnChangeDateItem
  | CsltApi13ForeignChangeDateItem;

export interface SubmitCsltExtendOptions {
  thoiGianStr: string;
  thoiHanTamTruVnStr?: string;
}

export interface SubmitCsltCasesParams {
  action: CsltActionType;
  caseIds: readonly number[];
  dryRun: boolean;
  confirmProduction?: boolean;
  extendOptions?: SubmitCsltExtendOptions;
  actorUsername: string;
  batchSize?: number;
}

export interface SubmitCsltCaseItemResult {
  caseId: number;
  recordKey: string;
  soBenhAn: string | null;
  qt: CsltQt;
  hoTen: string;
  previousStatus: CsltCaseStatus;
  status: CsltCaseStatus;
  valid: boolean;
  demoSafe: boolean;
  issues: CsltIssue[];
  outcome: 'ready' | 'invalid' | 'sent' | 'failed' | 'skipped';
  httpStatus: number | null;
  apiCode: string | null;
  message: string;
  viaSingleFallback: boolean;
  payloadPreview: CsltPayloadPreview;
}

export interface SubmitCsltCasesSummary {
  total: number;
  validCount: number;
  invalidCount: number;
  sentCount: number;
  failedCount: number;
  skippedCount: number;
  demoUnsafeCount: number;
  vnCount: number;
  foreignCount: number;
  batchesAttempted: number;
  singleFallbacks: number;
}

export interface SubmitCsltCasesResult {
  dryRun: boolean;
  csltEnv: CsltEnv;
  action: CsltActionType;
  requiresProductionConfirm: boolean;
  canSubmit: boolean;
  halted: boolean;
  haltReason?: CsltBatchHaltReason;
  csltUsername: string | null;
  csltId: string | null;
  summary: SubmitCsltCasesSummary;
  items: SubmitCsltCaseItemResult[];
}

export interface ManualConfirmCsltCaseParams {
  caseId: number;
  note: string;
  actorUsername: string;
}

export interface ManualConfirmCsltCaseResult {
  row: CsltCaseRow;
  submission: CsltSubmissionRow;
}

export interface CsltCaseDetailResult {
  case: CsltCaseRow;
  issues: CsltIssue[];
  declareIssues: CsltIssue[];
  payloadPreview: CsltApi4ForeignDeclareItem | CsltApi5VnDeclareItem;
  submissions: CsltSubmissionRow[];
}

export interface CsltPortalServiceOptions {
  repos: DbRepositories;
  csltClient: CsltClient;
  csltSessionStore: CsltSessionStore;
  getCsltEnv: () => CsltEnv;
  now?: () => number;
  logger?: Logger;
}

interface PreparedEntry {
  orderIndex: number;
  row: CsltCaseRow;
  issues: CsltIssue[];
  valid: boolean;
  demoSafe: boolean;
  payload: CsltPayloadPreview;
}

function resolveOperation(
  action: CsltActionType,
  qt: CsltQt,
): CsltSubmissionOperation {
  if (action === 'declare') {
    return qt === 0 ? 'foreign-stay' : 'vn-stay';
  }
  return qt === 0 ? 'foreign-checkout' : 'vn-checkout';
}

function buildPayloadForAction(
  fields: CsltCaseFields,
  action: CsltActionType,
  extendOpts?: { thoiGianStr: string; thoiHanTamTruVnStr: string },
): CsltPayloadPreview {
  if (action === 'declare') {
    return fields.qt === 0
      ? buildCsltApi4PayloadItem(fields)
      : buildCsltApi5PayloadItem(fields);
  }
  const loai = action === 'checkout' ? 'TS' : 'GH';
  if (fields.qt === 291) {
    return buildCsltApi12PayloadItem(
      fields,
      loai,
      loai === 'GH' ? extendOpts?.thoiGianStr : undefined,
    );
  }
  return buildCsltApi13PayloadItem(
    fields,
    loai,
    loai === 'GH'
      ? {
          ...(extendOpts?.thoiGianStr ? { thoiGianStr: extendOpts.thoiGianStr } : {}),
          ...(extendOpts?.thoiHanTamTruVnStr
            ? { thoiHanTamTruVnStr: extendOpts.thoiHanTamTruVnStr }
            : {}),
        }
      : undefined,
  );
}

/**
 * Dịch vụ điều phối đẩy cổng CSLT Bộ Công An 2 bước (`dryRun` -> gửi thật),
 * khóa `in-flight lock 409`, chặn cứng dữ liệu thật lên `CSLT_ENV=demo` (`Q19`),
 * khóa `TS`/`GH` chỉ cho `sent`/`extended` (`Q16`), tách nhóm VN/NNN (`Q23`),
 * cập nhật đồng bộ sau `GH` (`Q22`), bảo toàn trạng thái thành công khi thao tác lặp lỗi,
 * và xác nhận thủ công đã có trên cổng (`manual_confirm` có audit).
 */
export class CsltPortalService {
  private readonly repos: DbRepositories;
  private readonly csltClient: CsltClient;
  private readonly csltSessionStore: CsltSessionStore;
  private readonly getCsltEnvFn: () => CsltEnv;
  private readonly nowFn: () => number;
  private readonly log: Logger;
  private readonly inFlightOwners = new Set<string>();

  constructor(options: CsltPortalServiceOptions) {
    this.repos = options.repos;
    this.csltClient = options.csltClient;
    this.csltSessionStore = options.csltSessionStore;
    this.getCsltEnvFn = options.getCsltEnv;
    this.nowFn = options.now ?? (() => Date.now());
    this.log = options.logger ?? defaultLogger;
  }

  private getCsltEnv(): CsltEnv {
    return this.getCsltEnvFn();
  }

  public isOwnerInFlight(actorUsername: string): boolean {
    return this.inFlightOwners.has(buildCsltOwnerKey(actorUsername));
  }

  /** Lấy chi tiết 1 HSBA kèm kiểm tra tĩnh, kiểm tra khai báo, payload cô lập `SoBenhAn` và lịch sử gửi. */
  public async getCaseDetail(id: number): Promise<CsltCaseDetailResult> {
    const row = await this.repos.csltCases.findById(id);
    if (!row) {
      throw new AppError(
        'CSLT_CASE_NOT_FOUND',
        `Không tìm thấy hồ sơ lưu trú CSLT (id=${id}).`,
        404,
      );
    }

    const nowMs = this.nowFn();
    const issues = validateCsltCaseStatic(row.caseFields);
    const declareIssues = validateCsltDeclare(row.caseFields, { now: nowMs });
    const payloadPreview =
      row.qt === 0
        ? buildCsltApi4PayloadItem(row.caseFields)
        : buildCsltApi5PayloadItem(row.caseFields);
    const submissions = await this.repos.csltSubmissions.listByCaseId(id);

    return {
      case: row,
      issues,
      declareIssues,
      payloadPreview,
      submissions,
    };
  }

  /**
   * Đẩy cổng CSLT 2 bước:
   * - `dryRun: true`: kiểm tra trước theo giờ VN (`UTC+7`) + chống trùng lô + trả payload cô lập, không gọi cổng.
   * - `dryRun: false`:
   *   + Bắt buộc `confirmProduction === true` khi `CSLT_ENV === 'production'` (`400 CSLT_PROD_CONFIRM_REQUIRED`).
   *   + Chặn cứng dữ liệu thật lên `CSLT_ENV === 'demo'` (`400 CSLT_DEMO_REAL_DATA_BLOCKED`).
   *   + `TS`/`GH` CHỈ cho `sent`/`extended` (`400 CSLT_INVALID_STATUS_FOR_CHECKOUT`).
   *   + `extend` trộn VN/NNN -> `400 CSLT_MIXED_QT_NOT_ALLOWED`; `declare`/`checkout` tự tách nhóm VN/NNN.
   *   + Khóa `in-flight lock` theo `ownerKey` (`409 CSLT_SUBMIT_IN_FLIGHT`).
   *   + Lưu `previous_status` -> `sending` trước HTTP, chia lô + `fallbackSingleOn400`, dừng ngay timeout/5xx.
   *   + Khi `GH` thành công: cập nhật đồng bộ `ngay_di_date`, `case_fields_json.ngayDiDuKienStr` (+ `thoiHanTamTruStr` NNN).
   *   + Bảo toàn trạng thái thành công (`sent`/`checked_out`/`extended`) khi thao tác lặp/gia hạn lỗi.
   */
  public async submitCases(
    params: SubmitCsltCasesParams,
  ): Promise<SubmitCsltCasesResult> {
    const startMs = this.nowFn();
    const { action, dryRun } = params;
    const actorUsername = cleanText(params.actorUsername) || 'system';
    const ownerKey = buildCsltOwnerKey(actorUsername);
    const csltEnv = this.getCsltEnv();

    if (action !== 'declare' && action !== 'checkout' && action !== 'extend') {
      throw new AppError(
        'CSLT_INVALID_ACTION',
        'Hành động đẩy cổng chỉ chấp nhận declare, checkout hoặc extend.',
        400,
      );
    }

    const uniqueIds: number[] = [];
    const seenIds = new Set<number>();
    for (const rawId of params.caseIds) {
      if (Number.isInteger(rawId) && rawId > 0 && !seenIds.has(rawId)) {
        seenIds.add(rawId);
        uniqueIds.push(rawId);
      }
    }
    if (uniqueIds.length === 0) {
      throw new AppError(
        'CSLT_EMPTY_CASE_IDS',
        'Vui lòng chọn ít nhất một hồ sơ lưu trú CSLT để thực hiện.',
        400,
      );
    }

    const foundRows = await this.repos.csltCases.findByIds(uniqueIds);
    const rowById = new Map<number, CsltCaseRow>(foundRows.map((r) => [r.id, r]));
    const orderedCases: CsltCaseRow[] = [];
    const missingIds: number[] = [];

    for (const id of uniqueIds) {
      const row = rowById.get(id);
      if (!row) {
        missingIds.push(id);
      } else {
        orderedCases.push(row);
      }
    }

    if (missingIds.length > 0) {
      throw new AppError(
        'CSLT_CASE_NOT_FOUND',
        `Không tìm thấy ${missingIds.length} hồ sơ lưu trú CSLT trong hệ thống (id: ${missingIds.slice(0, 5).join(', ')}).`,
        404,
      );
    }

    const wrongEnvCases = orderedCases.filter((row) => row.csltEnv !== csltEnv);
    if (wrongEnvCases.length > 0) {
      throw new AppError(
        'CSLT_ENV_MISMATCH',
        `Có ${wrongEnvCases.length} hồ sơ thuộc môi trường CSLT khác với môi trường hiện tại (${csltEnv}).`,
        400,
      );
    }

    // Q23: `extend` (GH) cấm trộn lẫn VN (291) và NNN (0); `declare` / `checkout` tự tách 2 nhóm
    let vnCount = 0;
    let foreignCount = 0;
    for (const row of orderedCases) {
      if (row.qt === 291) vnCount += 1;
      else foreignCount += 1;
    }

    if (action === 'extend' && vnCount > 0 && foreignCount > 0) {
      throw new AppError(
        'CSLT_MIXED_QT_NOT_ALLOWED',
        'Không thể gia hạn (GH) trộn lẫn công dân Việt Nam và người nước ngoài trong cùng một lượt. Vui lòng chọn riêng từng nhóm quốc tịch.',
        400,
      );
    }

    // Q16: TS / GH CHỈ cho phép khi status ∈ {'sent', 'extended'}
    if (action === 'checkout' || action === 'extend') {
      const ineligible = orderedCases.filter(
        (row) => !CHECKOUT_ELIGIBLE_STATUSES.has(row.status),
      );
      if (ineligible.length > 0) {
        throw new AppError(
          'CSLT_INVALID_STATUS_FOR_CHECKOUT',
          `Có ${ineligible.length} hồ sơ không đủ điều kiện Trả sớm (TS) / Gia hạn (GH). Chỉ cho phép hồ sơ đang ở trạng thái Đã khai báo (sent) hoặc Đã gia hạn (extended); hồ sơ nộp Excel ngoài cổng cần Xác nhận thủ công trước.`,
          400,
        );
      }
    }

    // Chuẩn hóa tùy chọn Gia hạn (GH)
    const normalizedExtendOpts =
      action === 'extend'
        ? {
            thoiGianStr: params.extendOptions?.thoiGianStr
              ? formatDateTimeForCslt(params.extendOptions.thoiGianStr, '23:59:59')
              : '',
            thoiHanTamTruVnStr: params.extendOptions?.thoiHanTamTruVnStr
              ? formatDateTimeForCslt(
                  params.extendOptions.thoiHanTamTruVnStr,
                  '23:59:59',
                )
              : '',
          }
        : undefined;

    const nowMs = this.nowFn();
    const todayVnYmd = getVietnamTodayYmd(nowMs);

    // Chống trùng số giấy tờ trong cùng đợt gửi
    const dupMap = findCsltBatchDuplicates(
      orderedCases.map((row) => ({
        qt: row.qt,
        soGiayTo: row.caseFields.soGiayTo,
        soHoChieu: row.caseFields.soHoChieu,
        soHc: action !== 'declare' ? row.caseFields.soHoChieu : undefined,
        quocTich: row.caseFields.quocTich,
      })),
    );

    const prepared: PreparedEntry[] = orderedCases.map((row, idx) => {
      let issues: CsltIssue[];
      if (action === 'declare') {
        issues = validateCsltDeclare(row.caseFields, { now: nowMs, todayVnYmd });
      } else if (action === 'checkout') {
        issues = validateCsltChangeDate({
          fields: row.caseFields,
          status: row.status,
          loai: 'TS',
          now: nowMs,
          todayVnYmd,
        });
      } else {
        issues = validateCsltChangeDate({
          fields: row.caseFields,
          status: row.status,
          loai: 'GH',
          thoiGianStr: normalizedExtendOpts?.thoiGianStr,
          ...(normalizedExtendOpts?.thoiHanTamTruVnStr
            ? { thoiHanTamTruVnStr: normalizedExtendOpts.thoiHanTamTruVnStr }
            : {}),
          now: nowMs,
          todayVnYmd,
        });
      }

      const dupIssue = dupMap.get(idx);
      if (dupIssue) {
        issues = [...issues, dupIssue];
      }

      const valid = !hasCsltBlockingErrors(issues);
      const demoSafe = isDemoSafeCsltRecord({
        soBenhAn: row.soBenhAn ?? row.caseFields.soBenhAn,
        hoTen: row.hoTen || row.caseFields.hoTen,
      });
      const payload = buildPayloadForAction(
        row.caseFields,
        action,
        normalizedExtendOpts,
      );

      return {
        orderIndex: idx,
        row,
        issues,
        valid,
        demoSafe,
        payload,
      };
    });

    const validEntries = prepared.filter((p) => p.valid);
    const invalidEntries = prepared.filter((p) => !p.valid);
    const demoUnsafeCount = prepared.filter((p) => !p.demoSafe).length;

    // -------------------------------------------------------------------------
    // Bước 1: dryRun = true (chỉ kiểm tra cục bộ, tuyệt đối không gọi cổng BCA)
    // -------------------------------------------------------------------------
    if (dryRun) {
      const sessionSummary = this.csltSessionStore.getSummary(ownerKey);
      const items: SubmitCsltCaseItemResult[] = prepared.map((p) => ({
        caseId: p.row.id,
        recordKey: p.row.recordKey,
        soBenhAn: p.row.soBenhAn,
        qt: p.row.qt,
        hoTen: p.row.hoTen,
        previousStatus: p.row.status,
        status: p.row.status,
        valid: p.valid,
        demoSafe: p.demoSafe,
        issues: p.issues,
        outcome: p.valid ? 'ready' : 'invalid',
        httpStatus: null,
        apiCode: null,
        message: p.valid
          ? csltEnv === 'demo' && !p.demoSafe
            ? 'Đạt kiểm tra trường nhưng bị chặn gửi thật trên môi trường DEMO (không phải dữ liệu TESTBA*/TEST*)'
            : 'Hợp lệ — sẵn sàng gửi cổng CSLT'
          : p.issues[0]?.message ?? 'Hồ sơ có lỗi dữ liệu chặn',
        viaSingleFallback: false,
        payloadPreview: p.payload,
      }));

      const blockedByDemo = csltEnv === 'demo' && demoUnsafeCount > 0;
      const canSubmit = validEntries.length > 0 && !blockedByDemo;

      this.log.info(
        {
          actorUsername,
          csltId: sessionSummary?.csltId ?? null,
          csltEnv,
          action,
          dryRun: true,
          total: prepared.length,
          validCount: validEntries.length,
          invalidCount: invalidEntries.length,
          demoUnsafeCount,
          durationMs: Math.max(0, this.nowFn() - startMs),
        },
        'Hoàn tất kiểm tra trước (dryRun) đẩy cổng CSLT',
      );

      return {
        dryRun: true,
        csltEnv,
        action,
        requiresProductionConfirm: csltEnv === 'production',
        canSubmit,
        halted: false,
        csltUsername: sessionSummary?.csltUsername ?? null,
        csltId: sessionSummary?.csltId ?? null,
        summary: {
          total: prepared.length,
          validCount: validEntries.length,
          invalidCount: invalidEntries.length,
          sentCount: 0,
          failedCount: 0,
          skippedCount: 0,
          demoUnsafeCount,
          vnCount,
          foreignCount,
          batchesAttempted: 0,
          singleFallbacks: 0,
        },
        items,
      };
    }

    // -------------------------------------------------------------------------
    // Bước 2: dryRun = false — Các chốt chặn an toàn bắt buộc trước khi gửi thật
    // -------------------------------------------------------------------------
    if (csltEnv === 'production' && params.confirmProduction !== true) {
      throw new AppError(
        'CSLT_PROD_CONFIRM_REQUIRED',
        'Môi trường CSLT đang là PRODUCTION — bắt buộc xác nhận gửi thật (confirmProduction = true).',
        400,
      );
    }

    // Q19: Chặn cứng dữ liệu bệnh nhân thật lên CSLT_ENV=demo
    if (csltEnv === 'demo' && demoUnsafeCount > 0) {
      throw new AppError(
        'CSLT_DEMO_REAL_DATA_BLOCKED',
        `Môi trường CSLT đang là DEMO — chặn cứng gửi dữ liệu thật (${demoUnsafeCount} hồ sơ không bắt đầu bằng TESTBA hoặc TEST / [TEST]).`,
        400,
      );
    }

    // Chặn hồ sơ đang ở trạng thái sending
    if (orderedCases.some((row) => row.status === 'sending')) {
      throw new AppError(
        'CSLT_CASE_LOCKED',
        'Có hồ sơ đang trong quá trình gửi cổng CSLT (status = sending). Vui lòng chờ hoàn tất.',
        409,
      );
    }

    // In-flight lock theo từng user (ownerKey) -> 409 CONFLICT nếu bấm gửi đúp
    if (this.inFlightOwners.has(ownerKey)) {
      throw new AppError(
        'CSLT_SUBMIT_IN_FLIGHT',
        'Đang có một đợt đẩy cổng CSLT khác của tài khoản bạn đang chạy — vui lòng chờ hoàn tất.',
        409,
      );
    }

    this.inFlightOwners.add(ownerKey);
    try {
      // Kiểm tra phiên OAuth2 cá nhân & quyền `kbtt:create-3th`
      const initialToken = await this.csltSessionStore.getValidAccessToken(ownerKey, {
        requireCreateAuthority: true,
      });
      if (!initialToken.ok) {
        if (initialToken.reason === 'missing_authority') {
          throw new AppError('CSLT_MISSING_AUTHORITY', initialToken.message, 403);
        }
        if (
          initialToken.reason === 'not_authenticated' ||
          initialToken.reason === 'idle_expired'
        ) {
          throw new AppError('CSLT_NOT_AUTHENTICATED', initialToken.message, 401);
        }
        throw new AppError(
          'CSLT_SESSION_REFRESH_FAILED',
          initialToken.message,
          initialToken.httpStatus === 403 ? 403 : 401,
        );
      }

      let activeAccessToken = initialToken.accessToken;
      let activeSession: SafeCsltSessionSummary = initialToken.session;

      const resultsByIndex = new Map<number, SubmitCsltCaseItemResult>();

      for (const inv of invalidEntries) {
        resultsByIndex.set(inv.orderIndex, {
          caseId: inv.row.id,
          recordKey: inv.row.recordKey,
          soBenhAn: inv.row.soBenhAn,
          qt: inv.row.qt,
          hoTen: inv.row.hoTen,
          previousStatus: inv.row.status,
          status: inv.row.status,
          valid: false,
          demoSafe: inv.demoSafe,
          issues: inv.issues,
          outcome: 'invalid',
          httpStatus: null,
          apiCode: null,
          message: inv.issues[0]?.message ?? 'Hồ sơ không đạt kiểm tra trước',
          viaSingleFallback: false,
          payloadPreview: inv.payload,
        });
      }

      let totalSent = 0;
      let totalFailed = 0;
      let totalSkipped = 0;
      let batchesAttempted = 0;
      let singleFallbacks = 0;
      let overallHalted = false;
      let overallHaltReason: CsltBatchHaltReason | undefined;

      if (validEntries.length > 0) {
        const markNowIso = new Date(this.nowFn()).toISOString();
        await this.repos.csltCases.markSending(
          validEntries.map((v) => v.row.id),
          actorUsername,
          markNowIso,
        );

        const finalizedCaseIds = new Set<number>();
        const effectiveBatchSize = Math.max(
          1,
          Math.min(
            200,
            Math.floor(params.batchSize ?? this.csltClient.getConfigSummary().batchSize),
          ),
        );

        const groups: Array<{ qt: CsltQt; entries: PreparedEntry[] }> = [];
        const vnValid = validEntries.filter((e) => e.row.qt === 291);
        const foreignValid = validEntries.filter((e) => e.row.qt === 0);
        if (vnValid.length > 0) groups.push({ qt: 291, entries: vnValid });
        if (foreignValid.length > 0) groups.push({ qt: 0, entries: foreignValid });

        const sendChunk = async (
          qt: CsltQt,
          token: string,
          chunkEntries: PreparedEntry[],
        ): Promise<CsltBatchSendResult> => {
          const batchOpts = {
            batchSize: chunkEntries.length,
            fallbackSingleOn400: true,
          };
          if (action === 'declare') {
            if (qt === 291) {
              return this.csltClient.declareVn(
                token,
                chunkEntries.map((e) => e.payload as CsltApi5VnDeclareItem),
                batchOpts,
              );
            }
            return this.csltClient.declareForeign(
              token,
              chunkEntries.map((e) => e.payload as CsltApi4ForeignDeclareItem),
              batchOpts,
            );
          }
          if (qt === 291) {
            return this.csltClient.changeDateVn(
              token,
              chunkEntries.map((e) => e.payload as CsltApi12VnChangeDateItem),
              batchOpts,
            );
          }
          return this.csltClient.changeDateForeign(
            token,
            chunkEntries.map((e) => e.payload as CsltApi13ForeignChangeDateItem),
            batchOpts,
          );
        };

        try {
          for (const group of groups) {
            const operation = resolveOperation(action, group.qt);

            for (
              let offset = 0;
              offset < group.entries.length;
              offset += effectiveBatchSize
            ) {
              const chunk = group.entries.slice(offset, offset + effectiveBatchSize);

              if (overallHalted) {
                const skipNowIso = new Date(this.nowFn()).toISOString();
                for (const entry of chunk) {
                const skipMsg =
                  'Bỏ qua do lô trước bị lỗi kết nối / hệ thống / xác thực';
                await this.repos.csltCases.updateById(entry.row.id, {
                  status: entry.row.status,
                  previousStatus: null,
                  lastMessage: truncateText(skipMsg, 500),
                  updatedBy: actorUsername,
                  now: skipNowIso,
                });
                await this.repos.csltSubmissions.create({
                  caseId: entry.row.id,
                  csltEnv,
                  action,
                  operation,
                  httpStatus: null,
                  apiCode: null,
                  resultStatus: 'skipped',
                  csltId: truncateText(activeSession.csltId, 40),
                  csltUsername: truncateText(activeSession.csltUsername, 64),
                  actorUsername,
                  extendedTo:
                    action === 'extend'
                      ? truncateText(normalizedExtendOpts?.thoiGianStr, 32)
                      : null,
                  responseMessage: truncateText(skipMsg, 500),
                  createdAt: skipNowIso,
                });
                  finalizedCaseIds.add(entry.row.id);
                  totalSkipped += 1;
                  resultsByIndex.set(entry.orderIndex, {
                    caseId: entry.row.id,
                    recordKey: entry.row.recordKey,
                    soBenhAn: entry.row.soBenhAn,
                    qt: entry.row.qt,
                    hoTen: entry.row.hoTen,
                    previousStatus: entry.row.status,
                    status: entry.row.status,
                    valid: true,
                    demoSafe: entry.demoSafe,
                    issues: entry.issues,
                    outcome: 'skipped',
                    httpStatus: null,
                    apiCode: null,
                    message: skipMsg,
                    viaSingleFallback: false,
                    payloadPreview: entry.payload,
                  });
                }
                continue;
              }

              let chunkRes = await sendChunk(group.qt, activeAccessToken, chunk);

              // Gặp 401 giữa chừng (chưa có ca nào trong lô thành công) -> tự Refresh 1 lần rồi gửi lại lô đó
              if (
                chunkRes.halted &&
                chunkRes.haltReason === 'unauthorized' &&
                chunkRes.totalSent === 0
              ) {
                const refreshRes = await this.csltSessionStore.getValidAccessToken(
                  ownerKey,
                  {
                    forceRefresh: true,
                    requireCreateAuthority: true,
                  },
                );
                if (refreshRes.ok) {
                  activeAccessToken = refreshRes.accessToken;
                  activeSession = refreshRes.session;
                  chunkRes = await sendChunk(group.qt, activeAccessToken, chunk);
                }
              }

              batchesAttempted += chunkRes.batchesAttempted;
              singleFallbacks += chunkRes.totalSingleFallbacks;

              const doneNowIso = new Date(this.nowFn()).toISOString();

              for (let i = 0; i < chunk.length; i += 1) {
                const entry = chunk[i]!;
                const outcome = chunkRes.outcomes[i]!;
                const originalRow = entry.row;

                if (outcome.status === 'sent') {
                  let finalStatus: CsltCaseStatus = 'sent';
                  if (action === 'declare') {
                    finalStatus = 'sent';
                    await this.repos.csltCases.updateById(originalRow.id, {
                      status: 'sent',
                      previousStatus: null,
                      lastAction: 'declare',
                      lastMessage: truncateText(outcome.message, 500),
                      csltId: truncateText(activeSession.csltId ?? originalRow.csltId, 40),
                      firstSentAt: originalRow.firstSentAt ?? doneNowIso,
                      updatedBy: actorUsername,
                      now: doneNowIso,
                    });
                  } else if (action === 'checkout') {
                    finalStatus = 'checked_out';
                    await this.repos.csltCases.updateById(originalRow.id, {
                      status: 'checked_out',
                      previousStatus: null,
                      lastAction: 'checkout',
                      lastMessage: truncateText(outcome.message, 500),
                      csltId: truncateText(activeSession.csltId ?? originalRow.csltId, 40),
                      firstSentAt: originalRow.firstSentAt ?? doneNowIso,
                      updatedBy: actorUsername,
                      now: doneNowIso,
                    });
                  } else {
                    // Q22: GH thành công -> cập nhật đồng bộ ngay_di_date + case_fields_json.ngayDiDuKienStr (+ thoiHanTamTruStr NNN)
                    finalStatus = 'extended';
                    const newExtendTime = normalizedExtendOpts?.thoiGianStr ?? '';
                    const newVnTempStay = normalizedExtendOpts?.thoiHanTamTruVnStr ?? '';
                    const nextFields: CsltCaseFields = {
                      ...originalRow.caseFields,
                      ngayDiDuKienStr: newExtendTime,
                      ...(originalRow.qt === 0 &&
                      (!originalRow.caseFields.ngayTraPhongStr.trim() ||
                        originalRow.caseFields.ngayTraPhongStr ===
                          originalRow.caseFields.ngayDiDuKienStr)
                        ? { ngayTraPhongStr: newExtendTime }
                        : {}),
                      ...(originalRow.qt === 0 && newVnTempStay !== ''
                        ? { thoiHanTamTruStr: newVnTempStay }
                        : {}),
                    };
                    const nextSha = computeCsltCaseHash(nextFields);
                    await this.repos.csltCases.updateById(originalRow.id, {
                      ngayDiDate: newExtendTime.slice(0, 10),
                      caseFields: nextFields,
                      dataSha256: nextSha,
                      status: 'extended',
                      previousStatus: null,
                      lastAction: 'extend',
                      lastExtendedTo: truncateText(newExtendTime, 32),
                      lastMessage: truncateText(outcome.message, 500),
                      csltId: truncateText(activeSession.csltId ?? originalRow.csltId, 40),
                      firstSentAt: originalRow.firstSentAt ?? doneNowIso,
                      updatedBy: actorUsername,
                      now: doneNowIso,
                    });
                  }

                  await this.repos.csltSubmissions.create({
                    caseId: originalRow.id,
                    csltEnv,
                    action,
                    operation,
                    httpStatus: outcome.httpStatus,
                    apiCode: truncateText(outcome.apiCode, 32),
                    resultStatus: 'sent',
                    csltId: truncateText(activeSession.csltId, 40),
                    csltUsername: truncateText(activeSession.csltUsername, 64),
                    actorUsername,
                    extendedTo:
                      action === 'extend'
                        ? truncateText(normalizedExtendOpts?.thoiGianStr, 32)
                        : null,
                    responseMessage: truncateText(outcome.message, 500),
                    createdAt: doneNowIso,
                  });

                  finalizedCaseIds.add(originalRow.id);
                  totalSent += 1;
                  resultsByIndex.set(entry.orderIndex, {
                    caseId: originalRow.id,
                    recordKey: originalRow.recordKey,
                    soBenhAn: originalRow.soBenhAn,
                    qt: originalRow.qt,
                    hoTen: originalRow.hoTen,
                    previousStatus: originalRow.status,
                    status: finalStatus,
                    valid: true,
                    demoSafe: entry.demoSafe,
                    issues: entry.issues,
                    outcome: 'sent',
                    httpStatus: outcome.httpStatus,
                    apiCode: outcome.apiCode,
                    message: outcome.message,
                    viaSingleFallback: outcome.viaSingleFallback,
                    payloadPreview: entry.payload,
                  });
                } else if (outcome.status === 'failed') {
                  // Bảo toàn trạng thái thành công nếu trước đó đã sent/checked_out/extended (CSLT-SPEC.md §4.2 #3)
                  const preservedStatus: CsltCaseStatus =
                    PRESERVED_SUCCESS_STATUSES.has(originalRow.status)
                      ? originalRow.status
                      : 'failed';

                  await this.repos.csltCases.updateById(originalRow.id, {
                    status: preservedStatus,
                    previousStatus: null,
                    lastMessage: truncateText(outcome.message, 500),
                    firstSentAt: originalRow.firstSentAt,
                    updatedBy: actorUsername,
                    now: doneNowIso,
                  });

                  await this.repos.csltSubmissions.create({
                    caseId: originalRow.id,
                    csltEnv,
                    action,
                    operation,
                    httpStatus: outcome.httpStatus,
                    apiCode: truncateText(outcome.apiCode, 32),
                    resultStatus: 'failed',
                    csltId: truncateText(activeSession.csltId, 40),
                    csltUsername: truncateText(activeSession.csltUsername, 64),
                    actorUsername,
                    extendedTo:
                      action === 'extend'
                        ? truncateText(normalizedExtendOpts?.thoiGianStr, 32)
                        : null,
                    responseMessage: truncateText(outcome.message, 500),
                    createdAt: doneNowIso,
                  });

                  finalizedCaseIds.add(originalRow.id);
                  totalFailed += 1;
                  resultsByIndex.set(entry.orderIndex, {
                    caseId: originalRow.id,
                    recordKey: originalRow.recordKey,
                    soBenhAn: originalRow.soBenhAn,
                    qt: originalRow.qt,
                    hoTen: originalRow.hoTen,
                    previousStatus: originalRow.status,
                    status: preservedStatus,
                    valid: true,
                    demoSafe: entry.demoSafe,
                    issues: entry.issues,
                    outcome: 'failed',
                    httpStatus: outcome.httpStatus,
                    apiCode: outcome.apiCode,
                    message: outcome.message,
                    viaSingleFallback: outcome.viaSingleFallback,
                    payloadPreview: entry.payload,
                  });
                } else {
                  // outcome.status === 'skipped' (chưa gửi HTTP -> trả về previousStatus gốc)
                  await this.repos.csltCases.updateById(originalRow.id, {
                    status: originalRow.status,
                    previousStatus: null,
                    lastMessage: truncateText(outcome.message, 500),
                    updatedBy: actorUsername,
                    now: doneNowIso,
                  });

                  await this.repos.csltSubmissions.create({
                    caseId: originalRow.id,
                    csltEnv,
                    action,
                    operation,
                    httpStatus: null,
                    apiCode: null,
                    resultStatus: 'skipped',
                    csltId: truncateText(activeSession.csltId, 40),
                    csltUsername: truncateText(activeSession.csltUsername, 64),
                    actorUsername,
                    extendedTo:
                      action === 'extend'
                        ? truncateText(normalizedExtendOpts?.thoiGianStr, 32)
                        : null,
                    responseMessage: truncateText(outcome.message, 500),
                    createdAt: doneNowIso,
                  });

                  finalizedCaseIds.add(originalRow.id);
                  totalSkipped += 1;
                  resultsByIndex.set(entry.orderIndex, {
                    caseId: originalRow.id,
                    recordKey: originalRow.recordKey,
                    soBenhAn: originalRow.soBenhAn,
                    qt: originalRow.qt,
                    hoTen: originalRow.hoTen,
                    previousStatus: originalRow.status,
                    status: originalRow.status,
                    valid: true,
                    demoSafe: entry.demoSafe,
                    issues: entry.issues,
                    outcome: 'skipped',
                    httpStatus: null,
                    apiCode: null,
                    message: outcome.message,
                    viaSingleFallback: outcome.viaSingleFallback,
                    payloadPreview: entry.payload,
                  });
                }
              }

              if (chunkRes.halted) {
                overallHalted = true;
                overallHaltReason = chunkRes.haltReason;
              }
            }
          }
        } catch (unexpectedErr) {
          // Bảo vệ tuyệt đối: không để bất kỳ hồ sơ nào kẹt mãi ở `sending` khi có ngoại lệ bất ngờ
          const restoreIso = new Date(this.nowFn()).toISOString();
          for (const entry of validEntries) {
            if (!finalizedCaseIds.has(entry.row.id)) {
              const fallbackStatus: CsltCaseStatus = PRESERVED_SUCCESS_STATUSES.has(
                entry.row.status,
              )
                ? entry.row.status
                : 'failed';
              try {
                await this.repos.csltCases.updateById(entry.row.id, {
                  status: fallbackStatus,
                  previousStatus: null,
                  lastMessage:
                    'Đợt gửi cổng CSLT gặp lỗi nội bộ đột ngột — vui lòng kiểm tra lại trên cổng BCA.',
                  updatedBy: actorUsername,
                  now: restoreIso,
                });
              } catch {
                // ignore secondary restore failure
              }
            }
          }
          throw unexpectedErr;
        }
      }

      const orderedItems: SubmitCsltCaseItemResult[] = prepared.map(
        (p) => resultsByIndex.get(p.orderIndex)!,
      );

      this.log.info(
        {
          actorUsername,
          csltId: activeSession.csltId,
          csltEnv,
          action,
          dryRun: false,
          total: prepared.length,
          validCount: validEntries.length,
          invalidCount: invalidEntries.length,
          sentCount: totalSent,
          failedCount: totalFailed,
          skippedCount: totalSkipped,
          batchesAttempted,
          singleFallbacks,
          halted: overallHalted,
          ...(overallHaltReason ? { haltReason: overallHaltReason } : {}),
          durationMs: Math.max(0, this.nowFn() - startMs),
        },
        'Hoàn tất đợt đẩy cổng CSLT Bộ Công An',
      );

      return {
        dryRun: false,
        csltEnv,
        action,
        requiresProductionConfirm: csltEnv === 'production',
        canSubmit: true,
        halted: overallHalted,
        ...(overallHaltReason ? { haltReason: overallHaltReason } : {}),
        csltUsername: activeSession.csltUsername,
        csltId: activeSession.csltId,
        summary: {
          total: prepared.length,
          validCount: validEntries.length,
          invalidCount: invalidEntries.length,
          sentCount: totalSent,
          failedCount: totalFailed,
          skippedCount: totalSkipped,
          demoUnsafeCount,
          vnCount,
          foreignCount,
          batchesAttempted,
          singleFallbacks,
        },
        items: orderedItems,
      };
    } finally {
      this.inFlightOwners.delete(ownerKey);
    }
  }

  /**
   * Xác nhận thủ công hồ sơ đã có trên cổng BCA (`POST /api/cslt/cases/:id/manual-confirm`):
   * - Chỉ cho phép khi `status ∈ {'unsent', 'invalid', 'failed'}`.
   * - Bắt buộc `note` tối thiểu 5 ký tự (sau `.trim()`).
   * - Đặt `status = 'sent'`, `lastAction = 'manual_confirm'` và ghi 1 bản ghi audit vào `gksk_cslt_submissions`.
   */
  public async manualConfirmCase(
    params: ManualConfirmCsltCaseParams,
  ): Promise<ManualConfirmCsltCaseResult> {
    const cleanNote = cleanText(params.note);
    if (cleanNote.length < 5) {
      throw new AppError(
        'CSLT_MANUAL_CONFIRM_NOTE_TOO_SHORT',
        'Vui lòng nhập ghi chú lý do xác nhận thủ công tối thiểu 5 ký tự.',
        400,
      );
    }

    const existing = await this.repos.csltCases.findById(params.caseId);
    if (!existing) {
      throw new AppError(
        'CSLT_CASE_NOT_FOUND',
        `Không tìm thấy hồ sơ lưu trú CSLT (id=${params.caseId}).`,
        404,
      );
    }

    if (!CSLT_EDITABLE_STATUSES.has(existing.status)) {
      throw new AppError(
        'CSLT_CASE_LOCKED',
        'Chỉ cho phép xác nhận thủ công đối với hồ sơ đang ở trạng thái Chưa đẩy (unsent), Lỗi dữ liệu (invalid) hoặc Đẩy lỗi (failed).',
        409,
      );
    }

    const actorUsername = cleanText(params.actorUsername) || 'system';
    const nowIso = new Date(this.nowFn()).toISOString();

    const updated = await this.repos.csltCases.updateById(existing.id, {
      status: 'sent',
      previousStatus: null,
      lastAction: 'manual_confirm',
      lastMessage: truncateText(cleanNote, 500),
      firstSentAt: existing.firstSentAt ?? nowIso,
      updatedBy: actorUsername,
      now: nowIso,
    });

    if (!updated) {
      throw new AppError(
        'CSLT_CASE_NOT_FOUND',
        `Không tìm thấy hồ sơ lưu trú CSLT (id=${params.caseId}).`,
        404,
      );
    }

    const submission = await this.repos.csltSubmissions.create({
      caseId: existing.id,
      csltEnv: existing.csltEnv,
      action: 'manual_confirm',
      operation: 'manual-sync',
      httpStatus: null,
      apiCode: null,
      resultStatus: 'sent',
      csltId: truncateText(existing.csltId, 40),
      csltUsername: null,
      actorUsername,
      extendedTo: null,
      responseMessage: truncateText(cleanNote, 500),
      createdAt: nowIso,
    });

    this.log.info(
      {
        caseId: existing.id,
        csltEnv: existing.csltEnv,
        actorUsername,
        previousStatus: existing.status,
        submissionId: submission.id,
      },
      'Xác nhận thủ công hồ sơ CSLT đã có trên cổng BCA',
    );

    return { row: updated, submission };
  }
}

export function createCsltPortalService(
  options: CsltPortalServiceOptions,
): CsltPortalService {
  return new CsltPortalService(options);
}
