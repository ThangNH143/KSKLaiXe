import bcrypt from 'bcryptjs';
import type { Logger } from 'pino';
import {
  ALL_PERMISSIONS,
  DEFAULT_ROLE_SEEDS,
  hasPermission,
  isPermissionCode,
  isSystemAdminPermissions,
  isValidRoleCode,
  resolveEffectivePermissions,
  SUPER_ADMIN_ROLE_CODE,
  validatePermissionDependencies,
  type PermissionCode,
  type PermissionOverrideEffect,
} from '@gksk/shared';
import type {
  DbRepositories,
  RoleWithPermissions,
  SafeUserRow,
  UserPermissionOverride,
  UserRow,
} from '../db/types.js';
import { logger as defaultLogger } from '../logger.js';
import { AppError } from '../middleware/errorHandler.js';

/** Marker lưu một lần duy nhất trong `dbo.gksk_schema_migrations` cho Pha 2 bootstrap RBAC. */
export const RBAC_BOOTSTRAP_MARKER = 'rbac_bootstrap_v1' as const;

/** TTL mặc định của bộ nhớ đệm quyền Realtime trong RAM (30 giây — ARCHITECTURE.md §7). */
export const DEFAULT_RBAC_CACHE_TTL_MS = 30_000;

/** Cost bcrypt mặc định cho mật khẩu người dùng (ARCHITECTURE.md §5). */
export const DEFAULT_BCRYPT_ROUNDS = 10;

/**
 * Danh sách 3 tài khoản quản trị mặc định CHỈ dùng duy nhất 1 lần trong Pha 2 one-time bootstrap
 * (`rbac_bootstrap_v1`), tuyệt đối không dùng để kiểm tra quyền ở middleware hay UI (AGENTS.md §4).
 */
const ONE_TIME_BOOTSTRAP_SUPER_ADMIN_USERNAMES = [
  'admin',
  'thangnh',
  'kienvd',
] as const;

export interface UserRoleSummary {
  id: number;
  code: string;
  name: string;
}

export interface UserAuthContext {
  username: string;
  userId: number | null;
  isActive: boolean;
  isEnvBreakGlass: boolean;
  isSuperAdmin: boolean;
  isSystemAdmin: boolean;
  roles: UserRoleSummary[];
  overrides: UserPermissionOverride[];
  permissions: PermissionCode[];
}

export interface EnrichedSafeUserRow extends SafeUserRow {
  roles: UserRoleSummary[];
  overrideCount: number;
  isSuperAdmin: boolean;
  isEnvBreakGlass: boolean;
}

export interface UserPermissionsDetail {
  user: SafeUserRow;
  roleIds: number[];
  roles: RoleWithPermissions[];
  overrides: UserPermissionOverride[];
  effectivePermissions: PermissionCode[];
  isSuperAdmin: boolean;
  isEnvBreakGlass: boolean;
}

export interface EnsureBootstrapRbacOptions {
  repos: DbRepositories;
  envLoginUser?: string;
  logger?: Logger;
}

export interface BootstrapRbacResult {
  superAdminRole: RoleWithPermissions;
  oneTimeBootstrapExecuted: boolean;
  assignedSuperAdminUsernames: string[];
}

export interface CreateRolePayload {
  code: unknown;
  name: unknown;
  description?: unknown;
  permissions: unknown;
}

export interface UpdateRolePayload {
  code?: unknown;
  name?: unknown;
  description?: unknown;
  permissions?: unknown;
}

export interface UpsertUserWithAccessInput {
  username: string;
  password: string;
  fullName?: string;
  isActive?: boolean;
  roleIds?: readonly number[];
}

export interface SetUserPermissionsPayload {
  roleIds: unknown;
  overrides?: unknown;
}

export interface RbacServiceOptions {
  repos: DbRepositories;
  envLoginUser?: string;
  cacheTtlMs?: number;
  bcryptRounds?: number;
  now?: () => number;
  logger?: Logger;
}

export interface RbacService {
  readonly cacheTtlMs: number;
  ensureReady(): Promise<void>;
  isEnvBreakGlassUsername(username: string | null | undefined): boolean;
  getUserAuthContext(
    username: string,
    options?: { bypassCache?: boolean },
  ): Promise<UserAuthContext>;
  invalidateUser(username: string): void;
  invalidateAll(): void;
  invalidateCache(): void;
  countActiveSuperAdmins(): Promise<number>;
  listRoles(): Promise<RoleWithPermissions[]>;
  createRole(
    actorUsername: string,
    payload: CreateRolePayload,
  ): Promise<RoleWithPermissions>;
  updateRole(
    actorUsername: string,
    roleId: number,
    payload: UpdateRolePayload,
  ): Promise<RoleWithPermissions>;
  deleteRole(actorUsername: string, roleId: number): Promise<void>;
  listUsersWithAccess(): Promise<EnrichedSafeUserRow[]>;
  upsertUserWithAccess(
    actorUsername: string,
    input: UpsertUserWithAccessInput,
  ): Promise<{ user: EnrichedSafeUserRow; created: boolean }>;
  resetUserPassword(
    actorUsername: string,
    targetUserId: number,
    newPassword: string,
  ): Promise<SafeUserRow>;
  updateUserStatus(
    actorUsername: string,
    targetUserId: number,
    isActive: boolean,
  ): Promise<SafeUserRow>;
  getUserPermissionsDetail(targetUserId: number): Promise<UserPermissionsDetail>;
  setUserPermissions(
    actorUsername: string,
    targetUserId: number,
    payload: SetUserPermissionsPayload,
  ): Promise<UserPermissionsDetail>;
}

