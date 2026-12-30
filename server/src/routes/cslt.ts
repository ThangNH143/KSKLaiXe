import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import multer, { MulterError } from 'multer';
import type { Logger } from 'pino';
import { z } from 'zod';
import {
  CSLT_DOCUMENT_TYPES,
  CSLT_RESIDENCE_TYPES,
  CSLT_STAY_REASONS,
  DEPARTMENT_LIST,
  getVietnamTodayYmd,
  type CsltCaseFields,
  type CsltCaseStatus,
  type CsltEnv,
  type CsltQt,
  type CsltTab,
} from '@gksk/shared';
import type { CsltClient } from '../cslt/csltClient.js';
import {
  buildCsltBcaExcel,
  buildCsltReconcileExcel,
  loadOfflineCsltCatalogs,
  MAX_CSLT_EXCEL_DATA_ROWS,
  MAX_CSLT_EXCEL_FILE_BYTES,
} from '../cslt/excelTemplate.js';
import {
  buildCsltOwnerKey,
  type CsltSessionStore,
  type SafeCsltSessionSummary,
} from '../cslt/csltSessionStore.js';
import type { HisClient } from '../cslt/hisClient.js';
import type { CsltCaseListQuery, CsltCaseRow, DbRepositories } from '../db/types.js';
import { logger as defaultLogger } from '../logger.js';
import { AppError } from '../middleware/errorHandler.js';
import {
  getAuthSession,
  type RequirePermissionFn,
} from '../middleware/requireAuth.js';
import type { CsltPortalService } from '../services/csltPortalService.js';
import type { CsltSyncService } from '../services/csltSyncService.js';
import { hasXlsxMagicBytes } from '../services/importService.js';

const CSLT_TABLE_NAMES = [
  'gksk_cslt_batches',
  'gksk_cslt_cases',
  'gksk_cslt_submissions',
] as const;

const VALID_CSLT_TABS = new Set<CsltTab>([
  'all',
  'unsent',
  'sent',
  'attention',
  'checked_out',
  'extended',
]);

const VALID_CSLT_STATUSES = new Set<CsltCaseStatus>([
  'invalid',
  'unsent',
  'sending',
  'sent',
  'failed',
  'checked_out',
  'extended',
]);

const uploadCsltExcel = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_CSLT_EXCEL_FILE_BYTES,
    files: 1,
  },
});

const csltLoginBodySchema = z.object({
  username: z
    .string({ error: 'Vui lòng nhập tài khoản CSLT.' })
    .trim()
    .min(1, 'Tài khoản CSLT không được để trống.')
    .max(128, 'Tài khoản CSLT tối đa 128 ký tự.'),
  password: z
    .string({ error: 'Vui lòng nhập mật khẩu CSLT.' })
    .min(1, 'Mật khẩu CSLT không được để trống.')
    .max(256, 'Mật khẩu CSLT tối đa 256 ký tự.'),
});

const hisPreviewBodySchema = z.object({
  fromDate: z
    .string({ error: 'Vui lòng chọn ngày bắt đầu (fromDate).' })
    .trim()
    .min(1, 'Ngày bắt đầu không được để trống.'),
  toDate: z
    .string({ error: 'Vui lòng chọn ngày kết thúc (toDate).' })
    .trim()
    .min(1, 'Ngày kết thúc không được để trống.'),
  khoaId: z.union([z.number().int().min(0), z.null()]).optional().default(0),
  qt: z.union([z.literal(291), z.literal(0)], {
    error: 'Tham số qt chỉ chấp nhận 291 (Việt Nam) hoặc 0 (Nước ngoài).',
  }),
});

const commitSyncBodySchema = z.object({
  sourceType: z.enum([
    'his',
    'excel_bca_vn',
    'excel_bca_nn',
    'excel_bca',
    'excel_reconcile',
  ]),
  sourceLabel: z.string().trim().min(1, 'sourceLabel không được để trống.').max(255),
  qt: z.union([z.literal(291), z.literal(0)], {
    error: 'Tham số qt chỉ chấp nhận 291 (Việt Nam) hoặc 0 (Nước ngoài).',
  }),
  overwriteEmpty: z.boolean().optional().default(false),
  items: z
    .array(
      z.object({
        recordKey: z.string().trim().optional(),
        khoaId: z.union([z.number().int().min(0), z.null()]).optional(),
        selected: z.boolean().optional(),
        caseFields: z.record(z.string(), z.unknown()),
      }),
    )
    .max(
      MAX_CSLT_EXCEL_DATA_ROWS,
      `Mỗi lượt lưu tối đa ${MAX_CSLT_EXCEL_DATA_ROWS} hồ sơ.`,
    ),
});

