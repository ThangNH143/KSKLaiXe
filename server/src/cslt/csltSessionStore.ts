import type { Logger } from 'pino';
import { logger as defaultLogger } from '../logger.js';
import {
  CSLT_CREATE_AUTHORITY,
  type CsltApiErrorKind,
  type CsltClient,
} from './csltClient.js';

export interface SafeCsltSessionSummary {
  csltUsername: string;
  csltId: string | null;
  maTTCuaCslt: string | null;
  maPxCuaCslt: string | null;
  authorities: string[];
  hasCreateAuthority: boolean;
  /** Thời điểm hết hạn AccessToken dạng ISO string (tuyệt đối không kèm token bí mật). */
  expiresAt: string;
}

interface InternalCsltSession {
  ownerKey: string;
  version: number;
  csltUsername: string;
  accessToken: string;
  refreshToken: string;
  tokenType: string;
  /** Thời điểm hết hạn (Unix timestamp giây). */
  exp: number;
  authorities: string[];
  hasCreateAuthority: boolean;
  clientId: number | null;
  loaiTK: string | null;
  csltId: string | null;
  csltKhuVuc: number | null;
  csltDonVi: number | null;
  maTTCuaCslt: string | null;
  maPxCuaCslt: string | null;
  isCsltChinh: boolean;
  createdAtMs: number;
  lastActivityMs: number;
}

export type CsltSessionLoginResult =
  | {
      ok: true;
      session: SafeCsltSessionSummary;
    }
  | {
      ok: false;
      kind: CsltApiErrorKind;
      httpStatus: number | null;
      apiCode: string | null;
      message: string;
    };

export type CsltValidTokenResult =
  | {
      ok: true;
      accessToken: string;
      session: SafeCsltSessionSummary;
      refreshed: boolean;
    }
  | {
      ok: false;
      reason:
        | 'not_authenticated'
        | 'idle_expired'
        | 'missing_authority'
        | 'refresh_failed';
      kind?: CsltApiErrorKind;
      httpStatus: number | null;
      apiCode: string | null;
      message: string;
    };

export interface CsltSessionStoreOptions {
  client: CsltClient;
  /** Tự động gọi API 2 khi `Exp - nowSec <= refreshBufferSec` (mặc định 60 giây). */
  refreshBufferSec?: number;
  /** Tự động thu hồi phiên nhàn rỗi trên RAM sau khoảng thời gian này (mặc định 2 giờ). */
  idleTtlMs?: number;
  /** Chu kỳ quét nền phiên nhàn rỗi (đặt `0` để tắt timer nền trong test). */
  idleSweepIntervalMs?: number;
  now?: () => number;
  logger?: Logger;
}

/** Chuẩn hóa khóa phiên RAM theo tài khoản đăng nhập ứng dụng (`ownerKey = "u:<username>"`). */
export function buildCsltOwnerKey(username: string): string {
  return `u:${username.trim().toLowerCase()}`;
}

function toSafeSummary(rec: InternalCsltSession): SafeCsltSessionSummary {
  return {
    csltUsername: rec.csltUsername,
    csltId: rec.csltId,
    maTTCuaCslt: rec.maTTCuaCslt,
    maPxCuaCslt: rec.maPxCuaCslt,
    authorities: [...rec.authorities],
    hasCreateAuthority: rec.hasCreateAuthority,
    expiresAt: new Date(rec.exp * 1000).toISOString(),
  };
}

/**
 * Kho quản lý phiên OAuth2 CSLT trên RAM theo từng người dùng (`ownerKey = "u:<username>"`).
 * - TUYỆT ĐỐI không lưu mật khẩu CSLT.
 * - Per-user Refresh Mutex: nhiều request đồng thời chạm ngưỡng `Exp - nowSec <= 60` chỉ gọi API 2 đúng 1 lần.
 * - Kiểm tra quyền `kbtt:create-3th`.
 * - Tự động gọi API 3 Revoke (best-effort) khi ngắt kết nối, đổi tài khoản, logout, idle, hoặc shutdown.
 */
