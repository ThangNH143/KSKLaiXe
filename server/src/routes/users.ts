import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import type { Logger } from 'pino';
import { z } from 'zod';
import { logger as defaultLogger } from '../logger.js';
import { AppError } from '../middleware/errorHandler.js';
import {
  getAuthSession,
  type RequirePermissionFn,
} from '../middleware/requireAuth.js';
import type { RbacService } from '../services/rbacService.js';

const upsertUserBodySchema = z.object({
  username: z
    .string({ error: 'Vui lòng nhập tên đăng nhập.' })
    .trim()
    .min(2, 'Tên đăng nhập phải có ít nhất 2 ký tự.')
    .max(64, 'Tên đăng nhập tối đa 64 ký tự.')
    .regex(
      /^[a-zA-Z0-9._-]+$/,
      'Tên đăng nhập chỉ được chứa chữ cái, chữ số và các ký tự . _ -',
    ),
  password: z
    .string({ error: 'Vui lòng nhập mật khẩu.' })
    .min(6, 'Mật khẩu phải có ít nhất 6 ký tự.')
    .max(128, 'Mật khẩu tối đa 128 ký tự.'),
  fullName: z
    .string()
    .trim()
    .max(128, 'Họ và tên tối đa 128 ký tự.')
    .optional(),
  isActive: z.boolean().optional(),
  roleIds: z
    .array(
      z
        .number({ error: 'ID nhóm quyền trong roleIds phải là số nguyên dương.' })
        .int('ID nhóm quyền trong roleIds phải là số nguyên dương.')
        .positive('ID nhóm quyền trong roleIds phải là số nguyên dương.'),
      { error: 'Trường roleIds phải là mảng ID nhóm quyền.' },
    )
    .optional(),
});

const resetPasswordBodySchema = z.object({
  newPassword: z
    .string({ error: 'Vui lòng nhập mật khẩu mới.' })
    .min(6, 'Mật khẩu mới phải có ít nhất 6 ký tự.')
    .max(128, 'Mật khẩu mới tối đa 128 ký tự.'),
});

const updateStatusBodySchema = z.object({
  isActive: z.boolean({ error: 'Trạng thái isActive phải là kiểu boolean.' }),
});

function parsePositiveId(raw: unknown): number {
  if (typeof raw !== 'string' || !/^\d+$/.test(raw.trim())) {
    throw new AppError(
      'INVALID_USER_ID',
      'ID người dùng phải là số nguyên dương.',
      400,
    );
  }
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new AppError(
      'INVALID_USER_ID',
      'ID người dùng phải là số nguyên dương.',
      400,
    );
  }
  return parsed;
}