const bulkExpectedDepartureBodySchema = z.object({
  ids: z
    .array(z.number().int().positive())
    .min(1, 'Danh sách hồ sơ (ids) không được để trống.')
    .max(MAX_CSLT_EXCEL_DATA_ROWS),
  mode: z.enum(['add_days', 'fixed_date']),
  days: z.number().int().min(1).max(30).optional(),
  fixedDateTime: z.string().trim().optional(),
  overwriteExisting: z.boolean().optional().default(false),
});

const manualConfirmBodySchema = z.object({
  note: z
    .string({ error: 'Vui lòng nhập ghi chú xác nhận thủ công.' })
    .trim()
    .min(5, 'Ghi chú xác nhận thủ công phải có ít nhất 5 ký tự.')
    .max(500, 'Ghi chú xác nhận thủ công tối đa 500 ký tự.'),
});

const submitBodySchema = z.object({
  action: z.enum(['declare', 'checkout', 'extend'], {
    error: 'Hành động chỉ chấp nhận declare, checkout hoặc extend.',
  }),
  caseIds: z
    .array(z.number().int().positive())
    .min(1, 'Vui lòng chọn ít nhất một hồ sơ (caseIds).')
    .max(MAX_CSLT_EXCEL_DATA_ROWS),
  dryRun: z.boolean(),
  confirmProduction: z.boolean().optional(),
  extendOptions: z
    .object({
      thoiGianStr: z.string().trim(),
      thoiHanTamTruVnStr: z.string().trim().optional(),
    })
    .optional(),
});

function parsePositiveId(raw: unknown, errorCode: string, label: string): number {
  if (typeof raw !== 'string' || !/^\d+$/.test(raw.trim())) {
    throw new AppError(errorCode, `${label} phải là số nguyên dương.`, 400);
  }
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new AppError(errorCode, `${label} phải là số nguyên dương.`, 400);
  }
  return parsed;
}

function getQueryString(value: unknown): string | undefined {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  return undefined;
}

function parseOptionalQt(raw: unknown): CsltQt | undefined {
  const str = getQueryString(raw);
  if (str === undefined) {
    return undefined;
  }
  if (str === '291') {
    return 291;
  }
  if (str === '0') {
    return 0;
  }
  throw new AppError(
    'CSLT_INVALID_QT',
    'Tham số qt chỉ chấp nhận 291 (Việt Nam) hoặc 0 (Nước ngoài).',
    400,
  );
}

function parseRequiredQt(raw: unknown): CsltQt {
  const str = getQueryString(raw);
  if (str === '291') {
    return 291;
  }
  if (str === '0') {
    return 0;
  }
  throw new AppError(
    'CSLT_QT_REQUIRED',
    'Bắt buộc truyền tham số qt=291 (Việt Nam) hoặc qt=0 (Nước ngoài).',
    400,
  );
}

function parseIdsQueryParam(raw: unknown): number[] | undefined {
  const str = getQueryString(raw);
  if (str === undefined) {
    return undefined;
  }
  const parts = str.split(',').map((s) => s.trim()).filter(Boolean);
  if (parts.length === 0) {
    throw new AppError(
      'CSLT_INVALID_EXPORT_IDS',
      'Tham số ids không hợp lệ (cần danh sách số nguyên dương cách nhau bởi dấu phẩy).',
      400,
    );
  }
  const ids: number[] = [];
  const seen = new Set<number>();
  for (const part of parts) {
    if (!/^\d+$/.test(part)) {
      throw new AppError(
        'CSLT_INVALID_EXPORT_IDS',
        'Tham số ids chỉ chấp nhận các số nguyên dương cách nhau bởi dấu phẩy.',
        400,
      );
    }
    const num = Number.parseInt(part, 10);
    if (!Number.isSafeInteger(num) || num <= 0) {
      throw new AppError(
        'CSLT_INVALID_EXPORT_IDS',
        'Tham số ids chỉ chấp nhận các số nguyên dương.',
        400,
      );
    }
    if (!seen.has(num)) {
      seen.add(num);
      ids.push(num);
    }
  }
  return ids;
}