export class CsltSessionStore {
  private readonly client: CsltClient;
  private refreshBufferSec: number;
  private idleTtlMs: number;
  private readonly nowFn: () => number;
  private readonly log: Logger;

  private readonly sessions = new Map<string, InternalCsltSession>();
  private readonly refreshInFlight = new Map<string, Promise<CsltValidTokenResult>>();
  private versionSeq = 0;
  private sweepTimer: NodeJS.Timeout | null = null;
  private shutdownCleanupFn: (() => void) | null = null;

  constructor(options: CsltSessionStoreOptions) {
    this.client = options.client;
    this.refreshBufferSec = options.refreshBufferSec ?? 60;
    this.idleTtlMs = options.idleTtlMs ?? 7_200_000;
    this.nowFn = options.now ?? (() => Date.now());
    this.log = options.logger ?? defaultLogger;

    const sweepIntervalMs = options.idleSweepIntervalMs ?? 60_000;
    if (sweepIntervalMs > 0) {
      this.sweepTimer = setInterval(() => {
        void this.revokeExpiredIdleSessions();
      }, sweepIntervalMs);
      this.sweepTimer.unref?.();
    }
  }

  public get activeSessionCount(): number {
    return this.sessions.size;
  }

  public updatePolicy(policy: { refreshBufferSec?: number; idleTtlMs?: number }): void {
    if (
      policy.refreshBufferSec !== undefined &&
      Number.isFinite(policy.refreshBufferSec) &&
      policy.refreshBufferSec >= 0
    ) {
      this.refreshBufferSec = Math.floor(policy.refreshBufferSec);
    }
    if (
      policy.idleTtlMs !== undefined &&
      Number.isFinite(policy.idleTtlMs) &&
      policy.idleTtlMs >= 1000
    ) {
      this.idleTtlMs = Math.floor(policy.idleTtlMs);
    }
  }

  private nextVersion(): number {
    this.versionSeq += 1;
    return this.versionSeq;
  }

  private isIdleExpired(rec: InternalCsltSession, nowMs: number): boolean {
    return nowMs - rec.lastActivityMs > this.idleTtlMs;
  }

  private async safeRevokeAccessToken(
    accessToken: string,
    meta: { ownerKey: string; csltId: string | null; reason: string },
  ): Promise<void> {
    try {
      const res = await this.client.revokeToken(accessToken);
      this.log.info(
        {
          ownerKey: meta.ownerKey,
          csltId: meta.csltId,
          reason: meta.reason,
          revoked: res.ok,
          httpStatus: res.httpStatus,
        },
        'Thu hồi phiên CSLT (API 3 Revoke)',
      );
    } catch {
      this.log.warn(
        {
          ownerKey: meta.ownerKey,
          csltId: meta.csltId,
          reason: meta.reason,
          revoked: false,
        },
        'Thu hồi phiên CSLT thất bại (best-effort)',
      );
    }
  }

