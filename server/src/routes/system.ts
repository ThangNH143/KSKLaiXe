import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import type { Logger } from 'pino';
import { z } from 'zod';
import {
  CSLT_DEFAULT_BASE_URLS,
  validateCsltBaseUrl,
  validateGkskBaseUrl,
  type AppEnv,
  type CsltEnv,
} from '../config.js';
import type { CsltClient } from '../cslt/csltClient.js';
import type { CsltSessionStore } from '../cslt/csltSessionStore.js';
import type { HisClient } from '../cslt/hisClient.js';
import { GKSK_TABLE_NAMES, type DbRepositories } from '../db/types.js';
import type { GkskClient } from '../gksk/client.js';
import { newMsgId } from '../gksk/envelope.js';
import { logger as defaultLogger } from '../logger.js';
import { AppError } from '../middleware/errorHandler.js';
import {
  getAuthSession,
  type RequirePermissionFn,
} from '../middleware/requireAuth.js';
import type { SendService } from '../services/sendService.js';

export interface GkskConfigSummary {
  baseUrl: string;
  baseUrlHost: string;
  username: string;
  facilityId: string;
  facilityName: string;
  senderId: string;
  hasPassword: boolean;
  passwordLength: number;
}

export interface SytDiagnosticStep {
  ok: boolean;
  endpoint: string;
  httpStatus: number | null;
  resCode: string | null;
  resMsg: string | null;
  message: string;
}

export interface SystemConnectionCheckResponse {
  ok: boolean;
  checkedAt: string;
  database: {
    ok: boolean;
    kind: 'in-memory' | 'mssql';
    tables: readonly string[];
    userCount: number;
    batchCount: number;
    certificateCount: number;
    message: string;
  };
  sytGateway: {
    ok: boolean;
    facilityId: string;
    facilityName: string;
    username: string;
    senderId: string;
    baseUrlHost: string;
    httpStatus: number | null;
    resCode: string | null;
    resMsg: string | null;
    durationMinutes: number | null;
    expiresAt: string | null;
    message: string;
    loginStep: SytDiagnosticStep;
    apiPermissionStep: SytDiagnosticStep | null;
  };
}

export interface CsltServerConfigSummary {
  hisApiServerUrl: string;
  hisTimeoutMs: number;
  hasHisApiKey: boolean;
  hisConfigured: boolean;
  csltEnv: CsltEnv;
  csltBaseUrl: string;
  csltBaseUrlHost: string;
  hasBasicAuthToken: boolean;
  hasBasicAuthRefresh: boolean;
  csltConfigured: boolean;
  csltTimeoutMs: number;
  csltBatchSize: number;
  activeCsltSessionCount: number;
}

export interface SystemRouterDeps {
  repos: DbRepositories;
  gkskClient: GkskClient;
  sendService?: SendService;
  appEnv?: AppEnv;
  facilityId: string;
  facilityName: string;
  baseUrlHost: string;
  hisClient?: HisClient;
  csltClient?: CsltClient;
  csltSessionStore?: CsltSessionStore;
  getCsltEnv?: () => CsltEnv;
  setCsltEnv?: (next: CsltEnv) => void;
  envFilePath?: string;
  requirePermission: RequirePermissionFn;
  logger?: Logger;
}

const updateGkskConfigBodySchema = z.object({
  action: z.enum(['update', 'reload_env']).optional().default('update'),
  baseUrl: z.string().trim().optional(),
  username: z.string().trim().max(64, 'Mã tài khoản CSYT tối đa 64 ký tự.').optional(),
  password: z.string().max(256, 'Mật khẩu CSYT tối đa 256 ký tự.').optional(),
  senderId: z
    .string()
    .trim()
    .max(64, 'Mã người gửi (sender_id) tối đa 64 ký tự.')
    .refine(
      (v) => v.length === 0 || /^[A-Za-z0-9._-]+$/.test(v),
      'Mã người gửi (sender_id) chỉ được chứa chữ cái, chữ số và các ký tự . _ -',
    )
    .optional(),
  persistToEnv: z.boolean().optional().default(true),
});

const updateCsltConfigBodySchema = z.object({
  action: z.enum(['update', 'reload_env']).optional().default('update'),
  hisApiServerUrl: z.string().trim().max(512).optional(),
  hisTimeoutMs: z.number().int().min(1000).max(600000).optional(),
  hisApiKey: z.string().max(512).optional(),
  clearHisApiKey: z.boolean().optional().default(false),
  csltEnv: z.enum(['demo', 'production']).optional(),
  csltBaseUrl: z.string().trim().max(512).optional(),
  basicAuthToken: z.string().max(512).optional(),
  basicAuthRefresh: z.string().max(512).optional(),
  csltTimeoutMs: z.number().int().min(1000).max(300000).optional(),
  csltBatchSize: z.number().int().min(1).max(200).optional(),
  persistToEnv: z.boolean().optional().default(true),
});