function toSafeUserRow(row: UserRow | SafeUserRow): SafeUserRow {
  return {
    id: row.id,
    username: row.username,
    fullName: row.fullName,
    isActive: row.isActive,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function cloneUserAuthContext(ctx: UserAuthContext): UserAuthContext {
  return {
    username: ctx.username,
    userId: ctx.userId,
    isActive: ctx.isActive,
    isEnvBreakGlass: ctx.isEnvBreakGlass,
    isSuperAdmin: ctx.isSuperAdmin,
    isSystemAdmin: ctx.isSystemAdmin,
    roles: ctx.roles.map((r) => ({ ...r })),
    overrides: ctx.overrides.map((o) => ({ ...o })),
    permissions: [...ctx.permissions],
  };
}

function isSubsetOf(
  subset: Iterable<PermissionCode>,
  superset: ReadonlySet<PermissionCode>,
): boolean {
  for (const code of subset) {
    if (!superset.has(code)) {
      return false;
    }
  }
  return true;
}

function diffPermissions(
  beforePerms: readonly PermissionCode[],
  afterPerms: readonly PermissionCode[],
): {
  addedPermissions: PermissionCode[];
  removedPermissions: PermissionCode[];
} {
  const beforeSet = new Set<PermissionCode>(beforePerms);
  const afterSet = new Set<PermissionCode>(afterPerms);
  return {
    addedPermissions: ALL_PERMISSIONS.filter(
      (p) => afterSet.has(p) && !beforeSet.has(p),
    ),
    removedPermissions: ALL_PERMISSIONS.filter(
      (p) => beforeSet.has(p) && !afterSet.has(p),
    ),
  };
}

function validateAndNormalizePermissionList(raw: unknown): PermissionCode[] {
  if (!Array.isArray(raw)) {
    throw new AppError(
      'INVALID_ROLE_PAYLOAD',
      'Danh sách quyền (permissions) phải là mảng mã quyền.',
      400,
    );
  }

  const permSet = new Set<PermissionCode>();
  for (const item of raw) {
    if (!isPermissionCode(item)) {
      throw new AppError(
        'UNKNOWN_PERMISSION_CODE',
        `Mã quyền "${String(item)}" không hợp lệ (không nằm trong danh mục 17 mã quyền chuẩn).`,
        400,
      );
    }
    permSet.add(item);
  }

  return ALL_PERMISSIONS.filter((code) => permSet.has(code));
}

function validateAndNormalizeOverrides(
  raw: unknown,
): UserPermissionOverride[] {
  if (raw === undefined) {
    return [];
  }
  if (!Array.isArray(raw)) {
    throw new AppError(
      'INVALID_PERMISSIONS_PAYLOAD',
      'Danh sách ghi đè quyền (overrides) phải là một mảng.',
      400,
    );
  }

  const overrideMap = new Map<PermissionCode, PermissionOverrideEffect>();
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') {
      throw new AppError(
        'INVALID_PERMISSIONS_PAYLOAD',
        'Mỗi mục ghi đè quyền phải là đối tượng { permissionCode, effect }.',
        400,
      );
    }
    const candidate = entry as {
      permissionCode?: unknown;
      effect?: unknown;
    };
    if (!isPermissionCode(candidate.permissionCode)) {
      throw new AppError(
        'UNKNOWN_PERMISSION_CODE',
        `Mã quyền ghi đè "${String(candidate.permissionCode)}" không nằm trong danh mục 17 mã quyền chuẩn.`,
        400,
      );
    }
    if (candidate.effect !== 'allow' && candidate.effect !== 'deny') {
      throw new AppError(
        'INVALID_PERMISSIONS_PAYLOAD',
        'Trường effect của ghi đè quyền chỉ chấp nhận "allow" hoặc "deny".',
        400,
      );
    }
    overrideMap.set(candidate.permissionCode, candidate.effect);
  }

  const normalized: UserPermissionOverride[] = [];
  for (const code of ALL_PERMISSIONS) {
    const effect = overrideMap.get(code);
    if (effect) {
      normalized.push({ permissionCode: code, effect });
    }
  }
  return normalized;
}

function validateCustomRoleCode(rawCode: unknown): string {
  if (typeof rawCode !== 'string') {
    throw new AppError(
      'INVALID_ROLE_CODE',
      'Mã nhóm quyền (code) phải là chuỗi từ 2 đến 64 ký tự [a-z0-9_].',
      400,
    );
  }
  const trimmed = rawCode.trim();
  if (!isValidRoleCode(trimmed)) {
    throw new AppError(
      'INVALID_ROLE_CODE',
      'Mã nhóm quyền (code) chỉ được chứa chữ thường, chữ số và dấu gạch dưới [a-z0-9_], độ dài 2–64 ký tự.',
      400,
    );
  }
  if (trimmed.toLowerCase() === SUPER_ADMIN_ROLE_CODE) {
    throw new AppError(
      'INVALID_ROLE_CODE',
      'Mã nhóm quyền "super_admin" được dành riêng cho nhóm Quản trị hệ thống khóa cứng.',
      400,
    );
  }
  return trimmed;
}

function validateRoleName(rawName: unknown): string {
  if (typeof rawName !== 'string') {
    throw new AppError(
      'INVALID_ROLE_PAYLOAD',
      'Vui lòng nhập tên hiển thị cho nhóm quyền.',
      400,
    );
  }
  const trimmed = rawName.trim();
  if (trimmed.length < 1 || trimmed.length > 128) {
    throw new AppError(
      'INVALID_ROLE_PAYLOAD',
      'Tên hiển thị của nhóm quyền phải từ 1 đến 128 ký tự.',
      400,
    );
  }
  return trimmed;
}

function validateRoleDescription(rawDescription: unknown): string {
  if (rawDescription === undefined || rawDescription === null) {
    return '';
  }
  if (typeof rawDescription !== 'string') {
    throw new AppError(
      'INVALID_ROLE_PAYLOAD',
      'Mô tả nhóm quyền phải là chuỗi văn bản.',
      400,
    );
  }
  const trimmed = rawDescription.trim();
  if (trimmed.length > 500) {
    throw new AppError(
      'INVALID_ROLE_PAYLOAD',
      'Mô tả nhóm quyền tối đa 500 ký tự.',
      400,
    );
  }
  return trimmed;
}

function assertSatisfiesPermissionDependencies(
  effectivePermissions: readonly PermissionCode[],
): void {
  const violations = validatePermissionDependencies(effectivePermissions);
  if (violations.length > 0) {
    throw new AppError(
      'PERMISSION_DEPENDENCY_VIOLATION',
      violations[0]!.message,
      400,
    );
  }
}

async function ensureSuperAdminRoleInvariant(
  repos: DbRepositories,
): Promise<RoleWithPermissions> {
  const superSeed = DEFAULT_ROLE_SEEDS.find(
    (s) => s.code === SUPER_ADMIN_ROLE_CODE,
  )!;
  let superRole = await repos.roles.findByCode(SUPER_ADMIN_ROLE_CODE);
  if (!superRole) {
    superRole = await repos.roles.create({
      code: superSeed.code,
      name: superSeed.name,
      description: superSeed.description,
      isSystem: true,
      permissions: ALL_PERMISSIONS,
    });
    return superRole;
  }

  const missingAnyPermission =
    superRole.permissions.length !== ALL_PERMISSIONS.length ||
    ALL_PERMISSIONS.some((code) => !superRole!.permissions.includes(code));

  if (!superRole.isSystem || missingAnyPermission) {
    const updated = await repos.roles.update(superRole.id, {
      isSystem: true,
      permissions: ALL_PERMISSIONS,
    });
    if (updated) {
      superRole = updated;
    }
  }
  return superRole;
}

/**
 * Bootstrap RBAC 2 pha (`ARCHITECTURE.md §5`, `IMPLEMENTATION-PLAN.md RBAC-S2`):
 * - Pha 1 (Invariant — luôn chạy idempotent): đảm bảo nhóm `super_admin` (`is_system=1`) luôn tồn tại và đủ 17/17 quyền.
 * - Pha 2 (One-time — chỉ chạy DUY NHẤT 1 lần khi chưa có dấu `'rbac_bootstrap_v1'` trong `gksk_schema_migrations`):
 *   seed 4 nhóm mẫu (`staff_all`, `gksk_staff`, `cslt_staff`, `viewer`), gán `super_admin` cho các tài khoản đang có
 *   trong `dbo.gksk_users` thuộc `['admin', 'thangnh', 'kienvd', envLoginUser]`, giữ nguyên 0 quyền cho user thường khác,
 *   rồi đánh dấu `'rbac_bootstrap_v1'`.
 */