  /**
   * Đăng nhập tài khoản CSLT cho `ownerKey` (KHÔNG lưu mật khẩu vào RAM).
   * Nếu `ownerKey` đang có phiên cũ (đổi tài khoản CSLT), tự động gọi API 3 Revoke phiên cũ.
   */
  public async login(
    ownerKey: string,
    username: string,
    password: string,
  ): Promise<CsltSessionLoginResult> {
    const cleanOwner = ownerKey.trim().toLowerCase();
    const cleanUser = username.trim();
    const tokenRes = await this.client.getToken(cleanUser, password);
    if (!tokenRes.ok) {
      return {
        ok: false,
        kind: tokenRes.kind,
        httpStatus: tokenRes.httpStatus,
        apiCode: tokenRes.apiCode,
        message: tokenRes.message,
      };
    }

    const previous = this.sessions.get(cleanOwner);
    const nowMs = this.nowFn();
    const authorities = [...tokenRes.data.Authorities];
    const hasCreateAuthority = authorities.includes(CSLT_CREATE_AUTHORITY);

    const record: InternalCsltSession = {
      ownerKey: cleanOwner,
      version: this.nextVersion(),
      csltUsername: cleanUser,
      accessToken: tokenRes.data.AccessToken,
      refreshToken: tokenRes.data.RefreshToken,
      tokenType: tokenRes.data.TokenType,
      exp: tokenRes.data.Exp,
      authorities,
      hasCreateAuthority,
      clientId: tokenRes.data.ClientId,
      loaiTK: tokenRes.data.LoaiTK,
      csltId: tokenRes.data.CsltId,
      csltKhuVuc: tokenRes.data.CsltKhuVuc,
      csltDonVi: tokenRes.data.CsltDonVi,
      maTTCuaCslt: tokenRes.data.MaTTCuaCslt,
      maPxCuaCslt: tokenRes.data.MaPxCuaCslt,
      isCsltChinh: tokenRes.data.IsCsltChinh,
      createdAtMs: nowMs,
      lastActivityMs: nowMs,
    };

    this.sessions.set(cleanOwner, record);

    if (previous) {
      await this.safeRevokeAccessToken(previous.accessToken, {
        ownerKey: cleanOwner,
        csltId: previous.csltId,
        reason: 'switch_account',
      });
    }

    this.log.info(
      {
        ownerKey: cleanOwner,
        csltId: record.csltId,
        hasCreateAuthority,
      },
      'Đăng nhập phiên CSLT thành công',
    );

    return {
      ok: true,
      session: toSafeSummary(record),
    };
  }

  /**
   * Trả tóm tắt an toàn của phiên CSLT (không bao giờ trả `AccessToken` / `RefreshToken`).
   * Nếu phiên đã quá hạn nhàn rỗi (`idleTtlMs`), tự thu hồi best-effort và trả `null`.
   */
  public getSummary(ownerKey: string): SafeCsltSessionSummary | null {
    const cleanOwner = ownerKey.trim().toLowerCase();
    const rec = this.sessions.get(cleanOwner);
    if (!rec) {
      return null;
    }
    const nowMs = this.nowFn();
    if (this.isIdleExpired(rec, nowMs)) {
      this.sessions.delete(cleanOwner);
      void this.safeRevokeAccessToken(rec.accessToken, {
        ownerKey: cleanOwner,
        csltId: rec.csltId,
        reason: 'idle_timeout',
      });
      return null;
    }
    return toSafeSummary(rec);
  }

  public hasCreateAuthority(ownerKey: string): boolean {
    return this.getSummary(ownerKey)?.hasCreateAuthority ?? false;
  }

