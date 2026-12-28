import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import { AppError } from '../middleware/errorHandler.js';
import {
  getAuthSession,
  type RequireAnyPermissionFn,
  type RequirePermissionFn,
} from '../middleware/requireAuth.js';
import type { RbacService } from '../services/rbacService.js';

function parsePositiveRoleId(raw: unknown): number {
  if (typeof raw !== 'string' || !/^\d+$/.test(raw.trim())) {
    throw new AppError(
      'INVALID_ROLE_ID',
      'ID nhóm quyền phải là số nguyên dương.',
      400,
    );
  }
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new AppError(
      'INVALID_ROLE_ID',
      'ID nhóm quyền phải là số nguyên dương.',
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

function ensureObjectBody(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new AppError(
      'INVALID_ROLE_PAYLOAD',
      'Dữ liệu nhóm quyền gửi lên phải là đối tượng JSON.',
      400,
    );
  }
  return body as Record<string, unknown>;
}

export interface RolesRouterDeps {
  rbacService: RbacService;
  requirePermission: RequirePermissionFn;
  requireAnyPermission: RequireAnyPermissionFn;
}

/**
 * Router Quản trị nhóm quyền RBAC (`dbo.gksk_roles`, `dbo.gksk_role_permissions` — ARCHITECTURE.md §4 & §4.2):
 * - `GET /api/roles`: Xem danh sách nhóm quyền kèm số thành viên & danh sách quyền (`roles.manage` hoặc `users.manage`).
 * - `POST /api/roles`: Tạo nhóm quyền tùy chỉnh mới (`roles.manage`).
 * - `PUT /api/roles/:id`: Cập nhật nhóm quyền tùy chỉnh (`roles.manage`, khóa cứng `super_admin`).
 * - `DELETE /api/roles/:id`: Xóa nhóm quyền tùy chỉnh (`roles.manage`, khóa cứng `super_admin`, chặn `409 ROLE_IN_USE` nếu còn thành viên).
 *
 * BẮT BUỘC gắn middleware quyền trực tiếp trên từng route handler (không dùng `router.use` trên router không có prefix).
 */
export function createRolesRouter(deps: RolesRouterDeps): Router {
  const router = Router();
  const { rbacService, requirePermission, requireAnyPermission } = deps;

  router.get(
    '/roles',
    requireAnyPermission(['roles.manage', 'users.manage']),
    async (_req: Request, res: Response, next: NextFunction) => {
      try {
        const items = await rbacService.listRoles();
        res.status(200).json({ items });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/roles',
    requirePermission('roles.manage'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const actorUsername = requireActorUsername(req);
        const body = ensureObjectBody(req.body);
        const role = await rbacService.createRole(actorUsername, {
          code: body.code,
          name: body.name,
          description: body.description,
          permissions: body.permissions,
        });
        res.status(201).json({ role });
      } catch (err) {
        next(err);
      }
    },
  );

  router.put(
    '/roles/:id',
    requirePermission('roles.manage'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const actorUsername = requireActorUsername(req);
        const roleId = parsePositiveRoleId(req.params.id);
        const body = ensureObjectBody(req.body);
        const role = await rbacService.updateRole(actorUsername, roleId, {
          ...(Object.prototype.hasOwnProperty.call(body, 'code')
            ? { code: body.code }
            : {}),
          ...(Object.prototype.hasOwnProperty.call(body, 'name')
            ? { name: body.name }
            : {}),
          ...(Object.prototype.hasOwnProperty.call(body, 'description')
            ? { description: body.description }
            : {}),
          ...(Object.prototype.hasOwnProperty.call(body, 'permissions')
            ? { permissions: body.permissions }
            : {}),
        });
        res.status(200).json({ role });
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/roles/:id',
    requirePermission('roles.manage'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const actorUsername = requireActorUsername(req);
        const roleId = parsePositiveRoleId(req.params.id);
        await rbacService.deleteRole(actorUsername, roleId);
        res.status(200).json({ ok: true, id: roleId });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