export async function ensureBootstrapRbac(
  options: EnsureBootstrapRbacOptions,
): Promise<BootstrapRbacResult> {
  const { repos } = options;
  const log = options.logger ?? defaultLogger;
  const cleanEnvUserLower = (options.envLoginUser ?? '').trim().toLowerCase();

  // Pha 1 — Invariant: nhóm hệ thống super_admin luôn tồn tại và đủ 17/17 quyền
  const superAdminRole = await ensureSuperAdminRoleInvariant(repos);

  // Pha 2 — One-time bootstrap: chỉ chạy khi chưa có marker 'rbac_bootstrap_v1'
  const alreadyBootstrapped = await repos.roles.hasMigrationMarker(
    RBAC_BOOTSTRAP_MARKER,
  );
  if (alreadyBootstrapped) {
    return {
      superAdminRole,
      oneTimeBootstrapExecuted: false,
      assignedSuperAdminUsernames: [],
    };
  }

  for (const seed of DEFAULT_ROLE_SEEDS) {
    if (seed.code === SUPER_ADMIN_ROLE_CODE) {
      continue;
    }
    const existing = await repos.roles.findByCode(seed.code);
    if (!existing) {
      await repos.roles.create({
        code: seed.code,
        name: seed.name,
        description: seed.description,
        isSystem: false,
        permissions: seed.permissions,
      });
    }
  }

  const targetSuperAdminUsernames = new Set<string>(
    ONE_TIME_BOOTSTRAP_SUPER_ADMIN_USERNAMES,
  );
  if (cleanEnvUserLower.length > 0) {
    targetSuperAdminUsernames.add(cleanEnvUserLower);
  }

  const allUsers = await repos.users.list();
  const assignedSuperAdminUsernames: string[] = [];

  for (const user of allUsers) {
    const unameLower = user.username.trim().toLowerCase();
    if (!targetSuperAdminUsernames.has(unameLower)) {
      // Giữ nguyên 0 nhóm / 0 quyền cho tài khoản nhân viên thường khác
      continue;
    }

    const currentAccess = await repos.roles.getUserAccess(user.id);
    const nextRoleIds = currentAccess.roleIds.includes(superAdminRole.id)
      ? currentAccess.roleIds
      : [...currentAccess.roleIds, superAdminRole.id];

    await repos.roles.setUserRoles(user.id, nextRoleIds);
    if (currentAccess.overrides.length > 0) {
      await repos.roles.setUserPermissionOverrides(user.id, []);
    }
    assignedSuperAdminUsernames.push(user.username);
  }

  await repos.roles.markMigrationApplied(RBAC_BOOTSTRAP_MARKER);

  log.info(
    {
      event: 'rbac_bootstrap_completed',
      actorUsername: 'system',
      marker: RBAC_BOOTSTRAP_MARKER,
      seededRoleCodes: DEFAULT_ROLE_SEEDS.map((s) => s.code),
      assignedSuperAdminUsernames,
    },
    'Đã hoàn tất khởi tạo phân quyền RBAC lần đầu (rbac_bootstrap_v1)',
  );

  return {
    superAdminRole,
    oneTimeBootstrapExecuted: true,
    assignedSuperAdminUsernames,
  };
}

interface CacheEntry {
  context: UserAuthContext;
  expiresAt: number;
}