  /**
   * Lấy `AccessToken` hợp lệ cho `ownerKey`:
   * - Kiểm tra idle expiry.
   * - Nếu `Exp - nowSec <= refreshBufferSec` (hoặc `forceRefresh`), dùng **per-user Refresh Mutex** để chỉ gọi API 2 đúng 1 lần.
   * - Mặc định `requireCreateAuthority = true` (chặn thiếu quyền `kbtt:create-3th`).
   */
  public async getValidAccessToken(
    ownerKey: string,
    options?: {
      forceRefresh?: boolean;
      requireCreateAuthority?: boolean;
    },
  ): Promise<CsltValidTokenResult> {
    const cleanOwner = ownerKey.trim().toLowerCase();
    const requireCreateAuth = options?.requireCreateAuthority ?? true;
    const rec = this.sessions.get(cleanOwner);
    if (!rec) {
      return {
        ok: false,
        reason: 'not_authenticated',
        httpStatus: null,
        apiCode: null,
        message: 'Bạn chưa đăng nhập tài khoản CSLT Bộ Công An',
      };
    }

    const nowMs = this.nowFn();
    if (this.isIdleExpired(rec, nowMs)) {
      this.sessions.delete(cleanOwner);
      await this.safeRevokeAccessToken(rec.accessToken, {
        ownerKey: cleanOwner,
        csltId: rec.csltId,
        reason: 'idle_timeout',
      });
      return {
        ok: false,
        reason: 'idle_expired',
        httpStatus: null,
        apiCode: null,
        message: 'Phiên CSLT đã hết hạn do không hoạt động — vui lòng đăng nhập lại',
      };
    }

    const nowSec = Math.floor(nowMs / 1000);
    const needsRefresh =
      Boolean(options?.forceRefresh) || rec.exp - nowSec <= this.refreshBufferSec;

    if (needsRefresh) {
      const existingPromise = this.refreshInFlight.get(cleanOwner);
      let refreshResult: CsltValidTokenResult;
      if (existingPromise) {
        refreshResult = await existingPromise;
      } else {
        const expectedVersion = rec.version;
        const refreshTask = this.performRefresh(cleanOwner, rec.refreshToken, expectedVersion);
        this.refreshInFlight.set(cleanOwner, refreshTask);
        try {
          refreshResult = await refreshTask;
        } finally {
          if (this.refreshInFlight.get(cleanOwner) === refreshTask) {
            this.refreshInFlight.delete(cleanOwner);
          }
        }
      }

      if (!refreshResult.ok) {
        return refreshResult;
      }
      if (requireCreateAuth && !refreshResult.session.hasCreateAuthority) {
        return {
          ok: false,
          reason: 'missing_authority',
          httpStatus: 403,
          apiCode: '403',
          message: `Tài khoản CSLT thiếu quyền bắt buộc "${CSLT_CREATE_AUTHORITY}"`,
        };
      }
      return refreshResult;
    }

    if (requireCreateAuth && !rec.hasCreateAuthority) {
      return {
        ok: false,
        reason: 'missing_authority',
        httpStatus: 403,
        apiCode: '403',
        message: `Tài khoản CSLT thiếu quyền bắt buộc "${CSLT_CREATE_AUTHORITY}"`,
      };
    }

    rec.lastActivityMs = nowMs;
    return {
      ok: true,
      accessToken: rec.accessToken,
      session: toSafeSummary(rec),
      refreshed: false,
    };
  }

  private async performRefresh(
    ownerKey: string,
    refreshToken: string,
    expectedVersion: number,
  ): Promise<CsltValidTokenResult> {
    const res = await this.client.refreshToken(refreshToken);

    // Nếu user đã logout / đổi tài khoản / clearAll trong khi đang refresh -> hủy & thu hồi token mới phát sinh
    const current = this.sessions.get(ownerKey);
    if (!current || current.version !== expectedVersion) {
      if (res.ok) {
        await this.safeRevokeAccessToken(res.data.AccessToken, {
          ownerKey,
          csltId: res.data.CsltId,
          reason: 'stale_refresh_discarded',
        });
      }
      return {
        ok: false,
        reason: 'not_authenticated',
        httpStatus: null,
        apiCode: null,
        message: 'Phiên CSLT đã bị đóng hoặc thay thế trong lúc gia hạn token',
      };
    }

    if (!res.ok) {
      // Lỗi xác thực / token hết hạn -> xóa phiên để buộc đăng nhập lại
      if (
        res.kind === 'unauthorized' ||
        res.kind === 'forbidden' ||
        res.kind === 'validation' ||
        res.kind === 'business_error' ||
        res.kind === 'invalid_response'
      ) {
        this.sessions.delete(ownerKey);
      }
      return {
        ok: false,
        reason: 'refresh_failed',
        kind: res.kind,
        httpStatus: res.httpStatus,
        apiCode: res.apiCode,
        message: res.message,
      };
    }

    const nowMs = this.nowFn();
    const authorities = [...res.data.Authorities];
    current.accessToken = res.data.AccessToken;
    current.refreshToken = res.data.RefreshToken;
    current.tokenType = res.data.TokenType;
    current.exp = res.data.Exp;
    current.authorities = authorities;
    current.hasCreateAuthority = authorities.includes(CSLT_CREATE_AUTHORITY);
    current.csltId = res.data.CsltId ?? current.csltId;
    current.maTTCuaCslt = res.data.MaTTCuaCslt ?? current.maTTCuaCslt;
    current.maPxCuaCslt = res.data.MaPxCuaCslt ?? current.maPxCuaCslt;
    current.lastActivityMs = nowMs;

    this.log.info(
      {
        ownerKey,
        csltId: current.csltId,
        hasCreateAuthority: current.hasCreateAuthority,
      },
      'Gia hạn phiên CSLT thành công (API 2 Refresh)',
    );

    return {
      ok: true,
      accessToken: current.accessToken,
      session: toSafeSummary(current),
      refreshed: true,
    };
  }

