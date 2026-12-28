import type { Logger } from 'pino';
import type {
  CsltApi12VnChangeDateItem,
  CsltApi13ForeignChangeDateItem,
  CsltApi4ForeignDeclareItem,
  CsltApi5VnDeclareItem,
} from '@gksk/shared';
import type { CsltConfig } from '../config.js';
import { logger as defaultLogger } from '../logger.js';

/** Hằng số đường dẫn tĩnh cho toàn bộ 13 API CSLT v1.5 (KHÔNG bao giờ gắn query string vào log). */
export const CSLT_PATHS = {
  /** API 1: Lấy Token (Basic Auth #1: `CSLT_BASIC_AUTH_TOKEN`). */
  TOKEN: '/authorization-service/oauth/token',
  /** API 2: Gia hạn Token (Basic Auth #2: `CSLT_BASIC_AUTH_REFRESH` — CẤM log URL/query!). */
  REFRESH: '/authorization-service/oauth/refresh-token',
  /** API 3: Thu hồi Token (Basic Auth #2: `CSLT_BASIC_AUTH_REFRESH` — CẤM log URL/query!). */
  REVOKE: '/authorization-service/oauth/revoke',
  /** API 4: Khai báo tạm trú Người nước ngoài (dùng `soHoChieu`). */
  DECLARE_FOREIGN: '/client-service/kbtt/kbtt-3th',
  /** API 5: Khai báo lưu trú Công dân Việt Nam. */
  DECLARE_VN: '/client-service/kbtt-vn/kbtt-3th',
  /** API 6: Danh mục Quốc tịch. */
  CATALOG_NATIONALITIES: '/cms-backend/public/dm-qt/3th/get-all',
  /** API 7: Danh mục Tỉnh/TP. */
  CATALOG_PROVINCES: '/cms-backend/public/dm-tinh-tp/get-all',
  /** API 8: Danh mục Phường/Xã theo `trucThuocTinh={maTT}`. */
  CATALOG_WARDS: '/cms-backend/public/dm-phuong-xa',
  /** API 9: Danh mục Lý do cư trú. */
  CATALOG_STAY_REASONS: '/cms-backend/public/ly-do-cu-tru/get-all',
  /** API 10: Danh mục Loại giấy tờ. */
  CATALOG_DOC_TYPES: '/cms-backend/public/loai-giay-to/get-all',
  /** API 11: Danh mục Nơi cư trú. */
  CATALOG_RESIDENCE_TYPES: '/cms-backend/public/noi-cu-tru/get-all',
  /** API 12: Đổi ngày đi Công dân Việt Nam (`TS`/`GH`). */
  CHANGE_DATE_VN: '/client-service/kbtt-vn/kbtt-3th/doi-ngay-tra-phong',
  /** API 13: Đổi ngày đi Người nước ngoài (`TS`/`GH`, dùng `soHc`!). */
  CHANGE_DATE_FOREIGN: '/client-service/kbtt/kbtt-3th/doi-ngay-tra-phong',
} as const;

export const CSLT_CREATE_AUTHORITY = 'kbtt:create-3th';

export type CsltApiErrorKind =
  | 'config'
  | 'unauthorized'
  | 'forbidden'
  | 'validation'
  | 'business_error'
  | 'server_error'
  | 'timeout'
  | 'network_error'
  | 'http_error'
  | 'invalid_response';

export interface CsltApiFailure {
  ok: false;
  kind: CsltApiErrorKind;
  httpStatus: number | null;
  apiCode: string | null;
  errorCode: string | null;
  message: string;
  durationMs: number;
}

export interface CsltTokenData {
  AccessToken: string;
  RefreshToken: string;
  TokenType: string;
  Exp: number;
  Authorities: string[];
  ClientId: number | null;
  LoaiTK: string | null;
  CsltId: string | null;
  CsltKhuVuc: number | null;
  CsltDonVi: number | null;
  MaTTCuaCslt: string | null;
  MaPxCuaCslt: string | null;
  IsCsltChinh: boolean;
}

export type CsltTokenResult =
  | {
      ok: true;
      data: CsltTokenData;
      httpStatus: number;
      apiCode: string;
      message: string;
      durationMs: number;
    }
  | CsltApiFailure;

export type CsltSimpleResult =
  | {
      ok: true;
      httpStatus: number;
      apiCode: string;
      message: string;
      durationMs: number;
    }
  | CsltApiFailure;

export interface CsltNationalityItem {
  maQT: string;
  tenQT: string;
  tenQTEn?: string;
}

export interface CsltProvinceItem {
  maTT: string;
  tenTT: string;
  tenTTEn?: string;
  maTTChu?: string;
}

export interface CsltWardItem {
  maPhuongXa: string;
  tenPhuongXa: string;
  tenPhuongXaEn?: string;
  trucThuocTinh: string;
}

export interface CsltIdNameItem {
  id: number;
  name: string;
}

export type CsltCatalogResult<T> =
  | {
      ok: true;
      data: T[];
      fromCache: boolean;
      httpStatus: number | null;
      apiCode: string;
      durationMs: number;
    }
  | CsltApiFailure;

export interface CsltBatchItemOutcome {
  index: number;
  status: 'sent' | 'failed' | 'skipped';
  httpStatus: number | null;
  apiCode: string | null;
  errorCode: string | null;
  message: string;
  viaSingleFallback: boolean;
}

export type CsltBatchHaltReason =
  | 'timeout'
  | 'network_error'
  | 'server_error'
  | 'unauthorized'
  | 'forbidden'
  | 'http_error'
  | 'invalid_response';

