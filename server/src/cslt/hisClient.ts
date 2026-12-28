import type { Logger } from 'pino';
import { getVietnamTodayYmd, parseYmd, type CsltQt } from '@gksk/shared';
import type { HisConfig } from '../config.js';
import { logger as defaultLogger } from '../logger.js';

export const HIS_SOLUUTRU_PATH = '/api/baocaobv/soluutru';

export interface HisClientOptions {
  apiServerUrl?: string;
  timeoutMs?: number;
  apiKey?: string;
  fetchImpl?: typeof fetch;
  logger?: Logger;
  now?: () => number;
}

export interface HisFetchSoLuuTruParams {
  fromDate: string;
  toDate: string;
  /** `0` hoặc `null` = lấy toàn viện trong 1 lần gọi; số nguyên dương = lọc theo khoa. */
  khoaId: number | null;
  qt: CsltQt;
  reportUser?: string;
}

export type HisFetchFailureKind =
  | 'config'
  | 'auth'
  | 'timeout'
  | 'network'
  | 'http'
  | 'invalid_response';

export type HisFetchSoLuuTruResult =
  | {
      ok: true;
      rows: Record<string, unknown>[];
      httpStatus: number;
      durationMs: number;
    }
  | {
      ok: false;
      kind: HisFetchFailureKind;
      httpStatus: number | null;
      message: string;
      durationMs: number;
    };

export interface HisConnectionCheckResult {
  ok: boolean;
  configured: boolean;
  reachable: boolean;
  httpStatus: number | null;
  rowCount: number | null;
  durationMs: number;
  message: string;
}