function parseCsltListQuery(req: Request, csltEnv: CsltEnv): CsltCaseListQuery {
  const query: CsltCaseListQuery = { csltEnv };

  const rawTab = getQueryString(req.query.tab);
  if (rawTab !== undefined) {
    if (!VALID_CSLT_TABS.has(rawTab as CsltTab)) {
      throw new AppError(
        'CSLT_INVALID_TAB',
        'Tham số tab chỉ chấp nhận: all, unsent, sent, attention, checked_out, extended.',
        400,
      );
    }
    query.tab = rawTab as CsltTab;
  }

  const rawStatus = getQueryString(req.query.status);
  if (rawStatus !== undefined) {
    if (!VALID_CSLT_STATUSES.has(rawStatus as CsltCaseStatus)) {
      throw new AppError(
        'CSLT_INVALID_STATUS',
        'Tham số status không hợp lệ.',
        400,
      );
    }
    query.status = rawStatus as CsltCaseStatus;
  }

  const qt = parseOptionalQt(req.query.qt);
  if (qt !== undefined) {
    query.qt = qt;
  }

  const rawKhoaId = getQueryString(req.query.khoaId);
  if (rawKhoaId !== undefined && rawKhoaId !== '0') {
    query.khoaId = parsePositiveId(rawKhoaId, 'CSLT_INVALID_KHOA_ID', 'Tham số khoaId');
  }

  const rawBatchId = getQueryString(req.query.batchId);
  if (rawBatchId !== undefined) {
    query.batchId = parsePositiveId(
      rawBatchId,
      'CSLT_INVALID_BATCH_ID',
      'Tham số batchId',
    );
  }

  const rawFromDate = getQueryString(req.query.fromDate);
  if (rawFromDate !== undefined) {
    query.fromDate = rawFromDate;
  }

  const rawToDate = getQueryString(req.query.toDate);
  if (rawToDate !== undefined) {
    query.toDate = rawToDate;
  }

  const rawQ = getQueryString(req.query.q);
  if (rawQ !== undefined) {
    query.q = rawQ;
  }

  const rawPage = getQueryString(req.query.page);
  if (rawPage !== undefined) {
    query.page = parsePositiveId(rawPage, 'CSLT_INVALID_PAGE', 'Tham số page');
  }

  const rawPageSize = getQueryString(req.query.pageSize);
  if (rawPageSize !== undefined) {
    const pageSize = parsePositiveId(
      rawPageSize,
      'CSLT_INVALID_PAGE_SIZE',
      'Tham số pageSize',
    );
    if (pageSize > MAX_CSLT_EXCEL_DATA_ROWS) {
      throw new AppError(
        'CSLT_INVALID_PAGE_SIZE',
        `Tham số pageSize tối đa là ${MAX_CSLT_EXCEL_DATA_ROWS}.`,
        400,
      );
    }
    query.pageSize = pageSize;
  }

  return query;
}

