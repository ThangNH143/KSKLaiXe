import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import {
  Router,
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
} from 'express';
import type { Logger } from 'pino';
import { z } from 'zod';
import type { AppEnv, PublicConfig } from '../config.js';
import {
  buildCsltOwnerKey,
  type CsltSessionStore,
} from '../cslt/csltSessionStore.js';
import type { UsersRepository } from '../db/types.js';
import { logger as defaultLogger } from '../logger.js';
import { sendErrorResponse } from '../middleware/errorHandler.js';
import {
  extractClientIp,
  type LoginRateLimiter,
} from '../middleware/rateLimit.js';
import {
  revokeDisabledAccountSession,
  SESSION_COOKIE_NAME,
  type SessionStore,
} from '../middleware/requireAuth.js';
import type { RbacService } from '../services/rbacService.js';

const loginBodySchema = z.object({
  username: z
    .string({ error: 'Vui lòng nhập tên đăng nhập.' })
    .trim()
    .min(1, 'Tên đăng nhập không được để trống.'),
  password: z
    .string({ error: 'Vui lòng nhập mật khẩu.' })
    .min(1, 'Mật khẩu không được để trống.'),
});

const changePasswordBodySchema = z.object({
  currentPassword: z
    .string({ error: 'Vui lòng nhập mật khẩu hiện tại.' })
    .min(1, 'Mật khẩu hiện tại không được để trống.'),
  newPassword: z
    .string({ error: 'Vui lòng nhập mật khẩu mới.' })
    .min(6, 'Mật khẩu mới phải có ít nhất 6 ký tự.')
    .max(128, 'Mật khẩu mới không được vượt quá 128 ký tự.'),
});