/** Chuẩn hóa `YYYY-MM-DD` hoặc `YYYYMMDD` về chuỗi `YYYYMMDD` hợp lệ lịch. */
export function normalizeHisCompactDate(raw: string): string | null {
  const trimmed = raw.trim();
  if (/^\d{8}$/.test(trimmed)) {
    const ymd = `${trimmed.slice(0, 4)}-${trimmed.slice(4, 6)}-${trimmed.slice(6, 8)}`;
    return parseYmd(ymd) ? trimmed : null;
  }
  const parsed = parseYmd(trimmed);
  if (!parsed) {
    return null;
  }
  return trimmed.replace(/-/g, '');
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

function extractHisRows(json: unknown): Record<string, unknown>[] | null {
  let candidate: unknown = null;
  if (Array.isArray(json)) {
    candidate = json;
  } else if (json && typeof json === 'object') {
    const obj = json as Record<string, unknown>;
    if (Array.isArray(obj.Data)) {
      candidate = obj.Data;
    } else if (Array.isArray(obj.data)) {
      candidate = obj.data;
    }
  }
  if (!Array.isArray(candidate)) {
    return null;
  }
  return candidate.filter(
    (item): item is Record<string, unknown> =>
      Boolean(item) && typeof item === 'object' && !Array.isArray(item),
  );
}

/**
 * Client gọi API nội bộ HIS/C# (`POST /api/baocaobv/soluutru`) bằng `fetch` chuẩn Node 20 LTS.
 * - Hỗ trợ `khoa_id = 0 | null` (toàn viện) hoặc ID khoa dương.
 * - Tuyệt đối không log `X-Api-Key` (`HIS_API_KEY`) hay dữ liệu bệnh nhân.
 */
export class HisClient {
  private apiServerUrl: string;
  private timeoutMs: number;
  private apiKey: string;
  private readonly fetchImpl: typeof fetch;
  private readonly log: Logger;
  private readonly nowFn: () => number;

  constructor(options: HisClientOptions = {}) {
    this.apiServerUrl = (options.apiServerUrl ?? '').trim().replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs ?? 60_000;
    this.apiKey = (options.apiKey ?? '').trim();
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.log = options.logger ?? defaultLogger;
    this.nowFn = options.now ?? (() => Date.now());
  }

  public isConfigured(): boolean {
    return this.apiServerUrl.length > 0;
  }

  public getConfigSummary(): {
    configured: boolean;
    apiServerUrl: string;
    hasApiKey: boolean;
    timeoutMs: number;
  } {
    return {
      configured: this.isConfigured(),
      apiServerUrl: this.apiServerUrl,
      hasApiKey: this.apiKey.length > 0,
      timeoutMs: this.timeoutMs,
    };
  }

  public updateConfig(next: Partial<HisConfig>): void {
    if (next.apiServerUrl !== undefined) {
      this.apiServerUrl = next.apiServerUrl.trim().replace(/\/+$/, '');
    }
    if (next.timeoutMs !== undefined && Number.isFinite(next.timeoutMs) && next.timeoutMs >= 1000) {
      this.timeoutMs = Math.floor(next.timeoutMs);
    }
    if (next.apiKey !== undefined) {
      this.apiKey = next.apiKey.trim();
    }
  }

  private buildHeaders(reportUser?: string): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (this.apiKey.length > 0) {
      headers['X-Api-Key'] = this.apiKey;
    }
    const user = (reportUser ?? '').trim();
    if (user.length > 0) {
      headers['X-Report-User'] = user;
    }
    return headers;
  }

  public async fetchSoLuuTru(
    params: HisFetchSoLuuTruParams,
  ): Promise<HisFetchSoLuuTruResult> {
    const startMs = this.nowFn();

    if (!this.isConfigured()) {
      return {
        ok: false,
        kind: 'config',
        httpStatus: null,
        message: 'Chưa cấu hình địa chỉ máy chủ HIS/C# (HIS_API_SERVER_URL)',
        durationMs: 0,
      };
    }

    const fromCompact = normalizeHisCompactDate(params.fromDate);
    const toCompact = normalizeHisCompactDate(params.toDate);
    if (!fromCompact || !toCompact) {
      return {
        ok: false,
        kind: 'config',
        httpStatus: null,
        message: 'Khoảng ngày lấy HSBA từ HIS không hợp lệ (định dạng YYYY-MM-DD hoặc YYYYMMDD)',
        durationMs: 0,
      };
    }
    if (fromCompact > toCompact) {
      return {
        ok: false,
        kind: 'config',
        httpStatus: null,
        message: 'Ngày bắt đầu (tungay) không được lớn hơn ngày kết thúc (denngay)',
        durationMs: 0,
      };
    }
    if (params.qt !== 291 && params.qt !== 0) {
      return {
        ok: false,
        kind: 'config',
        httpStatus: null,
        message: 'Tham số qt chỉ chấp nhận 291 (Việt Nam) hoặc 0 (Nước ngoài)',
        durationMs: 0,
      };
    }
    if (
      params.khoaId !== null &&
      (!Number.isInteger(params.khoaId) || params.khoaId < 0)
    ) {
      return {
        ok: false,
        kind: 'config',
        httpStatus: null,
        message: 'Tham số khoa_id phải là 0, null hoặc số nguyên dương',
        durationMs: 0,
      };
    }

    // Stored Procedure HIS/C# thật lọc toàn viện khi `khoa_id = null` (truyền `0` trả 0 dòng).
    const normalizedKhoaId =
      params.khoaId === null || params.khoaId === 0 ? null : params.khoaId;

    const payload = {
      tungay: fromCompact,
      TuNgay: fromCompact,
      denngay: toCompact,
      DenNgay: toCompact,
      khoa_id: normalizedKhoaId,
      qt: params.qt,
    };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetchImpl(`${this.apiServerUrl}${HIS_SOLUUTRU_PATH}`, {
        method: 'POST',
        headers: this.buildHeaders(params.reportUser),
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      const rawText = await response.text();
      const durationMs = Math.max(0, this.nowFn() - startMs);

      if (!response.ok) {
        const kind: HisFetchFailureKind =
          response.status === 401 || response.status === 403 ? 'auth' : 'http';
        this.log.warn(
          {
            endpoint: HIS_SOLUUTRU_PATH,
            qt: params.qt,
            khoaId: params.khoaId,
            fromDate: fromCompact,
            toDate: toCompact,
            httpStatus: response.status,
            durationMs,
            kind,
          },
          'Gọi API HIS/C# trả về lỗi HTTP',
        );
        return {
          ok: false,
          kind,
          httpStatus: response.status,
          message:
            kind === 'auth'
              ? `Máy chủ HIS từ chối xác thực (HTTP ${response.status}) — vui lòng kiểm tra HIS_API_KEY`
              : `Máy chủ HIS trả về lỗi HTTP ${response.status}`,
          durationMs,
        };
      }

      let parsedJson: unknown = null;
      try {
        parsedJson = rawText.trim().length > 0 ? JSON.parse(rawText) : null;
      } catch {
        this.log.warn(
          {
            endpoint: HIS_SOLUUTRU_PATH,
            httpStatus: response.status,
            durationMs,
          },
          'Phản hồi API HIS/C# không phải JSON hợp lệ',
        );
        return {
          ok: false,
          kind: 'invalid_response',
          httpStatus: response.status,
          message: 'Phản hồi từ máy chủ HIS không phải định dạng JSON hợp lệ',
          durationMs,
        };
      }

      const rows = extractHisRows(parsedJson);
      if (rows === null) {
        this.log.warn(
          {
            endpoint: HIS_SOLUUTRU_PATH,
            httpStatus: response.status,
            durationMs,
          },
          'Cấu trúc JSON API HIS/C# không khớp ([...], {Data:[...]}, {data:[...]})',
        );
        return {
          ok: false,
          kind: 'invalid_response',
          httpStatus: response.status,
          message:
            'Cấu trúc phản hồi từ máy chủ HIS không hợp lệ (cần mảng JSON hoặc { Data/data: [...] })',
          durationMs,
        };
      }

      this.log.info(
        {
          endpoint: HIS_SOLUUTRU_PATH,
          qt: params.qt,
          khoaId: params.khoaId,
          fromDate: fromCompact,
          toDate: toCompact,
          httpStatus: response.status,
          rowCount: rows.length,
          durationMs,
        },
        'Lấy dữ liệu HSBA từ API HIS/C# thành công',
      );

      return {
        ok: true,
        rows,
        httpStatus: response.status,
        durationMs,
      };
    } catch (err) {
      const durationMs = Math.max(0, this.nowFn() - startMs);
      const isTimeout = isAbortOrTimeout(err, controller.signal.aborted);
      this.log.warn(
        {
          endpoint: HIS_SOLUUTRU_PATH,
          qt: params.qt,
          khoaId: params.khoaId,
          reason: isTimeout ? 'timeout' : 'network',
          durationMs,
        },
        'Lỗi kết nối khi gọi API HIS/C#',
      );
      return {
        ok: false,
        kind: isTimeout ? 'timeout' : 'network',
        httpStatus: null,
        message: isTimeout
          ? `Quá thời gian chờ phản hồi từ máy chủ HIS (${this.timeoutMs}ms)`
          : 'Không thể kết nối mạng tới máy chủ HIS/C#',
        durationMs,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Kiểm tra thông mạng tới API HIS/C# bằng lời gọi chỉ-đọc `POST /api/baocaobv/soluutru`
   * cho ngày hiện tại (`UTC+7`), `khoa_id = null` (toàn viện), `qt = 291`. Không trả dữ liệu bệnh nhân hay `HIS_API_KEY`.
   */
  public async checkConnection(options?: {
    reportUser?: string;
    todayYmd?: string;
  }): Promise<HisConnectionCheckResult> {
    if (!this.isConfigured()) {
      return {
        ok: false,
        configured: false,
        reachable: false,
        httpStatus: null,
        rowCount: null,
        durationMs: 0,
        message: 'Chưa cấu hình HIS_API_SERVER_URL',
      };
    }

    const probeDate = options?.todayYmd ?? getVietnamTodayYmd(this.nowFn());
    const result = await this.fetchSoLuuTru({
      fromDate: probeDate,
      toDate: probeDate,
      khoaId: null,
      qt: 291,
      ...(options?.reportUser ? { reportUser: options.reportUser } : {}),
    });

    if (result.ok) {
      return {
        ok: true,
        configured: true,
        reachable: true,
        httpStatus: result.httpStatus,
        rowCount: result.rows.length,
        durationMs: result.durationMs,
        message: `Kết nối HIS/C# thành công (HTTP ${result.httpStatus}, ${result.rows.length} bản ghi mẫu ngày ${probeDate})`,
      };
    }

    const reachable =
      result.kind === 'auth' ||
      result.kind === 'http' ||
      result.kind === 'invalid_response';

    return {
      ok: false,
      configured: true,
      reachable,
      httpStatus: result.httpStatus,
      rowCount: null,
      durationMs: result.durationMs,
      message: result.message,
    };
  }
}

export function createHisClient(options: HisClientOptions = {}): HisClient {
  return new HisClient(options);
}