function requireActorUsername(req: Request): string {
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

export interface UsersRouterDeps {
  rbacService: RbacService;
  requirePermission: RequirePermissionFn;
  logger?: Logger;
}

/**
 * Router Quản trị tài khoản người dùng nội bộ & Phân quyền từng User (`dbo.gksk_users` + RBAC — ARCHITECTURE.md §4):
 * - `GET /api/users`: Danh sách người dùng kèm `roles[]`, `overrideCount`, `isSuperAdmin` (tuyệt đối không trả `passwordHash`).
 * - `POST /api/users`: Thêm mới hoặc cập nhật tài khoản theo `username` (tạo mới chưa truyền `roleIds` -> `[]`; cập nhật user đã có không truyền `roleIds` -> giữ nguyên nhóm hiện có; thực thi chống leo thang đối xứng & anti-lockout trước khi ghi DB).
 * - `PATCH /api/users/:id/password`: Đặt lại mật khẩu cho nhân viên (chống leo thang đối xứng).
 * - `PATCH /api/users/:id/status`: Khóa/Mở khóa tài khoản (`CANNOT_DISABLE_SELF`, `LAST_SUPER_ADMIN_PROTECTED`, chống leo thang đối xứng, xóa cache Realtime).
 * - `GET /api/users/:id/permissions`: Xem chi tiết nhóm quyền, ghi đè & quyền hiệu lực của một tài khoản.
 * - `PUT /api/users/:id/permissions`: Cập nhật `roleIds[]` + `overrides[]` (cấm override trên `super_admin`, kiểm phụ thuộc `*.view`, chống tự khóa & chống leo thang đối xứng).
 *
 * BẮT BUỘC gắn `requirePermission('users.manage')` trực tiếp trên từng route handler (không dùng `router.use`).
 */
export function createUsersRouter(deps: UsersRouterDeps): Router {
  const router = Router();
  const { rbacService, requirePermission } = deps;
  const log = deps.logger ?? defaultLogger;

  router.get(
    '/users',
    requirePermission('users.manage'),
    async (_req: Request, res: Response, next: NextFunction) => {
      try {
        const items = await rbacService.listUsersWithAccess();
        res.status(200).json({ items });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/users',
    requirePermission('users.manage'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const actorUsername = requireActorUsername(req);
        const parsed = upsertUserBodySchema.safeParse(req.body);
        if (!parsed.success) {
          throw new AppError(
            'INVALID_USER_PAYLOAD',
            parsed.error.issues[0]?.message ??
              'Dữ liệu tạo/cập nhật tài khoản không hợp lệ.',
            400,
          );
        }

        const { username, password, fullName, isActive, roleIds } = parsed.data;
        const result = await rbacService.upsertUserWithAccess(actorUsername, {
          username,
          password,
          ...(fullName !== undefined ? { fullName } : {}),
          ...(isActive !== undefined ? { isActive } : {}),
          ...(roleIds !== undefined ? { roleIds } : {}),
        });

        log.info(
          {
            event: result.created ? 'user_created' : 'user_updated',
            targetUsername: result.user.username,
            actorUsername,
          },
          result.created
            ? 'Đã tạo tài khoản người dùng mới'
            : 'Đã cập nhật tài khoản người dùng',
        );

        res.status(result.created ? 201 : 200).json({
          user: result.user,
          created: result.created,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/users/:id/password',
    requirePermission('users.manage'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const actorUsername = requireActorUsername(req);
        const id = parsePositiveId(req.params.id);
        const parsed = resetPasswordBodySchema.safeParse(req.body);
        if (!parsed.success) {
          throw new AppError(
            'INVALID_PASSWORD_PAYLOAD',
            parsed.error.issues[0]?.message ??
              'Mật khẩu mới phải có từ 6 đến 128 ký tự.',
            400,
          );
        }

        const updated = await rbacService.resetUserPassword(
          actorUsername,
          id,
          parsed.data.newPassword,
        );

        log.info(
          {
            event: 'user_password_reset',
            targetUserId: id,
            targetUsername: updated.username,
            actorUsername,
          },
          'Quản trị viên đã đặt lại mật khẩu người dùng',
        );

        res.status(200).json({
          ok: true,
          user: updated,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/users/:id/status',
    requirePermission('users.manage'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const actorUsername = requireActorUsername(req);
        const id = parsePositiveId(req.params.id);
        const parsed = updateStatusBodySchema.safeParse(req.body);
        if (!parsed.success) {
          throw new AppError(
            'INVALID_STATUS_PAYLOAD',
            parsed.error.issues[0]?.message ??
              'Trạng thái isActive không hợp lệ.',
            400,
          );
        }

        const updated = await rbacService.updateUserStatus(
          actorUsername,
          id,
          parsed.data.isActive,
        );

        log.info(
          {
            event: 'user_status_updated',
            targetUserId: id,
            targetUsername: updated.username,
            isActive: updated.isActive,
            actorUsername,
          },
          'Đã cập nhật trạng thái hoạt động của tài khoản người dùng',
        );

        res.status(200).json({
          ok: true,
          user: updated,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/users/:id/permissions',
    requirePermission('users.manage'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const id = parsePositiveId(req.params.id);
        const detail = await rbacService.getUserPermissionsDetail(id);
        res.status(200).json(detail);
      } catch (err) {
        next(err);
      }
    },
  );

  router.put(
    '/users/:id/permissions',
    requirePermission('users.manage'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const actorUsername = requireActorUsername(req);
        const id = parsePositiveId(req.params.id);
        if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
          throw new AppError(
            'INVALID_PERMISSIONS_PAYLOAD',
            'Nội dung phân quyền gửi lên phải là đối tượng JSON { roleIds, overrides }.',
            400,
          );
        }
        const body = req.body as Record<string, unknown>;
        const detail = await rbacService.setUserPermissions(actorUsername, id, {
          roleIds: body.roleIds,
          overrides: body.overrides,
        });
        res.status(200).json(detail);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