function buildContentDispositionAttachment(fileName: string): string {
  const utf8SafeName = fileName.replace(/["\\\r\n]/g, '_');
  const asciiFallback =
    utf8SafeName
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[đĐ]/g, (ch) => (ch === 'đ' ? 'd' : 'D'))
      .replace(/[^\x20-\x7e]/g, '_')
      .replace(/["\\;\r\n]/g, '_')
      .trim() || 'download';
  const encoded = encodeURIComponent(utf8SafeName);
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

export interface CsltSessionStatusPayload {
  csltEnv: CsltEnv;
  csltBaseUrlHost: string;
  hisConfigured: boolean;
  csltConfigured: boolean;
  authenticated: boolean;
  session: SafeCsltSessionSummary | null;
}

export interface CsltRouterDeps {
  repos: DbRepositories;
  hisClient: HisClient;
  csltClient: CsltClient;
  csltSessionStore: CsltSessionStore;
  csltSyncService: CsltSyncService;
  csltPortalService: CsltPortalService;
  getCsltEnv: () => CsltEnv;
  requirePermission: RequirePermissionFn;
  templatesDir?: string;
  now?: () => number;
  logger?: Logger;
}

/**
 * Router Phân hệ 2 — Khai báo Lưu trú & Tạm trú CSLT Bộ Công An (`CSLT-SPEC.md §7`, `ARCHITECTURE.md §4`).
 *
 * BẮT BUỘC gắn `requirePermission('cslt.*')` trực tiếp trên từng route handler (tuyệt đối không dùng `router.use` trên router không prefix).
 */
export function createCsltRouter(deps: CsltRouterDeps): Router {
  const router = Router();
  const {
    repos,
    hisClient,
    csltClient,
    csltSessionStore,
    csltSyncService,
    csltPortalService,
    getCsltEnv,
    requirePermission,
    templatesDir,
  } = deps;
  const nowFn = deps.now ?? (() => Date.now());
  const log = deps.logger ?? defaultLogger;

  function requireUsername(req: Request): string {
    const session = getAuthSession(req);
    if (!session?.username) {
      throw new AppError(
        'UNAUTHORIZED',
        'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.',
        401,
      );
    }
    return session.username;
  }

  function buildSessionStatusPayload(username: string): CsltSessionStatusPayload {
    const ownerKey = buildCsltOwnerKey(username);
    const sessionSummary = csltSessionStore.getSummary(ownerKey);
    const csltCfg = csltClient.getConfigSummary();
    return {
      csltEnv: getCsltEnv(),
      csltBaseUrlHost: csltCfg.baseUrlHost,
      hisConfigured: hisClient.isConfigured(),
      csltConfigured: csltCfg.configured,
      authenticated: sessionSummary !== null,
      session: sessionSummary,
    };
  }

  // ---------------------------------------------------------------------------
  // 1. Phiên CSLT cá nhân & Kiểm tra kết nối (mở cho mọi user đã đăng nhập)
  // ---------------------------------------------------------------------------

  router.get(
    '/cslt/session',
    requirePermission('cslt.view'),
    (req: Request, res: Response, next: NextFunction) => {
      try {
        const username = requireUsername(req);
        res.status(200).json(buildSessionStatusPayload(username));
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/cslt/session/login',
    requirePermission('cslt.view'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const username = requireUsername(req);
        const parsed = csltLoginBodySchema.safeParse(req.body);
        if (!parsed.success) {
          throw new AppError(
            'CSLT_INVALID_LOGIN_PAYLOAD',
            parsed.error.issues[0]?.message ??
              'Vui lòng nhập đầy đủ tài khoản và mật khẩu CSLT.',
            400,
          );
        }

        const ownerKey = buildCsltOwnerKey(username);
        const loginRes = await csltSessionStore.login(
          ownerKey,
          parsed.data.username,
          parsed.data.password,
        );

        if (!loginRes.ok) {
          let httpStatus = 502;
          let code = 'CSLT_LOGIN_FAILED';
          if (loginRes.kind === 'unauthorized') {
            httpStatus = 401;
            code = 'CSLT_INVALID_CREDENTIALS';
          } else if (loginRes.kind === 'forbidden') {
            httpStatus = 403;
            code = 'CSLT_LOGIN_FORBIDDEN';
          } else if (loginRes.kind === 'config') {
            httpStatus = 503;
            code = 'CSLT_NOT_CONFIGURED';
          } else if (loginRes.kind === 'timeout') {
            httpStatus = 504;
            code = 'CSLT_TIMEOUT';
          } else if (
            loginRes.kind === 'validation' ||
            loginRes.kind === 'business_error'
          ) {
            httpStatus = 400;
            code = 'CSLT_LOGIN_REJECTED';
          }
          throw new AppError(code, loginRes.message, httpStatus);
        }

        res.status(200).json(buildSessionStatusPayload(username));
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/cslt/session/logout',
    requirePermission('cslt.view'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const username = requireUsername(req);
        const ownerKey = buildCsltOwnerKey(username);
        const revoked = await csltSessionStore.revokeByOwner(
          ownerKey,
          'manual_disconnect',
        );
        res.status(200).json({
          ok: true,
          revoked,
          ...buildSessionStatusPayload(username),
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/cslt/check-connection',
    requirePermission('cslt.view'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const username = requireUsername(req);
        const csltEnv = getCsltEnv();
        const checkedAt = new Date(nowFn()).toISOString();
        const csltCfg = csltClient.getConfigSummary();

        // (1) Kiểm tra 3 bảng gksk_cslt_* trong DB
        let database: {
          ok: boolean;
          kind: 'in-memory' | 'mssql';
          tables: readonly string[];
          batchCount: number;
          caseCount: number;
          message: string;
        };
        try {
          const [batches, counts] = await Promise.all([
            repos.csltBatches.list({ csltEnv }),
            repos.csltCases.countByStatus({ csltEnv }),
          ]);
          database = {
            ok: true,
            kind: repos.kind,
            tables: CSLT_TABLE_NAMES,
            batchCount: batches.length,
            caseCount: counts.all,
            message:
              repos.kind === 'mssql'
                ? `Kết nối MSSQL thành công (${CSLT_TABLE_NAMES.length} bảng gksk_cslt_* sẵn sàng, ${counts.all} HSBA trên môi trường ${csltEnv}).`
                : `Kho dữ liệu bộ nhớ InMemory đang hoạt động (${CSLT_TABLE_NAMES.length} bảng gksk_cslt_*, ${counts.all} HSBA trên môi trường ${csltEnv}).`,
          };
        } catch (dbErr) {
          database = {
            ok: false,
            kind: repos.kind,
            tables: CSLT_TABLE_NAMES,
            batchCount: 0,
            caseCount: 0,
            message: `Lỗi truy vấn bảng gksk_cslt_*: ${
              dbErr instanceof Error ? dbErr.message : 'Lỗi không xác định'
            }`,
          };
        }

        // (2) Kiểm tra kết nối mạng tới HIS/C# & (3) Kiểm tra danh mục công khai CSLT API 10 song song
        const [hisCheck, csltPublicCheck] = await Promise.all([
          hisClient.checkConnection({ reportUser: username }),
          csltClient.checkPublicConnectivity(),
        ]);

        // (4) Kiểm tra tình trạng phiên CSLT cá nhân & quyền kbtt:create-3th
        const ownerKey = buildCsltOwnerKey(username);
        const personalSession = csltSessionStore.getSummary(ownerKey);
        const nowMs = nowFn();
        const expiresAtMs = personalSession
          ? Date.parse(personalSession.expiresAt)
          : NaN;
        const expired =
          personalSession !== null &&
          Number.isFinite(expiresAtMs) &&
          expiresAtMs <= nowMs;

        const csltSession = {
          authenticated: personalSession !== null,
          hasCreateAuthority: personalSession?.hasCreateAuthority ?? false,
          expired,
          session: personalSession,
          message: !personalSession
            ? 'Chưa đăng nhập tài khoản CSLT cá nhân — vui lòng đăng nhập để đẩy cổng.'
            : expired
              ? 'Phiên CSLT hiện tại đã hết hạn AccessToken — hệ thống sẽ tự gia hạn (Refresh) hoặc yêu cầu đăng nhập lại.'
              : !personalSession.hasCreateAuthority
                ? 'Tài khoản CSLT đã đăng nhập nhưng thiếu quyền bắt buộc "kbtt:create-3th".'
                : `Phiên CSLT của ${personalSession.csltUsername} hợp lệ và có đầy đủ quyền kbtt:create-3th.`,
        };

        log.info(
          {
            event: 'cslt_connection_checked',
            actorUsername: username,
            csltEnv,
            dbOk: database.ok,
            hisOk: hisCheck.ok,
            csltPublicOk: csltPublicCheck.ok,
            csltSessionAuthenticated: csltSession.authenticated,
            csltHasCreateAuthority: csltSession.hasCreateAuthority,
          },
          'Hoàn tất kiểm tra kết nối Phân hệ Lưu trú (CSLT)',
        );

        res.status(200).json({
          ok: database.ok && hisCheck.ok && csltPublicCheck.ok,
          checkedAt,
          csltEnv,
          database,
          his: hisCheck,
          csltPublic: {
            ...csltPublicCheck,
            csltEnv,
            baseUrlHost: csltCfg.baseUrlHost,
            configured: csltCfg.configured,
          },
          csltSession,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // 2. Danh mục dùng chung (departments + API 6–11 có fallback offline)
  // ---------------------------------------------------------------------------

  router.get(
    '/cslt/catalogs/:type',
    requirePermission('cslt.view'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const type = String(req.params.type ?? '').trim().toLowerCase();
        const bypassCache = getQueryString(req.query.refresh) === '1';

        if (type === 'departments') {
          res.status(200).json({
            type: 'departments',
            source: 'static',
            fromCache: false,
            items: DEPARTMENT_LIST,
          });
          return;
        }

        if (type === 'quoc-tich') {
          const live = await csltClient.getNationalities({ bypassCache });
          if (live.ok) {
            res.status(200).json({
              type,
              source: 'live',
              fromCache: live.fromCache,
              items: live.data,
            });
            return;
          }
          const offline = await loadOfflineCsltCatalogs(templatesDir);
          const items = Array.from(offline.nationalitiesByCode.entries()).map(
            ([maQT, display]) => ({
              maQT,
              tenQT: display.includes(' - ') ? display.split(' - ').slice(1).join(' - ') : display,
            }),
          );
          res.status(200).json({
            type,
            source: 'offline',
            fromCache: false,
            warning: live.message,
            items,
          });
          return;
        }

        if (type === 'tinh-tp') {
          const live = await csltClient.getProvinces({ bypassCache });
          if (live.ok) {
            res.status(200).json({
              type,
              source: 'live',
              fromCache: live.fromCache,
              items: live.data,
            });
            return;
          }
          const offline = await loadOfflineCsltCatalogs(templatesDir);
          res.status(200).json({
            type,
            source: 'offline',
            fromCache: false,
            warning: live.message,
            items: offline.provinces.map((p) => ({ maTT: p.maTT, tenTT: p.tenTT })),
          });
          return;
        }

        if (type === 'phuong-xa') {
          const maTT = getQueryString(req.query.maTT);
          if (!maTT) {
            throw new AppError(
              'CSLT_MATT_REQUIRED',
              'Vui lòng truyền tham số maTT khi tra danh mục Phường/Xã.',
              400,
            );
          }
          const live = await csltClient.getWards(maTT, { bypassCache });
          if (live.ok) {
            res.status(200).json({
              type,
              maTT,
              source: 'live',
              fromCache: live.fromCache,
              items: live.data,
            });
            return;
          }
          const offline = await loadOfflineCsltCatalogs(templatesDir);
          const offlineWards = offline.wardsByMaTT.get(maTT) ?? [];
          res.status(200).json({
            type,
            maTT,
            source: 'offline',
            fromCache: false,
            warning: live.message,
            items: offlineWards.map((w) => ({
              maPhuongXa: w.maPhuongXa,
              tenPhuongXa: w.tenPhuongXa,
              trucThuocTinh: w.maTT,
            })),
          });
          return;
        }

        if (type === 'ly-do-cu-tru') {
          const live = await csltClient.getStayReasons({ bypassCache });
          if (live.ok) {
            res.status(200).json({
              type,
              source: 'live',
              fromCache: live.fromCache,
              items: live.data,
            });
            return;
          }
          res.status(200).json({
            type,
            source: 'offline',
            fromCache: false,
            warning: live.message,
            items: CSLT_STAY_REASONS.map((x) => ({ id: x.id, name: x.name })),
          });
          return;
        }

        if (type === 'loai-giay-to') {
          const live = await csltClient.getDocumentTypes({ bypassCache });
          if (live.ok) {
            res.status(200).json({
              type,
              source: 'live',
              fromCache: live.fromCache,
              items: live.data,
            });
            return;
          }
          res.status(200).json({
            type,
            source: 'offline',
            fromCache: false,
            warning: live.message,
            items: CSLT_DOCUMENT_TYPES.filter((x) => x.apiAllowed).map((x) => ({
              id: x.id,
              name: x.name,
            })),
          });
          return;
        }

        if (type === 'noi-cu-tru') {
          const live = await csltClient.getResidenceTypes({ bypassCache });
          if (live.ok) {
            res.status(200).json({
              type,
              source: 'live',
              fromCache: live.fromCache,
              items: live.data,
            });
            return;
          }
          res.status(200).json({
            type,
            source: 'offline',
            fromCache: false,
            warning: live.message,
            items: CSLT_RESIDENCE_TYPES.map((x) => ({ id: x.id, name: x.name })),
          });
          return;
        }

        throw new AppError(
          'CSLT_INVALID_CATALOG_TYPE',
          `Loại danh mục "${type}" không hợp lệ. Hỗ trợ: departments, quoc-tich, tinh-tp, phuong-xa, ly-do-cu-tru, loai-giay-to, noi-cu-tru.`,
          400,
        );
      } catch (err) {
        next(err);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // 3. Đồng bộ HSBA từ HIS/C# & Import Excel ("tránh lấy lại")
  // ---------------------------------------------------------------------------

  router.post(
    '/cslt/sync/his-preview',
    requirePermission('cslt.sync'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const username = requireUsername(req);
        const parsed = hisPreviewBodySchema.safeParse(req.body);
        if (!parsed.success) {
          throw new AppError(
            'CSLT_INVALID_HIS_PREVIEW_PAYLOAD',
            parsed.error.issues[0]?.message ??
              'Tham số kéo HSBA từ HIS không hợp lệ.',
            400,
          );
        }

        const result = await csltSyncService.previewFromHis({
          fromDate: parsed.data.fromDate,
          toDate: parsed.data.toDate,
          khoaId: parsed.data.khoaId,
          qt: parsed.data.qt,
          reportUser: username,
        });

        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/cslt/sync/excel-preview',
    requirePermission('cslt.sync'),
    (req: Request, res: Response, next: NextFunction) => {
      const middleware = uploadCsltExcel.single('file');
      middleware(req, res, (err: unknown) => {
        if (!err) {
          next();
          return;
        }
        if (err instanceof MulterError) {
          if (err.code === 'LIMIT_FILE_SIZE') {
            next(
              new AppError(
                'CSLT_EXCEL_FILE_TOO_LARGE',
                'Kích thước file Excel CSLT vượt quá giới hạn tối đa 5 MB.',
                413,
              ),
            );
            return;
          }
          next(
            new AppError(
              'CSLT_UPLOAD_ERROR',
              `Lỗi tải file lên: ${err.message}`,
              400,
            ),
          );
          return;
        }
        next(err);
      });
    },
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const uploaded = req.file;
        if (!uploaded) {
          throw new AppError(
            'CSLT_MISSING_UPLOAD_FILE',
            'Vui lòng đính kèm file Excel (.xlsx) ở trường "file".',
            400,
          );
        }

        const originalName = uploaded.originalname.trim();
        if (!originalName.toLowerCase().endsWith('.xlsx')) {
          throw new AppError(
            'CSLT_INVALID_FILE_EXTENSION',
            'Hệ thống chỉ nhận file Excel định dạng .xlsx.',
            415,
          );
        }

        if (!hasXlsxMagicBytes(uploaded.buffer)) {
          throw new AppError(
            'CSLT_INVALID_EXCEL_FORMAT',
            'File tải lên không đúng định dạng .xlsx hợp lệ (sai magic bytes PK).',
            415,
          );
        }

        const preview = await csltSyncService.previewFromExcel({
          buffer: uploaded.buffer,
          filename: originalName,
        });

        res.status(200).json({
          filename: originalName,
          ...preview,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/cslt/sync/commit',
    requirePermission('cslt.sync'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const username = requireUsername(req);
        const parsed = commitSyncBodySchema.safeParse(req.body);
        if (!parsed.success) {
          throw new AppError(
            'CSLT_INVALID_COMMIT_PAYLOAD',
            parsed.error.issues[0]?.message ??
              'Dữ liệu lưu đồng bộ HSBA CSLT không hợp lệ.',
            400,
          );
        }

        const resolvedSourceType =
          parsed.data.sourceType === 'excel_bca'
            ? parsed.data.qt === 0
              ? 'excel_bca_nn'
              : 'excel_bca_vn'
            : parsed.data.sourceType;

        const result = await csltSyncService.commitSync({
          sourceType: resolvedSourceType,
          sourceLabel: parsed.data.sourceLabel,
          qt: parsed.data.qt,
          overwriteEmpty: parsed.data.overwriteEmpty,
          items: parsed.data.items.map((item) => ({
            ...(item.recordKey !== undefined ? { recordKey: item.recordKey } : {}),
            ...(item.khoaId !== undefined ? { khoaId: item.khoaId } : {}),
            ...(item.selected !== undefined ? { selected: item.selected } : {}),
            caseFields: item.caseFields as unknown as CsltCaseFields,
          })),
          actorUsername: username,
        });

        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // 4. Đợt lấy & Danh sách đối soát / Chi tiết / Sửa nhanh / Xóa / Hàng loạt / Manual Confirm
  // ---------------------------------------------------------------------------

  router.get(
    '/cslt/batches',
    requirePermission('cslt.view'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const csltEnv = getCsltEnv();
        const qt = parseOptionalQt(req.query.qt);
        const items = await repos.csltBatches.list({
          csltEnv,
          ...(qt !== undefined ? { qt } : {}),
        });
        res.status(200).json({ csltEnv, items });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/cslt/cases',
    requirePermission('cslt.view'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const csltEnv = getCsltEnv();
        const query = parseCsltListQuery(req, csltEnv);
        const result = await repos.csltCases.list(query);
        res.status(200).json({
          csltEnv,
          ...result,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/cslt/cases/bulk-expected-departure',
    requirePermission('cslt.edit'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const username = requireUsername(req);
        const parsed = bulkExpectedDepartureBodySchema.safeParse(req.body);
        if (!parsed.success) {
          throw new AppError(
            'CSLT_INVALID_BULK_DEPARTURE',
            parsed.error.issues[0]?.message ??
              'Tham số đặt ngày đi dự kiến hàng loạt không hợp lệ.',
            400,
          );
        }

        const result = await csltSyncService.bulkSetExpectedDeparture({
          ids: parsed.data.ids,
          mode: parsed.data.mode,
          ...(parsed.data.days !== undefined ? { days: parsed.data.days } : {}),
          ...(parsed.data.fixedDateTime !== undefined
            ? { fixedDateTime: parsed.data.fixedDateTime }
            : {}),
          overwriteExisting: parsed.data.overwriteExisting,
          actorUsername: username,
        });

        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/cslt/cases/:id',
    requirePermission('cslt.view'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const id = parsePositiveId(
          req.params.id,
          'CSLT_INVALID_CASE_ID',
          'ID hồ sơ lưu trú CSLT',
        );
        const detail = await csltPortalService.getCaseDetail(id);
        res.status(200).json(detail);
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/cslt/cases/:id',
    requirePermission('cslt.edit'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const username = requireUsername(req);
        const id = parsePositiveId(
          req.params.id,
          'CSLT_INVALID_CASE_ID',
          'ID hồ sơ lưu trú CSLT',
        );
        if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
          throw new AppError(
            'CSLT_INVALID_PATCH_PAYLOAD',
            'Nội dung cập nhật hồ sơ phải là đối tượng JSON.',
            400,
          );
        }
        const { row, issues } = await csltSyncService.updateCase(
          id,
          req.body as Partial<CsltCaseFields>,
          username,
        );
        res.status(200).json({ case: row, issues });
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/cslt/cases/:id',
    requirePermission('cslt.delete'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const id = parsePositiveId(
          req.params.id,
          'CSLT_INVALID_CASE_ID',
          'ID hồ sơ lưu trú CSLT',
        );
        await csltSyncService.deleteCase(id);
        res.status(200).json({ ok: true, id });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/cslt/cases/:id/manual-confirm',
    requirePermission('cslt.manual_confirm'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const username = requireUsername(req);
        const id = parsePositiveId(
          req.params.id,
          'CSLT_INVALID_CASE_ID',
          'ID hồ sơ lưu trú CSLT',
        );
        const parsed = manualConfirmBodySchema.safeParse(req.body);
        if (!parsed.success) {
          throw new AppError(
            'CSLT_MANUAL_CONFIRM_NOTE_TOO_SHORT',
            parsed.error.issues[0]?.message ??
              'Vui lòng nhập ghi chú xác nhận thủ công tối thiểu 5 ký tự.',
            400,
          );
        }

        const result = await csltPortalService.manualConfirmCase({
          caseId: id,
          note: parsed.data.note,
          actorUsername: username,
        });

        res.status(200).json({
          ok: true,
          case: result.row,
          submission: result.submission,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // 5. Đẩy cổng CSLT 2 bước (declare / checkout TS / extend GH)
  // ---------------------------------------------------------------------------

  router.post(
    '/cslt/submit',
    requirePermission('cslt.submit'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const username = requireUsername(req);
        const parsed = submitBodySchema.safeParse(req.body);
        if (!parsed.success) {
          throw new AppError(
            'CSLT_INVALID_SUBMIT_PAYLOAD',
            parsed.error.issues[0]?.message ??
              'Tham số gửi cổng CSLT không hợp lệ.',
            400,
          );
        }

        const result = await csltPortalService.submitCases({
          action: parsed.data.action,
          caseIds: parsed.data.caseIds,
          dryRun: parsed.data.dryRun,
          ...(parsed.data.confirmProduction !== undefined
            ? { confirmProduction: parsed.data.confirmProduction }
            : {}),
          ...(parsed.data.extendOptions !== undefined
            ? {
                extendOptions: {
                  thoiGianStr: parsed.data.extendOptions.thoiGianStr,
                  ...(parsed.data.extendOptions.thoiHanTamTruVnStr !== undefined
                    ? {
                        thoiHanTamTruVnStr:
                          parsed.data.extendOptions.thoiHanTamTruVnStr,
                      }
                    : {}),
                },
              }
            : {}),
          actorUsername: username,
        });

        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // 6. Xuất 2 biểu mẫu Excel (Mẫu Cổng BCA 19/12 cột & Mẫu Đối soát nội bộ)
  // ---------------------------------------------------------------------------

  async function resolveExportRows(
    req: Request,
    csltEnv: CsltEnv,
    qt: CsltQt,
  ): Promise<CsltCaseRow[]> {
    const ids = parseIdsQueryParam(req.query.ids);
    if (ids) {
      const found = await repos.csltCases.findByIds(ids);
      const byId = new Map<number, CsltCaseRow>(found.map((r) => [r.id, r]));
      const ordered: CsltCaseRow[] = [];
      for (const id of ids) {
        const row = byId.get(id);
        if (row && row.csltEnv === csltEnv && row.qt === qt) {
          ordered.push(row);
        }
      }
      return ordered;
    }

    const query = parseCsltListQuery(req, csltEnv);
    const listRes = await repos.csltCases.list({
      ...query,
      csltEnv,
      qt,
      page: 1,
      pageSize: MAX_CSLT_EXCEL_DATA_ROWS,
    });
    return listRes.items;
  }

  router.get(
    '/cslt/export/bca-excel',
    requirePermission('cslt.export'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const csltEnv = getCsltEnv();
        const qt = parseRequiredQt(req.query.qt);
        const rows = await resolveExportRows(req, csltEnv, qt);

        const buffer = await buildCsltBcaExcel(
          qt,
          rows.map((r) => r.caseFields),
          ...(templatesDir ? [{ templatesDir }] : []),
        );

        const todayCompact = getVietnamTodayYmd(nowFn()).replace(/-/g, '');
        const fileName =
          qt === 291
            ? `tblt_vn_import_${todayCompact}.xlsx`
            : `tblt_nn_import_${todayCompact}.xlsx`;

        res.setHeader(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        );
        res.setHeader(
          'Content-Disposition',
          buildContentDispositionAttachment(fileName),
        );
        res.status(200).send(buffer);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/cslt/export/reconcile-excel',
    requirePermission('cslt.export'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const csltEnv = getCsltEnv();
        let qt = parseOptionalQt(req.query.qt);
        const ids = parseIdsQueryParam(req.query.ids);

        let rows: CsltCaseRow[];
        if (ids) {
          const found = await repos.csltCases.findByIds(ids);
          const byId = new Map<number, CsltCaseRow>(found.map((r) => [r.id, r]));
          const matchedEnv = ids
            .map((id) => byId.get(id))
            .filter((r): r is CsltCaseRow => Boolean(r && r.csltEnv === csltEnv));
          if (qt === undefined) {
            qt = matchedEnv[0]?.qt ?? 291;
          }
          rows = matchedEnv.filter((r) => r.qt === qt);
        } else {
          qt = qt ?? 291;
          const query = parseCsltListQuery(req, csltEnv);
          const listRes = await repos.csltCases.list({
            ...query,
            csltEnv,
            qt,
            page: 1,
            pageSize: MAX_CSLT_EXCEL_DATA_ROWS,
          });
          rows = listRes.items;
        }

        const buffer = await buildCsltReconcileExcel(
          qt,
          rows,
          ...(templatesDir ? [{ templatesDir }] : []),
        );

        const todayCompact = getVietnamTodayYmd(nowFn()).replace(/-/g, '');
        const fileName =
          qt === 291
            ? `CSLT_doi_soat_VN_${todayCompact}.xlsx`
            : `CSLT_doi_soat_NNN_${todayCompact}.xlsx`;

        res.setHeader(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        );
        res.setHeader(
          'Content-Disposition',
          buildContentDispositionAttachment(fileName),
        );
        res.status(200).send(buffer);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