export function createRbacService(options: RbacServiceOptions): RbacService {
  const { repos } = options;
  const envLoginUser = (options.envLoginUser ?? '').trim();
  const envLoginUserLower = envLoginUser.toLowerCase();
  const cacheTtlMs = options.cacheTtlMs ?? DEFAULT_RBAC_CACHE_TTL_MS;
  const bcryptRounds = options.bcryptRounds ?? DEFAULT_BCRYPT_ROUNDS;
  const nowFn = options.now ?? (() => Date.now());
  const log = options.logger ?? defaultLogger;

  const cache = new Map<string, CacheEntry>();
  let readyCheckedOnce = false;
  let inFlightBootstrap: Promise<void> | null = null;

  function isEnvBreakGlassUsername(
    username: string | null | undefined,
  ): boolean {
    if (typeof username !== 'string' || envLoginUserLower.length === 0) {
      return false;
    }
    return username.trim().toLowerCase() === envLoginUserLower;
  }

  function invalidateUser(username: string): void {
    const key = username.trim().toLowerCase();
    if (key) {
      cache.delete(key);
    }
  }

  function invalidateAll(): void {
    cache.clear();
  }

  async function ensureReady(): Promise<void> {
    if (inFlightBootstrap) {
      await inFlightBootstrap;
      return;
    }

    if (repos.kind === 'in-memory') {
      const hasMarker = await repos.roles.hasMigrationMarker(
        RBAC_BOOTSTRAP_MARKER,
      );
      if (hasMarker && readyCheckedOnce) {
        const superRole = await repos.roles.findByCode(SUPER_ADMIN_ROLE_CODE);
        if (
          superRole &&
          superRole.isSystem &&
          superRole.permissions.length === ALL_PERMISSIONS.length
        ) {
          return;
        }
      }
      if (!hasMarker) {
        // Khi E2E hoặc test gọi repos.resetAll(), marker bị xóa -> xóa luôn cache RAM cũ trước khi re-bootstrap
        cache.clear();
      }
    } else if (readyCheckedOnce) {
      return;
    }

    inFlightBootstrap = (async () => {
      await ensureBootstrapRbac({
        repos,
        envLoginUser,
        logger: log,
      });
      readyCheckedOnce = true;
    })().finally(() => {
      inFlightBootstrap = null;
    });

    await inFlightBootstrap;
  }

  async function getUserAuthContext(
    username: string,
    opts?: { bypassCache?: boolean },
  ): Promise<UserAuthContext> {
    await ensureReady();

    const cleanUsername = username.trim();
    const cacheKey = cleanUsername.toLowerCase();
    if (!cacheKey) {
      return {
        username: '',
        userId: null,
        isActive: false,
        isEnvBreakGlass: false,
        isSuperAdmin: false,
        isSystemAdmin: false,
        roles: [],
        overrides: [],
        permissions: [],
      };
    }

    const currentMs = nowFn();
    if (!opts?.bypassCache && cacheTtlMs > 0) {
      const cached = cache.get(cacheKey);
      if (cached && cached.expiresAt > currentMs) {
        return cloneUserAuthContext(cached.context);
      }
    }

    const dbUser = await repos.users.findByUsername(cleanUsername);
    const isEnvBreakGlass = isEnvBreakGlassUsername(cleanUsername);

    let context: UserAuthContext;

    // ARCHITECTURE.md §4.2 #1: Tài khoản dự phòng .env (APP_LOGIN_USER) = super_admin ngầm định (break-glass),
    // bắt buộc xét TRƯỚC khi đọc nhóm từ DB để luôn có đủ 17/17 quyền kể cả khi DB có dòng 0 nhóm (sau change-password).
    if (isEnvBreakGlass) {
      const superRole = await ensureSuperAdminRoleInvariant(repos);
      const roleSummaries: UserRoleSummary[] = [
        {
          id: superRole.id,
          code: superRole.code,
          name: superRole.name,
        },
      ];

      if (dbUser) {
        const dbAccess = await repos.roles.getUserAccess(dbUser.id);
        for (const r of dbAccess.roles) {
          if (r.id !== superRole.id) {
            roleSummaries.push({ id: r.id, code: r.code, name: r.name });
          }
        }
      }

      context = {
        username: dbUser ? dbUser.username : envLoginUser,
        userId: dbUser ? dbUser.id : null,
        isActive: dbUser ? dbUser.isActive : true,
        isEnvBreakGlass: true,
        isSuperAdmin: true,
        isSystemAdmin: true,
        roles: roleSummaries,
        overrides: [],
        permissions: [...ALL_PERMISSIONS],
      };
    } else if (!dbUser) {
      context = {
        username: cleanUsername,
        userId: null,
        isActive: false,
        isEnvBreakGlass: false,
        isSuperAdmin: false,
        isSystemAdmin: false,
        roles: [],
        overrides: [],
        permissions: [],
      };
    } else {
      const access = await repos.roles.getUserAccess(dbUser.id);
      const isSuperAdmin = access.roles.some(
        (r) => r.code === SUPER_ADMIN_ROLE_CODE || r.isSystem,
      );
      const effectivePermissions = resolveEffectivePermissions({
        isSuperAdmin,
        rolePermissions: access.roles.map((r) => r.permissions),
        overrides: access.overrides,
      });

      context = {
        username: dbUser.username,
        userId: dbUser.id,
        isActive: dbUser.isActive,
        isEnvBreakGlass: false,
        isSuperAdmin,
        isSystemAdmin: isSystemAdminPermissions(effectivePermissions),
        roles: access.roles.map((r) => ({
          id: r.id,
          code: r.code,
          name: r.name,
        })),
        overrides: isSuperAdmin ? [] : access.overrides.map((o) => ({ ...o })),
        permissions: effectivePermissions,
      };
    }

    if (cacheTtlMs > 0) {
      cache.set(cacheKey, {
        context: cloneUserAuthContext(context),
        expiresAt: currentMs + cacheTtlMs,
      });
    }

    return cloneUserAuthContext(context);
  }

  /**
   * Đếm tổng số tài khoản `super_admin` đang hoạt động (`isActive === true`),
   * bao gồm cả tài khoản `.env` (`APP_LOGIN_USER` — không đếm trùng nếu đã có dòng trong `gksk_users`).
   */
  async function countActiveSuperAdmins(): Promise<number> {
    await ensureReady();
    const allUsers = await repos.users.list();
    const accessMap = await repos.roles.getUserAccessMap(
      allUsers.map((u) => u.id),
    );

    let count = 0;
    let envUserFoundInDb = false;

    for (const user of allUsers) {
      const isEnvUser = isEnvBreakGlassUsername(user.username);
      if (isEnvUser) {
        envUserFoundInDb = true;
      }
      if (!user.isActive) {
        continue;
      }
      const access = accessMap.get(user.id);
      const hasSuperAdminRole =
        access?.roles.some(
          (r) => r.code === SUPER_ADMIN_ROLE_CODE || r.isSystem,
        ) ?? false;

      if (isEnvUser || hasSuperAdminRole) {
        count += 1;
      }
    }

    // Nếu APP_LOGIN_USER chưa có dòng trong gksk_users thì tài khoản dự phòng .env vẫn đang hoạt động
    if (envLoginUserLower.length > 0 && !envUserFoundInDb) {
      count += 1;
    }

    return count;
  }

  async function resolveActorContext(
    actorUsername: string,
  ): Promise<UserAuthContext> {
    const ctx = await getUserAuthContext(actorUsername, { bypassCache: true });
    if (!ctx.isActive) {
      throw new AppError(
        'ACCOUNT_DISABLED',
        'Tài khoản của bạn đã bị khóa bởi quản trị viên.',
        401,
      );
    }
    return ctx;
  }

  async function resolveRoleIds(
    roleIds: readonly number[],
  ): Promise<RoleWithPermissions[]> {
    const uniqueRoleIds = Array.from(new Set(roleIds)).sort((a, b) => a - b);
    const roles: RoleWithPermissions[] = [];
    for (const rid of uniqueRoleIds) {
      const role = await repos.roles.findById(rid);
      if (!role) {
        throw new AppError(
          'INVALID_ROLE_ID',
          `Không tìm thấy nhóm quyền (id=${rid}).`,
          400,
        );
      }
      roles.push(role);
    }
    return roles;
  }

  async function assertActorWillNotLoseOwnAdminViaRoleChange(
    actor: UserAuthContext,
    affectedRoleId: number,
    nextRolePermissions: readonly PermissionCode[] | null,
  ): Promise<void> {
    if (actor.isSuperAdmin || actor.userId === null) {
      return;
    }

    const actorAccess = await repos.roles.getUserAccess(actor.userId);
    if (!actorAccess.roleIds.includes(affectedRoleId)) {
      return;
    }

    const nextRolePermsSource: PermissionCode[][] = [];
    for (const r of actorAccess.roles) {
      if (r.id === affectedRoleId) {
        if (nextRolePermissions !== null) {
          nextRolePermsSource.push([...nextRolePermissions]);
        }
      } else {
        nextRolePermsSource.push(r.permissions);
      }
    }

    const actorAfterPerms = resolveEffectivePermissions({
      isSuperAdmin: false,
      rolePermissions: nextRolePermsSource,
      overrides: actorAccess.overrides,
    });

    const lostUsersManage =
      hasPermission(actor.permissions, 'users.manage') &&
      !hasPermission(actorAfterPerms, 'users.manage');
    const lostRolesManage =
      hasPermission(actor.permissions, 'roles.manage') &&
      !hasPermission(actorAfterPerms, 'roles.manage');

    if (lostUsersManage || lostRolesManage) {
      throw new AppError(
        'CANNOT_REVOKE_OWN_ADMIN',
        'Không thể sửa hoặc xóa nhóm quyền làm chính tài khoản của bạn mất quyền quản trị người dùng/nhóm quyền (users.manage / roles.manage).',
        400,
      );
    }
  }

  function assertActorWillNotLoseOwnAdminDirect(
    actor: UserAuthContext,
    targetAfterPerms: readonly PermissionCode[],
  ): void {
    const lostUsersManage =
      hasPermission(actor.permissions, 'users.manage') &&
      !hasPermission(targetAfterPerms, 'users.manage');
    const lostRolesManage =
      hasPermission(actor.permissions, 'roles.manage') &&
      !hasPermission(targetAfterPerms, 'roles.manage');

    if (lostUsersManage || lostRolesManage) {
      throw new AppError(
        'CANNOT_REVOKE_OWN_ADMIN',
        'Không thể tự gỡ quyền quản trị người dùng hoặc quản trị nhóm quyền (users.manage / roles.manage) khỏi tài khoản đang đăng nhập của chính bạn.',
        400,
      );
    }
  }

  async function listRoles(): Promise<RoleWithPermissions[]> {
    await ensureReady();
    return repos.roles.list();
  }

  async function createRole(
    actorUsername: string,
    payload: CreateRolePayload,
  ): Promise<RoleWithPermissions> {
    const actor = await resolveActorContext(actorUsername);

    const cleanCode = validateCustomRoleCode(payload.code);
    const cleanName = validateRoleName(payload.name);
    const cleanDescription = validateRoleDescription(payload.description);
    const normalizedPerms = validateAndNormalizePermissionList(
      payload.permissions,
    );

    const existing = await repos.roles.findByCode(cleanCode);
    if (existing) {
      throw new AppError(
        'ROLE_CODE_EXISTS',
        `Mã nhóm quyền "${cleanCode}" đã tồn tại trong hệ thống.`,
        409,
      );
    }

    assertSatisfiesPermissionDependencies(normalizedPerms);

    if (!actor.isSuperAdmin) {
      const actorPermSet = new Set<PermissionCode>(actor.permissions);
      if (!isSubsetOf(normalizedPerms, actorPermSet)) {
        throw new AppError(
          'PRIVILEGE_ESCALATION_DENIED',
          'Không thể tạo nhóm quyền chứa mã quyền vượt ngoài tập quyền hiện có của bạn.',
          403,
        );
      }
    }

    const created = await repos.roles.create({
      code: cleanCode,
      name: cleanName,
      description: cleanDescription,
      isSystem: false,
      permissions: normalizedPerms,
    });

    invalidateAll();

    log.info(
      {
        event: 'rbac_role_created',
        actorUsername: actor.username,
        roleId: created.id,
        roleCode: created.code,
        addedPermissions: created.permissions,
        removedPermissions: [],
      },
      'Đã tạo nhóm quyền mới',
    );

    return created;
  }

  async function updateRole(
    actorUsername: string,
    roleId: number,
    payload: UpdateRolePayload,
  ): Promise<RoleWithPermissions> {
    const actor = await resolveActorContext(actorUsername);

    const existing = await repos.roles.findById(roleId);
    if (!existing) {
      throw new AppError(
        'ROLE_NOT_FOUND',
        `Không tìm thấy nhóm quyền (id=${roleId}).`,
        404,
      );
    }

    if (existing.isSystem || existing.code === SUPER_ADMIN_ROLE_CODE) {
      throw new AppError(
        'SYSTEM_ROLE_IMMUTABLE',
        'Nhóm Quản trị hệ thống (super_admin) được khóa cứng, không thể chỉnh sửa mã hoặc danh sách quyền.',
        400,
      );
    }

    const actorPermSet = new Set<PermissionCode>(actor.permissions);
    if (!actor.isSuperAdmin) {
      if (!isSubsetOf(existing.permissions, actorPermSet)) {
        throw new AppError(
          'PRIVILEGE_ESCALATION_DENIED',
          'Bạn không được phép chỉnh sửa nhóm quyền đang chứa quyền vượt ngoài tập quyền hiện có của mình.',
          403,
        );
      }
    }

    const nextCode =
      payload.code !== undefined
        ? validateCustomRoleCode(payload.code)
        : existing.code;
    const nextName =
      payload.name !== undefined
        ? validateRoleName(payload.name)
        : existing.name;
    const nextDescription =
      payload.description !== undefined
        ? validateRoleDescription(payload.description)
        : existing.description;
    const nextPermissions =
      payload.permissions !== undefined
        ? validateAndNormalizePermissionList(payload.permissions)
        : existing.permissions;

    if (nextCode !== existing.code) {
      const codeConflict = await repos.roles.findByCode(nextCode);
      if (codeConflict && codeConflict.id !== existing.id) {
        throw new AppError(
          'ROLE_CODE_EXISTS',
          `Mã nhóm quyền "${nextCode}" đã tồn tại trong hệ thống.`,
          409,
        );
      }
    }

    if (!actor.isSuperAdmin) {
      if (!isSubsetOf(nextPermissions, actorPermSet)) {
        throw new AppError(
          'PRIVILEGE_ESCALATION_DENIED',
          'Không thể gán mã quyền vượt ngoài tập quyền hiện có của bạn vào nhóm quyền.',
          403,
        );
      }
    }

    assertSatisfiesPermissionDependencies(nextPermissions);

    await assertActorWillNotLoseOwnAdminViaRoleChange(
      actor,
      existing.id,
      nextPermissions,
    );

    const updated = await repos.roles.update(existing.id, {
      code: nextCode,
      name: nextName,
      description: nextDescription,
      permissions: nextPermissions,
    });
    if (!updated) {
      throw new AppError(
        'ROLE_NOT_FOUND',
        `Không tìm thấy nhóm quyền (id=${roleId}).`,
        404,
      );
    }

    invalidateAll();

    const { addedPermissions, removedPermissions } = diffPermissions(
      existing.permissions,
      updated.permissions,
    );

    log.info(
      {
        event: 'rbac_role_updated',
        actorUsername: actor.username,
        roleId: updated.id,
        roleCode: updated.code,
        addedPermissions,
        removedPermissions,
      },
      'Đã cập nhật nhóm quyền',
    );

    return updated;
  }

  async function deleteRole(
    actorUsername: string,
    roleId: number,
  ): Promise<void> {
    const actor = await resolveActorContext(actorUsername);

    const existing = await repos.roles.findById(roleId);
    if (!existing) {
      throw new AppError(
        'ROLE_NOT_FOUND',
        `Không tìm thấy nhóm quyền (id=${roleId}).`,
        404,
      );
    }

    if (existing.isSystem || existing.code === SUPER_ADMIN_ROLE_CODE) {
      throw new AppError(
        'SYSTEM_ROLE_IMMUTABLE',
        'Nhóm Quản trị hệ thống (super_admin) được khóa cứng, không thể xóa.',
        400,
      );
    }

    if (!actor.isSuperAdmin) {
      const actorPermSet = new Set<PermissionCode>(actor.permissions);
      if (!isSubsetOf(existing.permissions, actorPermSet)) {
        throw new AppError(
          'PRIVILEGE_ESCALATION_DENIED',
          'Bạn không được phép xóa nhóm quyền đang chứa quyền vượt ngoài tập quyền hiện có của mình.',
          403,
        );
      }
    }

    // Kiểm tra chống tự khóa quyền quản trị của chính mình TRƯỚC khi kiểm tra ROLE_IN_USE (ARCHITECTURE.md §4.2 #3 & TEST-PLAN.md §9.2b)
    await assertActorWillNotLoseOwnAdminViaRoleChange(actor, existing.id, null);

    const memberCount = await repos.roles.countUsersInRole(existing.id);
    if (memberCount > 0) {
      throw new AppError(
        'ROLE_IN_USE',
        `Không thể xóa nhóm quyền "${existing.name}" (${existing.code}) vì đang có ${memberCount} tài khoản thuộc nhóm này. Vui lòng gỡ thành viên khỏi nhóm trước.`,
        409,
      );
    }

    await repos.roles.deleteById(existing.id);
    invalidateAll();

    log.info(
      {
        event: 'rbac_role_deleted',
        actorUsername: actor.username,
        roleId: existing.id,
        roleCode: existing.code,
        addedPermissions: [],
        removedPermissions: existing.permissions,
      },
      'Đã xóa nhóm quyền',
    );
  }

  function enrichUserRow(
    user: SafeUserRow,
    access:
      | {
          roles: RoleWithPermissions[];
          overrides: UserPermissionOverride[];
        }
      | undefined,
    superAdminRole: RoleWithPermissions | null,
  ): EnrichedSafeUserRow {
    const isEnvBreakGlass = isEnvBreakGlassUsername(user.username);
    const dbRoles = access?.roles ?? [];
    const hasSuperAdminInDb = dbRoles.some(
      (r) => r.code === SUPER_ADMIN_ROLE_CODE || r.isSystem,
    );
    const isSuperAdmin = isEnvBreakGlass || hasSuperAdminInDb;

    const roleSummaries: UserRoleSummary[] = [];
    if (isEnvBreakGlass && !hasSuperAdminInDb && superAdminRole) {
      roleSummaries.push({
        id: superAdminRole.id,
        code: superAdminRole.code,
        name: superAdminRole.name,
      });
    }
    for (const r of dbRoles) {
      roleSummaries.push({
        id: r.id,
        code: r.code,
        name: r.name,
      });
    }

    return {
      ...toSafeUserRow(user),
      roles: roleSummaries,
      overrideCount: isSuperAdmin ? 0 : (access?.overrides.length ?? 0),
      isSuperAdmin,
      isEnvBreakGlass,
    };
  }

  async function listUsersWithAccess(): Promise<EnrichedSafeUserRow[]> {
    await ensureReady();
    const users = await repos.users.list();
    const accessMap = await repos.roles.getUserAccessMap(
      users.map((u) => u.id),
    );
    const superAdminRole = await repos.roles.findByCode(SUPER_ADMIN_ROLE_CODE);

    return users.map((u) =>
      enrichUserRow(u, accessMap.get(u.id), superAdminRole),
    );
  }

  async function upsertUserWithAccess(
    actorUsername: string,
    input: UpsertUserWithAccessInput,
  ): Promise<{ user: EnrichedSafeUserRow; created: boolean }> {
    const actor = await resolveActorContext(actorUsername);
    const cleanTargetUsername = input.username.trim();
    const isSelf =
      actor.username.toLowerCase() === cleanTargetUsername.toLowerCase();
    const isTargetEnvBreakGlass = isEnvBreakGlassUsername(cleanTargetUsername);

    const existingUser = await repos.users.findByUsername(cleanTargetUsername);
    const beforeAccess = existingUser
      ? await repos.roles.getUserAccess(existingUser.id)
      : { userId: 0, roles: [], roleIds: [], overrides: [] };

    const explicitRoleIdsProvided = input.roleIds !== undefined;
    const requestedRoles = explicitRoleIdsProvided
      ? await resolveRoleIds(input.roleIds!)
      : existingUser
        ? beforeAccess.roles
        : [];

    const isSuperAdminBefore =
      isTargetEnvBreakGlass ||
      beforeAccess.roles.some(
        (r) => r.code === SUPER_ADMIN_ROLE_CODE || r.isSystem,
      );

    const hasSuperAdminInRequestedRoles = requestedRoles.some(
      (r) => r.code === SUPER_ADMIN_ROLE_CODE || r.isSystem,
    );

    const beforeEffective =
      existingUser || isTargetEnvBreakGlass
        ? resolveEffectivePermissions({
            isSuperAdmin: isSuperAdminBefore,
            rolePermissions: beforeAccess.roles.map((r) => r.permissions),
            overrides: beforeAccess.overrides,
          })
        : [];

    // 1. Luật chống leo thang đối xứng (kiểm tra TRƯỚC khi ghi DB — chặn cả chiếm tài khoản .env hoặc user quyền cao hơn)
    if (!actor.isSuperAdmin) {
      if (isSuperAdminBefore || hasSuperAdminInRequestedRoles) {
        throw new AppError(
          'PRIVILEGE_ESCALATION_DENIED',
          'Quản trị viên phụ không được phép tạo, cập nhật hoặc gán nhóm Quản trị hệ thống (super_admin).',
          403,
        );
      }

      const actorPermSet = new Set<PermissionCode>(actor.permissions);
      if (!isSubsetOf(beforeEffective, actorPermSet)) {
        throw new AppError(
          'PRIVILEGE_ESCALATION_DENIED',
          'Bạn không được phép cập nhật tài khoản đang có quyền vượt ngoài tập quyền hiện có của mình.',
          403,
        );
      }

      const beforeRoleIdSet = new Set<number>(beforeAccess.roleIds);
      for (const role of requestedRoles) {
        if (
          !beforeRoleIdSet.has(role.id) &&
          !isSubsetOf(role.permissions, actorPermSet)
        ) {
          throw new AppError(
            'PRIVILEGE_ESCALATION_DENIED',
            `Không thể gán nhóm quyền "${role.name}" (${role.code}) vì nhóm này chứa quyền vượt ngoài tập quyền của bạn.`,
            403,
          );
        }
      }

      const candidateAfterEffective = resolveEffectivePermissions({
        isSuperAdmin: false,
        rolePermissions: requestedRoles.map((r) => r.permissions),
        overrides: beforeAccess.overrides,
      });
      if (!isSubsetOf(candidateAfterEffective, actorPermSet)) {
        throw new AppError(
          'PRIVILEGE_ESCALATION_DENIED',
          'Tập quyền hiệu lực của tài khoản sau khi cập nhật vượt ngoài tập quyền hiện có của bạn.',
          403,
        );
      }
    }

    // 2. Chống tự khóa chính mình
    const nextIsActive =
      input.isActive !== undefined
        ? input.isActive
        : existingUser
          ? existingUser.isActive
          : true;

    if (!nextIsActive && isSelf) {
      throw new AppError(
        'CANNOT_DISABLE_SELF',
        'Không thể tự khóa tài khoản đang đăng nhập của chính bạn.',
        400,
      );
    }

    // 3. Nếu truyền tường minh roleIds, kiểm tra chống tự tước admin, bảo vệ super_admin cuối cùng, break-glass & phụ thuộc quyền
    const requestedEffectiveForChecks = explicitRoleIdsProvided
      ? resolveEffectivePermissions({
          isSuperAdmin: hasSuperAdminInRequestedRoles,
          rolePermissions: requestedRoles.map((r) => r.permissions),
          overrides: hasSuperAdminInRequestedRoles
            ? []
            : beforeAccess.overrides,
        })
      : beforeEffective;

    if (explicitRoleIdsProvided && isSelf) {
      assertActorWillNotLoseOwnAdminDirect(actor, requestedEffectiveForChecks);
    }

    const wasActiveSuperAdmin = existingUser
      ? existingUser.isActive && isSuperAdminBefore
      : isTargetEnvBreakGlass;
    const willRemainSuperAdminByRequest = explicitRoleIdsProvided
      ? hasSuperAdminInRequestedRoles
      : isSuperAdminBefore;
    const willBeActiveSuperAdmin =
      nextIsActive && willRemainSuperAdminByRequest;

    if (wasActiveSuperAdmin && !willBeActiveSuperAdmin) {
      const activeSuperAdminCount = await countActiveSuperAdmins();
      if (activeSuperAdminCount <= 1) {
        throw new AppError(
          'LAST_SUPER_ADMIN_PROTECTED',
          'Không thể khóa hoặc gỡ quyền Quản trị hệ thống (super_admin) trên tài khoản super_admin hoạt động cuối cùng.',
          400,
        );
      }
    }

    if (
      isTargetEnvBreakGlass &&
      explicitRoleIdsProvided &&
      !hasSuperAdminInRequestedRoles
    ) {
      throw new AppError(
        'SYSTEM_ROLE_IMMUTABLE',
        'Tài khoản dự phòng cấu hình trong .env luôn là Quản trị hệ thống (super_admin) ngầm định, không thể gỡ nhóm super_admin.',
        400,
      );
    }

    const isSuperAdminAfter =
      isTargetEnvBreakGlass || hasSuperAdminInRequestedRoles;
    const afterEffective = resolveEffectivePermissions({
      isSuperAdmin: isSuperAdminAfter,
      rolePermissions: requestedRoles.map((r) => r.permissions),
      overrides: isSuperAdminAfter ? [] : beforeAccess.overrides,
    });

    if (explicitRoleIdsProvided && !isSuperAdminAfter) {
      assertSatisfiesPermissionDependencies(afterEffective);
    }

    // 4. Ghi vào CSDL sau khi đã vượt qua toàn bộ kiểm tra bảo mật
    const passwordHash = await bcrypt.hash(input.password, bcryptRounds);
    const upserted = await repos.users.upsertByUsername({
      username: cleanTargetUsername,
      passwordHash,
      ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    });

    const superAdminRole = await ensureSuperAdminRoleInvariant(repos);
    let rolesChanged = false;

    if (explicitRoleIdsProvided) {
      await repos.roles.setUserRoles(
        upserted.row.id,
        requestedRoles.map((r) => r.id),
      );
      if (isSuperAdminAfter && beforeAccess.overrides.length > 0) {
        await repos.roles.setUserPermissionOverrides(upserted.row.id, []);
      }
      rolesChanged = true;
    } else if (!existingUser && isTargetEnvBreakGlass) {
      await repos.roles.setUserRoles(upserted.row.id, [superAdminRole.id]);
      rolesChanged = true;
    }

    invalidateAll();

    const updatedAccess = await repos.roles.getUserAccess(upserted.row.id);

    if (rolesChanged) {
      const { addedPermissions, removedPermissions } = diffPermissions(
        beforeEffective,
        afterEffective,
      );
      log.info(
        {
          event: 'rbac_user_access_updated',
          actorUsername: actor.username,
          targetUserId: upserted.row.id,
          targetUsername: upserted.row.username,
          roleIdsBefore: beforeAccess.roleIds,
          roleIdsAfter: updatedAccess.roleIds,
          addedPermissions,
          removedPermissions,
        },
        'Đã cập nhật phân quyền người dùng khi tạo/cập nhật tài khoản',
      );
    }

    return {
      user: enrichUserRow(upserted.row, updatedAccess, superAdminRole),
      created: upserted.created,
    };
  }

  async function assertActorCanManageExistingTargetBefore(
    actor: UserAuthContext,
    targetUser: UserRow,
  ): Promise<{
    beforeAccess: Awaited<ReturnType<DbRepositories['roles']['getUserAccess']>>;
    isTargetEnvBreakGlass: boolean;
    isSuperAdminBefore: boolean;
    beforeEffective: PermissionCode[];
  }> {
    const beforeAccess = await repos.roles.getUserAccess(targetUser.id);
    const isTargetEnvBreakGlass = isEnvBreakGlassUsername(targetUser.username);
    const isSuperAdminBefore =
      isTargetEnvBreakGlass ||
      beforeAccess.roles.some(
        (r) => r.code === SUPER_ADMIN_ROLE_CODE || r.isSystem,
      );
    const beforeEffective = resolveEffectivePermissions({
      isSuperAdmin: isSuperAdminBefore,
      rolePermissions: beforeAccess.roles.map((r) => r.permissions),
      overrides: beforeAccess.overrides,
    });

    if (!actor.isSuperAdmin) {
      if (isSuperAdminBefore) {
        throw new AppError(
          'PRIVILEGE_ESCALATION_DENIED',
          'Quản trị viên phụ không được phép thao tác trên tài khoản Quản trị hệ thống (super_admin).',
          403,
        );
      }
      const actorPermSet = new Set<PermissionCode>(actor.permissions);
      if (!isSubsetOf(beforeEffective, actorPermSet)) {
        throw new AppError(
          'PRIVILEGE_ESCALATION_DENIED',
          'Bạn không được phép thao tác trên tài khoản đang có quyền vượt ngoài tập quyền hiện có của mình.',
          403,
        );
      }
    }

    return {
      beforeAccess,
      isTargetEnvBreakGlass,
      isSuperAdminBefore,
      beforeEffective,
    };
  }

  async function resetUserPassword(
    actorUsername: string,
    targetUserId: number,
    newPassword: string,
  ): Promise<SafeUserRow> {
    const actor = await resolveActorContext(actorUsername);
    const targetUser = await repos.users.findById(targetUserId);
    if (!targetUser) {
      throw new AppError(
        'USER_NOT_FOUND',
        `Không tìm thấy tài khoản người dùng (id=${targetUserId}).`,
        404,
      );
    }

    await assertActorCanManageExistingTargetBefore(actor, targetUser);

    const passwordHash = await bcrypt.hash(newPassword, bcryptRounds);
    const updated = await repos.users.updatePassword(
      targetUserId,
      passwordHash,
    );
    if (!updated) {
      throw new AppError(
        'USER_NOT_FOUND',
        `Không tìm thấy tài khoản người dùng (id=${targetUserId}).`,
        404,
      );
    }

    return updated;
  }

  async function updateUserStatus(
    actorUsername: string,
    targetUserId: number,
    isActive: boolean,
  ): Promise<SafeUserRow> {
    const actor = await resolveActorContext(actorUsername);
    const targetUser = await repos.users.findById(targetUserId);
    if (!targetUser) {
      throw new AppError(
        'USER_NOT_FOUND',
        `Không tìm thấy tài khoản người dùng (id=${targetUserId}).`,
        404,
      );
    }

    if (
      !isActive &&
      actor.username.toLowerCase() === targetUser.username.toLowerCase()
    ) {
      throw new AppError(
        'CANNOT_DISABLE_SELF',
        'Không thể tự khóa tài khoản đang đăng nhập của chính bạn.',
        400,
      );
    }

    const { beforeAccess, isSuperAdminBefore } =
      await assertActorCanManageExistingTargetBefore(actor, targetUser);

    if (!isActive && targetUser.isActive && isSuperAdminBefore) {
      const activeSuperAdminCount = await countActiveSuperAdmins();
      if (activeSuperAdminCount <= 1) {
        throw new AppError(
          'LAST_SUPER_ADMIN_PROTECTED',
          'Không thể khóa tài khoản Quản trị hệ thống (super_admin) hoạt động cuối cùng.',
          400,
        );
      }
    }

    const updated = await repos.users.updateActiveStatus(
      targetUserId,
      isActive,
    );
    if (!updated) {
      throw new AppError(
        'USER_NOT_FOUND',
        `Không tìm thấy tài khoản người dùng (id=${targetUserId}).`,
        404,
      );
    }

    invalidateAll();

    log.info(
      {
        event: 'rbac_user_access_updated',
        actorUsername: actor.username,
        targetUserId: updated.id,
        targetUsername: updated.username,
        isActive: updated.isActive,
        roleIdsBefore: beforeAccess.roleIds,
        roleIdsAfter: beforeAccess.roleIds,
        addedPermissions: [],
        removedPermissions: [],
      },
      'Đã cập nhật trạng thái hoạt động của tài khoản người dùng',
    );

    return updated;
  }

  async function getUserPermissionsDetail(
    targetUserId: number,
  ): Promise<UserPermissionsDetail> {
    await ensureReady();
    const targetUser = await repos.users.findById(targetUserId);
    if (!targetUser) {
      throw new AppError(
        'USER_NOT_FOUND',
        `Không tìm thấy tài khoản người dùng (id=${targetUserId}).`,
        404,
      );
    }

    const access = await repos.roles.getUserAccess(targetUser.id);
    const isEnvBreakGlass = isEnvBreakGlassUsername(targetUser.username);
    const hasSuperAdminInDb = access.roles.some(
      (r) => r.code === SUPER_ADMIN_ROLE_CODE || r.isSystem,
    );
    const isSuperAdmin = isEnvBreakGlass || hasSuperAdminInDb;

    let roles = access.roles;
    if (isEnvBreakGlass && !hasSuperAdminInDb) {
      const superRole = await ensureSuperAdminRoleInvariant(repos);
      roles = [superRole, ...access.roles];
    }

    const overrides = isSuperAdmin ? [] : access.overrides;
    const effectivePermissions = resolveEffectivePermissions({
      isSuperAdmin,
      rolePermissions: roles.map((r) => r.permissions),
      overrides,
    });

    return {
      user: toSafeUserRow(targetUser),
      roleIds: roles.map((r) => r.id),
      roles,
      overrides,
      effectivePermissions,
      isSuperAdmin,
      isEnvBreakGlass,
    };
  }

  async function setUserPermissions(
    actorUsername: string,
    targetUserId: number,
    payload: SetUserPermissionsPayload,
  ): Promise<UserPermissionsDetail> {
    const actor = await resolveActorContext(actorUsername);
    const targetUser = await repos.users.findById(targetUserId);
    if (!targetUser) {
      throw new AppError(
        'USER_NOT_FOUND',
        `Không tìm thấy tài khoản người dùng (id=${targetUserId}).`,
        404,
      );
    }

    if (
      !Array.isArray(payload.roleIds) ||
      payload.roleIds.some(
        (id) =>
          typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0,
      )
    ) {
      throw new AppError(
        'INVALID_PERMISSIONS_PAYLOAD',
        'Trường roleIds phải là mảng các ID nhóm quyền (số nguyên dương).',
        400,
      );
    }

    const normalizedOverrides = validateAndNormalizeOverrides(
      payload.overrides,
    );
    const nextRoles = await resolveRoleIds(payload.roleIds as number[]);

    const {
      beforeAccess,
      isTargetEnvBreakGlass,
      isSuperAdminBefore,
      beforeEffective,
    } = await assertActorCanManageExistingTargetBefore(actor, targetUser);

    const hasSuperAdminInNextRoles = nextRoles.some(
      (r) => r.code === SUPER_ADMIN_ROLE_CODE || r.isSystem,
    );

    const actorPermSet = new Set<PermissionCode>(actor.permissions);
    if (!actor.isSuperAdmin) {
      if (hasSuperAdminInNextRoles) {
        throw new AppError(
          'PRIVILEGE_ESCALATION_DENIED',
          'Quản trị viên phụ không được phép gán nhóm Quản trị hệ thống (super_admin).',
          403,
        );
      }

      const beforeRoleIdSet = new Set<number>(beforeAccess.roleIds);
      for (const role of nextRoles) {
        if (
          !beforeRoleIdSet.has(role.id) &&
          !isSubsetOf(role.permissions, actorPermSet)
        ) {
          throw new AppError(
            'PRIVILEGE_ESCALATION_DENIED',
            `Không thể gán nhóm quyền "${role.name}" (${role.code}) vì nhóm này chứa quyền vượt ngoài tập quyền của bạn.`,
            403,
          );
        }
      }
    }

    // Cấm gắn ghi đè trên tài khoản thuộc super_admin (cả gán qua nhóm lẫn tài khoản dự phòng .env)
    const wouldBeSuperAdmin =
      isTargetEnvBreakGlass || hasSuperAdminInNextRoles;
    if (wouldBeSuperAdmin && normalizedOverrides.length > 0) {
      throw new AppError(
        'SUPER_ADMIN_OVERRIDES_NOT_ALLOWED',
        'Tài khoản Quản trị hệ thống (super_admin) luôn có đầy đủ 17/17 quyền, không cho phép gắn ghi đè quyền cá nhân.',
        400,
      );
    }

    // Tính tập quyền theo đúng danh sách roleIds yêu cầu để kiểm tra chống tự tước admin & super_admin cuối cùng
    const requestedEffective = resolveEffectivePermissions({
      isSuperAdmin: hasSuperAdminInNextRoles,
      rolePermissions: nextRoles.map((r) => r.permissions),
      overrides: hasSuperAdminInNextRoles ? [] : normalizedOverrides,
    });

    const isSelf =
      actor.username.toLowerCase() === targetUser.username.toLowerCase();
    if (isSelf) {
      assertActorWillNotLoseOwnAdminDirect(actor, requestedEffective);
    }

    if (targetUser.isActive && isSuperAdminBefore && !hasSuperAdminInNextRoles) {
      const activeSuperAdminCount = await countActiveSuperAdmins();
      if (activeSuperAdminCount <= 1) {
        throw new AppError(
          'LAST_SUPER_ADMIN_PROTECTED',
          'Không thể gỡ nhóm Quản trị hệ thống (super_admin) khỏi tài khoản super_admin hoạt động cuối cùng.',
          400,
        );
      }
    }

    if (isTargetEnvBreakGlass && !hasSuperAdminInNextRoles) {
      throw new AppError(
        'SYSTEM_ROLE_IMMUTABLE',
        'Tài khoản dự phòng cấu hình trong .env luôn là Quản trị hệ thống (super_admin) ngầm định, không thể gỡ nhóm super_admin.',
        400,
      );
    }

    // Luật chống leo thang đối xứng SAU khi sửa (chặn cả gỡ deny hồi sinh quyền vượt actor!)
    if (!actor.isSuperAdmin) {
      if (!isSubsetOf(requestedEffective, actorPermSet)) {
        throw new AppError(
          'PRIVILEGE_ESCALATION_DENIED',
          'Tập quyền hiệu lực của người dùng sau khi cập nhật vượt ngoài tập quyền hiện có của bạn.',
          403,
        );
      }
    }

    const isSuperAdminAfter =
      isTargetEnvBreakGlass || hasSuperAdminInNextRoles;
    if (!isSuperAdminAfter) {
      assertSatisfiesPermissionDependencies(requestedEffective);
    }

    const savedRoles = await repos.roles.setUserRoles(
      targetUser.id,
      nextRoles.map((r) => r.id),
    );
    const savedOverrides = await repos.roles.setUserPermissionOverrides(
      targetUser.id,
      isSuperAdminAfter ? [] : normalizedOverrides,
    );

    invalidateAll();

    const finalEffective = isSuperAdminAfter
      ? [...ALL_PERMISSIONS]
      : requestedEffective;
    const { addedPermissions, removedPermissions } = diffPermissions(
      beforeEffective,
      finalEffective,
    );

    log.info(
      {
        event: 'rbac_user_access_updated',
        actorUsername: actor.username,
        targetUserId: targetUser.id,
        targetUsername: targetUser.username,
        roleIdsBefore: beforeAccess.roleIds,
        roleIdsAfter: savedRoles.map((r) => r.id),
        addedPermissions,
        removedPermissions,
      },
      'Đã cập nhật nhóm quyền và ghi đè quyền cá nhân cho người dùng',
    );

    return {
      user: toSafeUserRow(targetUser),
      roleIds: savedRoles.map((r) => r.id),
      roles: savedRoles,
      overrides: savedOverrides,
      effectivePermissions: finalEffective,
      isSuperAdmin: isSuperAdminAfter,
      isEnvBreakGlass: isTargetEnvBreakGlass,
    };
  }

  return {
    cacheTtlMs,
    ensureReady,
    isEnvBreakGlassUsername,
    getUserAuthContext,
    invalidateUser,
    invalidateAll,
    invalidateCache: invalidateAll,
    countActiveSuperAdmins,
    listRoles,
    createRole,
    updateRole,
    deleteRole,
    listUsersWithAccess,
    upsertUserWithAccess,
    resetUserPassword,
    updateUserStatus,
    getUserPermissionsDetail,
    setUserPermissions,
  };
}