function timingSafeEqualCaseInsensitive(a: string, b: string): boolean {
  const hashA = crypto
    .createHash('sha256')
    .update(a.trim().toLowerCase(), 'utf8')
    .digest();
  const hashB = crypto
    .createHash('sha256')
    .update(b.trim().toLowerCase(), 'utf8')
    .digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

async function safeBcryptCompare(password: string, hash: string): Promise<boolean> {
  try {
    return await bcrypt.compare(password, hash);
  } catch {
    return false;
  }
}

export interface AuthRouterDeps {
  appEnv: AppEnv;
  loginUser: string;
  loginPasswordHash: string;
  usersRepo?: UsersRepository;
  rbacService: RbacService;
  sessionStore: SessionStore;
  csltSessionStore?: CsltSessionStore;
  rateLimiter: LoginRateLimiter;
  csrfMiddleware: RequestHandler;
  bcryptRounds?: number;
  logger?: Logger;
}

/**
 * Router xác thực ứng dụng nội bộ (ARCHITECTURE.md §4, §4.2 & §7):
 * - `POST /api/auth/login`: kiểm CSRF + rate-limit + xác thực `dbo.gksk_users` / dự phòng `.env`,
 *   xóa/bypass cache RBAC của user vừa login và trả `{ authenticated, user, isSystemAdmin, isSuperAdmin, roles, permissions, expiresAt }`.
 * - `POST /api/auth/logout`: đọc session TRƯỚC `revokeSignedToken` để thu hồi phiên CSLT API 3 + xóa cookie.
 * - `GET /api/auth/me`: kiểm tra phiên & Realtime `isActive` (`401 ACCOUNT_DISABLED` nếu vừa bị khóa).
 * - `POST /api/auth/change-password`: kiểm tra phiên & Realtime `isActive` (`401 ACCOUNT_DISABLED` nếu vừa bị khóa), mở cho 100% user đang hoạt động.
 */
export function createAuthRouter(deps: AuthRouterDeps): Router {
  const router = Router();
  const {
    appEnv,
    loginUser,
    loginPasswordHash,
    usersRepo,
    rbacService,
    sessionStore,
    csltSessionStore,
    rateLimiter,
    csrfMiddleware,
  } = deps;
  const bcryptRounds = deps.bcryptRounds ?? 10;
  const log = deps.logger ?? defaultLogger;

  router.post(
    '/auth/login',
    csrfMiddleware,
    rateLimiter.middleware,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = loginBodySchema.safeParse(req.body);
        if (!parsed.success) {
          sendErrorResponse(
            res,
            400,
            'INVALID_LOGIN_PAYLOAD',
            parsed.error.issues[0]?.message ??
              'Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.',
          );
          return;
        }

        const ip = extractClientIp(req);
        const { username, password } = parsed.data;

        let authenticatedUsername: string | null = null;
        let accountDisabled = false;

        // 1. Ưu tiên kiểm tra tài khoản trong bảng dbo.gksk_users
        const dbUser = usersRepo
          ? await usersRepo.findByUsername(username)
          : null;

        if (dbUser) {
          if (!dbUser.isActive) {
            accountDisabled = true;
            // Vẫn chạy bcrypt.compare giả để giữ thời gian phản hồi đồng nhất
            await safeBcryptCompare(password, loginPasswordHash);
          } else {
            const dbPassMatches = await safeBcryptCompare(
              password,
              dbUser.passwordHash,
            );
            if (dbPassMatches) {
              authenticatedUsername = dbUser.username;
            }
          }
        }

        // 2. Nếu chưa khớp trong DB (hoặc user chưa có trong DB) và tài khoản không bị khóa,
        // kiểm tra tài khoản dự phòng cấu hình trong .env (APP_LOGIN_USER / APP_LOGIN_PASSWORD_HASH)
        if (!authenticatedUsername && !accountDisabled) {
          const envUserMatches = timingSafeEqualCaseInsensitive(
            username,
            loginUser,
          );
          const envPassMatches = await safeBcryptCompare(
            password,
            loginPasswordHash,
          );
          if (envUserMatches && envPassMatches) {
            authenticatedUsername = dbUser ? dbUser.username : loginUser;
          }
        }

        if (!authenticatedUsername) {
          const failStatus = rateLimiter.recordFailure(ip);
          log.warn(
            {
              event: 'auth_login_failed',
              ip,
              failedCount: failStatus.failedCount,
              blocked: failStatus.blocked,
              ...(accountDisabled ? { reason: 'account_disabled' } : {}),
            },
            'Đăng nhập ứng dụng thất bại',
          );
          sendErrorResponse(
            res,
            401,
            accountDisabled ? 'ACCOUNT_DISABLED' : 'INVALID_CREDENTIALS',
            accountDisabled
              ? 'Tài khoản này đã bị khóa. Vui lòng liên hệ quản trị viên.'
              : 'Tên đăng nhập hoặc mật khẩu không đúng.',
          );
          return;
        }

        // Đăng nhập thành công: xóa bộ đếm sai của IP, thu hồi phiên cũ (nếu có) và cấp phiên mới
        rateLimiter.reset(ip);
        const existingToken = sessionStore.extractSignedTokenFromRequest(req);
        if (existingToken) {
          sessionStore.revokeSignedToken(existingToken);
        }

        const { session, signedToken } = sessionStore.createSession(
          authenticatedUsername,
        );
        res.cookie(
          SESSION_COOKIE_NAME,
          signedToken,
          sessionStore.buildCookieOptions(req, appEnv),
        );

        // Xóa/bypass cache RBAC của user khi đăng nhập để CLI --super-admin hoặc thay đổi DB ăn ngay tức thì
        rbacService.invalidateUser(session.username);
        const authCtx = await rbacService.getUserAuthContext(session.username, {
          bypassCache: true,
        });

        log.info(
          {
            event: 'auth_login_success',
            ip,
            username: session.username,
          },
          'Đăng nhập ứng dụng thành công',
        );

        res.status(200).json({
          authenticated: true,
          user: {
            username: session.username,
          },
          isSystemAdmin: authCtx.isSystemAdmin,
          isSuperAdmin: authCtx.isSuperAdmin,
          roles: authCtx.roles,
          permissions: authCtx.permissions,
          expiresAt: new Date(session.expiresAt).toISOString(),
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/auth/logout',
    csrfMiddleware,
    async (req: Request, res: Response) => {
      // BẮT BUỘC đọc session TRƯỚC khi revokeSignedToken để còn lấy được username thu hồi phiên CSLT
      const existingSession = sessionStore.getSessionFromRequest(req);
      const existingToken = sessionStore.extractSignedTokenFromRequest(req);
      if (existingToken) {
        sessionStore.revokeSignedToken(existingToken);
      }

      if (existingSession && csltSessionStore) {
        try {
          await csltSessionStore.revokeByOwner(
            buildCsltOwnerKey(existingSession.username),
            'app_logout',
          );
        } catch {
          // Best-effort: lỗi thu hồi phiên CSLT không làm gián đoạn đăng xuất ứng dụng
        }
      }

      res.clearCookie(
        SESSION_COOKIE_NAME,
        sessionStore.buildClearCookieOptions(req, appEnv),
      );

      log.info(
        {
          event: 'auth_logout',
          ip: extractClientIp(req),
        },
        'Đăng xuất ứng dụng',
      );

      res.status(200).json({ ok: true });
    },
  );

  router.get(
    '/auth/me',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const session = sessionStore.getSessionFromRequest(req);
        if (!session) {
          sendErrorResponse(
            res,
            401,
            'UNAUTHORIZED',
            'Chưa đăng nhập hoặc phiên đã hết hạn.',
          );
          return;
        }

        const authCtx = await rbacService.getUserAuthContext(session.username);
        if (!authCtx.isActive) {
          await revokeDisabledAccountSession(req, res, {
            username: session.username,
            sessionStore,
            appEnv,
            ...(csltSessionStore ? { csltSessionStore } : {}),
          });
          return;
        }

        res.status(200).json({
          authenticated: true,
          user: {
            username: session.username,
          },
          isSystemAdmin: authCtx.isSystemAdmin,
          isSuperAdmin: authCtx.isSuperAdmin,
          roles: authCtx.roles,
          permissions: authCtx.permissions,
          expiresAt: new Date(session.expiresAt).toISOString(),
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/auth/change-password',
    csrfMiddleware,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const session = sessionStore.getSessionFromRequest(req);
        if (!session) {
          sendErrorResponse(
            res,
            401,
            'UNAUTHORIZED',
            'Chưa đăng nhập hoặc phiên đã hết hạn.',
          );
          return;
        }

        // BẮT BUỘC kiểm tra Realtime isActive trước khi cho phép đổi mật khẩu
        const authCtx = await rbacService.getUserAuthContext(session.username);
        const dbUser = usersRepo
          ? await usersRepo.findByUsername(session.username)
          : null;

        if (!authCtx.isActive || (dbUser && !dbUser.isActive)) {
          await revokeDisabledAccountSession(req, res, {
            username: session.username,
            sessionStore,
            appEnv,
            ...(csltSessionStore ? { csltSessionStore } : {}),
          });
          return;
        }

        const parsed = changePasswordBodySchema.safeParse(req.body);
        if (!parsed.success) {
          sendErrorResponse(
            res,
            400,
            'INVALID_PASSWORD_PAYLOAD',
            parsed.error.issues[0]?.message ??
              'Vui lòng nhập mật khẩu hiện tại và mật khẩu mới (tối thiểu 6 ký tự).',
          );
          return;
        }

        const { currentPassword, newPassword } = parsed.data;

        let currentValid = false;
        if (dbUser) {
          currentValid = await safeBcryptCompare(
            currentPassword,
            dbUser.passwordHash,
          );
        } else if (
          timingSafeEqualCaseInsensitive(session.username, loginUser)
        ) {
          currentValid = await safeBcryptCompare(
            currentPassword,
            loginPasswordHash,
          );
        }

        if (!currentValid) {
          sendErrorResponse(
            res,
            400,
            'INVALID_CURRENT_PASSWORD',
            'Mật khẩu hiện tại không đúng.',
          );
          return;
        }

        if (!usersRepo) {
          sendErrorResponse(
            res,
            500,
            'USERS_REPO_UNAVAILABLE',
            'Kho tài khoản người dùng chưa sẵn sàng.',
          );
          return;
        }

        const newHash = await bcrypt.hash(newPassword, bcryptRounds);
        if (dbUser) {
          await usersRepo.updatePassword(dbUser.id, newHash);
        } else {
          await usersRepo.upsertByUsername({
            username: session.username,
            passwordHash: newHash,
            fullName: 'Quản trị viên',
            isActive: true,
          });
        }

        rbacService.invalidateUser(session.username);

        log.info(
          {
            event: 'auth_password_changed',
            username: session.username,
            ip: extractClientIp(req),
          },
          'Người dùng đã đổi mật khẩu thành công',
        );

        res.status(200).json({
          ok: true,
          message: 'Đã cập nhật mật khẩu mới thành công.',
        });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}

/**
 * Router trả cấu hình công khai an toàn (`GET /api/config`):
 * Chỉ trả đúng 4 trường `{ appEnv, facilityId, facilityName, baseUrlHost }`,
 * tuyệt đối không bao giờ chứa mật khẩu, token, đường dẫn khóa hay thông tin DB.
 */
export function createConfigRouter(publicConfig: PublicConfig): Router {
  const router = Router();

  const safePayload: PublicConfig = {
    appEnv: publicConfig.appEnv,
    facilityId: publicConfig.facilityId,
    facilityName: publicConfig.facilityName,
    baseUrlHost: publicConfig.baseUrlHost,
  };

  router.get('/config', (_req: Request, res: Response) => {
    res.status(200).json({
      appEnv: safePayload.appEnv,
      facilityId: safePayload.facilityId,
      facilityName: safePayload.facilityName,
      baseUrlHost: safePayload.baseUrlHost,
    });
  });

  return router;
}