function resolveHostSafely(rawUrl: string): string {
  try {
    return new URL(rawUrl).host;
  } catch {
    return rawUrl;
  }
}

function resolveExistingEnvFile(customPath?: string): string | null {
  const candidates = [
    ...(customPath ? [path.resolve(customPath)] : []),
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '..', '.env'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

/**
 * Định dạng giá trị ghi vào file `.env`:
 * Bọc trong dấu ngoặc kép `"..."` nếu có ký tự `#`, `$`, khoảng trắng hoặc dấu nháy
 * để `dotenv` không bao giờ cắt cụt mật khẩu chứa ký tự `#` (coi là comment).
 */
export function formatSafeDotenvValue(value: string): string {
  if (/[\s#$"''\\]/.test(value)) {
    const escaped = value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    return `"${escaped}"`;
  }
  return value;
}

/**
 * Cập nhật một số khóa cấu hình trong nội dung file `.env` mà vẫn giữ nguyên cấu trúc & chú thích.
 */
export function patchDotenvContent(
  originalContent: string,
  updates: Record<string, string>,
): string {
  const lines = originalContent.split(/\r?\n/);
  const updatedKeys = new Set<string>();

  const nextLines = lines.map((line) => {
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
    if (!match?.[1]) {
      return line;
    }
    const key = match[1];
    if (Object.prototype.hasOwnProperty.call(updates, key)) {
      updatedKeys.add(key);
      return `${key}=${formatSafeDotenvValue(updates[key] ?? '')}`;
    }
    return line;
  });

  for (const [key, val] of Object.entries(updates)) {
    if (!updatedKeys.has(key)) {
      nextLines.push(`${key}=${formatSafeDotenvValue(val)}`);
    }
  }

  return nextLines.join('\n');
}

/**
 * Router kiểm tra kết nối hệ thống & cấu hình nóng tài khoản CSYT (`ARCHITECTURE.md §4`):
 * - `GET /api/system/gksk-config`: Xem tóm tắt cấu hình kết nối CSYT hiện tại (không bao giờ trả mật khẩu).
 * - `PUT /api/system/gksk-config`: Cập nhật nóng `GKSK_USERNAME`, `GKSK_PASSWORD`, `GKSK_SENDER_ID`, `GKSK_BASE_URL`
 *   ngay trên bộ nhớ server (xóa cache token cũ), đồng bộ vào file `.env` (bọc ngoặc kép an toàn cho `#`), hoặc đọc lại `.env`.
 * - `POST /api/system/check-connection`: Chẩn đoán 2 bước:
 *   + Bước 1: `POST /api/auth/login` (`forceRefresh: true`) lấy Bearer Token và hiển thị nguyên văn `res_code` / `res_msg`.
 *   + Bước 2: `GET /api/platform/gksk-lai-xe/status?msg_id=<probe>` kiểm tra quyền gọi API GKSK Lái xe & `sender_id`.
 */
export function createSystemRouter(deps: SystemRouterDeps): Router {
  const router = Router();
  const {
    repos,
    gkskClient,
    sendService,
    facilityId,
    facilityName,
    hisClient,
    csltClient,
    csltSessionStore,
    getCsltEnv,
    setCsltEnv,
    requirePermission,
  } = deps;
  const appEnv: AppEnv = deps.appEnv ?? 'test';
  const log = deps.logger ?? defaultLogger;

  function buildCsltConfigSummary(): CsltServerConfigSummary {
    const hisSummary = hisClient?.getConfigSummary() ?? {
      configured: false,
      apiServerUrl: '',
      hasApiKey: false,
      timeoutMs: 60_000,
    };
    const csltEnv: CsltEnv = getCsltEnv ? getCsltEnv() : 'demo';
    const csltSummary = csltClient?.getConfigSummary() ?? {
      configured: false,
      baseUrl: CSLT_DEFAULT_BASE_URLS[csltEnv],
      baseUrlHost: resolveHostSafely(CSLT_DEFAULT_BASE_URLS[csltEnv]),
      hasBasicAuthToken: false,
      hasBasicAuthRefresh: false,
      timeoutMs: 30_000,
      batchSize: 50,
      catalogTtlMs: 21_600_000,
    };

    return {
      hisApiServerUrl: hisSummary.apiServerUrl,
      hisTimeoutMs: hisSummary.timeoutMs,
      hasHisApiKey: hisSummary.hasApiKey,
      hisConfigured: hisSummary.configured,
      csltEnv,
      csltBaseUrl: csltSummary.baseUrl,
      csltBaseUrlHost: csltSummary.baseUrlHost,
      hasBasicAuthToken: csltSummary.hasBasicAuthToken,
      hasBasicAuthRefresh: csltSummary.hasBasicAuthRefresh,
      csltConfigured: csltSummary.configured,
      csltTimeoutMs: csltSummary.timeoutMs,
      csltBatchSize: csltSummary.batchSize,
      activeCsltSessionCount: csltSessionStore?.activeSessionCount ?? 0,
    };
  }

  function buildConfigSummary(): GkskConfigSummary {
    const cred = gkskClient.getCredentialsSummary();
    const senderCfg = sendService?.getSenderConfig() ?? {
      facilityId,
      senderId: facilityId,
    };
    return {
      baseUrl: cred.baseUrl,
      baseUrlHost: resolveHostSafely(cred.baseUrl) || deps.baseUrlHost,
      username: cred.username,
      facilityId: senderCfg.facilityId,
      facilityName,
      senderId: senderCfg.senderId,
      hasPassword: cred.hasPassword,
      passwordLength: cred.passwordLength,
    };
  }

  router.get(
    '/system/gksk-config',
    requirePermission('system.config_gksk'),
    (_req: Request, res: Response) => {
      res.status(200).json({
        config: buildConfigSummary(),
      });
    },
  );

  router.put(
    '/system/gksk-config',
    requirePermission('system.config_gksk'),
    (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = updateGkskConfigBodySchema.safeParse(req.body);
        if (!parsed.success) {
          throw new AppError(
            'INVALID_GKSK_CONFIG_PAYLOAD',
            parsed.error.issues[0]?.message ??
              'Dữ liệu cập nhật cấu hình CSYT không hợp lệ.',
            400,
          );
        }

        const session = getAuthSession(req);
        const data = parsed.data;

        if (data.action === 'reload_env') {
          const envFile = resolveExistingEnvFile(deps.envFilePath);
          if (!envFile) {
            throw new AppError(
              'ENV_FILE_NOT_FOUND',
              'Không tìm thấy file .env trên máy chủ để đọc lại.',
              404,
            );
          }

          const rawEnv = fs.readFileSync(envFile, 'utf8');
          const parsedEnv = dotenv.parse(rawEnv);

          const rawNextBaseUrl = parsedEnv.GKSK_BASE_URL?.trim();
          const nextBaseUrl = rawNextBaseUrl
            ? rawNextBaseUrl.replace(/\/+$/, '')
            : undefined;
          if (nextBaseUrl) {
            const gkskUrlErr = validateGkskBaseUrl(nextBaseUrl, appEnv);
            if (gkskUrlErr) {
              throw new AppError('INVALID_GKSK_BASE_URL', gkskUrlErr, 400);
            }
          }
          const nextUsername = parsedEnv.GKSK_USERNAME?.trim();
          const nextPassword = parsedEnv.GKSK_PASSWORD;
          const nextFacilityId =
            parsedEnv.GKSK_FACILITY_ID?.trim() || facilityId;
          const nextSenderId =
            parsedEnv.GKSK_SENDER_ID?.trim() || nextFacilityId;

          gkskClient.updateCredentials({
            ...(nextBaseUrl ? { baseUrl: nextBaseUrl } : {}),
            ...(nextUsername ? { username: nextUsername } : {}),
            ...(typeof nextPassword === 'string' && nextPassword.length > 0
              ? { password: nextPassword }
              : {}),
          });
          sendService?.updateSenderConfig({
            facilityId: nextFacilityId,
            senderId: nextSenderId,
          });

          const summary = buildConfigSummary();
          log.info(
            {
              event: 'gksk_config_reloaded_from_env',
              actorUsername: session?.username ?? 'unknown',
              gkskUsername: summary.username,
              senderId: summary.senderId,
              baseUrlHost: summary.baseUrlHost,
            },
            'Đã đọc lại cấu hình tài khoản CSYT từ file .env trên máy chủ',
          );

          res.status(200).json({
            ok: true,
            reloadedFromEnv: true,
            envPersisted: false,
            config: summary,
            message: `Đã đọc lại file .env thành công (Tài khoản CSYT: ${summary.username}, sender_id: ${summary.senderId}, độ dài mật khẩu: ${summary.passwordLength} ký tự) và xóa cache token cũ.`,
          });
          return;
        }

        // action === 'update'
        const normalizedBaseUrl =
          data.baseUrl !== undefined && data.baseUrl.length > 0
            ? data.baseUrl.trim().replace(/\/+$/, '')
            : undefined;
        if (normalizedBaseUrl !== undefined) {
          const gkskUrlErr = validateGkskBaseUrl(normalizedBaseUrl, appEnv);
          if (gkskUrlErr) {
            throw new AppError('INVALID_GKSK_BASE_URL', gkskUrlErr, 400);
          }
        }

        if (data.username !== undefined && data.username.length === 0) {
          throw new AppError(
            'INVALID_GKSK_USERNAME',
            'Tài khoản CSYT (GKSK_USERNAME) không được để trống.',
            400,
          );
        }

        gkskClient.updateCredentials({
          ...(normalizedBaseUrl !== undefined
            ? { baseUrl: normalizedBaseUrl }
            : {}),
          ...(data.username && data.username.length > 0
            ? { username: data.username }
            : {}),
          ...(typeof data.password === 'string' && data.password.length > 0
            ? { password: data.password }
            : {}),
        });

        if (data.senderId !== undefined) {
          sendService?.updateSenderConfig({
            senderId: data.senderId,
          });
        }

        const summary = buildConfigSummary();
        let envPersisted = false;

        if (data.persistToEnv) {
          const envFile = resolveExistingEnvFile(deps.envFilePath);
          if (envFile) {
            try {
              const currentEnvContent = fs.readFileSync(envFile, 'utf8');
              const envUpdates: Record<string, string> = {
                GKSK_BASE_URL: summary.baseUrl,
                GKSK_USERNAME: summary.username,
                GKSK_SENDER_ID:
                  summary.senderId === summary.facilityId ? '' : summary.senderId,
              };
              if (typeof data.password === 'string' && data.password.length > 0) {
                envUpdates.GKSK_PASSWORD = data.password;
              }
              const patchedContent = patchDotenvContent(
                currentEnvContent,
                envUpdates,
              );
              fs.writeFileSync(envFile, patchedContent, 'utf8');
              envPersisted = true;
            } catch {
              envPersisted = false;
            }
          }
        }

        log.info(
          {
            event: 'gksk_config_updated_runtime',
            actorUsername: session?.username ?? 'unknown',
            gkskUsername: summary.username,
            senderId: summary.senderId,
            baseUrlHost: summary.baseUrlHost,
            passwordChanged:
              typeof data.password === 'string' && data.password.length > 0,
            envPersisted,
          },
          'Đã cập nhật nóng cấu hình kết nối CSYT trên máy chủ',
        );

        res.status(200).json({
          ok: true,
          reloadedFromEnv: false,
          envPersisted,
          config: summary,
          message: `Đã cập nhật nóng cấu hình CSYT (Tài khoản: ${summary.username}, sender_id: ${summary.senderId}${
            typeof data.password === 'string' && data.password.length > 0
              ? `, mật khẩu mới: ${summary.passwordLength} ký tự`
              : ''
          })${envPersisted ? ' và lưu an toàn vào file .env' : ''}.`,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/system/check-connection',
    requirePermission('system.check_connection'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const checkedAt = new Date().toISOString();
        const summary = buildConfigSummary();

        // 1. Kiểm tra kết nối Database (12 bảng gksk_*)
        let dbInfo: SystemConnectionCheckResponse['database'];
        try {
          const [users, batches, counts] = await Promise.all([
            repos.users.list(),
            repos.batches.list(),
            repos.certificates.countByStatus(),
          ]);

          dbInfo = {
            ok: true,
            kind: repos.kind,
            tables: GKSK_TABLE_NAMES,
            userCount: users.length,
            batchCount: batches.length,
            certificateCount: counts.all,
            message:
              repos.kind === 'mssql'
                ? `Kết nối MSSQL thành công (${GKSK_TABLE_NAMES.length} bảng gksk_* sẵn sàng).`
                : `Kho dữ liệu bộ nhớ (InMemory) đang hoạt động (${GKSK_TABLE_NAMES.length} bảng gksk_*).`,
          };
        } catch (dbErr) {
          const errMsg =
            dbErr instanceof Error ? dbErr.message : 'Lỗi truy vấn cơ sở dữ liệu.';
          dbInfo = {
            ok: false,
            kind: repos.kind,
            tables: GKSK_TABLE_NAMES,
            userCount: 0,
            batchCount: 0,
            certificateCount: 0,
            message: `Lỗi kết nối CSDL: ${errMsg}`,
          };
        }

        // 2. Chẩn đoán 2 bước trên Cổng Sở Y tế Đồng Nai (MasterFlow)
        // Bước 2.1: Kiểm tra Đăng nhập lấy Bearer Token (POST /api/auth/login)
        const loginOutcome = await gkskClient.login({ forceRefresh: true });
        const loginStep: SytDiagnosticStep = loginOutcome.ok
          ? {
              ok: true,
              endpoint: 'POST /api/auth/login',
              httpStatus: loginOutcome.httpStatus,
              resCode: loginOutcome.resCode,
              resMsg: loginOutcome.resMsg,
              message: `Bước 1 (Đăng nhập CSYT "${summary.username}"): Thành công HTTP ${loginOutcome.httpStatus} (${loginOutcome.resCode}), cấp Bearer Token hiệu lực ${loginOutcome.durationMinutes} phút.`,
            }
          : {
              ok: false,
              endpoint: 'POST /api/auth/login',
              httpStatus: loginOutcome.httpStatus,
              resCode: loginOutcome.resCode,
              resMsg: loginOutcome.resMsg,
              message: `Bước 1 (Đăng nhập CSYT "${summary.username}") thất bại tại POST /api/auth/login: ${loginOutcome.message}`,
            };

        // Bước 2.2: Nếu Bước 1 lấy được Token, kiểm tra quyền gọi API GKSK Lái xe qua GET /api/platform/gksk-lai-xe/status
        let apiPermissionStep: SytDiagnosticStep | null = null;
        if (loginOutcome.ok) {
          const probeMsgId = newMsgId(summary.senderId, gkskClient.getNow());
          const statusOutcome = await gkskClient.status(probeMsgId, {
            skipReloginOn403: true,
          });

          if (statusOutcome.kind === 'not_found' || statusOutcome.found) {
            apiPermissionStep = {
              ok: true,
              endpoint: 'GET /api/platform/gksk-lai-xe/status',
              httpStatus: statusOutcome.httpStatus,
              resCode: statusOutcome.resCode,
              resMsg: statusOutcome.resMsg,
              message: `Bước 2 (Quyền API GKSK Lái xe & sender_id="${summary.senderId}"): Hợp lệ (HTTP ${statusOutcome.httpStatus} ${statusOutcome.resCode ?? 'CM_INVALID_REQUEST'}${statusOutcome.resMsg ? ` — "${statusOutcome.resMsg}"` : ''}). Sẵn sàng đẩy giấy GKSK lái xe!`,
            };
          } else {
            const is403 = statusOutcome.httpStatus === 403;
            apiPermissionStep = {
              ok: false,
              endpoint: 'GET /api/platform/gksk-lai-xe/status',
              httpStatus: statusOutcome.httpStatus,
              resCode: statusOutcome.resCode,
              resMsg: statusOutcome.resMsg,
              message: is403
                ? `Bước 1 đăng nhập ĐÚNG mật khẩu, nhưng Bước 2 gọi API GKSK Lái xe bị từ chối quyền (HTTP 403 ${statusOutcome.resCode ?? 'CM_PERMISSION_DENY'}${statusOutcome.resMsg ? ` — "${statusOutcome.resMsg}"` : ''}). Nguyên nhân: tài khoản CSYT "${summary.username}" chưa được MasterHive bật quyền dịch vụ GKSK lái xe (sync_gksk_lai_xe) hoặc mã sender_id ("${summary.senderId}") không khớp.`
                : `Bước 2 kiểm tra endpoint GKSK Lái xe gặp lỗi: ${statusOutcome.message}`,
            };
          }
        }

        const overallSytOk =
          loginStep.ok && (apiPermissionStep ? apiPermissionStep.ok : true);
        const sytInfo: SystemConnectionCheckResponse['sytGateway'] = {
          ok: overallSytOk,
          facilityId: summary.facilityId,
          facilityName: summary.facilityName,
          username: summary.username,
          senderId: summary.senderId,
          baseUrlHost: summary.baseUrlHost,
          httpStatus:
            apiPermissionStep && !apiPermissionStep.ok
              ? apiPermissionStep.httpStatus
              : loginStep.httpStatus,
          resCode:
            apiPermissionStep && !apiPermissionStep.ok
              ? apiPermissionStep.resCode
              : loginStep.resCode,
          resMsg:
            apiPermissionStep && !apiPermissionStep.ok
              ? apiPermissionStep.resMsg
              : loginStep.resMsg,
          durationMinutes: loginOutcome.ok ? loginOutcome.durationMinutes : null,
          expiresAt: loginOutcome.ok
            ? new Date(loginOutcome.expiresAtMs).toISOString()
            : null,
          message:
            apiPermissionStep && !apiPermissionStep.ok
              ? apiPermissionStep.message
              : loginOutcome.ok
                ? `Đăng nhập tài khoản CSYT ${summary.username} (sender_id=${summary.senderId}) lên Cổng Sở Y tế (${summary.baseUrlHost}) thành công và xác nhận có quyền gọi API GKSK lái xe (hiệu lực token ${loginOutcome.durationMinutes} phút).`
                : loginOutcome.message,
          loginStep,
          apiPermissionStep,
        };

        const session = getAuthSession(req);
        log.info(
          {
            event: 'system_connection_checked',
            actorUsername: session?.username ?? 'unknown',
            dbOk: dbInfo.ok,
            dbKind: dbInfo.kind,
            sytOk: sytInfo.ok,
            sytLoginOk: loginStep.ok,
            sytApiPermOk: apiPermissionStep?.ok ?? null,
            sytHttpStatus: sytInfo.httpStatus,
            sytResCode: sytInfo.resCode,
            sytResMsg: sytInfo.resMsg,
          },
          'Thực hiện kiểm tra chẩn đoán kết nối Cổng Sở Y tế & Database',
        );

        const responsePayload: SystemConnectionCheckResponse = {
          ok: dbInfo.ok && sytInfo.ok,
          checkedAt,
          database: dbInfo,
          sytGateway: sytInfo,
        };

        res.status(200).json(responsePayload);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/system/cslt-config',
    requirePermission('system.config_cslt'),
    (_req: Request, res: Response) => {
      res.status(200).json({
        config: buildCsltConfigSummary(),
      });
    },
  );

  router.put(
    '/system/cslt-config',
    requirePermission('system.config_cslt'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!hisClient || !csltClient || !csltSessionStore || !getCsltEnv || !setCsltEnv) {
          throw new AppError(
            'CSLT_CONFIG_UNAVAILABLE',
            'Cấu hình Phân hệ Lưu trú (CSLT) chưa được khởi tạo trên máy chủ.',
            503,
          );
        }

        const parsed = updateCsltConfigBodySchema.safeParse(req.body);
        if (!parsed.success) {
          throw new AppError(
            'INVALID_CSLT_CONFIG_PAYLOAD',
            parsed.error.issues[0]?.message ??
              'Dữ liệu cập nhật cấu hình HIS/CSLT không hợp lệ.',
            400,
          );
        }

        const session = getAuthSession(req);
        const data = parsed.data;

        if (data.action === 'reload_env') {
          const envFile = resolveExistingEnvFile(deps.envFilePath);
          if (!envFile) {
            throw new AppError(
              'ENV_FILE_NOT_FOUND',
              'Không tìm thấy file .env trên máy chủ để đọc lại.',
              404,
            );
          }

          const rawEnv = fs.readFileSync(envFile, 'utf8');
          const parsedEnv = dotenv.parse(rawEnv);

          const rawCsltEnv = (parsedEnv.CSLT_ENV ?? '').trim();
          const nextCsltEnv: CsltEnv =
            rawCsltEnv === 'production' ? 'production' : 'demo';

          const rawCsltBaseUrl = (parsedEnv.CSLT_BASE_URL ?? '')
            .trim()
            .replace(/\/+$/, '');
          const nextCsltBaseUrl =
            rawCsltBaseUrl || CSLT_DEFAULT_BASE_URLS[nextCsltEnv];

          const urlErr = validateCsltBaseUrl(nextCsltBaseUrl, nextCsltEnv, appEnv);
          if (urlErr) {
            throw new AppError('INVALID_CSLT_BASE_URL', urlErr, 400);
          }

          const rawHisUrl = (
            parsedEnv.HIS_API_SERVER_URL ??
            parsedEnv.API_SERVER_URL ??
            ''
          )
            .trim()
            .replace(/\/+$/, '');
          if (rawHisUrl.length > 0) {
            let parsedHis: URL;
            try {
              parsedHis = new URL(rawHisUrl);
            } catch {
              throw new AppError(
                'INVALID_HIS_URL',
                'HIS_API_SERVER_URL trong .env không phải URL hợp lệ.',
                400,
              );
            }
            if (parsedHis.protocol !== 'http:' && parsedHis.protocol !== 'https:') {
              throw new AppError(
                'INVALID_HIS_URL',
                'HIS_API_SERVER_URL chỉ hỗ trợ http:// hoặc https://.',
                400,
              );
            }
          }

          const nextHisApiKey = (
            parsedEnv.HIS_API_KEY ??
            parsedEnv.CSHARP_API_KEY ??
            ''
          ).trim();
          const nextBasicAuthToken = (parsedEnv.CSLT_BASIC_AUTH_TOKEN ?? '').trim();
          const nextBasicAuthRefresh = (
            parsedEnv.CSLT_BASIC_AUTH_REFRESH ?? ''
          ).trim();

          // Thu hồi toàn bộ phiên CSLT theo cấu hình cũ trước khi cập nhật sang cấu hình mới
          const sessionsRevokedCount =
            await csltSessionStore.clearAllWithRevoke('config_reloaded');
          csltClient.clearCatalogCache();

          setCsltEnv(nextCsltEnv);
          csltClient.updateConfig({
            env: nextCsltEnv,
            baseUrl: nextCsltBaseUrl,
            basicAuthToken: nextBasicAuthToken,
            basicAuthRefresh: nextBasicAuthRefresh,
          });
          csltClient.clearCatalogCache();

          hisClient.updateConfig({
            apiServerUrl: rawHisUrl,
            apiKey: nextHisApiKey,
          });

          const summary = buildCsltConfigSummary();
          log.info(
            {
              event: 'cslt_config_reloaded_from_env',
              actorUsername: session?.username ?? 'unknown',
              csltEnv: summary.csltEnv,
              csltBaseUrlHost: summary.csltBaseUrlHost,
              hisConfigured: summary.hisConfigured,
              csltConfigured: summary.csltConfigured,
              sessionsRevokedCount,
            },
            'Đã đọc lại cấu hình HIS/CSLT từ file .env trên máy chủ',
          );

          res.status(200).json({
            ok: true,
            reloadedFromEnv: true,
            envPersisted: false,
            sessionsRevokedCount,
            catalogCacheCleared: true,
            config: summary,
            message: `Đã đọc lại cấu hình HIS/CSLT từ .env (CSLT_ENV=${summary.csltEnv}, host=${summary.csltBaseUrlHost}), thu hồi ${sessionsRevokedCount} phiên CSLT và xóa cache danh mục.`,
          });
          return;
        }

        // action === 'update'
        const prevCsltEnv = getCsltEnv();
        const prevCsltCfg = csltClient.getConfigSummary();
        const prevCsltBaseUrl = prevCsltCfg.baseUrl;

        const nextCsltEnv: CsltEnv = data.csltEnv ?? prevCsltEnv;
        let nextCsltBaseUrl: string;
        if (data.csltBaseUrl !== undefined) {
          const cleaned = data.csltBaseUrl.trim().replace(/\/+$/, '');
          if (
            !cleaned ||
            (nextCsltEnv !== prevCsltEnv &&
              cleaned === CSLT_DEFAULT_BASE_URLS[prevCsltEnv])
          ) {
            nextCsltBaseUrl = CSLT_DEFAULT_BASE_URLS[nextCsltEnv];
          } else {
            nextCsltBaseUrl = cleaned;
          }
        } else if (
          nextCsltEnv !== prevCsltEnv &&
          prevCsltBaseUrl === CSLT_DEFAULT_BASE_URLS[prevCsltEnv]
        ) {
          nextCsltBaseUrl = CSLT_DEFAULT_BASE_URLS[nextCsltEnv];
        } else {
          nextCsltBaseUrl = prevCsltBaseUrl || CSLT_DEFAULT_BASE_URLS[nextCsltEnv];
        }

        const csltUrlError = validateCsltBaseUrl(
          nextCsltBaseUrl,
          nextCsltEnv,
          appEnv,
        );
        if (csltUrlError) {
          throw new AppError('INVALID_CSLT_BASE_URL', csltUrlError, 400);
        }

        if (data.hisApiServerUrl !== undefined && data.hisApiServerUrl.length > 0) {
          let parsedHis: URL;
          try {
            parsedHis = new URL(data.hisApiServerUrl);
          } catch {
            throw new AppError(
              'INVALID_HIS_URL',
              'HIS_API_SERVER_URL phải là URL hợp lệ bắt đầu bằng http:// hoặc https://.',
              400,
            );
          }
          if (parsedHis.protocol !== 'http:' && parsedHis.protocol !== 'https:') {
            throw new AppError(
              'INVALID_HIS_URL',
              'HIS_API_SERVER_URL chỉ hỗ trợ http:// hoặc https://.',
              400,
            );
          }
        }

        const hasNewBasicAuthToken =
          typeof data.basicAuthToken === 'string' &&
          data.basicAuthToken.trim().length > 0;
        const hasNewBasicAuthRefresh =
          typeof data.basicAuthRefresh === 'string' &&
          data.basicAuthRefresh.trim().length > 0;
        const hasNewHisApiKey =
          typeof data.hisApiKey === 'string' && data.hisApiKey.trim().length > 0;

        const csltIdentityChanged =
          nextCsltEnv !== prevCsltEnv ||
          nextCsltBaseUrl !== prevCsltBaseUrl ||
          hasNewBasicAuthToken ||
          hasNewBasicAuthRefresh;

        let sessionsRevokedCount = 0;
        let catalogCacheCleared = false;

        // Khi đổi csltEnv / csltBaseUrl / BasicAuth -> thu hồi & xóa sạch phiên CSLT theo cấu hình CŨ + xóa cache danh mục
        if (csltIdentityChanged) {
          sessionsRevokedCount =
            await csltSessionStore.clearAllWithRevoke('config_changed');
          csltClient.clearCatalogCache();
          catalogCacheCleared = true;
        }

        setCsltEnv(nextCsltEnv);
        csltClient.updateConfig({
          env: nextCsltEnv,
          baseUrl: nextCsltBaseUrl,
          ...(hasNewBasicAuthToken
            ? { basicAuthToken: data.basicAuthToken!.trim() }
            : {}),
          ...(hasNewBasicAuthRefresh
            ? { basicAuthRefresh: data.basicAuthRefresh!.trim() }
            : {}),
          ...(data.csltTimeoutMs !== undefined
            ? { timeoutMs: data.csltTimeoutMs }
            : {}),
          ...(data.csltBatchSize !== undefined
            ? { batchSize: data.csltBatchSize }
            : {}),
        });
        if (csltIdentityChanged) {
          csltClient.clearCatalogCache();
        }

        hisClient.updateConfig({
          ...(data.hisApiServerUrl !== undefined
            ? { apiServerUrl: data.hisApiServerUrl.trim().replace(/\/+$/, '') }
            : {}),
          ...(data.hisTimeoutMs !== undefined
            ? { timeoutMs: data.hisTimeoutMs }
            : {}),
          ...(data.clearHisApiKey
            ? { apiKey: '' }
            : hasNewHisApiKey
              ? { apiKey: data.hisApiKey!.trim() }
              : {}),
        });

        const summary = buildCsltConfigSummary();
        let envPersisted = false;

        if (data.persistToEnv) {
          const envFile = resolveExistingEnvFile(deps.envFilePath);
          if (envFile) {
            try {
              const currentEnvContent = fs.readFileSync(envFile, 'utf8');
              const envUpdates: Record<string, string> = {
                HIS_API_SERVER_URL: summary.hisApiServerUrl,
                CSLT_ENV: summary.csltEnv,
                CSLT_BASE_URL: summary.csltBaseUrl,
              };
              if (data.clearHisApiKey) {
                envUpdates.HIS_API_KEY = '';
              } else if (hasNewHisApiKey) {
                envUpdates.HIS_API_KEY = data.hisApiKey!.trim();
              }
              if (hasNewBasicAuthToken) {
                envUpdates.CSLT_BASIC_AUTH_TOKEN = data.basicAuthToken!.trim();
              }
              if (hasNewBasicAuthRefresh) {
                envUpdates.CSLT_BASIC_AUTH_REFRESH = data.basicAuthRefresh!.trim();
              }
              if (data.hisTimeoutMs !== undefined) {
                envUpdates.HIS_TIMEOUT_MS = String(data.hisTimeoutMs);
              }
              if (data.csltTimeoutMs !== undefined) {
                envUpdates.CSLT_TIMEOUT_MS = String(data.csltTimeoutMs);
              }
              if (data.csltBatchSize !== undefined) {
                envUpdates.CSLT_BATCH_SIZE = String(data.csltBatchSize);
              }
              const patchedContent = patchDotenvContent(
                currentEnvContent,
                envUpdates,
              );
              fs.writeFileSync(envFile, patchedContent, 'utf8');
              envPersisted = true;
            } catch {
              envPersisted = false;
            }
          }
        }

        log.info(
          {
            event: 'cslt_config_updated_runtime',
            actorUsername: session?.username ?? 'unknown',
            csltEnv: summary.csltEnv,
            csltBaseUrlHost: summary.csltBaseUrlHost,
            hisConfigured: summary.hisConfigured,
            csltConfigured: summary.csltConfigured,
            csltIdentityChanged,
            sessionsRevokedCount,
            catalogCacheCleared,
            envPersisted,
          },
          'Đã cập nhật nóng cấu hình HIS & Cổng CSLT trên máy chủ',
        );

        res.status(200).json({
          ok: true,
          reloadedFromEnv: false,
          envPersisted,
          sessionsRevokedCount,
          catalogCacheCleared,
          config: summary,
          message: `Đã cập nhật nóng cấu hình HIS/CSLT (CSLT_ENV=${summary.csltEnv}, host=${summary.csltBaseUrlHost})${
            csltIdentityChanged
              ? `, đã thu hồi ${sessionsRevokedCount} phiên CSLT & xóa cache danh mục`
              : ''
          }${envPersisted ? ' và lưu an toàn vào file .env' : ''}.`,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