export interface CsltBatchSendResult {
  outcomes: CsltBatchItemOutcome[];
  halted: boolean;
  haltReason?: CsltBatchHaltReason;
  batchesAttempted: number;
  totalSent: number;
  totalFailed: number;
  totalSkipped: number;
  totalSingleFallbacks: number;
}

export interface CsltBatchOptions {
  batchSize?: number;
  fallbackSingleOn400?: boolean;
}

export interface CsltPublicConnectivityResult {
  ok: boolean;
  httpStatus: number | null;
  apiCode: string | null;
  itemCount: number | null;
  durationMs: number;
  message: string;
}

export interface CsltClientOptions {
  baseUrl: string;
  basicAuthToken?: string;
  basicAuthRefresh?: string;
  timeoutMs?: number;
  batchSize?: number;
  catalogTtlMs?: number;
  fetchImpl?: typeof fetch;
  logger?: Logger;
  now?: () => number;
}

interface CacheEntry<T> {
  data: T[];
  expiresAtMs: number;
}

/**
 * Chuẩn hóa chuỗi header Basic Auth: tự động gắn tiền tố `"Basic "` nếu giá trị cấu hình thiếu tiền tố.
 */
export function normalizeBasicAuthHeader(raw?: string): string | undefined {
  if (typeof raw !== 'string') {
    return undefined;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  const match = /^Basic\s+(.+)$/i.exec(trimmed);
  if (match?.[1]) {
    return `Basic ${match[1].trim()}`;
  }
  return `Basic ${trimmed}`;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function asNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function clampBatchSize(raw: number | undefined, fallback: number): number {
  const value = raw ?? fallback;
  if (!Number.isFinite(value) || value < 1) {
    return 1;
  }
  return Math.min(200, Math.floor(value));
}

function isAbortOrTimeout(err: unknown, aborted: boolean): boolean {
  if (aborted) {
    return true;
  }
  if (err instanceof Error) {
    return err.name === 'AbortError' || err.name === 'TimeoutError';
  }
  return false;
}

/** Lọc bỏ mọi trường nội bộ bị cấm trước khi gửi lên cổng CSLT (lớp phòng vệ thứ 2). */
function stripForbiddenFields(obj: Record<string, unknown>): Record<string, unknown> {
  const forbidden = new Set([
    'soBenhAn',
    'SoBenhAn',
    'recordKey',
    'RecordKey',
    'portalStatus',
    'PortalStatus',
  ]);
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (!forbidden.has(k) && v !== undefined) {
      clean[k] = v;
    }
  }
  return clean;
}

function parseTokenData(raw: unknown): CsltTokenData | null {
  const obj = asRecord(raw);
  if (!obj) {
    return null;
  }
  const accessToken = asNonEmptyString(obj.AccessToken);
  const refreshToken = asNonEmptyString(obj.RefreshToken);
  const expRaw = obj.Exp;
  const exp =
    typeof expRaw === 'number' && Number.isFinite(expRaw)
      ? Math.floor(expRaw)
      : typeof expRaw === 'string' && /^\d+$/.test(expRaw.trim())
        ? Number.parseInt(expRaw.trim(), 10)
        : NaN;

  if (!accessToken || !refreshToken || !Number.isFinite(exp) || exp <= 0) {
    return null;
  }

  const authorities = Array.isArray(obj.Authorities)
    ? obj.Authorities.filter((x): x is string => typeof x === 'string')
    : [];

  return {
    AccessToken: accessToken,
    RefreshToken: refreshToken,
    TokenType: asNonEmptyString(obj.TokenType) ?? 'bearer',
    Exp: exp,
    Authorities: authorities,
    ClientId: typeof obj.ClientId === 'number' ? obj.ClientId : null,
    LoaiTK: asNonEmptyString(obj.LoaiTK),
    CsltId:
      typeof obj.CsltId === 'string' || typeof obj.CsltId === 'number'
        ? String(obj.CsltId)
        : null,
    CsltKhuVuc: typeof obj.CsltKhuVuc === 'number' ? obj.CsltKhuVuc : null,
    CsltDonVi: typeof obj.CsltDonVi === 'number' ? obj.CsltDonVi : null,
    MaTTCuaCslt: asNonEmptyString(obj.MaTTCuaCslt),
    MaPxCuaCslt: asNonEmptyString(obj.MaPxCuaCslt),
    IsCsltChinh: Boolean(obj.IsCsltChinh),
  };
}

/**
 * Client tích hợp đầy đủ 13 API Cổng CSLT Bộ Công An (v1.5).
 *
 * Bảo mật & Giao thức bắt buộc:
 * - Tách biệt 2 khóa Basic Auth: API 1 (`basicAuthToken`) ≠ API 2/3 (`basicAuthRefresh`).
 * - Kiểm tra đồng thời `res.ok` VÀ `String(body.code) === "200"` (nếu `body.code` tồn tại).
 * - TUYỆT ĐỐI KHÔNG log full URL / query string (nhất là API 2 & 3 chứa token), auth header, token, hay PII.
 * - Chia lô `batchSize = 50` + `fallbackSingleOn400` cho lỗi nghiệp vụ `400`.
 * - TUYỆT ĐỐI KHÔNG retry và KHÔNG tách lẻ khi gặp timeout, lỗi mạng hoặc `5xx`.
 * - Ánh xạ đúng `soHoChieu` ở API 4 và `soHc` ở API 13.
 */
export class CsltClient {
  private baseUrl: string;
  private basicAuthToken: string | undefined;
  private basicAuthRefresh: string | undefined;
  private timeoutMs: number;
  private batchSize: number;
  private catalogTtlMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly log: Logger;
  private readonly nowFn: () => number;

  // Cache TTL in-memory cho API 6–11 (riêng API 8 tách theo từng maTT)
  private nationalitiesCache: CacheEntry<CsltNationalityItem> | null = null;
  private provincesCache: CacheEntry<CsltProvinceItem> | null = null;
  private wardsCacheByMaTT = new Map<string, CacheEntry<CsltWardItem>>();
  private stayReasonsCache: CacheEntry<CsltIdNameItem> | null = null;
  private docTypesCache: CacheEntry<CsltIdNameItem> | null = null;
  private residenceTypesCache: CacheEntry<CsltIdNameItem> | null = null;

  constructor(options: CsltClientOptions) {
    this.baseUrl = options.baseUrl.trim().replace(/\/+$/, '');
    this.basicAuthToken = normalizeBasicAuthHeader(options.basicAuthToken);
    this.basicAuthRefresh = normalizeBasicAuthHeader(options.basicAuthRefresh);
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.batchSize = clampBatchSize(options.batchSize, 50);
    this.catalogTtlMs = options.catalogTtlMs ?? 21_600_000;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.log = options.logger ?? defaultLogger;
    this.nowFn = options.now ?? (() => Date.now());
  }

  public isConfigured(): boolean {
    return (
      this.baseUrl.length > 0 &&
      Boolean(this.basicAuthToken) &&
      Boolean(this.basicAuthRefresh)
    );
  }

  public getConfigSummary(): {
    configured: boolean;
    baseUrl: string;
    baseUrlHost: string;
    hasBasicAuthToken: boolean;
    hasBasicAuthRefresh: boolean;
    timeoutMs: number;
    batchSize: number;
    catalogTtlMs: number;
  } {
    let baseUrlHost = '';
    try {
      baseUrlHost = this.baseUrl ? new URL(this.baseUrl).host : '';
    } catch {
      baseUrlHost = '';
    }
    return {
      configured: this.isConfigured(),
      baseUrl: this.baseUrl,
      baseUrlHost,
      hasBasicAuthToken: Boolean(this.basicAuthToken),
      hasBasicAuthRefresh: Boolean(this.basicAuthRefresh),
      timeoutMs: this.timeoutMs,
      batchSize: this.batchSize,
      catalogTtlMs: this.catalogTtlMs,
    };
  }

  /** Cập nhật nóng cấu hình CSLT trên RAM; tự động xóa cache danh mục khi đổi `baseUrl`. */
  public updateConfig(next: Partial<CsltConfig>): void {
    const prevBaseUrl = this.baseUrl;
    if (next.baseUrl !== undefined) {
      this.baseUrl = next.baseUrl.trim().replace(/\/+$/, '');
    }
    if (next.basicAuthToken !== undefined) {
      this.basicAuthToken = normalizeBasicAuthHeader(next.basicAuthToken);
    }
    if (next.basicAuthRefresh !== undefined) {
      this.basicAuthRefresh = normalizeBasicAuthHeader(next.basicAuthRefresh);
    }
    if (next.timeoutMs !== undefined && Number.isFinite(next.timeoutMs) && next.timeoutMs >= 1000) {
      this.timeoutMs = Math.floor(next.timeoutMs);
    }
    if (next.batchSize !== undefined) {
      this.batchSize = clampBatchSize(next.batchSize, this.batchSize);
    }
    if (
      next.catalogTtlMs !== undefined &&
      Number.isFinite(next.catalogTtlMs) &&
      next.catalogTtlMs >= 1000
    ) {
      this.catalogTtlMs = Math.floor(next.catalogTtlMs);
    }
    if (this.baseUrl !== prevBaseUrl) {
      this.clearCatalogCache();
    }
  }

  /** Xóa trắng toàn bộ cache TTL của 6 danh mục công khai API 6–11 (gồm cả Map API 8 theo `maTT`). */
  public clearCatalogCache(): void {
    this.nationalitiesCache = null;
    this.provincesCache = null;
    this.wardsCacheByMaTT.clear();
    this.stayReasonsCache = null;
    this.docTypesCache = null;
    this.residenceTypesCache = null;
  }

  /**
   * Thực thi HTTP request an toàn: chỉ truyền `staticPath` vào log và thông báo lỗi.
   * TUYỆT ĐỐI không bao giờ log `actualUrl` (tránh lộ query `refresh_token` / `access_token`).
   */
  private async requestJson(
    staticPath: string,
    actualUrl: string,
    init: RequestInit,
    logMeta?: Record<string, unknown>,
  ): Promise<
    | {
        ok: true;
        httpStatus: number;
        apiCode: string;
        message: string;
        data: unknown;
        durationMs: number;
      }
    | CsltApiFailure
  > {
    const startMs = this.nowFn();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetchImpl(actualUrl, {
        ...init,
        signal: controller.signal,
      });
      const rawText = await response.text();
      const durationMs = Math.max(0, this.nowFn() - startMs);

      let parsedBody: unknown = null;
      const trimmedText = rawText.trim();
      if (trimmedText.length > 0) {
        try {
          parsedBody = JSON.parse(trimmedText);
        } catch {
          if (response.ok) {
            this.log.warn(
              { endpoint: staticPath, httpStatus: response.status, durationMs, ...logMeta },
              'Phản hồi cổng CSLT không phải JSON hợp lệ',
            );
            return {
              ok: false,
              kind: 'invalid_response',
              httpStatus: response.status,
              apiCode: null,
              errorCode: 'INVALID_RESPONSE',
              message: 'Phản hồi từ cổng CSLT không phải JSON hợp lệ',
              durationMs,
            };
          }
        }
      }

      const bodyObj = asRecord(parsedBody);
      const rawCode = bodyObj?.code;
      const hasBodyCode =
        rawCode !== undefined && rawCode !== null && String(rawCode).trim().length > 0;
      const apiCode = hasBodyCode ? String(rawCode).trim() : null;
      const bodyMessage = asNonEmptyString(bodyObj?.message);

      // Bẫy giao thức: kiểm tra đồng thời HTTP res.ok VÀ String(body.code) === "200" (nếu có code)
      if (!response.ok) {
        let kind: CsltApiErrorKind = 'http_error';
        let errorCode: string | null = `HTTP_${response.status}`;
        if (response.status === 401) {
          kind = 'unauthorized';
          errorCode = 'UNAUTHORIZED';
        } else if (response.status === 403) {
          kind = 'forbidden';
          errorCode = 'FORBIDDEN';
        } else if (response.status === 400) {
          kind = 'validation';
          errorCode = 'PORTAL_VALIDATION';
        } else if (response.status >= 500 && response.status <= 599) {
          kind = 'server_error';
          errorCode = `HTTP_${response.status}`;
        }

        this.log.warn(
          {
            endpoint: staticPath,
            httpStatus: response.status,
            apiCode,
            kind,
            errorCode,
            durationMs,
            ...logMeta,
          },
          'Cổng CSLT trả về lỗi HTTP',
        );

        return {
          ok: false,
          kind,
          httpStatus: response.status,
          apiCode,
          errorCode,
          message: bodyMessage ?? `Cổng CSLT trả về lỗi HTTP ${response.status}`,
          durationMs,
        };
      }

      if (hasBodyCode && apiCode !== '200') {
        let kind: CsltApiErrorKind = 'business_error';
        let errorCode = apiCode ? `PORTAL_CODE_${apiCode}` : 'PORTAL_ERROR';
        if (apiCode === '400') {
          kind = 'validation';
          errorCode = 'PORTAL_VALIDATION';
        } else if (apiCode === '401') {
          kind = 'unauthorized';
          errorCode = 'UNAUTHORIZED';
        } else if (apiCode === '403') {
          kind = 'forbidden';
          errorCode = 'FORBIDDEN';
        } else if (apiCode !== null && /^5\d\d$/.test(apiCode)) {
          kind = 'server_error';
          errorCode = `HTTP_${apiCode}`;
        }

        this.log.warn(
          {
            endpoint: staticPath,
            httpStatus: response.status,
            apiCode,
            kind,
            errorCode,
            durationMs,
            ...logMeta,
          },
          'Cổng CSLT trả HTTP 200 nhưng body.code báo lỗi',
        );

        return {
          ok: false,
          kind,
          httpStatus: response.status,
          apiCode,
          errorCode,
          message: bodyMessage ?? `Cổng CSLT trả về mã lỗi ${apiCode}`,
          durationMs,
        };
      }

      this.log.info(
        {
          endpoint: staticPath,
          httpStatus: response.status,
          apiCode: apiCode ?? '200',
          durationMs,
          ...logMeta,
        },
        'Gọi API cổng CSLT thành công',
      );

      return {
        ok: true,
        httpStatus: response.status,
        apiCode: apiCode ?? '200',
        message: bodyMessage ?? 'Thành công',
        data: bodyObj ? (bodyObj.data ?? null) : null,
        durationMs,
      };
    } catch (err) {
      const durationMs = Math.max(0, this.nowFn() - startMs);
      const isTimeout = isAbortOrTimeout(err, controller.signal.aborted);
      // CẤM log err.message hoặc URL gốc vì có thể chứa query string token!
      this.log.warn(
        {
          endpoint: staticPath,
          reason: isTimeout ? 'timeout' : 'network_error',
          durationMs,
          ...logMeta,
        },
        'Lỗi kết nối khi gọi API cổng CSLT',
      );
      return {
        ok: false,
        kind: isTimeout ? 'timeout' : 'network_error',
        httpStatus: null,
        apiCode: null,
        errorCode: isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR',
        message: isTimeout
          ? `Quá thời gian chờ phản hồi từ cổng CSLT (${this.timeoutMs}ms)`
          : 'Lỗi kết nối mạng tới cổng CSLT',
        durationMs,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  // ---------------------------------------------------------------------------
  // API 1, 2, 3 — Xác thực OAuth2 (2 khóa Basic Auth tách biệt, CẤM log URL query)
  // ---------------------------------------------------------------------------

  /** API 1: `POST /authorization-service/oauth/token` (dùng `CSLT_BASIC_AUTH_TOKEN`). */
  public async getToken(username: string, password: string): Promise<CsltTokenResult> {
    if (!this.baseUrl) {
      return {
        ok: false,
        kind: 'config',
        httpStatus: null,
        apiCode: null,
        errorCode: 'CSLT_BASE_URL_MISSING',
        message: 'Chưa cấu hình địa chỉ cổng CSLT (CSLT_BASE_URL)',
        durationMs: 0,
      };
    }
    if (!this.basicAuthToken) {
      return {
        ok: false,
        kind: 'config',
        httpStatus: null,
        apiCode: null,
        errorCode: 'CSLT_BASIC_AUTH_TOKEN_MISSING',
        message: 'Chưa cấu hình CSLT_BASIC_AUTH_TOKEN cho API 1 (Get Token)',
        durationMs: 0,
      };
    }

    const form = new URLSearchParams({
      username: username.trim(),
      password,
      'grant-type': 'api_cslt',
    });

    const outcome = await this.requestJson(
      CSLT_PATHS.TOKEN,
      `${this.baseUrl}${CSLT_PATHS.TOKEN}`,
      {
        method: 'POST',
        headers: {
          Authorization: this.basicAuthToken,
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: form.toString(),
      },
      { api: 1 },
    );

    if (!outcome.ok) {
      return outcome;
    }

    const tokenData = parseTokenData(outcome.data);
    if (!tokenData) {
      return {
        ok: false,
        kind: 'invalid_response',
        httpStatus: outcome.httpStatus,
        apiCode: outcome.apiCode,
        errorCode: 'INVALID_TOKEN_RESPONSE',
        message: 'Phản hồi API 1 thiếu AccessToken / RefreshToken / Exp hợp lệ',
        durationMs: outcome.durationMs,
      };
    }

    return {
      ok: true,
      data: tokenData,
      httpStatus: outcome.httpStatus,
      apiCode: outcome.apiCode,
      message: outcome.message,
      durationMs: outcome.durationMs,
    };
  }

  /**
   * API 2: `POST /authorization-service/oauth/refresh-token?refresh_token=...`
   * Dùng `CSLT_BASIC_AUTH_REFRESH` (KHÁC API 1!). TUYỆT ĐỐI không log URL / query string.
   */
  public async refreshToken(refreshToken: string): Promise<CsltTokenResult> {
    if (!this.baseUrl) {
      return {
        ok: false,
        kind: 'config',
        httpStatus: null,
        apiCode: null,
        errorCode: 'CSLT_BASE_URL_MISSING',
        message: 'Chưa cấu hình địa chỉ cổng CSLT (CSLT_BASE_URL)',
        durationMs: 0,
      };
    }
    if (!this.basicAuthRefresh) {
      return {
        ok: false,
        kind: 'config',
        httpStatus: null,
        apiCode: null,
        errorCode: 'CSLT_BASIC_AUTH_REFRESH_MISSING',
        message: 'Chưa cấu hình CSLT_BASIC_AUTH_REFRESH cho API 2 (Refresh Token)',
        durationMs: 0,
      };
    }

    const actualUrl = `${this.baseUrl}${CSLT_PATHS.REFRESH}?refresh_token=${encodeURIComponent(refreshToken)}`;
    const outcome = await this.requestJson(
      CSLT_PATHS.REFRESH,
      actualUrl,
      {
        method: 'POST',
        headers: {
          Authorization: this.basicAuthRefresh,
          Accept: 'application/json',
        },
      },
      { api: 2 },
    );

    if (!outcome.ok) {
      return outcome;
    }

    const tokenData = parseTokenData(outcome.data);
    if (!tokenData) {
      return {
        ok: false,
        kind: 'invalid_response',
        httpStatus: outcome.httpStatus,
        apiCode: outcome.apiCode,
        errorCode: 'INVALID_TOKEN_RESPONSE',
        message: 'Phản hồi API 2 thiếu AccessToken / RefreshToken / Exp hợp lệ',
        durationMs: outcome.durationMs,
      };
    }

    return {
      ok: true,
      data: tokenData,
      httpStatus: outcome.httpStatus,
      apiCode: outcome.apiCode,
      message: outcome.message,
      durationMs: outcome.durationMs,
    };
  }

  /**
   * API 3: `DELETE /authorization-service/oauth/revoke?access_token=...`
   * Dùng `CSLT_BASIC_AUTH_REFRESH` (KHÁC API 1!). TUYỆT ĐỐI không log URL / query string.
   */
  public async revokeToken(accessToken: string): Promise<CsltSimpleResult> {
    if (!this.baseUrl) {
      return {
        ok: false,
        kind: 'config',
        httpStatus: null,
        apiCode: null,
        errorCode: 'CSLT_BASE_URL_MISSING',
        message: 'Chưa cấu hình địa chỉ cổng CSLT (CSLT_BASE_URL)',
        durationMs: 0,
      };
    }
    if (!this.basicAuthRefresh) {
      return {
        ok: false,
        kind: 'config',
        httpStatus: null,
        apiCode: null,
        errorCode: 'CSLT_BASIC_AUTH_REFRESH_MISSING',
        message: 'Chưa cấu hình CSLT_BASIC_AUTH_REFRESH cho API 3 (Revoke Token)',
        durationMs: 0,
      };
    }

    const actualUrl = `${this.baseUrl}${CSLT_PATHS.REVOKE}?access_token=${encodeURIComponent(accessToken)}`;
    const outcome = await this.requestJson(
      CSLT_PATHS.REVOKE,
      actualUrl,
      {
        method: 'DELETE',
        headers: {
          Authorization: this.basicAuthRefresh,
          Accept: 'application/json',
        },
      },
      { api: 3 },
    );

    if (!outcome.ok) {
      return outcome;
    }

    return {
      ok: true,
      httpStatus: outcome.httpStatus,
      apiCode: outcome.apiCode,
      message: outcome.message,
      durationMs: outcome.durationMs,
    };
  }

  // ---------------------------------------------------------------------------
  // API 6–11 — Danh mục công khai (không cần token, cache TTL; API 8 tách theo maTT)
  // ---------------------------------------------------------------------------

  private async fetchCatalogCached<T>(params: {
    api: number;
    staticPath: string;
    actualUrl: string;
    cache: CacheEntry<T> | null;
    setCache: (entry: CacheEntry<T>) => void;
    bypassCache?: boolean;
    logMeta?: Record<string, unknown>;
  }): Promise<CsltCatalogResult<T>> {
    const nowMs = this.nowFn();
    if (!params.bypassCache && params.cache && nowMs < params.cache.expiresAtMs) {
      return {
        ok: true,
        data: params.cache.data,
        fromCache: true,
        httpStatus: null,
        apiCode: '200',
        durationMs: 0,
      };
    }

    const outcome = await this.requestJson(
      params.staticPath,
      params.actualUrl,
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
      },
      { api: params.api, ...params.logMeta },
    );

    if (!outcome.ok) {
      return outcome;
    }

    if (!Array.isArray(outcome.data)) {
      return {
        ok: false,
        kind: 'invalid_response',
        httpStatus: outcome.httpStatus,
        apiCode: outcome.apiCode,
        errorCode: 'INVALID_CATALOG_RESPONSE',
        message: `Phản hồi danh mục API ${params.api} không phải mảng JSON`,
        durationMs: outcome.durationMs,
      };
    }

    const items = outcome.data as T[];
    params.setCache({
      data: items,
      expiresAtMs: this.nowFn() + this.catalogTtlMs,
    });

    return {
      ok: true,
      data: items,
      fromCache: false,
      httpStatus: outcome.httpStatus,
      apiCode: outcome.apiCode,
      durationMs: outcome.durationMs,
    };
  }

  /** API 6: Danh mục Quốc tịch. */
  public async getNationalities(options?: {
    bypassCache?: boolean;
  }): Promise<CsltCatalogResult<CsltNationalityItem>> {
    return this.fetchCatalogCached<CsltNationalityItem>({
      api: 6,
      staticPath: CSLT_PATHS.CATALOG_NATIONALITIES,
      actualUrl: `${this.baseUrl}${CSLT_PATHS.CATALOG_NATIONALITIES}`,
      cache: this.nationalitiesCache,
      setCache: (entry) => {
        this.nationalitiesCache = entry;
      },
      ...(options?.bypassCache !== undefined ? { bypassCache: options.bypassCache } : {}),
    });
  }

  /** API 7: Danh mục Tỉnh/Thành phố. */
  public async getProvinces(options?: {
    bypassCache?: boolean;
  }): Promise<CsltCatalogResult<CsltProvinceItem>> {
    return this.fetchCatalogCached<CsltProvinceItem>({
      api: 7,
      staticPath: CSLT_PATHS.CATALOG_PROVINCES,
      actualUrl: `${this.baseUrl}${CSLT_PATHS.CATALOG_PROVINCES}`,
      cache: this.provincesCache,
      setCache: (entry) => {
        this.provincesCache = entry;
      },
      ...(options?.bypassCache !== undefined ? { bypassCache: options.bypassCache } : {}),
    });
  }

  /** API 8: Danh mục Phường/Xã theo từng `maTT` (tách cache độc lập theo `maTT`). */
  public async getWards(
    maTT: string,
    options?: { bypassCache?: boolean },
  ): Promise<CsltCatalogResult<CsltWardItem>> {
    const cleanMaTT = maTT.trim();
    if (!cleanMaTT) {
      return {
        ok: false,
        kind: 'validation',
        httpStatus: null,
        apiCode: null,
        errorCode: 'CSLT_MATT_REQUIRED',
        message: 'Thiếu mã tỉnh/thành phố (maTT) khi gọi API 8',
        durationMs: 0,
      };
    }

    return this.fetchCatalogCached<CsltWardItem>({
      api: 8,
      staticPath: CSLT_PATHS.CATALOG_WARDS,
      actualUrl: `${this.baseUrl}${CSLT_PATHS.CATALOG_WARDS}?trucThuocTinh=${encodeURIComponent(cleanMaTT)}`,
      cache: this.wardsCacheByMaTT.get(cleanMaTT) ?? null,
      setCache: (entry) => {
        this.wardsCacheByMaTT.set(cleanMaTT, entry);
      },
      logMeta: { maTT: cleanMaTT },
      ...(options?.bypassCache !== undefined ? { bypassCache: options.bypassCache } : {}),
    });
  }

  /** API 9: Danh mục Lý do cư trú. */
  public async getStayReasons(options?: {
    bypassCache?: boolean;
  }): Promise<CsltCatalogResult<CsltIdNameItem>> {
    return this.fetchCatalogCached<CsltIdNameItem>({
      api: 9,
      staticPath: CSLT_PATHS.CATALOG_STAY_REASONS,
      actualUrl: `${this.baseUrl}${CSLT_PATHS.CATALOG_STAY_REASONS}`,
      cache: this.stayReasonsCache,
      setCache: (entry) => {
        this.stayReasonsCache = entry;
      },
      ...(options?.bypassCache !== undefined ? { bypassCache: options.bypassCache } : {}),
    });
  }

  /** API 10: Danh mục Loại giấy tờ. */
  public async getDocumentTypes(options?: {
    bypassCache?: boolean;
  }): Promise<CsltCatalogResult<CsltIdNameItem>> {
    return this.fetchCatalogCached<CsltIdNameItem>({
      api: 10,
      staticPath: CSLT_PATHS.CATALOG_DOC_TYPES,
      actualUrl: `${this.baseUrl}${CSLT_PATHS.CATALOG_DOC_TYPES}`,
      cache: this.docTypesCache,
      setCache: (entry) => {
        this.docTypesCache = entry;
      },
      ...(options?.bypassCache !== undefined ? { bypassCache: options.bypassCache } : {}),
    });
  }

  /** API 11: Danh mục Nơi cư trú. */
  public async getResidenceTypes(options?: {
    bypassCache?: boolean;
  }): Promise<CsltCatalogResult<CsltIdNameItem>> {
    return this.fetchCatalogCached<CsltIdNameItem>({
      api: 11,
      staticPath: CSLT_PATHS.CATALOG_RESIDENCE_TYPES,
      actualUrl: `${this.baseUrl}${CSLT_PATHS.CATALOG_RESIDENCE_TYPES}`,
      cache: this.residenceTypesCache,
      setCache: (entry) => {
        this.residenceTypesCache = entry;
      },
      ...(options?.bypassCache !== undefined ? { bypassCache: options.bypassCache } : {}),
    });
  }

  /** Kiểm tra thông mạng tới Cổng CSLT bằng danh mục công khai API 10 (bỏ qua cache). */
  public async checkPublicConnectivity(): Promise<CsltPublicConnectivityResult> {
    if (!this.baseUrl) {
      return {
        ok: false,
        httpStatus: null,
        apiCode: null,
        itemCount: null,
        durationMs: 0,
        message: 'Chưa cấu hình CSLT_BASE_URL',
      };
    }

    const res = await this.getDocumentTypes({ bypassCache: true });
    if (res.ok) {
      return {
        ok: true,
        httpStatus: res.httpStatus,
        apiCode: res.apiCode,
        itemCount: res.data.length,
        durationMs: res.durationMs,
        message: `Kết nối danh mục công khai CSLT (API 10) thành công (${res.data.length} loại giấy tờ)`,
      };
    }

    return {
      ok: false,
      httpStatus: res.httpStatus,
      apiCode: res.apiCode,
      itemCount: null,
      durationMs: res.durationMs,
      message: res.message,
    };
  }

  // ---------------------------------------------------------------------------
  // API 4, 5, 12, 13 — Nghiệp vụ chia lô + fallbackSingleOn400 + CẤM retry timeout/5xx
  // ---------------------------------------------------------------------------

  private async sendInBatches(
    apiNumber: 4 | 5 | 12 | 13,
    staticPath: string,
    accessToken: string,
    sanitizedItems: Record<string, unknown>[],
    options?: CsltBatchOptions,
  ): Promise<CsltBatchSendResult> {
    const outcomes: CsltBatchItemOutcome[] = sanitizedItems.map((_item, index) => ({
      index,
      status: 'skipped',
      httpStatus: null,
      apiCode: null,
      errorCode: null,
      message: 'Bỏ qua do lô trước bị lỗi kết nối / hệ thống / xác thực',
      viaSingleFallback: false,
    }));

    if (sanitizedItems.length === 0) {
      return {
        outcomes,
        halted: false,
        batchesAttempted: 0,
        totalSent: 0,
        totalFailed: 0,
        totalSkipped: 0,
        totalSingleFallbacks: 0,
      };
    }

    const effectiveBatchSize = clampBatchSize(options?.batchSize, this.batchSize);
    const fallbackSingleOn400 = options?.fallbackSingleOn400 ?? true;
    let batchesAttempted = 0;
    let totalSingleFallbacks = 0;
    let halted = false;
    let haltReason: CsltBatchHaltReason | undefined;

    for (let offset = 0; offset < sanitizedItems.length; offset += effectiveBatchSize) {
      const chunk = sanitizedItems.slice(offset, offset + effectiveBatchSize);
      batchesAttempted += 1;

      const chunkRes = await this.requestJson(
        staticPath,
        `${this.baseUrl}${staticPath}`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify(chunk),
        },
        { api: apiNumber, batchSize: chunk.length },
      );

      if (chunkRes.ok) {
        for (let i = 0; i < chunk.length; i += 1) {
          outcomes[offset + i] = {
            index: offset + i,
            status: 'sent',
            httpStatus: chunkRes.httpStatus,
            apiCode: chunkRes.apiCode,
            errorCode: null,
            message: chunkRes.message,
            viaSingleFallback: false,
          };
        }
        continue;
      }

      // Lỗi nghiệp vụ 400 (kể cả HTTP 200 kèm code="400") -> tự tách gửi lẻ khi chunk > 1
      if (chunkRes.kind === 'validation' && fallbackSingleOn400 && chunk.length > 1) {
        for (let i = 0; i < chunk.length; i += 1) {
          const itemIdx = offset + i;
          totalSingleFallbacks += 1;
          const singleRes = await this.requestJson(
            staticPath,
            `${this.baseUrl}${staticPath}`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json',
                Accept: 'application/json',
              },
              body: JSON.stringify([chunk[i]]),
            },
            { api: apiNumber, batchSize: 1, fallbackSingle: true },
          );

          if (singleRes.ok) {
            outcomes[itemIdx] = {
              index: itemIdx,
              status: 'sent',
              httpStatus: singleRes.httpStatus,
              apiCode: singleRes.apiCode,
              errorCode: null,
              message: singleRes.message,
              viaSingleFallback: true,
            };
            continue;
          }

          outcomes[itemIdx] = {
            index: itemIdx,
            status: 'failed',
            httpStatus: singleRes.httpStatus,
            apiCode: singleRes.apiCode,
            errorCode: singleRes.errorCode,
            message: singleRes.message,
            viaSingleFallback: true,
          };

          // TUYỆT ĐỐI KHÔNG retry / tiếp tục khi gặp timeout, network_error, 5xx, 401, 403
          if (singleRes.kind !== 'validation' && singleRes.kind !== 'business_error') {
            halted = true;
            haltReason =
              singleRes.kind === 'config' ? 'http_error' : singleRes.kind;
            break;
          }
        }

        if (halted) {
          break;
        }
        continue;
      }

      // Lỗi đơn lẻ hoặc tắt fallbackSingleOn400 với lỗi nghiệp vụ 400
      if (chunkRes.kind === 'validation' || chunkRes.kind === 'business_error') {
        for (let i = 0; i < chunk.length; i += 1) {
          outcomes[offset + i] = {
            index: offset + i,
            status: 'failed',
            httpStatus: chunkRes.httpStatus,
            apiCode: chunkRes.apiCode,
            errorCode: chunkRes.errorCode,
            message: chunkRes.message,
            viaSingleFallback: false,
          };
        }
        continue;
      }

      // Timeout, lỗi mạng, 5xx, 401, 403 -> DỪNG NGAY, KHÔNG retry, KHÔNG tách lẻ!
      for (let i = 0; i < chunk.length; i += 1) {
        outcomes[offset + i] = {
          index: offset + i,
          status: 'failed',
          httpStatus: chunkRes.httpStatus,
          apiCode: chunkRes.apiCode,
          errorCode: chunkRes.errorCode,
          message: chunkRes.message,
          viaSingleFallback: false,
        };
      }
      halted = true;
      haltReason = chunkRes.kind === 'config' ? 'http_error' : chunkRes.kind;
      break;
    }

    let totalSent = 0;
    let totalFailed = 0;
    let totalSkipped = 0;
    for (const o of outcomes) {
      if (o.status === 'sent') totalSent += 1;
      else if (o.status === 'failed') totalFailed += 1;
      else totalSkipped += 1;
    }

    return {
      outcomes,
      halted,
      ...(haltReason !== undefined ? { haltReason } : {}),
      batchesAttempted,
      totalSent,
      totalFailed,
      totalSkipped,
      totalSingleFallbacks,
    };
  }

  /** API 4: Khai báo tạm trú Người nước ngoài (dùng `soHoChieu`, cô lập `SoBenhAn`/`soHc`). */
  public async declareForeign(
    accessToken: string,
    items: readonly CsltApi4ForeignDeclareItem[],
    options?: CsltBatchOptions,
  ): Promise<CsltBatchSendResult> {
    const sanitized = items.map((item) => {
      const base = stripForbiddenFields(item as unknown as Record<string, unknown>);
      delete base.soHc;
      base.soHoChieu = item.soHoChieu;
      return base;
    });
    return this.sendInBatches(
      4,
      CSLT_PATHS.DECLARE_FOREIGN,
      accessToken,
      sanitized,
      options,
    );
  }

  /** API 5: Khai báo lưu trú Công dân Việt Nam (bỏ trống `lyDoChiTiet` nếu `lyDoCuTru !== 20`). */
  public async declareVn(
    accessToken: string,
    items: readonly CsltApi5VnDeclareItem[],
    options?: CsltBatchOptions,
  ): Promise<CsltBatchSendResult> {
    const sanitized = items.map((item) => {
      const base = stripForbiddenFields(item as unknown as Record<string, unknown>);
      if (item.lyDoCuTru !== 20) {
        delete base.lyDoChiTiet;
      }
      return base;
    });
    return this.sendInBatches(5, CSLT_PATHS.DECLARE_VN, accessToken, sanitized, options);
  }

  /** API 12: Đổi ngày đi Công dân Việt Nam (`TS` / `GH`). */
  public async changeDateVn(
    accessToken: string,
    items: readonly CsltApi12VnChangeDateItem[],
    options?: CsltBatchOptions,
  ): Promise<CsltBatchSendResult> {
    const sanitized = items.map((item) => {
      const base = stripForbiddenFields(item as unknown as Record<string, unknown>);
      if (item.loai === 'TS') {
        delete base.thoiGianStr;
      }
      return base;
    });
    return this.sendInBatches(
      12,
      CSLT_PATHS.CHANGE_DATE_VN,
      accessToken,
      sanitized,
      options,
    );
  }

  /**
   * API 13: Đổi ngày đi Người nước ngoài (`TS` / `GH`).
   * BẮT BUỘC dùng **`soHc`** (KHÁC `soHoChieu` ở API 4!).
   */
  public async changeDateForeign(
    accessToken: string,
    items: readonly CsltApi13ForeignChangeDateItem[],
    options?: CsltBatchOptions,
  ): Promise<CsltBatchSendResult> {
    const sanitized = items.map((item) => {
      const base = stripForbiddenFields(item as unknown as Record<string, unknown>);
      delete base.soHoChieu;
      base.soHc = item.soHc;
      if (item.loai === 'TS') {
        delete base.thoiGianStr;
        delete base.thoiHanTamTruVnStr;
      }
      return base;
    });
    return this.sendInBatches(
      13,
      CSLT_PATHS.CHANGE_DATE_FOREIGN,
      accessToken,
      sanitized,
      options,
    );
  }
}

export function createCsltClient(options: CsltClientOptions): CsltClient {
  return new CsltClient(options);
}