  /**
   * Thu hồi phiên của 1 user (Ngắt kết nối / Logout webapp / Đổi tài khoản).
   * Xóa khỏi RAM ngay lập tức và gọi API 3 Revoke (best-effort, không ném lỗi).
   */
  public async revokeByOwner(
    ownerKey: string,
    reason = 'manual_disconnect',
  ): Promise<boolean> {
    const cleanOwner = ownerKey.trim().toLowerCase();
    const rec = this.sessions.get(cleanOwner);
    if (!rec) {
      return false;
    }
    this.sessions.delete(cleanOwner);
    await this.safeRevokeAccessToken(rec.accessToken, {
      ownerKey: cleanOwner,
      csltId: rec.csltId,
      reason,
    });
    return true;
  }

  /** Quét và thu hồi toàn bộ phiên nhàn rỗi quá `idleTtlMs`. */
  public async revokeExpiredIdleSessions(): Promise<number> {
    const nowMs = this.nowFn();
    const expired: InternalCsltSession[] = [];
    for (const [key, rec] of this.sessions.entries()) {
      if (this.isIdleExpired(rec, nowMs)) {
        this.sessions.delete(key);
        expired.push(rec);
      }
    }
    if (expired.length === 0) {
      return 0;
    }
    await Promise.allSettled(
      expired.map((rec) =>
        this.safeRevokeAccessToken(rec.accessToken, {
          ownerKey: rec.ownerKey,
          csltId: rec.csltId,
          reason: 'idle_timeout',
        }),
      ),
    );
    return expired.length;
  }

  /**
   * Thu hồi (best-effort) & xóa toàn bộ phiên CSLT đang mở trong RAM.
   * Dùng khi đổi nóng cấu hình `PUT /api/system/cslt-config` hoặc khi tắt server (`SIGINT`/`SIGTERM`).
   */
  public async clearAllWithRevoke(reason = 'clear_all'): Promise<number> {
    const snapshot = Array.from(this.sessions.values());
    this.sessions.clear();
    if (snapshot.length === 0) {
      return 0;
    }
    await Promise.allSettled(
      snapshot.map((rec) =>
        this.safeRevokeAccessToken(rec.accessToken, {
          ownerKey: rec.ownerKey,
          csltId: rec.csltId,
          reason,
        }),
      ),
    );
    return snapshot.length;
  }

  /** Gắn hook `SIGINT` / `SIGTERM` để tự thu hồi toàn bộ phiên CSLT khi server dừng. */
  public installShutdownHooks(
    signals: readonly NodeJS.Signals[] = ['SIGINT', 'SIGTERM'],
  ): () => void {
    if (this.shutdownCleanupFn) {
      return this.shutdownCleanupFn;
    }
    const handler = () => {
      void this.clearAllWithRevoke('process_shutdown');
    };
    for (const sig of signals) {
      process.once(sig, handler);
    }
    const cleanup = () => {
      for (const sig of signals) {
        process.removeListener(sig, handler);
      }
      this.shutdownCleanupFn = null;
    };
    this.shutdownCleanupFn = cleanup;
    return cleanup;
  }

  /** Dọn timer nền và listener (dùng khi tắt server hoặc cuối unit test). */
  public dispose(): void {
    if (this.sweepTimer) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
    if (this.shutdownCleanupFn) {
      this.shutdownCleanupFn();
    }
  }
}

export function createCsltSessionStore(
  options: CsltSessionStoreOptions,
): CsltSessionStore {
  return new CsltSessionStore(options);
}
